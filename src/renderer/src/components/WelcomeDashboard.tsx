import React, { useState } from 'react'
import {
  ArchiveRestore,
  Box,
  Compass,
  FolderOpen,
  Layers,
  Plus,
  Sparkles,
  Trash2,
  Wand2
} from 'lucide-react'
import { KbdHint, StatusBadge } from '@renderer/components/ui/UiPrimitives'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/**
 * 现代工作室首页 Dashboard（未打开项目时渲染于中央工作区）
 * 参考 Figma / Linear 项目启动页设计，提供一键新建、样板房生成、.shds 恢复与本地工程网格
 */
export const WelcomeDashboard: React.FC = () => {
  const {
    projects,
    openProject,
    deleteProject,
    openProjectModal,
    createSampleProject,
    importShdsArchive,
    setCommandPaletteOpen
  } = useWorkbenchStore()

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  return (
    <div className="relative z-10 flex h-full w-full items-center justify-center overflow-y-auto p-6">
      <div className="animate-modal-in w-full max-w-4xl space-y-6">
        {/* Hero 顶部主卡 */}
        <div className="glass-modal relative overflow-hidden rounded-2xl p-6">
          <div className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full bg-sky-500/10 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-16 left-1/3 h-44 w-44 rounded-full bg-emerald-500/10 blur-3xl" />

          <div className="relative flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-xl space-y-2">
              <div className="flex items-center gap-2">
                <StatusBadge tone="cyan">SmartHome Studio V3.1 · CAD & 3D 双模引擎</StatusBadge>
                <StatusBadge tone="emerald">离线本地优先</StatusBadge>
              </div>
              <h1 className="text-xl font-bold tracking-tight text-cad-text">
                智能家居与家装水电施工图一体化工作台
              </h1>
              <p className="text-xs leading-relaxed text-cad-muted">
                从导入 CAD/PDF 户型底图开始，完成国标水电点位布置、开关控灯与传感器联动、横平竖直一键布管（含冷热水/排水管），并一键生成 3D 白模漫游及全套 8 表清单、PDF 施工说明与标准 DXF 图纸。
              </p>
            </div>

            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="glass-hud flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs text-cad-muted transition hover:border-cad-accent hover:text-cad-text"
            >
              <span>全局快捷搜索</span>
              <KbdHint>⌘K</KbdHint>
            </button>
          </div>

          {/* 三大快捷入口卡片 */}
          <div className="relative mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => openProjectModal('create')}
              className="group flex flex-col justify-between rounded-xl border border-cad-accent/45 bg-gradient-to-br from-sky-500/15 via-sky-500/5 to-transparent p-4 text-left transition hover:border-cad-accent hover:shadow-lg"
            >
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-cad-accent text-slate-950 shadow">
                <Plus className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-cad-text group-hover:text-cad-accent">
                  新建工程项目
                </div>
                <div className="mt-0.5 text-[11px] text-cad-muted">
                  创建空白工程并导入您自己的 CAD / PDF / 户型图片底图
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => void createSampleProject()}
              className="group flex flex-col justify-between rounded-xl border border-emerald-500/40 bg-gradient-to-br from-emerald-500/12 via-emerald-500/5 to-transparent p-4 text-left transition hover:border-emerald-400 hover:shadow-lg"
            >
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-cad-text group-hover:text-emerald-300">
                  生成四层住宅样板工程
                </div>
                <div className="mt-0.5 text-[11px] text-cad-muted">
                  一键体验全屋无主灯、智能联动、走线、3D 光照与施工导出
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => void importShdsArchive()}
              className="group flex flex-col justify-between rounded-xl border border-cad-border bg-cad-panelAlt/60 p-4 text-left transition hover:border-cad-accent/70 hover:bg-cad-panelAlt"
            >
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-cad-panel text-cad-accent">
                <ArchiveRestore className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-cad-text">
                  恢复 .shds 归档项目
                </div>
                <div className="mt-0.5 text-[11px] text-cad-muted">
                  无损导入此前保存的完整工程数据包（含底图与设备快照）
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* 最近本地项目列表 */}
        <div className="glass-modal rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-cad-text">
              <FolderOpen className="h-4 w-4 text-cad-accent" />
              <span>最近本地工程项目 ({projects.length})</span>
            </div>
            {projects.length > 0 && (
              <button
                type="button"
                onClick={() => openProjectModal('open')}
                className="text-[11px] text-cad-accent hover:underline"
              >
                管理全部项目 →
              </button>
            )}
          </div>

          {projects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-cad-border py-8 text-center text-xs text-cad-muted">
              当前暂无本地工程，您可以点击上方「新建工程项目」或「生成四层住宅样板工程」立即开始。
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {projects.slice(0, 6).map((p) => {
                const isConfirm = confirmDeleteId === p.id
                return (
                  <div
                    key={p.id}
                    className="group flex flex-col justify-between rounded-xl border border-cad-border bg-cad-panelAlt/65 p-3 transition hover:border-cad-accent/60 hover:bg-cad-panelAlt"
                  >
                    <button
                      type="button"
                      onClick={() => void openProject(p.id)}
                      className="text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-cad-text group-hover:text-cad-accent">
                          {p.name}
                        </span>
                        <StatusBadge tone="slate">{p.floorCount} 层</StatusBadge>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-cad-muted">
                        <span>1:{p.defaultScaleDenominator}</span>
                        <span>{p.updatedAt.slice(0, 10)}</span>
                      </div>
                    </button>

                    <div className="mt-2.5 flex items-center justify-between border-t border-cad-border/60 pt-2">
                      <button
                        type="button"
                        onClick={() => void openProject(p.id)}
                        className="text-[11px] font-medium text-cad-accent hover:underline"
                      >
                        打开继续编辑
                      </button>
                      {isConfirm ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              void deleteProject(p.id)
                              setConfirmDeleteId(null)
                            }}
                            className="rounded bg-cad-danger px-2 py-0.5 text-[10px] font-semibold text-white"
                          >
                            确认删除
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-[10px] text-cad-muted hover:text-cad-text"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(p.id)}
                          className="rounded p-1 text-cad-muted hover:bg-cad-bg hover:text-cad-danger"
                          title="删除此项目"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* 小白 3 步快速指南 */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StepHintCard
            icon={<Compass className="h-4 w-4 text-sky-400" />}
            step="第 1 步"
            title="导入底图 & 智能识墙"
            desc="导入 DXF/PDF/图片底图，支持锁定模式一键「解锁编辑」与「识墙」自动转 3D 墙体。"
          />
          <StepHintCard
            icon={<Wand2 className="h-4 w-4 text-emerald-400" />}
            step="第 2 步"
            title="点选布点 & 一键走线"
            desc="按 Ctrl+K 或左侧库点选开关/灯具/热水器放置，右键/中键或双指拖图、左键直接框选，一键画水电冷热水管线。"
          />
          <StepHintCard
            icon={<Box className="h-4 w-4 text-amber-400" />}
            step="第 3 步"
            title="3D 预览 & 全套出图"
            desc="实时查看三维灯光与管线标高，导出含总说明、集中/原位标注的 PDF/DXF 与 8 表清单。"
          />
        </div>
      </div>
    </div>
  )
}

const StepHintCard: React.FC<{
  icon: React.ReactNode
  step: string
  title: string
  desc: string
}> = ({ icon, step, title, desc }) => (
  <div className="glass-hud flex items-start gap-3 rounded-xl p-3">
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cad-border bg-cad-bg">
      {icon}
    </div>
    <div className="min-w-0">
      <div className="flex items-center gap-1.5">
        <Layers className="hidden" />
        <span className="font-mono text-[10px] font-semibold text-cad-accent">{step}</span>
        <span className="text-xs font-semibold text-cad-text">{title}</span>
      </div>
      <p className="mt-0.5 text-[11px] leading-relaxed text-cad-muted">{desc}</p>
    </div>
  </div>
)
