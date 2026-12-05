import React, { useEffect, useState } from 'react'
import {
  Grid,
  Hand,
  HardHat,
  Laptop,
  Lightbulb,
  Maximize2,
  Minus,
  Mouse,
  MousePointer,
  PanelLeft,
  PanelRight,
  Plus,
  Terminal,
  X
} from 'lucide-react'
import { useCursorStore } from '@renderer/store/useCursorStore'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/**
 * 底部 CAD 命令与工程状态任务栏（固定高度 34px）
 * - 左侧：CAD 命令行、当前框选/选中对象胶囊（一键清空）、实时引导消息
 * - 右侧：鼠标/触控板双交互模式切换、框选/抓手快切、F7网格/F3捕捉/F8正交/光斑/标注开关、缩放适配、侧栏折叠与等宽坐标
 */
const CursorCoordsBadge: React.FC = React.memo(() => {
  const cursorMm = useCursorStore((s) => s.cursorMm)
  return (
    <span
      className="hidden min-w-[116px] rounded-md border border-cad-border/70 bg-cad-bg/90 px-1.5 py-0.5 text-center font-mono text-[10px] text-cad-text lg:inline-block"
      title="当前光标实时毫米世界坐标 (SSOT)"
    >
      X:{cursorMm.x} Y:{cursorMm.y}
    </span>
  )
})
CursorCoordsBadge.displayName = 'CursorCoordsBadge'

