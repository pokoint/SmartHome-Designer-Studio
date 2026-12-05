import React, { useMemo } from 'react'
import {
  Box,
  ClipboardList,
  Compass,
  Download,
  FolderOpen,
  HelpCircle,
  Layers,
  Moon,
  Plus,
  Redo2,
  Save,
  Search,
  Settings2,
  Sparkles,
  Stethoscope,
  Sun,
  Undo2
} from 'lucide-react'
import { runFloorEngineeringAudit } from '@shared/engineering/engineeringAudit'
import type { WorkMode } from '@shared/types/domain'
import { KbdHint } from '@renderer/components/ui/UiPrimitives'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/**
 * 顶部工作台工具栏（固定高度 44px，遵循规则 05）
 * - 左侧：渐变品牌徽章、新建/打开项目、项目面包屑、楼层选择与带呼吸状态点的保存胶囊
 * - 中央：现代玻璃质感的 CAD 制图 | 智能展示 | 3D 光照 分段胶囊
 * - 右侧：⌘K 快速命令搜索、? 新手引导、主题切换、Undo/Redo 按钮组、材料与开槽、导出交付
 */
export const TopToolbar: React.FC = () => {
  const {
    workMode,
    theme,
    activeProject,
    activeFloorId,
    canUndo,
    canRedo,
    saveState,
    setWorkMode,
    toggleTheme,
    switchFloor,
    openProjectModal,
    setFloorModalOpen,
    setExportModalOpen,
    setBomModalOpen,
    setAuditModalOpen,
    setCommandPaletteOpen,
    setQuickGuideOpen,
    rooms,
    drawings,
    cadEntities,
    devices,
    circuits,
    switchBindings,
    cableRuns,
    networkLinks,
    smartLinkages,
    lightingScenes,
    undo,
    redo,
    saveNow
  } = useWorkbenchStore()

  const auditCounts = useMemo(() => {
    const activeFloor = activeProject?.floors.find((f) => f.id === activeFloorId)
    if (!activeFloor) return { errorCount: 0, warningCount: 0 }
    const floorLayers =
      activeProject?.layers.filter((l) => l.floorId === activeFloor.id) ?? []
    const rep = runFloorEngineeringAudit({
      floor: activeFloor,
      layers: floorLayers,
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
    })
    return { errorCount: rep.errorCount, warningCount: rep.warningCount }
  }, [
    activeProject,
    activeFloorId,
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

  const modeOptions: Array<{ id: WorkMode; label: string; icon: React.ReactNode }> = [
    { id: 'cad', label: 'CAD 制图', icon: <Compass className="h-3.5 w-3.5" /> },
    { id: 'design', label: '智能展示', icon: <Sparkles className="h-3.5 w-3.5" /> },
    { id: '3d', label: '3D 光照', icon: <Box className="h-3.5 w-3.5" /> }
  ]

  return (
    <header className="flex h-[44px] shrink-0 items-center justify-between border-b border-cad-border bg-cad-panel/95 px-3 backdrop-blur-md">
      {/* 左侧：品牌、项目面包屑与楼层 */}
      <div className="flex min-w-0 items-center gap-1.5">
        <div className="flex items-center gap-2 pr-1.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-sky-400 to-cyan-600 text-slate-950 shadow-sm shadow-sky-500/30">
            <Layers className="h-4 w-4" />
          </div>
          <div className="hidden items-baseline gap-1.5 xl:flex">
            <span className="text-xs font-bold tracking-tight text-cad-text">
              SmartHome Studio
            </span>
            <span className="rounded bg-cad-panelAlt px-1 py-0.5 font-mono text-[9px] font-medium text-cad-muted">
              V3.1
            </span>
          </div>
        </div>

        <div className="h-4 w-px bg-cad-border" />

        <button
          type="button"
          onClick={() => openProjectModal('create')}
          className="flex items-center gap-1 rounded-md border border-cad-border bg-cad-panelAlt/80 px-2 py-1 text-xs text-cad-text transition hover:border-cad-accent hover:text-cad-accent"
          title="新建本地工程项目"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>新建</span>
        </button>

        <button
          type="button"
          onClick={() => openProjectModal('open')}
          className="flex items-center gap-1 rounded-md border border-cad-border bg-cad-panelAlt/80 px-2 py-1 text-xs text-cad-text transition hover:border-cad-accent hover:text-cad-accent"
          title="打开本地已有项目"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          <span>打开</span>
        </button>

        {activeProject && (
          <div className="flex items-center gap-1.5 pl-1">
            <span className="text-cad-border">/</span>
            <span
              className="max-w-[150px] truncate text-xs font-semibold text-cad-text"
              title={activeProject.project.name}
            >
              {activeProject.project.name}
            </span>
            <select
              aria-label="切换楼层"
              value={activeFloorId}
              onChange={(e) => void switchFloor(e.target.value)}
              className="rounded-md border border-cad-border bg-cad-bg px-2 py-0.5 text-xs text-cad-text outline-none transition focus:border-cad-accent"
            >
              {activeProject.floors.map((floor) => (
                <option key={floor.id} value={floor.id}>
                  {floor.name} ({floor.elevationMm}mm)
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setFloorModalOpen(true)}
              className="rounded-md border border-cad-border bg-cad-panelAlt/80 p-1 text-cad-muted transition hover:border-cad-accent hover:text-cad-text"
              title="管理楼层与层高"
            >
              <Settings2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void saveNow()}
              className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium transition ${
                saveState === 'error'
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                  : saveState === 'dirty' || saveState === 'saving'
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
              }`}
              title="点击立即保存（Ctrl+S）"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  saveState === 'error'
                    ? 'bg-rose-400'
                    : saveState === 'dirty' || saveState === 'saving'
                      ? 'animate-pulse bg-amber-400'
                      : 'bg-emerald-400'
                }`}
              />
              <Save className="h-3 w-3" />
              <span>
                {saveState === 'saving'
                  ? '保存中'
                  : saveState === 'dirty'
                    ? '待保存'
                    : saveState === 'error'
                      ? '失败'
                      : '已保存'}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* 中央：核心双模式 + 3D 光照分段胶囊 */}
      <nav
        aria-label="工作模式切换"
        className="flex items-center gap-0.5 rounded-full border border-cad-border bg-cad-bg/90 p-0.5 shadow-inner"
      >
        {modeOptions.map((option) => {
          const active = workMode === option.id
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => setWorkMode(option.id)}
              className={`flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium transition ${
                active
                  ? 'bg-gradient-to-r from-sky-400 to-cyan-400 text-slate-950 font-semibold shadow-sm shadow-sky-400/30'
                  : 'text-cad-muted hover:text-cad-text'
              }`}
            >
              {option.icon}
              <span>{option.label}</span>
            </button>
          )
        })}
      </nav>

      {/* 右侧：⌘K 命令搜索、帮助引导、主题、Undo/Redo 与材料/导出 */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="flex items-center gap-1.5 rounded-md border border-cad-border bg-cad-bg/90 px-2 py-1 text-xs text-cad-muted transition hover:border-cad-accent hover:text-cad-text"
          title="全局搜索命令与全部设备点位（Ctrl+K / ⌘K）"
        >
          <Search className="h-3.5 w-3.5 text-cad-accent" />
          <span className="hidden lg:inline">搜命令/设备</span>
          <KbdHint>⌘K</KbdHint>
        </button>

        <button
          type="button"
          onClick={() => setQuickGuideOpen(true)}
          className="rounded-md border border-cad-border bg-cad-panelAlt/80 p-1.5 text-cad-muted transition hover:border-cad-accent hover:text-cad-text"
          title="小白操作与快捷键速查"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          className="flex items-center gap-1 rounded-md border border-cad-border bg-cad-panelAlt/80 px-2 py-1 text-xs text-cad-muted transition hover:border-cad-accent hover:text-cad-text"
          title="切换暗色 CAD / 浅色打印预览"
        >
          {theme === 'dark' ? (
            <Sun className="h-3.5 w-3.5 text-amber-400" />
          ) : (
            <Moon className="h-3.5 w-3.5 text-sky-500" />
          )}
          <span className="hidden xl:inline">{theme === 'dark' ? '打印浅底' : '暗色 CAD'}</span>
        </button>

        <div className="flex items-center overflow-hidden rounded-md border border-cad-border bg-cad-panelAlt/80">
          <button
            type="button"
            disabled={!canUndo}
            onClick={undo}
            className="px-2 py-1 text-cad-text transition hover:bg-cad-bg disabled:opacity-35"
            title="撤销（Ctrl+Z）"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <div className="h-3.5 w-px bg-cad-border" />
          <button
            type="button"
            disabled={!canRedo}
            onClick={redo}
            className="px-2 py-1 text-cad-text transition hover:bg-cad-bg disabled:opacity-35"
            title="重做（Ctrl+Shift+Z）"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          disabled={!activeProject}
          onClick={() => setAuditModalOpen(true)}
          className="flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-xs font-medium text-amber-300 transition hover:bg-amber-400 hover:text-slate-950 disabled:opacity-35"
          title="施工前一键工程体检（检测强弱电防干扰、专线、孤儿灯与网关隐患）"
        >
          <Stethoscope className="h-3.5 w-3.5" />
          <span className="hidden 2xl:inline">工程体检</span>
          {activeProject && auditCounts.errorCount + auditCounts.warningCount > 0 && (
            <span
              className={`rounded-full px-1.5 py-0 font-mono text-[10px] font-bold ${
                auditCounts.errorCount > 0
                  ? 'bg-rose-500 text-white'
                  : 'bg-amber-400 text-slate-950'
              }`}
            >
              {auditCounts.errorCount + auditCounts.warningCount}
            </span>
          )}
        </button>

        <button
          type="button"
          disabled={!activeProject}
          onClick={() => setBomModalOpen(true)}
          className="flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300 transition hover:bg-emerald-400 hover:text-slate-950 disabled:opacity-35"
          title="查看材料设备统计、墙面开槽长度与一管几线施工清单"
        >
          <ClipboardList className="h-3.5 w-3.5" />
          <span>材料与开槽</span>
        </button>

        <button
          type="button"
          disabled={!activeProject}
          onClick={() => setExportModalOpen(true)}
          className="flex items-center gap-1 rounded-md bg-gradient-to-r from-sky-400 to-cyan-400 px-2.5 py-1 text-xs font-semibold text-slate-950 shadow-sm shadow-sky-400/25 transition hover:brightness-110 disabled:opacity-35"
          title="导出标准 DXF / 中文 PDF / 8表 Excel / .shds"
        >
          <Download className="h-3.5 w-3.5" />
          <span>导出交付</span>
        </button>
      </div>
    </header>
  )
}
