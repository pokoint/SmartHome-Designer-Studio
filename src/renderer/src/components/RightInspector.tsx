import React, { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Link2,
  Network,
  Plus,
  RotateCw,
  Sparkles,
  Trash2,
  Zap
} from 'lucide-react'
import {
  STRONG_CURRENT_DISCLAIMER,
  calculateCircuitLoad,
  evaluateSwitchPoeBudget,
  summarizeCableBom
} from '@shared/engineering/electricalNetwork'
import { describeConduitRule } from '@shared/engineering/hydropowerBom'
import { evaluateInstallReserve } from '@shared/engineering/installReserve'
import { getRoomTypeLabel, resolveDeviceRoom } from '@shared/engineering/roomGrouping'
import { distanceMm } from '@shared/geometry/coords'
import { calculate2DLightFootprint, cctKelvinToRgb } from '@shared/lighting/optics'
import type {
  CableKind,
  CircuitRecord,
  InspectorTab,
  SwitchBindingRecord
} from '@shared/types/domain'
type CircuitType = CircuitRecord['circuitType']
type SwitchControlMode = SwitchBindingRecord['controlMode']
import { GbSymbolPreview } from '@renderer/components/ui/GbSymbolPreview'
import { ProgressBar, StatusBadge } from '@renderer/components/ui/UiPrimitives'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/**
 * 右侧动态属性检视器（固定宽 300px 可折叠，遵循规则 05 & 06）
 * 1. 基础参数（含冻结产品快照 + 删除防呆入口）
 * 2. 光学角度（实时调节光束角/偏转/色温与计算地面光斑）
 * 3. 预留三值（厂家最小 / 设计推荐 / 现场确认 + 安全校核）
 * 4. 回路绑定（强电回路负载、E-CTRL 控制弧线、四维线缆、PoE 预算校核）
 */
