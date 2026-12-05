import React, { useMemo, useState } from 'react'
import { Cable, Calculator, ClipboardList, Download, Hammer, Home, Sparkles, X } from 'lucide-react'
import {
  DEFAULT_BUDGET_UNIT_PRICES,
  calculateHydropowerBom,
  calculateProjectBudgetEstimate,
  type ProjectBudgetUnitPrices
} from '@shared/engineering/hydropowerBom'
import { groupWorkspaceByRoom } from '@shared/engineering/roomGrouping'
import { useModalEscape } from '@renderer/components/ui/UiPrimitives'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/**
 * 水电材料、开槽工程量与“一管几线”施工清单弹窗
 * 无需打开 Excel 即可直接在软件里核对墙面/地面开槽米数、86底盒数、PVC 穿管与电线卷数、设备与联动对照及造价预算估算
 */
export const HydropowerBomModal: React.FC = () => {
  const {
    bomModalOpen,
    setBomModalOpen,
    activeProject,
    activeFloorId,
    devices,
    cableRuns,
    switchBindings,
    smartLinkages,
    rooms,
    drawings,
    cadEntities,
    circuits,
    networkLinks,
    lightingScenes,
    exportDelivery
  } = useWorkbenchStore()

  useModalEscape(bomModalOpen, () => setBomModalOpen(false))

  const [tab, setTab] = useState<'wire' | 'devices' | 'rooms' | 'relations' | 'budget'>('wire')
  const [unitPrices, setUnitPrices] = useState<ProjectBudgetUnitPrices>(
    () => ({ ...DEFAULT_BUDGET_UNIT_PRICES })
  )

  const activeFloor = activeProject?.floors.find((f) => f.id === activeFloorId)

  const roomGroups = useMemo(
    () => groupWorkspaceByRoom({ rooms, devices }),
    [rooms, devices]
  )

  const report = useMemo(() => {
    if (!activeFloor) return null
    return calculateHydropowerBom([
      {
        floor: activeFloor,
        layers: activeProject?.layers ?? [],
        rooms,
        drawings,
        cadEntities,
        devices,
        circuits,
        switchBindings,
        cableRuns,
        networkLinks,
        smartLinkages,
        lightingScenes
      }
    ])
  }, [
    activeFloor,
    activeProject?.layers,
    rooms,
    drawings,
    cadEntities,
    devices,
    circuits,
    switchBindings,
    cableRuns,
    networkLinks,
    smartLinkages,
    lightingScenes
  ])

  const budget = useMemo(
    () => (report ? calculateProjectBudgetEstimate(report, unitPrices) : null),
    [report, unitPrices]
  )

  if (!bomModalOpen || !report || !activeFloor || !budget) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) setBomModalOpen(false)
      }}
    >
      <div className="glass-modal animate-modal-in flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-cad-border/80 shadow-2xl">
        <div className="flex items-center justify-between border-b border-cad-border/70 bg-cad-panelAlt/40 px-4 py-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-cad-text">
            <ClipboardList className="h-4 w-4 text-emerald-400" />
            <span>
              {activeProject?.project.name} ({activeFloor.name}) — 水电材料、开槽与一管几线施工清单
            </span>
          </div>
          <button
            type="button"
            onClick={() => setBomModalOpen(false)}
            className="btn-ghost rounded-lg p-1.5 text-cad-muted hover:text-cad-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 顶部开槽与配件核心数字看板 */}
        <div className="grid grid-cols-5 gap-2 border-b border-cad-border bg-cad-bg/60 p-3 text-xs">
          <StatCard label="墙面立管开槽(合计)" value={`${report.slotSummary.totalChaseMeters} m`} accent="text-amber-300" sub={`强电 ${report.slotSummary.powerWallChaseMeters}m · 弱电 ${report.slotSummary.weakWallChaseMeters}m`} />
          <StatCard label="线缆与水管总长" value={`${Number((report.slotSummary.powerFloorMeters + report.slotSummary.weakFloorMeters + report.slotSummary.waterPipeMeters).toFixed(1))} m`} accent="text-sky-300" sub={`强 ${report.slotSummary.powerFloorMeters}m · 弱 ${report.slotSummary.weakFloorMeters}m · 水 ${report.slotSummary.waterPipeMeters}m`} />
          <StatCard label="86型底盒数量" value={`${report.slotSummary.box86Count} 个`} accent="text-emerald-300" sub={`强弱电暗装箱 ${report.slotSummary.distributionBoxCount} 个`} />
          <StatCard label="水路上下水点位" value={`${report.slotSummary.waterSupplyPointCount + report.slotSummary.waterDrainPointCount} 处`} accent="text-cyan-300" sub={`给水 ${report.slotSummary.waterSupplyPointCount} · 排水 ${report.slotSummary.waterDrainPointCount}`} />
          <StatCard label="本层设备与房间" value={`${report.totalDeviceCount} 台 / ${roomGroups.length} 组`} accent="text-fuchsia-300" sub={`可控联动 ${report.relations.length} 条`} />
        </div>

        {/* 页签切换 */}
        <div className="flex items-center justify-between border-b border-cad-border px-4 py-2 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('wire')}
              className={`flex items-center gap-1 rounded px-3 py-1 font-medium ${
                tab === 'wire' ? 'bg-cad-accent text-slate-950' : 'bg-cad-panelAlt text-cad-muted'
              }`}
            >
              <Cable className="h-3.5 w-3.5" />
              <span>一管几线与电线PVC管算量 ({report.wireRows.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('devices')}
              className={`flex items-center gap-1 rounded px-3 py-1 font-medium ${
                tab === 'devices' ? 'bg-cad-accent text-slate-950' : 'bg-cad-panelAlt text-cad-muted'
              }`}
            >
              <Hammer className="h-3.5 w-3.5" />
              <span>设备点位与底盒明细 ({report.deviceRows.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('rooms')}
              className={`flex items-center gap-1 rounded px-3 py-1 font-medium ${
                tab === 'rooms' ? 'bg-cad-accent text-slate-950' : 'bg-cad-panelAlt text-cad-muted'
              }`}
            >
              <Home className="h-3.5 w-3.5" />
              <span>按房间功能分组 ({roomGroups.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('relations')}
              className={`flex items-center gap-1 rounded px-3 py-1 font-medium ${
                tab === 'relations' ? 'bg-cad-accent text-slate-950' : 'bg-cad-panelAlt text-cad-muted'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>控灯与联动 ({report.relations.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('budget')}
              className={`flex items-center gap-1 rounded px-3 py-1 font-medium ${
                tab === 'budget' ? 'bg-cad-accent text-slate-950' : 'bg-cad-panelAlt text-cad-muted'
              }`}
            >
              <Calculator className="h-3.5 w-3.5" />
              <span>造价预算 (¥{budget.grandTotalCny.toLocaleString()})</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => void exportDelivery('excel')}
            className="flex items-center gap-1 rounded border border-emerald-500/50 bg-emerald-500/15 px-3 py-1 font-medium text-emerald-300 hover:bg-emerald-500/25"
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出完整 8 表 Excel（含总说明/房间分组）</span>
          </button>
        </div>

        {/* 主表格区域 */}
        <div className="flex-1 overflow-y-auto p-4 text-xs">
          {tab === 'wire' && (
            <div className="space-y-3">
              {report.wireRows.length === 0 ? (
                <div className="rounded border border-dashed border-cad-border py-10 text-center text-cad-muted">
                  当前楼层还没有绘制穿管走线，可先点顶部「全屋配线」或左侧强弱电/水管工具生成！
                </div>
              ) : (
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-cad-border bg-cad-panelAlt text-[11px] text-cad-muted">
                      <th className="p-2">线缆规格</th>
                      <th className="p-2">类型</th>
                      <th className="p-2">国标一管几线规范</th>
                      <th className="p-2">段数</th>
                      <th className="p-2">穿管长度(含预留)</th>
                      <th className="p-2">PVC管(4m/根)</th>
                      <th className="p-2">电线总长(线×根数)</th>
                      <th className="p-2">电线采购(100m/卷)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.wireRows.map((w) => (
                      <tr key={`${w.cableKind}-${w.cableSpec}`} className="border-b border-cad-border/60 font-mono text-[11px]">
                        <td className="p-2 font-semibold text-cad-text">{w.cableSpec}</td>
                        <td
                          className={`p-2 ${
                            w.cableKind === 'weak'
                              ? 'text-emerald-300'
                              : w.cableKind === 'water_cold'
                                ? 'text-sky-300'
                                : w.cableKind === 'water_hot'
                                  ? 'text-orange-300'
                                  : w.cableKind === 'water_drain'
                                    ? 'text-lime-300'
                                    : 'text-red-300'
                          }`}
                        >
                          {w.cableKind === 'weak'
                            ? '弱电'
                            : w.cableKind === 'water_cold'
                              ? '冷水'
                              : w.cableKind === 'water_hot'
                                ? '热水'
                                : w.cableKind === 'water_drain'
                                  ? '排水'
                                  : '强电'}
                        </td>
                        <td className="p-2 font-sans text-amber-200">{w.conduitRuleLabel}</td>
                        <td className="p-2">{w.runCount}</td>
                        <td className="p-2">{w.purchaseConduitMeters} m</td>
                        <td className="p-2 font-semibold text-sky-300">{w.conduitSticks4m} 根</td>
                        <td className="p-2">{w.totalWireMeters} m</td>
                        <td className="p-2 font-semibold text-emerald-300">
                          <div>{w.wireRolls100m} 卷</div>
                          {w.colorRollDetail && (
                            <div className="font-sans text-[10px] font-normal text-cad-muted">
                              {w.colorRollDetail}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="rounded border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                💡 施工提示：按国标 GB 50303，穿线管内电线总截面积不得超过管截面积 40%；弱电网线严禁与强电共管，平行间距保持 ≥ 300mm。
              </p>
            </div>
          )}

          {tab === 'devices' && (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-cad-border bg-cad-panelAlt text-[11px] text-cad-muted">
                  <th className="p-2">点位名称</th>
                  <th className="p-2">规格/品牌(支持免型号)</th>
                  <th className="p-2">安装高度</th>
                  <th className="p-2">数量</th>
                  <th className="p-2">配86底盒</th>
                  <th className="p-2">对应图纸编号</th>
                </tr>
              </thead>
              <tbody>
                {report.deviceRows.map((d, idx) => (
                  <tr key={idx} className="border-b border-cad-border/60 text-[11px]">
                    <td className="p-2 font-semibold text-cad-text">{d.symbolName}</td>
                    <td className="p-2 text-cad-muted">
                      {d.brandName} · {d.modelName}
                    </td>
                    <td className="p-2 font-mono text-amber-300">H={d.installHeightMm} mm</td>
                    <td className="p-2 font-mono font-semibold text-cad-accent">x {d.quantity}</td>
                    <td className="p-2">{d.needsBackBox ? '需要' : '—'}</td>
                    <td className="p-2 font-mono text-[10px] text-cad-muted">
                      {d.deviceCodes.join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'rooms' && (
            <div className="space-y-3">
              {roomGroups.map((grp) => (
                <div
                  key={grp.roomKey}
                  className="rounded border border-cad-border bg-cad-bg/60 p-3"
                >
                  <div className="mb-1.5 flex items-center justify-between">
                    <div className="font-semibold text-cad-text">
                      {grp.roomName}{' '}
                      <span className="ml-1 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-300">
                        {grp.roomTypeLabel}
                      </span>
                      {grp.areaSqm > 0 && (
                        <span className="ml-2 font-mono text-[10px] text-cad-muted">
                          {grp.areaSqm} m²
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-amber-300">
                      共 {grp.deviceCount} 台 · {Math.round(grp.totalPowerW)} W
                    </div>
                  </div>
                  <div className="mb-2 text-[10px] text-cad-muted">
                    分类汇总：灯具 {grp.lightCount} · 开关 {grp.switchCount} · 插座 {grp.socketCount} · 水暖 {grp.waterPointCount} · 智能弱电 {grp.smartCount}
                  </div>
                  <div className="text-[11px] leading-relaxed text-cad-text">
                    {grp.deviceCodesSummary || '当前房间内暂无设备'}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'relations' && (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-cad-border bg-cad-panelAlt text-[11px] text-cad-muted">
                  <th className="p-2">类型</th>
                  <th className="p-2">控制 / 触发设备</th>
                  <th className="p-2">目标执行设备</th>
                  <th className="p-2">规则详情（同步显示在图纸上）</th>
                </tr>
              </thead>
              <tbody>
                {report.relations.map((rel, idx) => (
                  <tr key={idx} className="border-b border-cad-border/60 text-[11px]">
                    <td className={`p-2 font-semibold ${rel.kind === '智能联动' ? 'text-fuchsia-300' : 'text-sky-300'}`}>
                      {rel.kind}
                    </td>
                    <td className="p-2 font-mono">
                      {rel.sourceCode} ({rel.sourceName})
                    </td>
                    <td className="p-2 font-mono">
                      {rel.targetCode} ({rel.targetName})
                    </td>
                    <td className="p-2 text-cad-text">{rel.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'budget' && (
            <div className="space-y-4">
              <div className="grid grid-cols-4 gap-2">
                <StatCard label="水电主材与开槽人工" value={`¥${budget.hydropowerMaterialLaborCny.toLocaleString()}`} accent="text-emerald-300" sub="开槽人工 + 强弱电穿管 + 水管 + 底盒" />
                <StatCard label="智能入网调试费" value={`¥${budget.smartCommissioningCny.toLocaleString()}`} accent="text-sky-300" sub="含灯具/开关/网关/传感调试" />
                <StatCard label="智能设备采购小计" value={`¥${budget.deviceTotalCny.toLocaleString()}`} accent="text-amber-300" sub="按设备下单快照单价汇总" />
                <StatCard label="工程估算总造价" value={`¥${budget.grandTotalCny.toLocaleString()}`} accent="text-fuchsia-300" sub="仅供参考，可微调下方参考单价" />
              </div>

              <div className="rounded border border-cad-border bg-cad-panelAlt p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-cad-text">本地参考单价配置（元，实时重算造价）</span>
                  <button
                    type="button"
                    onClick={() => setUnitPrices({ ...DEFAULT_BUDGET_UNIT_PRICES })}
                    className="rounded border border-cad-border px-2 py-0.5 text-[10px] text-cad-muted hover:text-cad-text"
                  >
                    恢复默认基准价
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2 text-[11px]">
                  {(
                    [
                      ['wallChasePerM', '开槽人工(元/m)'],
                      ['powerCablePerM', '强电穿管(元/m)'],
                      ['weakCablePerM', '弱电穿管(元/m)'],
                      ['waterSupplyPerM', '给水管(元/m)'],
                      ['waterDrainPerM', '排水管(元/m)'],
                      ['box86Each', '86底盒(元/个)'],
                      ['distBoxEach', '暗装箱(元/台)'],
                      ['commissioningFeePerDevice', '智能调试(元/台)']
                    ] as Array<[keyof ProjectBudgetUnitPrices, string]>
                  ).map(([key, label]) => (
                    <label key={key} className="block">
                      <span className="text-[10px] text-cad-muted">{label}</span>
                      <input
                        type="number"
                        min={0}
                        value={unitPrices[key]}
                        onChange={(e) =>
                          setUnitPrices((prev) => ({
                            ...prev,
                            [key]: Math.max(0, Number(e.target.value) || 0)
                          }))
                        }
                        className="mt-0.5 w-full rounded border border-cad-border bg-cad-bg px-2 py-1 font-mono text-cad-text"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-cad-border bg-cad-panelAlt text-[11px] text-cad-muted">
                    <th className="p-2">造价明细项目</th>
                    <th className="p-2">工程量 / 规格</th>
                    <th className="p-2">参考单价</th>
                    <th className="p-2 text-right">小计 (元)</th>
                  </tr>
                </thead>
                <tbody>
                  {budget.lines.map((line, idx) => (
                    <tr key={idx} className="border-b border-cad-border/60 text-[11px]">
                      <td className="p-2 font-medium text-cad-text">{line.itemName}</td>
                      <td className="p-2 font-mono text-cad-muted">{line.specAndQty}</td>
                      <td className="p-2 font-mono text-cad-muted">
                        {line.unitPriceCny > 0 ? `¥${line.unitPriceCny}` : '按快照单价'}
                      </td>
                      <td className="p-2 text-right font-mono font-semibold text-amber-300">
                        ¥{line.subtotalCny.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

const StatCard: React.FC<{ label: string; value: string; accent: string; sub: string }> = ({
  label,
  value,
  accent,
  sub
}) => (
  <div className="rounded border border-cad-border bg-cad-panel px-2.5 py-2">
    <div className="text-[10px] text-cad-muted">{label}</div>
    <div className={`mt-0.5 font-mono text-sm font-bold ${accent}`}>{value}</div>
    <div className="mt-0.5 truncate text-[10px] text-cad-muted">{sub}</div>
  </div>
)
