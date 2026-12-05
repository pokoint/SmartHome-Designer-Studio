import React, { useState } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Droplet,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FolderKanban,
  Home,
  Layers,
  Link2,
  Lock,
  Minus,
  MousePointer,
  Network,
  PenTool,
  Plus,
  Ruler,
  Search,
  Sparkles,
  Spline,
  Square,
  Trash2,
  Type,
  Unlock,
  Wand2,
  Zap
} from 'lucide-react'
import { DEFAULT_STANDARD_LAYERS } from '@shared/cad/defaultLayers'
import { getRoomTypeLabel, groupWorkspaceByRoom } from '@shared/engineering/roomGrouping'
import { screenToWorld } from '@shared/geometry/coords'
import type { CadToolId, ProductCategory } from '@shared/types/domain'
import { GbSymbolPreview } from '@renderer/components/ui/GbSymbolPreview'
import { StatusBadge } from '@renderer/components/ui/UiPrimitives'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/**
 * 左侧上下文工具栏与资源抽屉（260px 可折叠，遵循规则 05）
 * - CAD 制图模式：直接绘图工具 + 墙厚选择 + 真实持久化图层管理 + 底图透明度
 * - 智能展示模式：本地产品库搜索/筛选/拖拽摆位 + 房间功能分区列表
 * - 3D 光照模式：白模视角与灯光场景预设说明占位
 */