export const BottomStatusBar: React.FC = () => {
  const [commandText, setCommandText] = useState('')
  const {
    viewport,
    inputMode,
    activeCadTool,
    gridVisible,
    osnapEnabled,
    orthoEnabled,
    beamPreviewVisible,
    annotationDisplayMode,
    leftOpen,
    rightOpen,
    activeProject,
    selectedEntityIds,
    selectedDeviceId,
    selectedDeviceIds,
    selectedCableRunId,
    activeDrawDraft,
    statusMessage,
    setInputMode,
    setActiveCadTool,
    setPlacingSkuId,
    toggleGrid,
    toggleOsnap,
    toggleOrtho,
    toggleBeamPreview,
    cycleAnnotationDisplayMode,
    setLeftOpen,
    setRightOpen,
    requestViewportFit,
    requestViewportZoom,
    clearSelection,
    runCommand
  } = useWorkbenchStore()

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F3') {
        event.preventDefault()
        toggleOsnap()
      } else if (event.key === 'F7') {
        event.preventDefault()
        toggleGrid()
      } else if (event.key === 'F8') {
        event.preventDefault()
        toggleOrtho()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [toggleGrid, toggleOsnap, toggleOrtho])

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!commandText.trim()) return
    runCommand(commandText)
    setCommandText('')
  }

  const deviceCount = selectedDeviceIds.length > 0 ? selectedDeviceIds.length : selectedDeviceId ? 1 : 0
  const hasSelection = deviceCount > 0 || selectedEntityIds.length > 0 || Boolean(selectedCableRunId)
  const selectionText = selectedCableRunId
    ? '1 段管线'
    : [
        deviceCount > 0 ? `${deviceCount} 设备` : '',
        selectedEntityIds.length > 0 ? `${selectedEntityIds.length} 图元` : ''
      ]
        .filter(Boolean)
        .join(' · ')

  return (
    <footer className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-t border-cad-border bg-cad-panel px-2.5 text-[11px]">
      {/* 左侧：CAD 命令行 + 选区徽章 + 动态提示流 */}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <form
          onSubmit={handleSubmit}
          className="flex w-40 shrink-0 items-center gap-1.5 rounded-md border border-cad-border bg-cad-bg/90 px-2 py-0.5 transition focus-within:border-cad-accent xl:w-48"
        >
          <Terminal className="h-3 w-3 shrink-0 text-cad-accent" />
          <input
            type="text"
            value={commandText}
            onChange={(e) => setCommandText(e.target.value)}
            placeholder={
              activeDrawDraft
                ? '输入毫米长度回车'
                : '命令: V / H / L / W / FIT'
            }
            className="w-full bg-transparent font-mono text-[11px] text-cad-text placeholder:text-cad-muted/70 focus:outline-none"
          />
        </form>

        {hasSelection && (
          <div className="flex shrink-0 items-center gap-1 rounded-md border border-cad-accent/40 bg-cad-accent/15 px-1.5 py-0.5 font-mono text-[10px] text-cad-accent">
            <span>已选 {selectionText}</span>
            <button
              type="button"
              onClick={clearSelection}
              className="rounded p-0.5 text-cad-accent/80 hover:bg-cad-accent/20 hover:text-cad-text"
              title="清空当前选中对象 (Esc)"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </div>
        )}

        <span className="min-w-0 flex-1 truncate text-cad-muted" title={statusMessage}>
          {statusMessage}
        </span>
      </div>

      {/* 右侧：双操作模式 + 框选/抓手 + 辅助开关群 + 缩放控制 + 侧栏折叠 + 实时坐标 */}
      <div className="tabular-nums flex shrink-0 items-center gap-1.5">
        {/* 操作模式分段器：鼠标模式 vs 触控板模式 */}
        <div
          className="flex items-center rounded-md border border-cad-border bg-cad-bg/80 p-0.5"
          role="group"
          aria-label="操作输入模式"
        >
          <button
            type="button"
            onClick={() => setInputMode('mouse')}
            className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] transition ${
              inputMode === 'mouse'
                ? 'bg-cad-accent font-semibold text-slate-950 shadow-sm'
                : 'text-cad-muted hover:text-cad-text'
            }`}
            title="鼠标模式：左键拖框选(右拖窗选/左拖交叉选) · 滚轮缩放 · 右键/中键拖动平移 · 右键短按菜单"
          >
            <Mouse className="h-3 w-3" />
            <span>鼠标</span>
          </button>
          <button
            type="button"
            onClick={() => setInputMode('trackpad')}
            className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] transition ${
              inputMode === 'trackpad'
                ? 'bg-cad-accent font-semibold text-slate-950 shadow-sm'
                : 'text-cad-muted hover:text-cad-text'
            }`}
            title="触控板模式：单指拖框选(右拖窗选/左拖交叉选) · 双指滑动平移 · 双指捏合(Ctrl+滚轮)缩放"
          >
            <Laptop className="h-3 w-3" />
            <span>触控板</span>
          </button>
        </div>

        {/* 快速工具双钮：框选 (V) / 抓手 (H) */}
        <div className="flex items-center rounded-md border border-cad-border bg-cad-bg/80 p-0.5">
          <button
            type="button"
            onClick={() => {
              setPlacingSkuId(null)
              setActiveCadTool('select')
            }}
            className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] transition ${
              activeCadTool === 'select'
                ? 'bg-sky-500/20 font-medium text-sky-300'
                : 'text-cad-muted hover:text-cad-text'
            }`}
            title="框选工具 (V)：右拖蓝框全包含窗选，左拖绿框接触即交叉选"
          >
            <MousePointer className="h-3 w-3" />
            <span className="hidden xl:inline">框选</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPlacingSkuId(null)
              setActiveCadTool('pan')
            }}
            className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] transition ${
              activeCadTool === 'pan'
                ? 'bg-sky-500/20 font-medium text-sky-300'
                : 'text-cad-muted hover:text-cad-text'
            }`}
            title="抓手工具 (H)：按住左键拖拽平移动画布"
          >
            <Hand className="h-3 w-3" />
            <span className="hidden xl:inline">抓手</span>
          </button>
        </div>

        <div className="h-3.5 w-px bg-cad-border" />

        {/* CAD 辅助状态开关群 */}
        <StatusToggleBtn
          active={gridVisible}
          label="F7 网格"
          title="显示/隐藏背景参考网格（快捷键 F7）"
          icon={<Grid className="h-3 w-3" />}
          onClick={toggleGrid}
        />
        <StatusToggleBtn
          active={osnapEnabled}
          label="F3 捕捉"
          title="切换端点/交点/中点对象捕捉（快捷键 F3）"
          onClick={toggleOsnap}
        />
        <StatusToggleBtn
          active={orthoEnabled}
          label="F8 正交"
          title="切换水平/垂直正交锁定（快捷键 F8）"
          onClick={toggleOrtho}
        />
        <StatusToggleBtn
          active={beamPreviewVisible}
          activeTone="amber"
          label="光斑"
          title="在智能展示模式下开启/关闭 2D 灯光光斑投影"
          icon={<Lightbulb className="h-3 w-3" />}
          onClick={toggleBeamPreview}
        />
        <button
          type="button"
          onClick={cycleAnnotationDisplayMode}
          className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] transition ${
            annotationDisplayMode === 'full'
              ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
              : annotationDisplayMode === 'compact'
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border-cad-border bg-cad-panelAlt text-cad-muted hover:text-cad-text'
          }`}
          title="循环切换施工标注：全显 / 精简编号 / 暂时隐藏"
        >
          <HardHat className="h-3 w-3" />
          <span>
            {annotationDisplayMode === 'full'
              ? '标注:全'
              : annotationDisplayMode === 'compact'
                ? '标注:简'
                : '标注:隐'}
          </span>
        </button>

        <div className="h-3.5 w-px bg-cad-border" />

        {/* 比例尺 + 视图缩放适配控制 */}
        <span
          className="hidden font-mono text-[10px] text-cad-muted 2xl:inline"
          title="图纸默认出图比例尺"
        >
          1:{activeProject?.project.defaultScaleDenominator ?? 100}
        </span>

        <div className="flex items-center rounded-md border border-cad-border bg-cad-bg/80 p-0.5">
          <button
            type="button"
            onClick={() => requestViewportZoom(0.8)}
            className="rounded p-0.5 text-cad-muted transition hover:bg-cad-panelAlt hover:text-cad-text"
            title="缩小画布"
          >
            <Minus className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={requestViewportFit}
            className="min-w-[38px] rounded px-1 py-0.5 text-center font-mono text-[10px] font-medium text-cad-accent transition hover:bg-cad-panelAlt"
            title="点击居中适配全部图纸与设备（命令行输入 FIT）"
          >
            {Math.round(viewport.scale * 100)}%
          </button>
          <button
            type="button"
            onClick={() => requestViewportZoom(1.25)}
            className="rounded p-0.5 text-cad-muted transition hover:bg-cad-panelAlt hover:text-cad-text"
            title="放大画布"
          >
            <Plus className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={requestViewportFit}
            className="rounded p-0.5 text-cad-muted transition hover:bg-cad-panelAlt hover:text-cad-accent"
            title="缩放居中适配全图"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
        </div>

        {/* 左右侧栏折叠快切 */}
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setLeftOpen(!leftOpen)}
            className={`rounded-md border p-1 transition ${
              leftOpen
                ? 'border-cad-border bg-cad-panelAlt text-cad-text hover:border-cad-accent'
                : 'border-cad-border/70 bg-cad-bg text-cad-muted hover:text-cad-text'
            }`}
            title={leftOpen ? '收起左侧设备与图层栏' : '展开左侧设备与图层栏'}
          >
            <PanelLeft className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => setRightOpen(!rightOpen)}
            className={`rounded-md border p-1 transition ${
              rightOpen
                ? 'border-cad-border bg-cad-panelAlt text-cad-text hover:border-cad-accent'
                : 'border-cad-border/70 bg-cad-bg text-cad-muted hover:text-cad-text'
            }`}
            title={rightOpen ? '收起右侧属性检视器' : '展开右侧属性检视器'}
          >
            <PanelRight className="h-3 w-3" />
          </button>
        </div>

        {/* 毫米世界坐标读数（独立订阅 useCursorStore，零全树重渲染） */}
        <CursorCoordsBadge />
      </div>
    </footer>
  )
}

const StatusToggleBtn: React.FC<{
  active: boolean
  label: string
  title: string
  activeTone?: 'sky' | 'amber'
  icon?: React.ReactNode
  onClick: () => void
}> = ({ active, label, title, activeTone = 'sky', icon, onClick }) => {
  const activeStyle =
    activeTone === 'amber'
      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
      : 'border-sky-500/40 bg-sky-500/15 text-sky-300'

  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] transition ${
        active
          ? activeStyle
          : 'border-cad-border bg-cad-panelAlt text-cad-muted hover:text-cad-text'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  )
}