export const RightInspector: React.FC = () => {
  const {
    rightOpen,
    setRightOpen,
    activeInspectorTab,
    setActiveInspectorTab,
    activeProject,
    activeFloorId,
    rooms,
    cadEntities,
    devices,
    circuits,
    switchBindings,
    cableRuns,
    networkLinks,
    smartLinkages,
    selectedEntityIds,
    selectedDeviceId,
    selectedCableRunId,
    setSelectedDeviceId,
    setSelectedCableRunId,
    focusDeviceOnCanvas,
    updateSingleEntity,
    deleteSelectedEntities,
    updateDevice,
    requestDeleteDevice,
    upsertDeviceInstallOverride,
    createCircuit,
    deleteCircuit,
    createSwitchBinding,
    deleteSwitchBinding,
    updateCableRun,
    updateCableMeasured,
    deleteCableRun,
    createNetworkLink,
    deleteNetworkLink,
    createSmartLinkage,
    deleteSmartLinkage
  } = useWorkbenchStore()

  const selectedDevice = selectedDeviceId
    ? devices.find((d) => d.id === selectedDeviceId) ?? null
    : null
  const selectedCableRun = selectedCableRunId
    ? cableRuns.find((c) => c.id === selectedCableRunId) ?? null
    : null

  // 设备基础参数受控草稿（失焦/回车提交，避免逐字触发频繁 IPC）
  const [deviceLabelDraft, setDeviceLabelDraft] = useState('')
  const [deviceXDraft, setDeviceXDraft] = useState('0')
  const [deviceYDraft, setDeviceYDraft] = useState('0')
  const [deviceRotDraft, setDeviceRotDraft] = useState('0')
  const [deviceHeightDraft, setDeviceHeightDraft] = useState('0')
  const [entityTextDraft, setEntityTextDraft] = useState('')

  // 预留三值表单状态（支持多条规则切换与新建）
  const [selectedOverrideIdx, setSelectedOverrideIdx] = useState(0)
  const overridesList = selectedDevice?.installOverrides ?? []
  const activeOverride =
    selectedOverrideIdx >= 0 && selectedOverrideIdx < overridesList.length
      ? overridesList[selectedOverrideIdx]
      : null
  const [ruleNameDraft, setRuleNameDraft] = useState('安装开孔预留')
  const [mMinStr, setMMinStr] = useState('')
  const [dRecStr, setDRecStr] = useState('')
  const [pConfStr, setPConfStr] = useState('')
  const [datumStr, setDatumStr] = useState('完成地面')

  // 回路创建小表单
  const [circuitCode, setCircuitCode] = useState('WL-1')
  const [circuitName, setCircuitName] = useState('客厅照明回路')
  const [circuitTypeInput, setCircuitTypeInput] = useState<CircuitType>('lighting')
  const [wireSpecInput, setWireSpecInput] = useState('BV-3x2.5')
  const [breakerAmps, setBreakerAmps] = useState(16)

  // 开关控制绑定小表单
  const [bindSwitchId, setBindSwitchId] = useState('')
  const [bindGangIndex, setBindGangIndex] = useState(1)
  const [bindControlMode, setBindControlMode] = useState<SwitchControlMode>('single_way')
  const [bindCircuitId, setBindCircuitId] = useState('')
  const [bindTargetDeviceId, setBindTargetDeviceId] = useState('')

  // 网络 PoE 链路小表单
  const [uplinkId, setUplinkId] = useState('')
  const [downlinkId, setDownlinkId] = useState('')
  const [portLabel, setPortLabel] = useState('Port-01')
  const [poeWattsInput, setPoeWattsInput] = useState('13.5')

  // 智能家居联动小表单
  const [smartSourceId, setSmartSourceId] = useState('')
  const [smartTargetId, setSmartTargetId] = useState('')
  const [smartTrigger, setSmartTrigger] = useState('检测到有人进入 / 门锁开启')
  const [smartAction, setSmartAction] = useState('自动开灯至舒适亮度')

  const selectedEntity =
    selectedEntityIds.length === 1
      ? cadEntities.find((e) => e.id === selectedEntityIds[0]) ?? null
      : null

  // 楼层切换时清理绑定下拉缓存的旧楼层设备 ID
  useEffect(() => {
    setBindSwitchId('')
    setBindCircuitId('')
    setBindTargetDeviceId('')
    setUplinkId('')
    setDownlinkId('')
    setSmartSourceId('')
    setSmartTargetId('')
  }, [activeFloorId])

  useEffect(() => {
    setSelectedOverrideIdx(0)
  }, [selectedDevice?.id])

  useEffect(() => {
    if (!selectedDevice) return
    setDeviceLabelDraft(selectedDevice.label)
    setDeviceXDraft(String(Math.round(selectedDevice.positionXMm)))
    setDeviceYDraft(String(Math.round(selectedDevice.positionYMm)))
    setDeviceRotDraft(String(Math.round(selectedDevice.rotationDeg)))
    setDeviceHeightDraft(String(Math.round(selectedDevice.installHeightMm)))
  }, [selectedDevice])

  useEffect(() => {
    if (selectedEntity?.geometry.type === 'text') {
      setEntityTextDraft(selectedEntity.geometry.text)
    } else {
      setEntityTextDraft('')
    }
  }, [selectedEntity])

  useEffect(() => {
    if (!activeOverride) {
      setRuleNameDraft('安装开孔预留')
      setMMinStr('')
      setDRecStr('')
      setPConfStr('')
      setDatumStr('完成地面')
      return
    }
    setRuleNameDraft(activeOverride.ruleName)
    setMMinStr(activeOverride.manufacturerMinMm !== null ? String(activeOverride.manufacturerMinMm) : '')
    setDRecStr(activeOverride.designRecommendedMm !== null ? String(activeOverride.designRecommendedMm) : '')
    setPConfStr(activeOverride.projectConfirmedMm !== null ? String(activeOverride.projectConfirmedMm) : '')
    setDatumStr(activeOverride.measurementDatum)
  }, [activeOverride])

  if (!rightOpen) {
    return (
      <aside className="flex w-7 shrink-0 flex-col items-center border-l border-cad-border bg-cad-panel py-2">
        <button
          type="button"
          onClick={() => setRightOpen(true)}
          className="rounded p-1 text-cad-muted hover:bg-cad-panelAlt hover:text-cad-text"
          title="展开右侧属性检视器"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      </aside>
    )
  }

  const tabs: Array<{ id: InspectorTab; label: string }> = [
    { id: 'basic', label: '基础参数' },
    { id: 'optics', label: '光学角度' },
    { id: 'reserve', label: '预留三值' },
    { id: 'circuit', label: '回路绑定' }
  ]

  const activeFloor = activeProject?.floors.find((f) => f.id === activeFloorId)

  const parseNullableInt = (raw: string): number | null => {
    const t = raw.trim()
    if (!t) return null
    const n = Number.parseInt(t, 10)
    return Number.isFinite(n) && n > 0 ? n : null
  }

  const reserveEval = evaluateInstallReserve({
    manufacturerMinMm: parseNullableInt(mMinStr),
    designRecommendedMm: parseNullableInt(dRecStr),
    projectConfirmedMm: parseNullableInt(pConfStr),
    measurementDatum: datumStr
  })

  const switchDevices = devices.filter((d) => d.symbolCode.startsWith('SW_'))
  const lightDevices = devices.filter((d) => d.symbolCode.startsWith('LT_'))
  const uplinkDevices = devices.filter((d) => d.snapshot.portCount > 0 || d.symbolCode === 'NET_BOX')
  const cableBomSummary = summarizeCableBom(cableRuns)

  const handleCreateCircuit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!circuitCode.trim() || !circuitName.trim()) return
    const ok = await createCircuit({
      circuitCode: circuitCode.trim(),
      name: circuitName.trim(),
      circuitType: circuitTypeInput,
      wireSpec: wireSpecInput,
      breakerAmps,
      colorHex:
        circuitTypeInput === 'dedicated_ac'
          ? '#EF4444'
          : circuitTypeInput === 'socket'
            ? '#38BDF8'
            : '#F59E0B'
    })
    if (ok) {
      const prefix =
        circuitTypeInput === 'dedicated_ac'
          ? 'AC'
          : circuitTypeInput === 'socket'
            ? 'WX'
            : 'WL'
      setCircuitCode(`${prefix}-${circuits.length + 2}`)
    }
  }

  const handleCreateBinding = async (event: React.FormEvent) => {
    event.preventDefault()
    const swId = bindSwitchId || (selectedDevice?.symbolCode.startsWith('SW_') ? selectedDevice.id : switchDevices[0]?.id)
    const tgtDevId = bindTargetDeviceId || lightDevices[0]?.id
    if (!swId || (!bindCircuitId && !tgtDevId)) return

    await createSwitchBinding({
      switchDeviceId: swId,
      gangIndex: bindGangIndex,
      targetCircuitId: bindCircuitId || circuits[0]?.id || null,
      targetDeviceId: tgtDevId || null,
      controlMode: bindControlMode,
      arcOffsetMm: 320 + switchBindings.length * 80
    })
  }

  const handleCreateNetworkLink = async (event: React.FormEvent) => {
    event.preventDefault()
    const up = uplinkId || uplinkDevices[0]?.id
    const down = downlinkId || devices.find((d) => d.id !== up)?.id
    if (!up || !down || up === down) return

    const ok = await createNetworkLink({
      uplinkDeviceId: up,
      downlinkDeviceId: down,
      portLabel: portLabel.trim() || `Port-${networkLinks.length + 1}`,
      poePowerW: Number(poeWattsInput) || 0,
      linkMedia: 'Cat6A'
    })
    if (ok) {
      setPortLabel(`Port-0${networkLinks.length + 2}`)
    }
  }

  return (
    <aside className="flex w-[308px] shrink-0 flex-col border-l border-cad-border bg-cad-panel">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-cad-border px-3">
        <div className="flex min-w-0 items-center gap-2">
          {selectedDevice && <GbSymbolPreview symbolCode={selectedDevice.symbolCode} size={22} />}
          <span className="truncate text-xs font-semibold text-cad-text">
            {selectedDevice
              ? `${selectedDevice.deviceCode} 属性与关联`
              : selectedCableRun
                ? `${selectedCableRun.cableSpec} 管线属性`
                : '属性检视器'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setRightOpen(false)}
          className="rounded p-1 text-cad-muted hover:bg-cad-panelAlt hover:text-cad-text"
          title="折叠属性检视器"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-4 border-b border-cad-border bg-cad-bg/40">
        {tabs.map((tab) => {
          const active = activeInspectorTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveInspectorTab(tab.id)}
              className={`border-b-2 py-2 text-[11px] font-medium transition ${
                active
                  ? 'border-cad-accent text-cad-accent'
                  : 'border-transparent text-cad-muted hover:text-cad-text'
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-3 text-xs">
        {/* 1. 基础参数标签页 */}
        {activeInspectorTab === 'basic' && (
          <div className="space-y-3">
            {/* 单击强弱电走线或水管后的管线详情与编辑面板 */}
            {selectedCableRun && (() => {
              const fromDev = selectedCableRun.fromDeviceId
                ? devices.find((d) => d.id === selectedCableRun.fromDeviceId)
                : null
              const toDev = selectedCableRun.toDeviceId
                ? devices.find((d) => d.id === selectedCableRun.toDeviceId)
                : null
              const rule = describeConduitRule(selectedCableRun.cableSpec, selectedCableRun.cableKind)
              const kindLabelMap: Record<CableKind, string> = {
                power: '强电穿管线',
                weak: '弱电网络线',
                water_cold: '冷水给水管',
                water_hot: '热水保温管',
                water_drain: '排水管'
              }
              return (
                <div className="space-y-2.5 rounded border border-cyan-500/60 bg-cad-panelAlt p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-cyan-300">
                      选中管线：{kindLabelMap[selectedCableRun.cableKind]}
                    </span>
                    <button
                      type="button"
                      onClick={() => void deleteCableRun(selectedCableRun.id)}
                      className="rounded border border-cad-border p-1 text-cad-muted hover:text-cad-danger"
                      title="删除该段走线"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <label className="block">
                      <span className="text-[10px] text-cad-muted">管线分类</span>
                      <select
                        value={selectedCableRun.cableKind}
                        onChange={(e) =>
                          void updateCableRun({
                            cableRunId: selectedCableRun.id,
                            cableKind: e.target.value as CableKind
                          })
                        }
                        className="mt-0.5 w-full rounded border border-cad-border bg-cad-bg px-1.5 py-1 text-cad-text"
                      >
                        <option value="power">强电线</option>
                        <option value="weak">弱电线</option>
                        <option value="water_cold">冷水管</option>
                        <option value="water_hot">热水管</option>
                        <option value="water_drain">排水管</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[10px] text-cad-muted">线缆/管径规格</span>
                      <input
                        key={`spec-${selectedCableRun.id}`}
                        type="text"
                        defaultValue={selectedCableRun.cableSpec}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur()
                        }}
                        onBlur={(e) => {
                          const v = e.target.value.trim()
                          if (v && v !== selectedCableRun.cableSpec) {
                            void updateCableRun({ cableRunId: selectedCableRun.id, cableSpec: v })
                          }
                        }}
                        className="mt-0.5 w-full rounded border border-cad-border bg-cad-bg px-1.5 py-1 font-mono text-cad-text"
                      />
                    </label>
                  </div>

                  <div className="rounded border border-cad-border bg-cad-bg/70 px-2 py-1 text-[10px] text-amber-200">
                    穿管与管径规则：{rule.label}
                  </div>

                  {selectedCableRun.cableKind === 'power' && circuits.length > 0 && (
                    <label className="block text-[11px]">
                      <span className="text-[10px] text-cad-muted">所属配电回路</span>
                      <select
                        value={selectedCableRun.circuitId ?? ''}
                        onChange={(e) =>
                          void updateCableRun({
                            cableRunId: selectedCableRun.id,
                            circuitId: e.target.value || null
                          })
                        }
                        className="mt-0.5 w-full rounded border border-cad-border bg-cad-bg px-1.5 py-1 text-cad-text"
                      >
                        <option value="">未绑定回路</option>
                        {circuits.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.circuitCode} · {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <div className="space-y-1 rounded border border-cad-border bg-cad-bg px-2 py-1.5 text-[10px]">
                    <div className="text-cad-muted">起止连接设备（点击可跳转选中）：</div>
                    <div className="flex flex-wrap items-center gap-1">
                      {fromDev ? (
                        <button
                          type="button"
                          onClick={() => setSelectedDeviceId(fromDev.id)}
                          className="rounded bg-cad-accent/20 px-1.5 py-0.5 font-mono text-cad-accent hover:bg-cad-accent/30"
                        >
                          起: {fromDev.deviceCode} {fromDev.label}
                        </button>
                      ) : (
                        <span className="text-cad-muted">手动绘制起点</span>
                      )}
                      <span>→</span>
                      {toDev ? (
                        <button
                          type="button"
                          onClick={() => setSelectedDeviceId(toDev.id)}
                          className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-emerald-300 hover:bg-emerald-500/30"
                        >
                          终: {toDev.deviceCode} {toDev.label}
                        </button>
                      ) : (
                        <span className="text-cad-muted">手动绘制终点</span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <FieldBox
                      label="图纸估算长"
                      value={(selectedCableRun.estimatedLengthMm / 1000).toFixed(2)}
                      unit="m"
                    />
                    <FieldBox
                      label="含预留长度"
                      value={(selectedCableRun.reserveLengthMm / 1000).toFixed(2)}
                      unit="m"
                    />
                    <FieldBox
                      label="采购建议长度"
                      value={(selectedCableRun.purchaseLengthMm / 1000).toFixed(1)}
                      unit="m"
                    />
                    <div className="rounded border border-cad-border bg-cad-bg px-2 py-1">
                      <div className="mb-0.5 text-[10px] text-cad-muted">现场实测(mm)</div>
                      <input
                        key={`measured-${selectedCableRun.id}`}
                        type="number"
                        placeholder="留空未测"
                        defaultValue={selectedCableRun.measuredLengthMm ?? ''}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur()
                        }}
                        onBlur={(e) => {
                          const raw = e.target.value.trim()
                          void updateCableMeasured(
                            selectedCableRun.id,
                            raw ? Math.max(0, Number.parseInt(raw, 10) || 0) : null
                          )
                        }}
                        className="w-full bg-transparent font-mono text-[11px] text-cad-text focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )
            })()}

            {selectedDevice && (
              <div className="space-y-2.5 rounded border border-cad-accent/50 bg-cad-panelAlt p-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-cad-accent">
                    {selectedDevice.deviceCode} · {selectedDevice.symbolCode}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        void updateDevice({
                          deviceId: selectedDevice.id,
                          rotationDeg: (selectedDevice.rotationDeg + 90) % 360
                        })
                      }
                      className="rounded border border-cad-border p-1 text-cad-muted hover:border-cad-accent hover:text-cad-text"
                      title="顺时针旋转 90°"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void requestDeleteDevice(selectedDevice.id)}
                      className="rounded border border-cad-border p-1 text-cad-muted hover:text-cad-danger"
                      title="移除设备（含防误删引用检查）"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[10px] text-cad-muted">设备显示名称</label>
                  <input
                    type="text"
                    value={deviceLabelDraft}
                    onChange={(e) => setDeviceLabelDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur()
                    }}
                    onBlur={() => {
                      const next = deviceLabelDraft.trim()
                      if (next && next !== selectedDevice.label) {
                        void updateDevice({ deviceId: selectedDevice.id, label: next })
                      }
                    }}
                    className="w-full rounded border border-cad-border bg-cad-bg px-2 py-1 text-xs text-cad-text focus:border-cad-accent focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded border border-cad-border bg-cad-bg px-2 py-1">
                    <div className="mb-0.5 text-[10px] text-cad-muted">X 坐标 (mm)</div>
                    <input
                      type="number"
                      value={deviceXDraft}
                      onChange={(e) => setDeviceXDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                      }}
                      onBlur={() => {
                        const v = Number(deviceXDraft)
                        if (Number.isFinite(v) && Math.round(v) !== Math.round(selectedDevice.positionXMm)) {
                          void updateDevice({ deviceId: selectedDevice.id, positionXMm: Math.round(v) })
                        }
                      }}
                      className="w-full bg-transparent font-mono text-[11px] text-cad-text focus:outline-none"
                    />
                  </div>
                  <div className="rounded border border-cad-border bg-cad-bg px-2 py-1">
                    <div className="mb-0.5 text-[10px] text-cad-muted">Y 坐标 (mm)</div>
                    <input
                      type="number"
                      value={deviceYDraft}
                      onChange={(e) => setDeviceYDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                      }}
                      onBlur={() => {
                        const v = Number(deviceYDraft)
                        if (Number.isFinite(v) && Math.round(v) !== Math.round(selectedDevice.positionYMm)) {
                          void updateDevice({ deviceId: selectedDevice.id, positionYMm: Math.round(v) })
                        }
                      }}
                      className="w-full bg-transparent font-mono text-[11px] text-cad-text focus:outline-none"
                    />
                  </div>
                  <div className="rounded border border-cad-border bg-cad-bg px-2 py-1">
                    <div className="mb-0.5 text-[10px] text-cad-muted">符号旋转 (°)</div>
                    <input
                      type="number"
                      min={0}
                      max={359}
                      value={deviceRotDraft}
                      onChange={(e) => setDeviceRotDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                      }}
                      onBlur={() => {
                        const v = Number(deviceRotDraft)
                        if (Number.isFinite(v)) {
                          const norm = ((Math.round(v) % 360) + 360) % 360
                          if (norm !== Math.round(selectedDevice.rotationDeg)) {
                            void updateDevice({ deviceId: selectedDevice.id, rotationDeg: norm })
                          }
                        }
                      }}
                      className="w-full bg-transparent font-mono text-[11px] text-cad-text focus:outline-none"
                    />
                  </div>
                  <div className="rounded border border-cad-border bg-cad-bg px-2 py-1">
                    <div className="mb-0.5 text-[10px] text-cad-muted">安装高度 (mm)</div>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      value={deviceHeightDraft}
                      onChange={(e) => setDeviceHeightDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                      }}
                      onBlur={() => {
                        const v = Math.max(0, Number(deviceHeightDraft) || 0)
                        if (Math.round(v) !== Math.round(selectedDevice.installHeightMm)) {
                          void updateDevice({ deviceId: selectedDevice.id, installHeightMm: Math.round(v) })
                        }
                      }}
                      className="w-full bg-transparent font-mono text-[11px] text-cad-text focus:outline-none"
                    />
                  </div>
                </div>

                <div className="rounded border border-cad-border bg-cad-bg/70 p-2 text-[11px]">
                  <div className="mb-1 font-semibold text-cad-muted">
                    下单快照（主库变更不影响本项目）
                  </div>
                  <div className="text-cad-text">
                    {selectedDevice.snapshot.brandName} · {selectedDevice.snapshot.modelName}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-cad-muted">
                    SKU: {selectedDevice.snapshot.skuCode} · ¥{selectedDevice.snapshot.unitPriceCny} ·{' '}
                    {selectedDevice.snapshot.powerMode}
                    {(() => {
                      const room = resolveDeviceRoom(selectedDevice, rooms)
                      return room
                        ? ` · 房间: ${room.name}(${getRoomTypeLabel(room.roomType)})`
                        : ''
                    })()}
                  </div>
                </div>

                {/* 总配电箱 (PWR_BOX) 专属：强电系统总图视图 */}
                {selectedDevice.symbolCode === 'PWR_BOX' && (() => {
                  const totalFloorWatts = Math.round(
                    devices.reduce(
                      (sum, d) => sum + (d.lighting?.powerW || d.snapshot.ratedPowerW || 0),
                      0
                    )
                  )
                  const estTotalAmps = (totalFloorWatts / 220).toFixed(1)
                  const pwrRuns = cableRuns.filter(
                    (r) =>
                      r.cableKind === 'power' &&
                      (r.fromDeviceId === selectedDevice.id || r.toDeviceId === selectedDevice.id)
                  )
                  return (
                    <div className="space-y-2 rounded-lg border border-red-500/45 bg-red-950/20 p-2.5 text-[11px]">
                      <div className="flex items-center justify-between font-semibold text-red-300">
                        <span>⚡ 强电配电箱系统总图</span>
                        <StatusBadge tone={Number(estTotalAmps) > 50 ? 'rose' : 'amber'}>
                          {totalFloorWatts}W / {estTotalAmps}A
                        </StatusBadge>
                      </div>
                      <ProgressBar
                        value={Number(estTotalAmps)}
                        max={63}
                        tone={Number(estTotalAmps) > 50 ? 'rose' : 'amber'}
                      />
                      <div className="text-[10px] text-cad-muted">
                        主开关按 63A 参考 · 共 {circuits.length} 回路 · 引出 {pwrRuns.length} 条干线
                      </div>
                      {circuits.length > 0 && (
                        <div className="space-y-1">
                          {circuits.map((cir) => {
                            const load = calculateCircuitLoad(cir, switchBindings, cableRuns, devices)
                            return (
                              <div
                                key={cir.id}
                                className="flex items-center justify-between rounded border border-cad-border/70 bg-cad-bg/80 px-1.5 py-1 font-mono text-[10px]"
                              >
                                <span className="truncate text-cad-text">
                                  {cir.circuitCode} {cir.name} ({cir.wireSpec})
                                </span>
                                <span className={load.isOverloaded ? 'text-cad-danger' : 'text-amber-300'}>
                                  {cir.breakerAmps}A · {load.totalWatts}W
                                </span>
                              </div>
                            )
                          })}
                        </div>
                      )}
                      {pwrRuns.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {pwrRuns.map((run) => {
                            const peerId =
                              run.fromDeviceId === selectedDevice.id
                                ? run.toDeviceId
                                : run.fromDeviceId
                            const peer = peerId ? devices.find((d) => d.id === peerId) : null
                            return (
                              <button
                                key={run.id}
                                type="button"
                                onClick={() => setSelectedCableRunId(run.id)}
                                className="rounded border border-red-500/40 bg-cad-bg px-1.5 py-0.5 font-mono text-[9px] text-red-200 hover:bg-red-500/20"
                              >
                                → {peer?.deviceCode ?? run.cableSpec} ({(run.purchaseLengthMm / 1000).toFixed(0)}m)
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })()}

                {/* 弱电箱 (NET_BOX / NET_SWITCH_POE) 专属：弱电网络与 PoE 系统总图 */}
                {(selectedDevice.symbolCode === 'NET_BOX' ||
                  selectedDevice.symbolCode === 'NET_SWITCH_POE') && (() => {
                  const poe = evaluateSwitchPoeBudget(selectedDevice, networkLinks)
                  const weakRuns = cableRuns.filter(
                    (r) =>
                      r.cableKind === 'weak' &&
                      (r.fromDeviceId === selectedDevice.id || r.toDeviceId === selectedDevice.id)
                  )
                  const relLinks = networkLinks.filter(
                    (l) =>
                      l.uplinkDeviceId === selectedDevice.id ||
                      l.downlinkDeviceId === selectedDevice.id
                  )
                  return (
                    <div className="space-y-2 rounded-lg border border-emerald-500/45 bg-emerald-950/20 p-2.5 text-[11px]">
                      <div className="flex items-center justify-between font-semibold text-emerald-300">
                        <span>🌐 弱电与 PoE 拓扑总图</span>
                        <StatusBadge tone={poe.isPoeOverloaded ? 'rose' : 'emerald'}>
                          {poe.usedPorts}/{poe.totalPorts}口 · {poe.usedPoeW}W
                        </StatusBadge>
                      </div>
                      <ProgressBar
                        value={poe.usedPoeW}
                        max={Math.max(1, poe.poeBudgetW)}
                        tone={poe.isPoeOverloaded ? 'rose' : 'emerald'}
                      />
                      <div className="space-y-1">
                        {relLinks.map((lk) => {
                          const down = devices.find((d) => d.id === lk.downlinkDeviceId)
                          return (
                            <button
                              key={lk.id}
                              type="button"
                              onClick={() => down && setSelectedDeviceId(down.id)}
                              className="flex w-full items-center justify-between rounded border border-cad-border/70 bg-cad-bg/80 px-1.5 py-1 text-left font-mono text-[10px] hover:border-emerald-400"
                            >
                              <span>
                                {lk.portLabel} → {down?.deviceCode ?? '?'} {down?.label ?? ''}
                              </span>
                              <span className="text-emerald-300">{lk.poePowerW}W</span>
                            </button>
                          )
                        })}
                        {weakRuns.map((run) => {
                          const peerId =
                            run.fromDeviceId === selectedDevice.id
                              ? run.toDeviceId
                              : run.fromDeviceId
                          const peer = peerId ? devices.find((d) => d.id === peerId) : null
                          return (
                            <button
                              key={run.id}
                              type="button"
                              onClick={() => setSelectedCableRunId(run.id)}
                              className="mr-1 rounded border border-emerald-500/40 bg-cad-bg px-1.5 py-0.5 font-mono text-[9px] text-emerald-200 hover:bg-emerald-500/20"
                            >
                              线: {peer?.deviceCode ?? run.cableSpec} ({(run.purchaseLengthMm / 1000).toFixed(0)}m)
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )
                })()}

                {/* 通用“连接线路与指向设备”实时列表（所有开关/灯具/传感/水电设备点击即显示） */}
                {(() => {
                  const devId = selectedDevice.id
                  const myBindings = switchBindings.filter(
                    (b) => b.switchDeviceId === devId || b.targetDeviceId === devId
                  )
                  const myLinkages = smartLinkages.filter(
                    (l) => l.sourceDeviceId === devId || l.targetDeviceId === devId
                  )
                  const myRuns = cableRuns.filter(
                    (r) => r.fromDeviceId === devId || r.toDeviceId === devId
                  )
                  const myNetLinks = networkLinks.filter(
                    (l) => l.uplinkDeviceId === devId || l.downlinkDeviceId === devId
                  )
                  const hasAny =
                    myBindings.length + myLinkages.length + myRuns.length + myNetLinks.length > 0

                  return (
                    <div className="space-y-1.5 rounded border border-cad-border bg-cad-bg/80 p-2 text-[10px]">
                      <div className="font-semibold text-cad-text">
                        🔗 关联线路与指向设备（点击跳转选中）
                      </div>
                      {!hasAny ? (
                        <div className="text-cad-muted">
                          暂无连接线或联动，可用顶部「控灯连线 / 智能联动 / 全屋配线」或左侧走线工具点击连接。
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {myBindings.map((b) => {
                            const isSource = b.switchDeviceId === devId
                            const peerId = isSource ? b.targetDeviceId : b.switchDeviceId
                            const peer = peerId ? devices.find((d) => d.id === peerId) : null
                            return (
                              <div key={b.id} className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => peer && setSelectedDeviceId(peer.id)}
                                  className="flex flex-1 items-center justify-between rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-1 text-left text-amber-200 hover:bg-amber-500/20"
                                >
                                  <span>
                                    {isSource
                                      ? `第${b.gangIndex}键控 → ${peer?.deviceCode ?? '回路'} ${peer?.label ?? ''}`
                                      : `受控于 ← ${peer?.deviceCode ?? '?'} (${b.gangIndex}键)`}
                                  </span>
                                  <span className="font-mono text-[9px]">E-CTRL</span>
                                </button>
                                {peer && (
                                  <button
                                    type="button"
                                    onClick={() => focusDeviceOnCanvas(peer.id)}
                                    title="在画布居中定位该设备"
                                    className="rounded border border-cad-border bg-cad-bg px-1.5 py-1 text-cad-muted hover:border-cad-accent hover:text-cad-accent"
                                  >
                                    <Crosshair className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            )
                          })}
                          {myLinkages.map((l) => {
                            const isSource = l.sourceDeviceId === devId
                            const peerId = isSource ? l.targetDeviceId : l.sourceDeviceId
                            const peer = devices.find((d) => d.id === peerId)
                            return (
                              <button
                                key={l.id}
                                type="button"
                                onClick={() => peer && setSelectedDeviceId(peer.id)}
                                className="flex w-full items-center justify-between rounded border border-fuchsia-500/30 bg-fuchsia-500/10 px-1.5 py-1 text-left text-fuchsia-200 hover:bg-fuchsia-500/20"
                              >
                                <span className="truncate">
                                  {isSource ? '联动 →' : '触发源 ←'} {peer?.deviceCode ?? '?'}：{l.actionDesc}
                                </span>
                              </button>
                            )
                          })}
                          {myRuns.map((run) => {
                            const peerId =
                              run.fromDeviceId === devId ? run.toDeviceId : run.fromDeviceId
                            const peer = peerId ? devices.find((d) => d.id === peerId) : null
                            return (
                              <button
                                key={run.id}
                                type="button"
                                onClick={() => setSelectedCableRunId(run.id)}
                                className="flex w-full items-center justify-between rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-1 text-left font-mono text-sky-200 hover:bg-sky-500/20"
                              >
                                <span className="truncate">
                                  线:{run.cableSpec} ↔ {peer?.deviceCode ?? '终端'}
                                </span>
                                <span>{(run.purchaseLengthMm / 1000).toFixed(0)}m</span>
                              </button>
                            )
                          })}
                          {myNetLinks.map((nl) => {
                            const peerId =
                              nl.uplinkDeviceId === devId
                                ? nl.downlinkDeviceId
                                : nl.uplinkDeviceId
                            const peer = devices.find((d) => d.id === peerId)
                            return (
                              <button
                                key={nl.id}
                                type="button"
                                onClick={() => peer && setSelectedDeviceId(peer.id)}
                                className="flex w-full items-center justify-between rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-1 text-left font-mono text-emerald-200 hover:bg-emerald-500/20"
                              >
                                <span>
                                  {nl.portLabel} ↔ {peer?.deviceCode ?? '?'}
                                </span>
                                <span>{nl.poePowerW}W</span>
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })()}
              </div>
            )}

            {selectedEntityIds.length > 1 && (
              <div className="rounded border border-cad-accent/50 bg-cad-accent/10 p-2.5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-cad-accent">
                    已多选 {selectedEntityIds.length} 个 CAD 图元
                  </span>
                  <button
                    type="button"
                    onClick={deleteSelectedEntities}
                    className="flex items-center gap-1 rounded bg-cad-danger/20 px-2 py-0.5 text-[11px] text-cad-danger"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>删除全部</span>
                  </button>
                </div>
              </div>
            )}

            {selectedEntity && (
              <div className="space-y-2 rounded border border-cad-accent/50 bg-cad-panelAlt p-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-cad-accent">
                    选中图元：{selectedEntity.entityType.toUpperCase()}
                  </span>
                  <button
                    type="button"
                    onClick={deleteSelectedEntities}
                    className="rounded p-1 text-cad-muted hover:text-cad-danger"
                    title="删除选中图元 (Delete)"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {(selectedEntity.geometry.type === 'line' ||
                  selectedEntity.geometry.type === 'wall' ||
                  selectedEntity.geometry.type === 'dim') && (
                  <div className="grid grid-cols-2 gap-2">
                    <FieldBox
                      label="起点 X"
                      value={String(Math.round(selectedEntity.geometry.start.xMm))}
                      unit="mm"
                    />
                    <FieldBox
                      label="起点 Y"
                      value={String(Math.round(selectedEntity.geometry.start.yMm))}
                      unit="mm"
                    />
                    <FieldBox
                      label="终点 X"
                      value={String(Math.round(selectedEntity.geometry.end.xMm))}
                      unit="mm"
                    />
                    <FieldBox
                      label="终点 Y"
                      value={String(Math.round(selectedEntity.geometry.end.yMm))}
                      unit="mm"
                    />
                    <FieldBox
                      label="几何长度"
                      value={String(
                        Math.round(
                          distanceMm(
                            selectedEntity.geometry.start,
                            selectedEntity.geometry.end
                          )
                        )
                      )}
                      unit="mm"
                    />
                    {selectedEntity.geometry.type === 'wall' && (
                      <div className="rounded border border-cad-border bg-cad-bg px-2 py-1">
                        <div className="mb-0.5 text-[10px] text-cad-muted">墙体厚度</div>
                        <select
                          value={selectedEntity.style.wallThicknessMm ?? 240}
                          onChange={(e) => {
                            const nextThickness = Number(e.target.value)
                            updateSingleEntity(
                              selectedEntity,
                              {
                                ...selectedEntity,
                                style: {
                                  ...selectedEntity.style,
                                  wallThicknessMm: nextThickness
                                },
                                updatedAt: new Date().toISOString()
                              },
                              `修改墙厚为 ${nextThickness}mm`
                            )
                          }}
                          className="w-full bg-transparent font-mono text-[11px] text-cad-text focus:outline-none"
                        >
                          <option value={120}>120 mm</option>
                          <option value={200}>200 mm</option>
                          <option value={240}>240 mm</option>
                        </select>
                      </div>
                    )}
                  </div>
                )}

                {selectedEntity.geometry.type === 'text' && (
                  <div className="space-y-2">
                    <label className="block text-[10px] text-cad-muted">
                      文字内容
                      <input
                        type="text"
                        value={entityTextDraft}
                        onChange={(e) => setEntityTextDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur()
                        }}
                        onBlur={() => {
                          if (selectedEntity.geometry.type !== 'text') return
                          if (entityTextDraft === selectedEntity.geometry.text) return
                          updateSingleEntity(
                            selectedEntity,
                            {
                              ...selectedEntity,
                              geometry: {
                                ...selectedEntity.geometry,
                                text: entityTextDraft
                              },
                              updatedAt: new Date().toISOString()
                            },
                            '修改文字内容'
                          )
                        }}
                        className="mt-1 w-full rounded border border-cad-border bg-cad-bg px-2 py-1 text-xs text-cad-text"
                      />
                    </label>
                    <label className="block text-[10px] text-cad-muted">
                      字号 (mm)
                      <select
                        value={selectedEntity.style.fontSizeMm ?? 220}
                        onChange={(e) =>
                          updateSingleEntity(
                            selectedEntity,
                            {
                              ...selectedEntity,
                              style: {
                                ...selectedEntity.style,
                                fontSizeMm: Number(e.target.value)
                              },
                              updatedAt: new Date().toISOString()
                            },
                            '修改文字字号'
                          )
                        }
                        className="mt-1 w-full rounded border border-cad-border bg-cad-bg px-2 py-1 text-xs text-cad-text"
                      >
                        <option value={140}>140 mm</option>
                        <option value={220}>220 mm</option>
                        <option value={350}>350 mm</option>
                        <option value={500}>500 mm</option>
                      </select>
                    </label>
                  </div>
                )}
              </div>
            )}

            <div className="rounded border border-cad-border bg-cad-panelAlt p-2.5">
              <div className="mb-2 text-[11px] font-semibold text-cad-muted">
                当前楼层统计（SSOT）
              </div>
              <div className="grid grid-cols-2 gap-2">
                <FieldBox label="当前楼层" value={activeFloor?.name ?? '-'} />
                <FieldBox
                  label="结构层高"
                  value={activeFloor ? String(activeFloor.elevationMm) : '-'}
                  unit="mm"
                />
                <FieldBox label="已布置设备" value={String(devices.length)} unit="台" />
                <FieldBox label="回路 / 走线" value={`${circuits.length}/${cableRuns.length}`} unit="条" />
              </div>
            </div>
          </div>
        )}

        {/* 2. 光学角度标签页 */}
        {activeInspectorTab === 'optics' && (
          <div className="space-y-3">
            {selectedDevice?.lighting ? (() => {
              const optics = selectedDevice.lighting
              const fp = calculate2DLightFootprint(
                { xMm: selectedDevice.positionXMm, yMm: selectedDevice.positionYMm },
                selectedDevice.installHeightMm,
                optics
              )
              const cctRgb = cctKelvinToRgb(optics.previewCctK)
              const patchOptics = (patch: Partial<typeof optics>) => {
                void updateDevice({
                  deviceId: selectedDevice.id,
                  lighting: { ...optics, ...patch }
                })
              }

              return (
                <>
                  <div className="space-y-3 rounded border border-cad-border bg-cad-panelAlt p-2.5">
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span className="text-cad-muted">光束角</span>
                        <span className="font-mono text-cad-accent">{optics.beamAngleDeg}°</span>
                      </div>
                      <div className="mb-1.5 flex gap-1">
                        {[15, 24, 36, 60, 120].map((deg) => (
                          <button
                            key={deg}
                            type="button"
                            onClick={() => patchOptics({ beamAngleDeg: deg })}
                            className={`flex-1 rounded py-0.5 font-mono text-[10px] ${
                              optics.beamAngleDeg === deg
                                ? 'bg-cad-accent text-slate-950 font-semibold'
                                : 'bg-cad-bg text-cad-muted'
                            }`}
                          >
                            {deg}°
                          </button>
                        ))}
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={120}
                        value={optics.beamAngleDeg}
                        onChange={(e) => patchOptics({ beamAngleDeg: Number(e.target.value) })}
                        className="w-full accent-sky-400"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <div className="mb-1 flex justify-between text-[10px] text-cad-muted">
                          <span>偏转角</span>
                          <span className="font-mono text-cad-text">{optics.tiltAngleDeg}°</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={45}
                          value={optics.tiltAngleDeg}
                          onChange={(e) => patchOptics({ tiltAngleDeg: Number(e.target.value) })}
                          className="w-full accent-sky-400"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-[10px] text-cad-muted">
                          <span>照射方位</span>
                          <span className="font-mono text-cad-text">{optics.aimAzimuthDeg}°</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={360}
                          step={15}
                          value={optics.aimAzimuthDeg}
                          onChange={(e) => patchOptics({ aimAzimuthDeg: Number(e.target.value) })}
                          className="w-full accent-sky-400"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between text-[11px]">
                        <span className="text-cad-muted">预览色温</span>
                        <span className="flex items-center gap-1.5 font-mono text-cad-text">
                          <span
                            className="h-3 w-3 rounded-full border border-white/20"
                            style={{ backgroundColor: cctRgb.hex }}
                          />
                          {optics.previewCctK} K
                        </span>
                      </div>
                      <input
                        type="range"
                        min={optics.cctMinK}
                        max={optics.cctMaxK}
                        step={100}
                        value={optics.previewCctK}
                        onChange={(e) => patchOptics({ previewCctK: Number(e.target.value) })}
                        className="w-full accent-amber-400"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span className="text-cad-muted">调光亮度</span>
                        <span className="font-mono text-cad-text">{optics.dimmingPercent}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={optics.dimmingPercent}
                        onChange={(e) => patchOptics({ dimmingPercent: Number(e.target.value) })}
                        className="w-full accent-sky-400"
                      />
                    </div>
                  </div>

                  <div className="rounded border border-cad-border bg-cad-panelAlt p-2.5">
                    <div className="mb-2 text-[11px] font-semibold text-cad-muted">
                      地面 2D 光斑计算结果
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <FieldBox label="光斑半径" value={String(Math.round(fp.semiMajorMm))} unit="mm" />
                      <FieldBox label="偏转偏移" value={String(Math.round(fp.offsetMm))} unit="mm" />
                      <FieldBox label="光通量" value={String(optics.luminousFluxLm)} unit="lm" />
                      <FieldBox label="估算照度" value={String(fp.estimatedCenterLux)} unit="lx" />
                    </div>
                  </div>
                </>
              )
            })() : (
              <div className="rounded border border-dashed border-cad-border p-4 text-center text-[11px] text-cad-muted">
                请先在画布中选中一盏智能灯具，即可调节光束角与色温并实时查看 2D 光斑效果。
              </div>
            )}
          </div>
        )}

        {/* 3. 安装预留三值分离标签页 */}
        {activeInspectorTab === 'reserve' && (
          <div className="space-y-3">
            {selectedDevice ? (
              <>
                <div className="space-y-2.5 rounded border border-cad-border bg-cad-panelAlt p-2.5">
                  <div className="flex flex-wrap items-center gap-1">
                    {overridesList.map((ov, idx) => (
                      <button
                        key={ov.id}
                        type="button"
                        onClick={() => setSelectedOverrideIdx(idx)}
                        className={`rounded border px-2 py-0.5 text-[10px] transition ${
                          selectedOverrideIdx === idx
                            ? 'border-cad-accent bg-cad-accent/20 text-cad-accent font-semibold'
                            : 'border-cad-border bg-cad-bg text-cad-muted hover:text-cad-text'
                        }`}
                      >
                        {ov.ruleName}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setSelectedOverrideIdx(overridesList.length)}
                      className={`rounded border border-dashed px-2 py-0.5 text-[10px] transition ${
                        selectedOverrideIdx >= overridesList.length
                          ? 'border-cad-accent bg-cad-accent/15 text-cad-accent'
                          : 'border-cad-border text-cad-muted hover:text-cad-text'
                      }`}
                    >
                      + 新增预留项
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={ruleNameDraft}
                      onChange={(e) => setRuleNameDraft(e.target.value)}
                      placeholder="预留规则名称（如 吊顶深度 / 开孔直径）"
                      className="min-w-0 flex-1 rounded border border-cad-border bg-cad-bg px-2 py-0.5 text-xs font-semibold text-cad-text"
                    />
                    <span
                      className={`flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        reserveEval.verifyStatus === 'verified'
                          ? 'bg-cad-success/20 text-cad-success'
                          : 'bg-cad-warning/20 text-cad-warning'
                      }`}
                    >
                      {reserveEval.verifyStatus === 'verified' ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : (
                        <AlertTriangle className="h-3 w-3" />
                      )}
                      {reserveEval.verifyStatus === 'verified' ? '已核实' : '待核实'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-0.5 block text-[10px] text-cad-muted">
                        厂家最小要求 (mm)
                      </label>
                      <input
                        type="number"
                        placeholder="空=待核实"
                        value={mMinStr}
                        onChange={(e) => setMMinStr(e.target.value)}
                        className="w-full rounded border border-cad-border bg-cad-bg px-2 py-1 font-mono text-[11px] text-cad-text"
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10px] text-cad-muted">
                        设计推荐预留 (mm)
                      </label>
                      <input
                        type="number"
                        placeholder="建议值"
                        value={dRecStr}
                        onChange={(e) => setDRecStr(e.target.value)}
                        className="w-full rounded border border-cad-border bg-cad-bg px-2 py-1 font-mono text-[11px] text-cad-text"
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10px] text-cad-muted">
                        现场最终确认 (mm)
                      </label>
                      <input
                        type="number"
                        placeholder="复尺值"
                        value={pConfStr}
                        onChange={(e) => setPConfStr(e.target.value)}
                        className="w-full rounded border border-cad-border bg-cad-bg px-2 py-1 font-mono text-[11px] text-cad-text"
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10px] text-cad-muted">测量基准</label>
                      <select
                        value={datumStr}
                        onChange={(e) => setDatumStr(e.target.value)}
                        className="w-full rounded border border-cad-border bg-cad-bg px-2 py-1 text-[11px] text-cad-text"
                      >
                        <option value="完成地面">完成地面</option>
                        <option value="完成吊顶">完成吊顶</option>
                        <option value="完成墙面">完成墙面</option>
                        <option value="原始结构面">原始结构面</option>
                      </select>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      void upsertDeviceInstallOverride({
                        deviceInstanceId: selectedDevice.id,
                        overrideId: activeOverride?.id,
                        ruleName: ruleNameDraft.trim() || '安装开孔预留',
                        manufacturerMinMm: parseNullableInt(mMinStr),
                        designRecommendedMm: parseNullableInt(dRecStr),
                        projectConfirmedMm: parseNullableInt(pConfStr),
                        measurementDatum: datumStr
                      })
                    }
                    className="w-full rounded bg-cad-accent py-1.5 text-xs font-semibold text-slate-950 hover:brightness-110"
                  >
                    保存预留三值并核验
                  </button>
                </div>

                {reserveEval.warnings.length > 0 && (
                  <div className="space-y-1 rounded border border-cad-warning/50 bg-cad-warning/10 p-2.5 text-[11px] text-cad-warning">
                    {reserveEval.warnings.map((w, i) => (
                      <div key={i}>• {w}</div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="rounded border border-dashed border-cad-border p-4 text-center text-[11px] text-cad-muted">
                选中画布中的任意设备后，即可核对与填写三值预留尺寸。
              </div>
            )}
          </div>
        )}

        {/* 4. 回路绑定与强弱电 PoE 校核标签页 (Slice 3 核心激活) */}
        {activeInspectorTab === 'circuit' && (
          <div className="space-y-3">
            {/* 模块 A：强电回路管理与功率超载校核 */}
            <section className="space-y-2 rounded border border-cad-border bg-cad-panelAlt p-2.5">
              <div className="flex items-center gap-1.5 font-semibold text-cad-text">
                <Zap className="h-3.5 w-3.5 text-cad-warning" />
                <span>强电回路 ({circuits.length})</span>
              </div>

              <form onSubmit={handleCreateCircuit} className="space-y-1.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={circuitTypeInput}
                    onChange={(e) => {
                      const t = e.target.value as CircuitType
                      setCircuitTypeInput(t)
                      if (t === 'dedicated_ac') {
                        setWireSpecInput('BV-3x4')
                        setBreakerAmps(25)
                        setCircuitCode(`AC-${circuits.length + 1}`)
                        setCircuitName('专用空调/大功率')
                      } else if (t === 'socket') {
                        setWireSpecInput('BV-3x2.5')
                        setBreakerAmps(20)
                        setCircuitCode(`WX-${circuits.length + 1}`)
                        setCircuitName('普通插座回路')
                      } else if (t === 'lighting') {
                        setWireSpecInput('BV-3x2.5')
                        setBreakerAmps(16)
                        setCircuitCode(`WL-${circuits.length + 1}`)
                        setCircuitName('全屋照明回路')
                      }
                    }}
                    className="rounded border border-cad-border bg-cad-bg px-1.5 py-1 text-[11px] text-cad-text"
                  >
                    <option value="lighting">照明回路 (WL)</option>
                    <option value="socket">普通插座 (WX)</option>
                    <option value="dedicated_ac">专线空调/厨卫 (AC)</option>
                    <option value="weak_hub">弱电总供电</option>
                    <option value="other">其他回路</option>
                  </select>
                  <select
                    value={wireSpecInput}
                    onChange={(e) => setWireSpecInput(e.target.value)}
                    className="rounded border border-cad-border bg-cad-bg px-1.5 py-1 font-mono text-[11px] text-cad-text"
                  >
                    <option value="BV-3x1.5">BV-3x1.5 (10A)</option>
                    <option value="BV-3x2.5">BV-3x2.5 (16-20A)</option>
                    <option value="BV-3x4">BV-3x4 (25-32A)</option>
                    <option value="BV-3x6">BV-3x6 (32-40A)</option>
                    <option value="BV-5x6">BV-5x6 (三相专线)</option>
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <input
                    type="text"
                    value={circuitCode}
                    onChange={(e) => setCircuitCode(e.target.value)}
                    placeholder="WL-1"
                    className="rounded border border-cad-border bg-cad-bg px-1.5 py-1 font-mono text-[11px]"
                  />
                  <input
                    type="text"
                    value={circuitName}
                    onChange={(e) => setCircuitName(e.target.value)}
                    placeholder="回路名称"
                    className="rounded border border-cad-border bg-cad-bg px-1.5 py-1 text-[11px]"
                  />
                  <div className="flex gap-1">
                    <input
                      type="number"
                      min={6}
                      max={63}
                      value={breakerAmps}
                      onChange={(e) => setBreakerAmps(Number(e.target.value) || 16)}
                      title="空开安培数 (A)"
                      className="w-12 rounded border border-cad-border bg-cad-bg px-1 py-1 font-mono text-[11px]"
                    />
                    <button
                      type="submit"
                      disabled={!activeFloorId}
                      className="flex-1 rounded bg-cad-accent px-1.5 text-slate-950"
                      title="新建回路"
                    >
                      <Plus className="mx-auto h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </form>

              <div className="space-y-1.5">
                {circuits.map((c) => {
                  const load = calculateCircuitLoad(c, switchBindings, cableRuns, devices)
                  return (
                    <div
                      key={c.id}
                      className={`rounded border p-2 text-[11px] ${
                        load.isOverloaded
                          ? 'border-cad-danger bg-cad-danger/10'
                          : 'border-cad-border bg-cad-bg'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-cad-text">
                          {c.circuitCode} · {c.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => void deleteCircuit(c.id)}
                          className="text-cad-muted hover:text-cad-danger"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="mt-1 font-mono text-[10px] text-cad-muted">
                        {load.deviceCount} 台 · {load.totalWatts}W ({load.estimatedAmps}A / {c.breakerAmps}A)
                      </div>
                      {load.warningMessage && (
                        <div className="mt-1 text-[10px] text-cad-danger">
                          {load.warningMessage}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>

            {/* 模块 B：开关按键控制弧线绑定 (E-CTRL) */}
            <section className="space-y-2 rounded border border-cad-border bg-cad-panelAlt p-2.5">
              <div className="flex items-center gap-1.5 font-semibold text-cad-text">
                <Link2 className="h-3.5 w-3.5 text-purple-400" />
                <span>开关控制弧线 ({switchBindings.length})</span>
              </div>

              {switchDevices.length > 0 && lightDevices.length > 0 ? (
                <form onSubmit={handleCreateBinding} className="space-y-1.5">
                  <div className="grid grid-cols-3 gap-1">
                    <select
                      value={bindSwitchId}
                      onChange={(e) => setBindSwitchId(e.target.value)}
                      className="rounded border border-cad-border bg-cad-bg px-1 py-1 text-[11px]"
                    >
                      {switchDevices.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.deviceCode}
                        </option>
                      ))}
                    </select>
                    <select
                      value={bindGangIndex}
                      onChange={(e) => setBindGangIndex(Number(e.target.value))}
                      className="rounded border border-cad-border bg-cad-bg px-1 py-1 font-mono text-[11px]"
                    >
                      {[1, 2, 3, 4].map((k) => (
                        <option key={k} value={k}>
                          第{k}键
                        </option>
                      ))}
                    </select>
                    <select
                      value={bindTargetDeviceId}
                      onChange={(e) => setBindTargetDeviceId(e.target.value)}
                      className="rounded border border-cad-border bg-cad-bg px-1 py-1 text-[11px]"
                    >
                      {lightDevices.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.deviceCode}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {circuits.length > 0 && (
                      <select
                        value={bindCircuitId}
                        onChange={(e) => setBindCircuitId(e.target.value)}
                        className="w-full rounded border border-cad-border bg-cad-bg px-1.5 py-1 text-[11px]"
                      >
                        {circuits.map((c) => (
                          <option key={c.id} value={c.id}>
                            回路：{c.circuitCode}
                          </option>
                        ))}
                      </select>
                    )}
                    <select
                      value={bindControlMode}
                      onChange={(e) => setBindControlMode(e.target.value as SwitchControlMode)}
                      className="w-full rounded border border-cad-border bg-cad-bg px-1.5 py-1 text-[11px]"
                    >
                      <option value="single_way">单控模式</option>
                      <option value="two_way">双控/多控</option>
                      <option value="scene">无线/场景</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    className="w-full rounded bg-purple-500/20 py-1 text-[11px] font-medium text-purple-300 hover:bg-purple-500/30"
                  >
                    + 添加控制弧线 (E-CTRL 虚线)
                  </button>
                </form>
              ) : (
                <p className="text-[11px] text-cad-muted">
                  先在画布布置开关与灯具后，即可在此绑定按键控制弧线。
                </p>
              )}

              {switchBindings.map((b) => {
                const sw = devices.find((d) => d.id === b.switchDeviceId)
                const tgt = devices.find((d) => d.id === b.targetDeviceId)
                return (
                  <div
                    key={b.id}
                    className="flex items-center justify-between rounded border border-cad-border bg-cad-bg px-2 py-1 font-mono text-[10px]"
                  >
                    <span>
                      {sw?.deviceCode ?? '?'}[K{b.gangIndex}] ⇢ {tgt?.deviceCode ?? '回路'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void deleteSwitchBinding(b.id)}
                      className="text-cad-muted hover:text-cad-danger"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )
              })}
            </section>

            {/* 模块 C：强弱电四维线缆统计与实测录入 */}
            <section className="space-y-2 rounded border border-cad-border bg-cad-panelAlt p-2.5">
              <div className="font-semibold text-cad-text">
                四维线缆统计 ({cableRuns.length} 条)
              </div>
              {cableBomSummary.length > 0 && (
                <div className="space-y-1 rounded border border-cad-border bg-cad-bg p-2 font-mono text-[10px]">
                  {cableBomSummary.map((bom) => (
                    <div key={`${bom.cableKind}-${bom.cableSpec}`} className="flex justify-between">
                      <span>{bom.cableSpec}</span>
                      <span className="text-cad-accent">
                        采购 {(bom.totalPurchaseMm / 1000).toFixed(0)} m
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {cableRuns.map((run) => (
                <div
                  key={run.id}
                  className="space-y-1 rounded border border-cad-border bg-cad-bg p-2 text-[10px]"
                >
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-semibold text-cad-text">{run.cableSpec}</span>
                    <button
                      type="button"
                      onClick={() => void deleteCableRun(run.id)}
                      className="text-cad-muted hover:text-cad-danger"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1 font-mono text-cad-muted">
                    <span>估算: {(run.estimatedLengthMm / 1000).toFixed(1)}m</span>
                    <span>预留: {(run.reserveLengthMm / 1000).toFixed(1)}m</span>
                    <span>采购: {(run.purchaseLengthMm / 1000).toFixed(0)}m</span>
                    <input
                      type="number"
                      placeholder="实测mm"
                      defaultValue={run.measuredLengthMm ?? ''}
                      onBlur={(e) => {
                        const val = e.target.value.trim()
                        void updateCableMeasured(
                          run.id,
                          val ? Math.max(0, Number.parseInt(val, 10) || 0) : null
                        )
                      }}
                      className="rounded border border-cad-border bg-cad-panel px-1 text-cad-text"
                    />
                  </div>
                </div>
              ))}
            </section>

            {/* 模块 D：网络端口与 PoE 预算校核 */}
            <section className="space-y-2 rounded border border-cad-border bg-cad-panelAlt p-2.5">
              <div className="flex items-center gap-1.5 font-semibold text-cad-text">
                <Network className="h-3.5 w-3.5 text-emerald-400" />
                <span>网络端口与 PoE 校核</span>
              </div>

              {uplinkDevices.length > 0 && devices.length >= 2 ? (
                <form onSubmit={handleCreateNetworkLink} className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-1">
                    <select
                      value={uplinkId}
                      onChange={(e) => setUplinkId(e.target.value)}
                      className="rounded border border-cad-border bg-cad-bg px-1 py-1 text-[11px]"
                    >
                      {uplinkDevices.map((d) => (
                        <option key={d.id} value={d.id}>
                          上联:{d.deviceCode}
                        </option>
                      ))}
                    </select>
                    <select
                      value={downlinkId}
                      onChange={(e) => setDownlinkId(e.target.value)}
                      className="rounded border border-cad-border bg-cad-bg px-1 py-1 text-[11px]"
                    >
                      {devices
                        .filter((d) => d.id !== (uplinkId || uplinkDevices[0]?.id))
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            终端:{d.deviceCode}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <input
                      type="text"
                      value={portLabel}
                      onChange={(e) => setPortLabel(e.target.value)}
                      placeholder="Port-01"
                      className="rounded border border-cad-border bg-cad-bg px-1.5 py-1 font-mono text-[11px]"
                    />
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      value={poeWattsInput}
                      onChange={(e) => setPoeWattsInput(e.target.value)}
                      placeholder="PoE(W)"
                      className="rounded border border-cad-border bg-cad-bg px-1.5 py-1 font-mono text-[11px]"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full rounded bg-emerald-500/20 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/30"
                  >
                    + 连接网口并分配 PoE
                  </button>
                </form>
              ) : (
                <p className="text-[11px] text-cad-muted">
                  布置弱电箱/PoE 交换机与吸顶 AP 后，即可校核端口余量与 PoE 供电预算。
                </p>
              )}

              {uplinkDevices.map((sw) => {
                const poe = evaluateSwitchPoeBudget(sw, networkLinks)
                return (
                  <div
                    key={sw.id}
                    className={`rounded border p-2 text-[10px] ${
                      poe.isPoeOverloaded || poe.isPortExceeded
                        ? 'border-cad-danger bg-cad-danger/10'
                        : 'border-cad-border bg-cad-bg'
                    }`}
                  >
                    <div className="font-mono font-semibold text-cad-text">
                      {poe.uplinkDeviceCode}：端口 {poe.usedPorts}/{poe.totalPorts} · PoE{' '}
                      {poe.usedPoeW}/{poe.poeBudgetW}W
                    </div>
                    {poe.warnings.map((w, idx) => (
                      <div key={idx} className="mt-1 text-cad-danger">
                        ⚠ {w}
                      </div>
                    ))}
                  </div>
                )
              })}

              {networkLinks.map((link) => (
                <div
                  key={link.id}
                  className="flex items-center justify-between rounded border border-cad-border bg-cad-bg px-2 py-1 font-mono text-[10px]"
                >
                  <span>
                    {link.portLabel} · {link.poePowerW}W ({link.linkMedia})
                  </span>
                  <button
                    type="button"
                    onClick={() => void deleteNetworkLink(link.id)}
                    className="text-cad-muted hover:text-cad-danger"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </section>

            {/* 模块 E：智能家居自动化联动关联 */}
            <section className="space-y-2 rounded border border-cad-border bg-cad-panelAlt p-2.5">
              <div className="flex items-center gap-1.5 font-semibold text-cad-text">
                <Sparkles className="h-3.5 w-3.5 text-fuchsia-400" />
                <span>智能家居设备联动 ({smartLinkages.length})</span>
              </div>
              {devices.length >= 2 ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const srcId = smartSourceId || devices[0]?.id
                    const tgtId =
                      smartTargetId || devices.find((d) => d.id !== srcId)?.id || devices[0]?.id
                    if (!srcId || !tgtId || srcId === tgtId) return
                    void createSmartLinkage({
                      sourceDeviceId: srcId,
                      targetDeviceId: tgtId,
                      linkageType: 'automation',
                      triggerEvent: smartTrigger.trim() || '条件触发',
                      actionDesc: smartAction.trim() || '自动执行动作'
                    })
                  }}
                  className="space-y-1.5"
                >
                  <div className="grid grid-cols-2 gap-1">
                    <select
                      value={smartSourceId || devices[0]?.id || ''}
                      onChange={(e) => setSmartSourceId(e.target.value)}
                      className="rounded border border-cad-border bg-cad-bg px-1 py-1 text-[11px]"
                    >
                      {devices.map((d) => (
                        <option key={d.id} value={d.id}>
                          触发:{d.deviceCode} {d.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={smartTargetId || devices[1]?.id || ''}
                      onChange={(e) => setSmartTargetId(e.target.value)}
                      className="rounded border border-cad-border bg-cad-bg px-1 py-1 text-[11px]"
                    >
                      {devices.map((d) => (
                        <option key={d.id} value={d.id}>
                          执行:{d.deviceCode} {d.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="text"
                    value={smartTrigger}
                    onChange={(e) => setSmartTrigger(e.target.value)}
                    placeholder="触发条件（如：有人进入 / 开门回家）"
                    className="w-full rounded border border-cad-border bg-cad-bg px-2 py-1 text-[11px]"
                  />
                  <input
                    type="text"
                    value={smartAction}
                    onChange={(e) => setSmartAction(e.target.value)}
                    placeholder="执行动作（如：打开客厅主灯/拉开窗帘）"
                    className="w-full rounded border border-cad-border bg-cad-bg px-2 py-1 text-[11px]"
                  />
                  <button
                    type="submit"
                    className="w-full rounded bg-fuchsia-500/20 py-1 text-[11px] font-medium text-fuchsia-300 hover:bg-fuchsia-500/30"
                  >
                    + 新增智能联动规则
                  </button>
                </form>
              ) : (
                <p className="text-[11px] text-cad-muted">
                  放置至少 2 台设备（如传感器/门锁 + 灯具/窗帘）即可建立智能关联。
                </p>
              )}
              {smartLinkages.map((l) => {
                const src = devices.find((d) => d.id === l.sourceDeviceId)
                const tgt = devices.find((d) => d.id === l.targetDeviceId)
                return (
                  <div
                    key={l.id}
                    className="flex items-start justify-between gap-2 rounded border border-cad-border bg-cad-bg p-1.5 text-[10px]"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-cad-text">
                        {src?.deviceCode ?? '?'} → {tgt?.deviceCode ?? '?'}
                      </div>
                      <div className="text-cad-muted">{l.triggerEvent}</div>
                      <div className="text-fuchsia-300">{l.actionDesc}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteSmartLinkage(l.id)}
                      className="text-cad-muted hover:text-cad-danger"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )
              })}
            </section>

            {/* 规则 06 强电安全免责声明 */}
            <p className="rounded border border-cad-warning/40 bg-cad-warning/10 p-2 text-[10px] leading-relaxed text-cad-warning">
              {STRONG_CURRENT_DISCLAIMER}
            </p>
          </div>
        )}
      </div>
    </aside>
  )
}

const FieldBox: React.FC<{ label: string; value: string; unit?: string }> = ({
  label,
  value,
  unit
}) => (
  <div className="rounded border border-cad-border bg-cad-bg px-2 py-1.5">
    <div className="mb-0.5 text-[10px] text-cad-muted">{label}</div>
    <div className="flex items-baseline justify-between gap-1 font-mono text-[11px] text-cad-text">
      <span className="truncate">{value}</span>
      {unit && <span className="shrink-0 text-[10px] text-cad-muted">{unit}</span>}
    </div>
  </div>
)