export const LeftSidebar: React.FC = () => {
  const {
    workMode,
    leftOpen,
    setLeftOpen,
    activeCadTool,
    setActiveCadTool,
    activeProject,
    activeFloorId,
    activeLayerId,
    setActiveLayerId,
    projects,
    openProject,
    deleteProject,
    openProjectModal,
    switchFloor,
    setImportModalOpen,
    wallThicknessMm,
    setWallThicknessMm,
    activePowerCableSpec,
    setActivePowerCableSpec,
    activeWeakCableSpec,
    setActiveWeakCableSpec,
    rooms,
    drawings,
    circuits,
    cableRuns,
    catalogItems,
    viewport,
    toggleLayerVisible,
    toggleLayerLocked,
    unlockAllLayers,
    recognizeWallsOnFloor,
    unlockUnderlayToEditable,
    deleteRoom,
    updateUnderlayOpacity,
    deleteUnderlay,
    devices,
    selectedDeviceId,
    focusDeviceOnCanvas,
    selectedCableRunId,
    setSelectedCableRunId,
    switchBindings,
    smartLinkages,
    lightingScenes,
    activeLightingSceneId,
    sceneOverrideDraft,
    placingSkuId,
    setPlacingSkuId,
    setProductModalOpen,
    placeDeviceFromSku,
    deleteSwitchBinding,
    deleteSmartLinkage,
    deleteCableRun,
    autoGenerateFloorWiring,
    selectLightingScene,
    setSceneFixtureDraft,
    saveActiveSceneDraft,
    createLightingScene,
    deleteLightingScene,
    seedDefaultLightingScenes
  } = useWorkbenchStore()

  const [panelTab, setPanelTab] = useState<'devices' | 'draw' | 'links'>('devices')
  const [directoryOpen, setDirectoryOpen] = useState(true)
  const [confirmDelProjId, setConfirmDelProjId] = useState<string | null>(null)
  const [catalogSearch, setCatalogSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'all' | ProductCategory>('all')
  const [genericOnly, setGenericOnly] = useState(false)
  const [newSceneName, setNewSceneName] = useState('')

  if (!leftOpen) {
    return (
      <aside className="flex w-7 shrink-0 flex-col items-center border-r border-cad-border bg-cad-panel py-2">
        <button
          type="button"
          onClick={() => setLeftOpen(true)}
          className="rounded p-1 text-cad-muted hover:bg-cad-panelAlt hover:text-cad-text"
          title="展开左侧工具与资源面板"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </aside>
    )
  }

  const cadTools: Array<{ id: CadToolId; keyHint: string; label: string; icon: React.ReactNode }> = [
    { id: 'select', keyHint: 'ESC', label: '选择对象', icon: <MousePointer className="h-3.5 w-3.5" /> },
    { id: 'line', keyHint: 'L', label: '直线段', icon: <Minus className="h-3.5 w-3.5" /> },
    { id: 'polyline', keyHint: 'PL', label: '多段线', icon: <PenTool className="h-3.5 w-3.5" /> },
    { id: 'wall', keyHint: 'W', label: '双线墙体', icon: <Square className="h-3.5 w-3.5" /> },
    { id: 'rect', keyHint: 'REC', label: '矩形', icon: <Square className="h-3.5 w-3.5" /> },
    { id: 'arc', keyHint: 'ARC', label: '圆弧', icon: <Spline className="h-3.5 w-3.5" /> },
    { id: 'dim', keyHint: 'DIM', label: '尺寸标注', icon: <Ruler className="h-3.5 w-3.5" /> },
    { id: 'text', keyHint: 'T', label: '工程文字', icon: <Type className="h-3.5 w-3.5" /> },
    { id: 'room', keyHint: 'ROOM', label: '房间分区', icon: <Home className="h-3.5 w-3.5" /> },
    { id: 'cable_power', keyHint: 'PWR', label: '强电穿管', icon: <Zap className="h-3.5 w-3.5 text-red-400" /> },
    { id: 'cable_weak', keyHint: 'NET', label: '弱电走线', icon: <Network className="h-3.5 w-3.5 text-emerald-400" /> },
    { id: 'pipe_cold', keyHint: '冷水', label: '冷水给水管', icon: <Droplet className="h-3.5 w-3.5 text-sky-400" /> },
    { id: 'pipe_hot', keyHint: '热水', label: '热水保温管', icon: <Droplet className="h-3.5 w-3.5 text-orange-400" /> },
    { id: 'pipe_drain', keyHint: '排水', label: '排水管', icon: <Droplet className="h-3.5 w-3.5 text-lime-400" /> }
  ]

  const activeLayers =
    activeProject?.layers.filter((l) => l.floorId === activeFloorId) ?? []

  const filteredCatalog = catalogItems.filter((item) => {
    if (genericOnly && !item.skuCode.startsWith('GEN-')) return false
    if (categoryFilter !== 'all' && item.category !== categoryFilter) return false
    if (!catalogSearch.trim()) return true
    const q = catalogSearch.trim().toLowerCase()
    return (
      item.brandName.toLowerCase().includes(q) ||
      item.modelName.toLowerCase().includes(q) ||
      item.skuCode.toLowerCase().includes(q) ||
      item.symbolCode.toLowerCase().includes(q)
    )
  })

  // 点击“+放置”按钮直接放到画布当前视口中心附近（并带错位偏移防叠放）
  const handleQuickPlace = (skuId: string) => {
    const baseScale = drawings[0]?.scaleMmPerPx ?? 10
    const approxCanvasW = Math.max(420, window.innerWidth - 584)
    const approxCanvasH = Math.max(320, window.innerHeight - 96)
    const centerWorld = screenToWorld(
      { xPx: approxCanvasW / 2, yPx: approxCanvasH / 2 },
      baseScale,
      viewport
    )
    const staggerIdx = devices.length % 6
    const offsetX = ((staggerIdx % 3) - 1) * 260
    const offsetY = (Math.floor(staggerIdx / 3) - 0.5) * 220
    void placeDeviceFromSku(
      skuId,
      Math.round(centerWorld.xMm + offsetX),
      Math.round(centerWorld.yMm + offsetY)
    )
  }

  return (
    <aside className="flex w-[276px] shrink-0 flex-col border-r border-cad-border bg-cad-panel">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-cad-border px-3">
        <span className="text-xs font-semibold text-cad-text">
          {workMode === '3d' ? '3D 漫游与灯光情景' : '智能家居与水电工具箱'}
        </span>
        <button
          type="button"
          onClick={() => setLeftOpen(false)}
          className="rounded-md p-1 text-cad-muted transition hover:bg-cad-panelAlt hover:text-cad-text"
          title="折叠左侧面板"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      </div>

      {/* 2D 模式下始终展示 3 个通俗核心页签，无需来回切顶部模式也能直接放设备与画线 */}
      {workMode !== '3d' && (
        <div className="grid grid-cols-3 gap-0.5 border-b border-cad-border bg-cad-bg/60 p-1 text-[11px]">
          <button
            type="button"
            onClick={() => setPanelTab('devices')}
            className={`rounded-md py-1 font-medium transition ${
              panelTab === 'devices'
                ? 'bg-cad-accent text-slate-950 font-semibold shadow-sm'
                : 'text-cad-muted hover:text-cad-text'
            }`}
          >
            设备点位 ({catalogItems.length})
          </button>
          <button
            type="button"
            onClick={() => setPanelTab('draw')}
            className={`rounded-md py-1 font-medium transition ${
              panelTab === 'draw'
                ? 'bg-cad-accent text-slate-950 font-semibold shadow-sm'
                : 'text-cad-muted hover:text-cad-text'
            }`}
          >
            CAD/图层
          </button>
          <button
            type="button"
            onClick={() => setPanelTab('links')}
            className={`rounded-md py-1 font-medium transition ${
              panelTab === 'links'
                ? 'bg-cad-accent text-slate-950 font-semibold shadow-sm'
                : 'text-cad-muted hover:text-cad-text'
            }`}
          >
            联动与房间
          </button>
        </div>
      )}

      {/* 项目目录、楼层导航与当前底图一键删除快捷区（始终直观可见） */}
      {workMode !== '3d' && (
        <div className="border-b border-cad-border bg-cad-bg/60">
          <button
            type="button"
            onClick={() => setDirectoryOpen((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-1.5 text-[11px] font-semibold text-cad-text hover:bg-cad-panelAlt"
          >
            <span className="flex items-center gap-1.5">
              <FolderKanban className="h-3.5 w-3.5 text-cad-accent" />
              <span>项目目录 ({projects.length}) · 图纸 ({drawings.length})</span>
            </span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-cad-muted transition ${directoryOpen ? '' : '-rotate-90'}`}
            />
          </button>
          {directoryOpen && (
            <div className="max-h-48 space-y-2 overflow-y-auto px-3 pb-2.5 text-[11px]">
              {/* 本地项目目录（点击切换、支持直接删除项目） */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] text-cad-muted">
                  <span>本地项目列表</span>
                  <button
                    type="button"
                    onClick={() => openProjectModal('create')}
                    className="text-cad-accent hover:underline"
                  >
                    + 新建项目
                  </button>
                </div>
                {projects.map((p) => {
                  const isCurrent = activeProject?.project.id === p.id
                  const isConfirm = confirmDelProjId === p.id
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between gap-1 rounded border px-2 py-1 ${
                        isCurrent
                          ? 'border-cad-accent/60 bg-cad-accent/10 text-cad-text'
                          : 'border-cad-border/70 bg-cad-panel text-cad-muted'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (!isCurrent) void openProject(p.id)
                        }}
                        className="min-w-0 flex-1 truncate text-left hover:text-cad-text"
                        title={p.name}
                      >
                        {isCurrent ? '● ' : ''}
                        {p.name}
                      </button>
                      {isConfirm ? (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              void deleteProject(p.id)
                              setConfirmDelProjId(null)
                            }}
                            className="rounded bg-cad-danger px-1.5 py-0.5 text-[9px] font-semibold text-white"
                          >
                            删
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelProjId(null)}
                            className="text-[9px] text-cad-muted"
                          >
                            撤
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDelProjId(p.id)}
                          className="shrink-0 text-cad-muted hover:text-cad-danger"
                          title="删除此项目"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>

              {/* 当前项目楼层快速切换 */}
              {activeProject && (
                <div className="space-y-1">
                  <div className="text-[10px] text-cad-muted">楼层目录</div>
                  <div className="flex flex-wrap gap-1">
                    {activeProject.floors.map((fl) => (
                      <button
                        key={fl.id}
                        type="button"
                        onClick={() => void switchFloor(fl.id)}
                        className={`rounded border px-1.5 py-0.5 text-[10px] ${
                          fl.id === activeFloorId
                            ? 'border-cad-accent bg-cad-accent/20 text-cad-accent font-semibold'
                            : 'border-cad-border bg-cad-panel text-cad-muted hover:text-cad-text'
                        }`}
                      >
                        {fl.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 当前楼层已导入图纸底图与删除按钮 */}
              {activeProject && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-cad-muted">
                    <span>当前楼层图纸 ({drawings.length})</span>
                    <button
                      type="button"
                      onClick={() => setImportModalOpen(true)}
                      className="text-cad-accent hover:underline"
                    >
                      + 导入图纸
                    </button>
                  </div>
                  {drawings.length === 0 ? (
                    <div className="text-[10px] text-cad-muted/75">尚未导入 CAD / PDF 底图</div>
                  ) : (
                    drawings.map((d) => (
                      <div
                        key={d.id}
                        className="flex items-center justify-between gap-1 rounded border border-cad-border bg-cad-panel px-2 py-1"
                      >
                        <span className="min-w-0 flex-1 truncate text-cad-text" title={d.name}>
                          📐 {d.name}
                        </span>
                        {d.drawingType === 'dxf_reference' && (
                          <button
                            type="button"
                            onClick={() => void unlockUnderlayToEditable(d.id)}
                            className="shrink-0 flex items-center gap-0.5 rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-medium text-sky-300 hover:bg-sky-500/35"
                            title="将锁定模式导入的参考底图解锁为可二次编辑的独立 CAD 线条"
                          >
                            <Unlock className="h-2.5 w-2.5" />
                            <span>解锁编辑</span>
                          </button>
                        )}
                        {d.drawingType === 'dxf_unlocked' && (
                          <span className="shrink-0 rounded bg-emerald-500/15 px-1 py-0.5 text-[9px] text-emerald-300">
                            可编辑
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => void deleteUnderlay(d.id)}
                          className="shrink-0 text-cad-muted hover:text-cad-danger"
                          title="删除此导入图纸"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex-1 space-y-4 overflow-y-auto p-3">
        {workMode !== '3d' && panelTab === 'draw' && (
          <>
            {/* 直接绘图工具栅格 */}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-cad-muted">
                  直接绘图工具
                </h3>
                {activeCadTool === 'wall' && (
                  <div className="flex items-center gap-1">
                    {[120, 240].map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setWallThicknessMm(w)}
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                          wallThicknessMm === w
                            ? 'bg-cad-accent text-slate-950'
                            : 'bg-cad-panelAlt text-cad-muted'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                )}
                {activeCadTool === 'cable_power' && (
                  <select
                    value={activePowerCableSpec}
                    onChange={(e) => setActivePowerCableSpec(e.target.value)}
                    className="rounded border border-cad-border bg-cad-bg px-1.5 py-0.5 font-mono text-[10px] text-cad-text"
                  >
                    <option value="BV-3x2.5">BV-3x2.5</option>
                    <option value="BV-3x4.0">BV-3x4.0</option>
                    <option value="RVV-2x1.5">RVV-2x1.5</option>
                  </select>
                )}
                {activeCadTool === 'cable_weak' && (
                  <select
                    value={activeWeakCableSpec}
                    onChange={(e) => setActiveWeakCableSpec(e.target.value)}
                    className="rounded border border-cad-border bg-cad-bg px-1.5 py-0.5 font-mono text-[10px] text-cad-text"
                  >
                    <option value="Cat6A">Cat6A</option>
                    <option value="Cat6">Cat6</option>
                    <option value="Fiber">光纤</option>
                    <option value="RS485">RS485</option>
                  </select>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {cadTools.map((tool) => {
                  const selected = activeCadTool === tool.id
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => setActiveCadTool(tool.id)}
                      className={`flex items-center justify-between rounded border px-2 py-1.5 text-left text-xs transition ${
                        selected
                          ? 'border-cad-accent bg-cad-accent/15 text-cad-accent'
                          : 'border-cad-border bg-cad-panelAlt text-cad-text hover:border-cad-muted'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        {tool.icon}
                        <span className="truncate">{tool.label}</span>
                      </span>
                      <span className="font-mono text-[10px] text-cad-muted">
                        {tool.keyHint}
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>

            {/* 图层管理器 */}
            <section>
              <div className="mb-2 flex items-center justify-between gap-1">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-cad-muted">
                  图层 ({activeLayers.length || DEFAULT_STANDARD_LAYERS.length})
                </h3>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={!activeProject}
                    onClick={() => void recognizeWallsOnFloor()}
                    className="flex items-center gap-0.5 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-300 hover:bg-sky-500/25 disabled:opacity-40"
                    title="自动识别导入 CAD 图纸的双线墙体并转入 A-WALL，方便直接生成 3D 白模"
                  >
                    <Layers className="h-2.5 w-2.5" />
                    <span>识墙</span>
                  </button>
                  <button
                    type="button"
                    disabled={!activeProject}
                    onClick={() => void unlockAllLayers()}
                    className="flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40"
                    title="一键解锁当前楼层全部被锁定的图层"
                  >
                    <Unlock className="h-2.5 w-2.5" />
                    <span>全解锁</span>
                  </button>
                </div>
              </div>
              <div className="space-y-1">
                {activeLayers.length > 0
                  ? activeLayers.map((layer) => {
                      const isCurrent = layer.id === activeLayerId
                      return (
                        <div
                          key={layer.id}
                          onClick={() => setActiveLayerId(layer.id)}
                          className={`flex cursor-pointer items-center justify-between rounded border px-2 py-1 text-xs transition ${
                            isCurrent
                              ? 'border-cad-accent bg-cad-accent/10'
                              : 'border-cad-border/70 bg-cad-bg/60 hover:border-cad-muted'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-sm"
                              style={{ backgroundColor: layer.colorHex }}
                            />
                            <div className="min-w-0">
                              <div className="truncate font-mono text-[11px] text-cad-text">
                                {layer.code}
                              </div>
                              <div className="truncate text-[10px] text-cad-muted">
                                {layer.name}
                              </div>
                            </div>
                          </div>
                          <div
                            className="flex shrink-0 items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => void toggleLayerVisible(layer.id)}
                              className="rounded p-1 text-cad-muted hover:text-cad-text"
                              title={layer.visible ? '隐藏图层' : '显示图层'}
                            >
                              {layer.visible ? (
                                <Eye className="h-3.5 w-3.5 text-cad-accent" />
                              ) : (
                                <EyeOff className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void toggleLayerLocked(layer.id)}
                              className="rounded p-1 text-cad-muted hover:text-cad-text"
                              title={layer.locked ? '解锁图层' : '锁定图层'}
                            >
                              {layer.locked ? (
                                <Lock className="h-3.5 w-3.5 text-cad-warning" />
                              ) : (
                                <Unlock className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      )
                    })
                  : DEFAULT_STANDARD_LAYERS.map((spec) => (
                      <div
                        key={spec.code}
                        className="flex items-center gap-2 rounded border border-cad-border/50 bg-cad-bg/40 px-2 py-1 text-xs opacity-70"
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-sm"
                          style={{ backgroundColor: spec.colorHex }}
                        />
                        <span className="font-mono text-[11px] text-cad-text">{spec.code}</span>
                        <span className="truncate text-[10px] text-cad-muted">{spec.name}</span>
                      </div>
                    ))}
              </div>
            </section>

            {/* 底图列表与透明度调节 */}
            {drawings.length > 0 && (
              <section>
                <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-cad-muted">
                  已导入底图 ({drawings.length})
                </h3>
                <div className="space-y-2">
                  {drawings.map((d) => (
                    <div
                      key={d.id}
                      className="rounded border border-cad-border bg-cad-bg/60 p-2 text-xs"
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-cad-text" title={d.name}>
                          {d.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => void deleteUnderlay(d.id)}
                          className="rounded p-0.5 text-cad-muted hover:text-cad-danger"
                          title="移除此底图"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center gap-2 text-[10px] text-cad-muted">
                        <span>透明度</span>
                        <input
                          type="range"
                          min={0.1}
                          max={1}
                          step={0.05}
                          value={d.opacity}
                          onChange={(e) =>
                            void updateUnderlayOpacity(d.id, Number(e.target.value))
                          }
                          className="flex-1 accent-sky-400"
                        />
                        <span className="font-mono">{Math.round(d.opacity * 100)}%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        {workMode !== '3d' && panelTab === 'devices' && (
          <div className="space-y-3">
            {/* 本地设备点位与产品库（支持无需型号的通用设备连续点选摆位） */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-cad-muted">
                  常用点位/产品库 ({filteredCatalog.length})
                </h3>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setGenericOnly((v) => !v)}
                    className={`rounded border px-1.5 py-0.5 text-[10px] ${
                      genericOnly
                        ? 'border-cad-accent bg-cad-accent/15 text-cad-accent'
                        : 'border-cad-border bg-cad-panelAlt text-cad-muted'
                    }`}
                    title="只显示无需指定型号的通用基础设备"
                  >
                    通用款
                  </button>
                  <button
                    type="button"
                    onClick={() => setProductModalOpen(true)}
                    className="flex items-center gap-1 rounded border border-cad-border bg-cad-panelAlt px-1.5 py-0.5 text-[10px] text-cad-accent hover:border-cad-accent"
                    title="管理产品库 / Excel 批量导入"
                  >
                    <FileSpreadsheet className="h-3 w-3" />
                    <span>管理</span>
                  </button>
                </div>
              </div>

              {/* 搜索框 */}
              <div className="flex items-center gap-1.5 rounded border border-cad-border bg-cad-bg px-2 py-1">
                <Search className="h-3 w-3 text-cad-muted" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="搜开关 / 插座 / 窗帘 / 门锁 / 空调..."
                  className="w-full bg-transparent text-[11px] text-cad-text focus:outline-none"
                />
              </div>

              {/* 8 大通俗分类胶囊 */}
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'all', label: '全部' },
                    { id: 'light', label: '灯具' },
                    { id: 'switch', label: '开关温控' },
                    { id: 'socket', label: '插座配电' },
                    { id: 'curtain', label: '电动窗帘' },
                    { id: 'sensor', label: '传感安防' },
                    { id: 'network', label: '弱电网络' },
                    { id: 'gateway', label: '网关影音' },
                    { id: 'water_hvac', label: '水电暖通' }
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      categoryFilter === cat.id
                        ? 'bg-cad-accent text-slate-950 font-semibold'
                        : 'bg-cad-panelAlt text-cad-muted hover:text-cad-text'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-1.5 text-[10px] leading-relaxed text-sky-200">
                💡 <strong>小白用法</strong>：点击下方任意卡片，直接在右侧图纸上点选就能连续放置（右键或 Esc 结束），也可以拖到画布！
              </div>

              {/* 设备列表（内嵌真实国标 SVG 图例图标 + 清晰双行卡片） */}
              <div className="space-y-1.5">
                {filteredCatalog.map((item) => {
                  const isPlacing = placingSkuId === item.skuId
                  return (
                    <div
                      key={item.skuId}
                      draggable={Boolean(activeProject)}
                      onClick={() => {
                        if (!activeProject) return
                        setPlacingSkuId(isPlacing ? null : item.skuId)
                      }}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/x-smarthome-sku', item.skuId)
                      }}
                      className={`group flex cursor-pointer items-center gap-2.5 rounded-lg border p-2 text-xs transition ${
                        isPlacing
                          ? 'border-cad-accent bg-cad-accent/15 ring-1 ring-cad-accent'
                          : 'border-cad-border/80 bg-cad-bg/75 hover:border-cad-accent/70 hover:bg-cad-panelAlt/70'
                      }`}
                    >
                      <GbSymbolPreview symbolCode={item.symbolCode} size={32} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-medium text-cad-text">
                            {item.modelName}
                          </span>
                          <button
                            type="button"
                            disabled={!activeProject}
                            onClick={(e) => {
                              e.stopPropagation()
                              handleQuickPlace(item.skuId)
                            }}
                            className="shrink-0 rounded-md bg-cad-accent/15 p-1 text-cad-accent opacity-80 transition hover:bg-cad-accent hover:text-slate-950 group-hover:opacity-100 disabled:opacity-40"
                            title="立刻放 1 个到当前屏幕中心"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-[10px] text-cad-muted">
                          <span className="truncate">
                            H={item.defaultInstallHeightMm}mm {isPlacing ? '· 点击放点中' : ''}
                          </span>
                          {item.unitPriceCny > 0 ? (
                            <StatusBadge tone="amber">¥{item.unitPriceCny}</StatusBadge>
                          ) : (
                            <StatusBadge tone="slate">通用件</StatusBadge>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          </div>
        )}

        {workMode !== '3d' && panelTab === 'links' && (
          <div className="space-y-3">
            {/* 一键全屋自动走线向导 */}
            <section className="space-y-2 rounded border border-cad-accent/40 bg-cad-accent/10 p-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-cad-text">
                <Wand2 className="h-3.5 w-3.5 text-cad-accent" />
                <span>一键水电自动布线（小白必用）</span>
              </div>
              <p className="text-[11px] leading-relaxed text-cad-muted">
                自动按配电箱/开关/弱电箱连接插座、灯具、AP 和空调点位，画出横平竖直施工线。
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={!activeProject}
                  onClick={() => void autoGenerateFloorWiring('power')}
                  className="rounded border border-red-500/40 bg-red-500/15 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/25 disabled:opacity-40"
                >
                  ⚡ 自动强电走线
                </button>
                <button
                  type="button"
                  disabled={!activeProject}
                  onClick={() => void autoGenerateFloorWiring('weak')}
                  className="rounded border border-emerald-500/40 bg-emerald-500/15 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40"
                >
                  🌐 自动弱电网线
                </button>
              </div>
              <button
                type="button"
                disabled={!activeProject}
                onClick={() => void autoGenerateFloorWiring('all')}
                className="w-full rounded bg-cad-accent py-1.5 text-[11px] font-semibold text-slate-950 hover:brightness-110 disabled:opacity-40"
              >
                ✨ 一键全屋强弱电全部走线
              </button>
            </section>

            {/* 智能家居关联规则清单 */}
            <section className="space-y-1.5 rounded border border-cad-border bg-cad-panelAlt p-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-cad-text">
                <span className="flex items-center gap-1">
                  <Sparkles className="h-3.5 w-3.5 text-fuchsia-400" />
                  智能家居联动 ({smartLinkages.length})
                </span>
                <button
                  type="button"
                  onClick={() => setActiveCadTool('link_smart')}
                  className="rounded bg-fuchsia-500/20 px-1.5 py-0.5 text-[10px] text-fuchsia-300 hover:bg-fuchsia-500/30"
                >
                  + 图上点连
                </button>
              </div>
              {smartLinkages.length === 0 ? (
                <p className="text-[11px] text-cad-muted">
                  点击上方“智能联动”，在图上先后点击传感器/门锁与灯具/窗帘即可建联动。
                </p>
              ) : (
                <div className="space-y-1">
                  {smartLinkages.map((l) => {
                    const src = devices.find((d) => d.id === l.sourceDeviceId)
                    const tgt = devices.find((d) => d.id === l.targetDeviceId)
                    return (
                      <div
                        key={l.id}
                        className="rounded border border-cad-border bg-cad-bg p-1.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-1 font-medium text-cad-text">
                          <span className="truncate">
                            {src?.deviceCode ?? '?'} → {tgt?.deviceCode ?? '?'}
                          </span>
                          <button
                            type="button"
                            onClick={() => void deleteSmartLinkage(l.id)}
                            className="text-cad-muted hover:text-cad-danger"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                        <div className="text-[10px] text-fuchsia-300">{l.actionDesc}</div>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>

            {/* 开关控灯清单 */}
            <section className="space-y-1.5 rounded border border-cad-border bg-cad-panelAlt p-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-cad-text">
                <span className="flex items-center gap-1">
                  <Link2 className="h-3.5 w-3.5 text-amber-400" />
                  开关控灯关系 ({switchBindings.length})
                </span>
                <button
                  type="button"
                  onClick={() => setActiveCadTool('link_ctrl')}
                  className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300 hover:bg-amber-500/30"
                >
                  + 点选控灯
                </button>
              </div>
              {switchBindings.map((b) => {
                const sw = devices.find((d) => d.id === b.switchDeviceId)
                const tgt = devices.find((d) => d.id === b.targetDeviceId)
                return (
                  <div
                    key={b.id}
                    className="flex items-center justify-between rounded border border-cad-border bg-cad-bg px-2 py-1 text-[11px]"
                  >
                    <span className="truncate">
                      {sw?.deviceCode ?? '?'} 第{b.gangIndex}键 → {tgt?.deviceCode ?? '回路'}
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

            {/* 穿管走线与水路清单（点击可选中单条线路编辑参数） */}
            <section className="space-y-1.5 rounded border border-cad-border bg-cad-panelAlt p-2.5">
              <div className="text-xs font-semibold text-cad-text">
                已布线与管路 ({cableRuns.length} 条 / {circuits.length} 条回路)
              </div>
              {cableRuns.map((run) => {
                const isSel = selectedCableRunId === run.id
                const colorClass =
                  run.cableKind === 'weak'
                    ? 'text-emerald-300'
                    : run.cableKind === 'water_cold'
                      ? 'text-sky-300'
                      : run.cableKind === 'water_hot'
                        ? 'text-orange-300'
                        : run.cableKind === 'water_drain'
                          ? 'text-lime-300'
                          : 'text-red-300'
                return (
                  <div
                    key={run.id}
                    onClick={() => setSelectedCableRunId(run.id)}
                    className={`flex cursor-pointer items-center justify-between rounded border px-2 py-1 font-mono text-[10px] transition ${
                      isSel
                        ? 'border-cad-accent bg-cad-accent/15'
                        : 'border-cad-border bg-cad-bg hover:border-cad-muted'
                    }`}
                  >
                    <span className={colorClass}>
                      {run.cableSpec} · 约{(run.purchaseLengthMm / 1000).toFixed(0)}m
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        void deleteCableRun(run.id)
                      }}
                      className="text-cad-muted hover:text-cad-danger"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )
              })}
            </section>

            {/* 房间功能分区与按房间分组设备清单 */}
            <section className="rounded border border-cad-border bg-cad-panelAlt p-2.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-cad-text">
                  按房间功能分组 ({rooms.length} 房间)
                </span>
                <button
                  type="button"
                  onClick={() => setActiveCadTool('room')}
                  className="rounded bg-cad-accent px-2 py-0.5 text-[10px] font-semibold text-slate-950"
                >
                  + 框画房间
                </button>
              </div>
              {rooms.map((room) => (
                <div
                  key={room.id}
                  className="mb-1 flex items-center justify-between rounded border border-cad-border bg-cad-bg px-2 py-1 text-xs"
                >
                  <span className="truncate">
                    {room.name} ·{' '}
                    <span className="text-[10px] text-sky-300">
                      {getRoomTypeLabel(room.roomType)}
                    </span>{' '}
                    ({room.areaSqm.toFixed(1)}m²)
                  </span>
                  <button
                    type="button"
                    onClick={() => void deleteRoom(room.id)}
                    className="text-cad-muted hover:text-cad-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <div className="mt-2 space-y-1.5">
                {groupWorkspaceByRoom({ rooms, devices }).map((grp) => (
                  <div
                    key={grp.roomKey}
                    className="rounded border border-cad-border/70 bg-cad-bg/70 p-1.5 text-[10px]"
                  >
                    <div className="flex items-center justify-between font-semibold text-cad-text">
                      <span>
                        {grp.roomName} ({grp.roomTypeLabel})
                      </span>
                      <span className="font-mono text-amber-300">
                        {grp.deviceCount}台 · {Math.round(grp.totalPowerW)}W
                      </span>
                    </div>
                    {grp.devices.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {grp.devices.map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => focusDeviceOnCanvas(d.id)}
                            className={`rounded border px-1 py-0.5 font-mono text-[9px] transition ${
                              selectedDeviceId === d.id
                                ? 'border-cad-accent bg-cad-accent/25 text-cad-accent'
                                : 'border-cad-border bg-cad-panel text-cad-muted hover:text-cad-text'
                            }`}
                            title={`${d.label} (H=${d.installHeightMm}mm，点击居中定位)`}
                          >
                            {d.deviceCode}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {workMode === '3d' && (
          <div className="space-y-3">
            {/* 灯光情景管理 */}
            <section className="space-y-2 rounded border border-cad-border bg-cad-panelAlt p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-cad-text">
                  智能灯光情景模式
                </span>
                <button
                  type="button"
                  onClick={() => void seedDefaultLightingScenes()}
                  className="rounded border border-cad-border px-1.5 py-0.5 text-[10px] text-cad-accent hover:border-cad-accent"
                >
                  生成4套预设
                </button>
              </div>

              {lightingScenes.length === 0 ? (
                <div className="rounded border border-dashed border-cad-border p-2 text-center text-[11px] text-cad-muted">
                  暂无灯光情景，点击右上角可一键生成“全亮/会客/观影/起夜”。
                </div>
              ) : (
                <div className="space-y-1">
                  {lightingScenes.map((scene) => {
                    const active = scene.id === activeLightingSceneId
                    return (
                      <div
                        key={scene.id}
                        className={`flex items-center justify-between rounded border px-2 py-1 text-xs ${
                          active
                            ? 'border-cad-accent bg-cad-accent/15 text-cad-text'
                            : 'border-cad-border bg-cad-panel text-cad-muted hover:text-cad-text'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => selectLightingScene(scene.id)}
                          className="flex-1 text-left font-medium"
                        >
                          {scene.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteLightingScene(scene.id)}
                          className="ml-1 text-cad-muted hover:text-red-400"
                          title="删除情景"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}

              {/* 新建与保存当前情景 */}
              <div className="flex items-center gap-1 pt-1">
                <input
                  type="text"
                  value={newSceneName}
                  onChange={(e) => setNewSceneName(e.target.value)}
                  placeholder="新情景名称（如：用餐）"
                  className="min-w-0 flex-1 rounded border border-cad-border bg-cad-panel px-2 py-1 text-[11px] text-cad-text outline-none focus:border-cad-accent"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newSceneName.trim()) return
                    void createLightingScene(newSceneName).then((ok) => {
                      if (ok) setNewSceneName('')
                    })
                  }}
                  className="rounded bg-cad-accent px-2 py-1 text-[11px] font-medium text-white hover:opacity-90"
                >
                  新建
                </button>
              </div>

              {activeLightingSceneId && (
                <button
                  type="button"
                  onClick={() => void saveActiveSceneDraft()}
                  className="w-full rounded border border-emerald-500/40 bg-emerald-500/15 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25"
                >
                  保存当前调光到选中情景
                </button>
              )}
            </section>

            {/* 单灯实时调光与色温面板 */}
            <section className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-cad-muted">
                灯具实时调光与色温 ({devices.filter((d) => d.lighting || d.snapshot.category === 'light').length})
              </div>
              {devices
                .filter((d) => d.lighting !== null || d.snapshot.category === 'light')
                .map((fixture) => {
                  const st = sceneOverrideDraft[fixture.id] ?? {
                    on: (fixture.lighting?.dimmingPercent ?? 80) > 0,
                    dimmingPercent: fixture.lighting?.dimmingPercent ?? 80,
                    cctK: fixture.lighting?.previewCctK ?? 4000
                  }
                  return (
                    <div
                      key={fixture.id}
                      className="space-y-1.5 rounded border border-cad-border bg-cad-panelAlt p-2 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-cad-text">
                          {fixture.deviceCode} · {fixture.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSceneFixtureDraft(fixture.id, { on: !st.on })}
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            st.on
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'border border-cad-border bg-cad-panel text-cad-muted'
                          }`}
                        >
                          {st.on ? '开启' : '关闭'}
                        </button>
                      </div>
                      <label className="block">
                        <div className="flex justify-between text-[10px] text-cad-muted">
                          <span>亮度</span>
                          <span className="font-mono text-cad-text">{Math.round(st.dimmingPercent)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={st.dimmingPercent}
                          onChange={(e) =>
                            setSceneFixtureDraft(fixture.id, {
                              on: Number(e.target.value) > 0,
                              dimmingPercent: Number(e.target.value)
                            })
                          }
                          className="w-full accent-amber-400"
                        />
                      </label>
                      <label className="block">
                        <div className="flex justify-between text-[10px] text-cad-muted">
                          <span>色温</span>
                          <span className="font-mono text-cad-text">{Math.round(st.cctK)} K</span>
                        </div>
                        <input
                          type="range"
                          min={2400}
                          max={6000}
                          step={100}
                          value={st.cctK}
                          onChange={(e) =>
                            setSceneFixtureDraft(fixture.id, { cctK: Number(e.target.value) })
                          }
                          className="w-full accent-sky-400"
                        />
                      </label>
                    </div>
                  )
                })}
            </section>
          </div>
        )}
      </div>
    </aside>
  )
}
