import React, { useEffect, useState } from 'react'
import {
  Archive,
  CheckCircle2,
  ClipboardCheck,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Layers,
  RefreshCw,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import { HANDOVER_ROLES } from '@shared/engineering/handover'
import type { HandoverRole } from '@shared/types/domain'
import { useModalEscape } from '@renderer/components/ui/UiPrimitives'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/**
 * 施工交付导出、6 角色水电交底中心与 .shds 归档恢复弹窗
 */
export const ExportHandoverModal: React.FC<{
  onExportPngFromCanvas: () => void
}> = ({ onExportPngFromCanvas }) => {
  const {
    exportModalOpen,
    setExportModalOpen,
    activeProject,
    handoverTasks,
    odaConverterPath,
    errorMessage,
    loadHandoverTasks,
    autoGenerateHandover,
    updateHandoverStatus,
    deleteHandoverTask,
    setOdaConverterPath,
    exportDelivery,
    importShdsArchive
  } = useWorkbenchStore()

  useModalEscape(exportModalOpen, () => setExportModalOpen(false))

  const [tab, setTab] = useState<'export' | 'handover' | 'archive'>('export')
  const [roleFilter, setRoleFilter] = useState<'all' | HandoverRole>('all')
  const [odaInput, setOdaInput] = useState(odaConverterPath ?? '')

  useEffect(() => {
    setOdaInput(odaConverterPath ?? '')
  }, [odaConverterPath])

  useEffect(() => {
    if (exportModalOpen && tab === 'handover' && activeProject) {
      void loadHandoverTasks()
    }
  }, [exportModalOpen, tab, activeProject, loadHandoverTasks])

  if (!exportModalOpen || !activeProject) return null

  const filteredTasks =
    roleFilter === 'all'
      ? handoverTasks
      : handoverTasks.filter((t) => t.targetRole === roleFilter)

  const roleLabelMap = new Map(HANDOVER_ROLES.map((r) => [r.role, r.label]))

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) setExportModalOpen(false)
      }}
    >
      <div className="glass-modal animate-modal-in flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-cad-border/80 shadow-2xl">
        {/* 弹窗页签头部 */}
        <div className="flex items-center justify-between border-b border-cad-border/70 bg-cad-panelAlt/40 px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('export')}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium ${
                tab === 'export'
                  ? 'bg-cad-accent text-slate-950'
                  : 'text-cad-muted hover:text-cad-text'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>一键转 CAD 与图纸导出</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('handover')}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium ${
                tab === 'handover'
                  ? 'bg-cad-accent text-slate-950'
                  : 'text-cad-muted hover:text-cad-text'
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              <span>6 角色施工交底中心 ({handoverTasks.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('archive')}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium ${
                tab === 'archive'
                  ? 'bg-cad-accent text-slate-950'
                  : 'text-cad-muted hover:text-cad-text'
              }`}
            >
              <Archive className="h-3.5 w-3.5" />
              <span>.shds 归档与恢复</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => setExportModalOpen(false)}
            className="rounded p-1 text-cad-muted hover:text-cad-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {errorMessage && (
          <div className="mx-4 mt-3 rounded border border-cad-danger/50 bg-cad-danger/10 px-3 py-2 text-xs text-cad-danger">
            {errorMessage}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 text-xs">
          {/* Tab 1：一键转 CAD 与图纸导出 */}
          {tab === 'export' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <ExportCard
                  icon={<FileCode2 className="h-4 w-4 text-cad-accent" />}
                  title="模型一键转标准 CAD (.dxf)"
                  desc="按 $INSUNITS=4 毫米、14 个国标标准图层（含给排水/暖通/智能图层）与 BLOCK/INSERT 块参照输出，AutoCAD / 浩辰 / 天正直接可编辑。"
                  btnLabel="导出标准 .dxf"
                  onClick={() => void exportDelivery('dxf')}
                />
                <ExportCard
                  icon={<FileText className="h-4 w-4 text-red-400" />}
                  title="离线中文施工平面图 (.pdf)"
                  desc="横向 A3 工程图框：含矢量平面、本图图例数量表、回路统计与强电规范审核签字栏。"
                  btnLabel="导出中文 .pdf"
                  onClick={() => void exportDelivery('pdf')}
                />
                <ExportCard
                  icon={<FileSpreadsheet className="h-4 w-4 text-emerald-400" />}
                  title="全套交付清单 (.xlsx)"
                  desc="一次性导出 8 张表：水电设计总说明、材料开槽与一管几线、按房间分组汇总、控灯与智能联动、产品快照与造价预算、预留三值、四维线缆采购、回路 PoE 与交底。"
                  btnLabel="导出全套 .xlsx"
                  onClick={() => void exportDelivery('excel')}
                />
                <div className="flex flex-col justify-between rounded border border-cad-border bg-cad-bg p-3">
                  <div>
                    <div className="mb-1 flex items-center gap-2 font-semibold text-cad-text">
                      <ImageIcon className="h-4 w-4 text-amber-400" />
                      <span>矢量图与高清截图 (.svg / .png)</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-cad-muted">
                      适合直接发微信群沟通方案或插入汇报 PPT。
                    </p>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => void exportDelivery('svg')}
                      className="flex-1 rounded border border-cad-border bg-cad-panelAlt py-1.5 text-cad-text hover:border-cad-accent"
                    >
                      导出 .svg
                    </button>
                    <button
                      type="button"
                      onClick={onExportPngFromCanvas}
                      className="flex-1 rounded border border-cad-border bg-cad-panelAlt py-1.5 text-cad-text hover:border-cad-accent"
                    >
                      导出 .png
                    </button>
                  </div>
                </div>
              </div>

              {/* 可选外置 ODA File Converter DWG 适配器 */}
              <div className="rounded border border-cad-border bg-cad-panelAlt p-3">
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-semibold text-cad-text">
                    可选扩展：外置 ODA File Converter 一键转 .dwg
                  </span>
                  <button
                    type="button"
                    onClick={() => void exportDelivery('dwg')}
                    className="rounded bg-cad-accent/20 px-2.5 py-1 font-medium text-cad-accent hover:bg-cad-accent/30"
                  >
                    通过 ODA 导出 .dwg
                  </button>
                </div>
                <p className="mb-2 text-[11px] text-cad-muted">
                  为规避 GPL 许可风险，若您本机已安装官方免费的 ODA File Converter，可填写其可执行文件路径直接输出 `.dwg`。
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={odaInput}
                    onChange={(e) => setOdaInput(e.target.value)}
                    placeholder="例如：C:\Program Files\ODA\ODAFileConverter\ODAFileConverter.exe"
                    className="flex-1 rounded border border-cad-border bg-cad-bg px-2.5 py-1.5 font-mono text-[11px] text-cad-text focus:border-cad-accent focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void setOdaConverterPath(odaInput || null)}
                    className="rounded border border-cad-border px-3 py-1.5 text-cad-text hover:border-cad-accent"
                  >
                    保存路径
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Tab 2：6 角色施工交底中心 */}
          {tab === 'handover' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setRoleFilter('all')}
                    className={`rounded px-2 py-1 text-[11px] ${
                      roleFilter === 'all'
                        ? 'bg-cad-accent font-semibold text-slate-950'
                        : 'bg-cad-panelAlt text-cad-muted'
                    }`}
                  >
                    全部角色
                  </button>
                  {HANDOVER_ROLES.map((r) => (
                    <button
                      key={r.role}
                      type="button"
                      onClick={() => setRoleFilter(r.role)}
                      className={`rounded px-2 py-1 text-[11px] ${
                        roleFilter === r.role
                          ? 'bg-cad-accent font-semibold text-slate-950'
                          : 'bg-cad-panelAlt text-cad-muted'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => void autoGenerateHandover()}
                  className="flex items-center gap-1 rounded bg-cad-accent px-3 py-1 font-semibold text-slate-950 hover:brightness-110"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>一键按工程数据生成交底单</span>
                </button>
              </div>

              {filteredTasks.length === 0 ? (
                <div className="rounded border border-dashed border-cad-border py-8 text-center text-cad-muted">
                  暂无交底任务单，点击右上角“一键按工程数据生成交底单”即可自动扫描全楼层设备、回路与预留生成。
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredTasks.map((task) => (
                    <div
                      key={task.id}
                      className="rounded border border-cad-border bg-cad-bg p-3"
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-cad-accent/15 px-1.5 py-0.5 text-[10px] font-medium text-cad-accent">
                            {roleLabelMap.get(task.targetRole) ?? task.targetRole}
                          </span>
                          <span className="font-semibold text-cad-text">{task.title}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <select
                            value={task.status}
                            onChange={(e) =>
                              void updateHandoverStatus(
                                task.id,
                                e.target.value as 'pending' | 'confirmed' | 'done'
                              )
                            }
                            className="rounded border border-cad-border bg-cad-panel px-1.5 py-0.5 text-[11px]"
                          >
                            <option value="pending">待交底</option>
                            <option value="confirmed">已交底</option>
                            <option value="done">已验收</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => void deleteHandoverTask(task.id)}
                            className="rounded p-1 text-cad-muted hover:text-cad-danger"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-[11px] leading-relaxed text-cad-muted">
                        {task.content}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tab 3：.shds 完整项目归档与恢复 */}
          {tab === 'archive' && (
            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col justify-between rounded border border-cad-border bg-cad-bg p-4">
                <div>
                  <div className="mb-1 flex items-center gap-2 font-semibold text-cad-text">
                    <Archive className="h-4 w-4 text-cad-accent" />
                    <span>导出完整项目归档 (.shds)</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-cad-muted">
                    将整个项目的多楼层图纸、底图文件、国标点位快照、强弱电走线、PoE 链路与交底记录打包为单一 `.shds` 文件（内置 SHA-256 校验，严格剥离任何密钥）。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void exportDelivery('shds')}
                  className="mt-4 flex items-center justify-center gap-1.5 rounded bg-cad-accent py-2 font-semibold text-slate-950 hover:brightness-110"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>导出 .shds 归档包</span>
                </button>
              </div>

              <div className="flex flex-col justify-between rounded border border-cad-border bg-cad-bg p-4">
                <div>
                  <div className="mb-1 flex items-center gap-2 font-semibold text-cad-text">
                    <Upload className="h-4 w-4 text-emerald-400" />
                    <span>从 .shds 归档恢复项目</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-cad-muted">
                    选择他人分享或历史备份的 `.shds` 文件，自动校验文件完整性后无损还原为新项目，不会覆盖您现有的其他工程。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void importShdsArchive()}
                  className="mt-4 flex items-center justify-center gap-1.5 rounded border border-cad-border bg-cad-panelAlt py-2 font-semibold text-cad-text hover:border-cad-accent"
                >
                  <Upload className="h-4 w-4" />
                  <span>选择 .shds 文件并恢复</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

const ExportCard: React.FC<{
  icon: React.ReactNode
  title: string
  desc: string
  btnLabel: string
  onClick: () => void
}> = ({ icon, title, desc, btnLabel, onClick }) => (
  <div className="flex flex-col justify-between rounded border border-cad-border bg-cad-bg p-3">
    <div>
      <div className="mb-1 flex items-center gap-2 font-semibold text-cad-text">
        {icon}
        <span>{title}</span>
      </div>
      <p className="text-[11px] leading-relaxed text-cad-muted">{desc}</p>
    </div>
    <button
      type="button"
      onClick={onClick}
      className="mt-3 rounded bg-cad-accent py-1.5 font-semibold text-slate-950 hover:brightness-110"
    >
      {btnLabel}
    </button>
  </div>
)
