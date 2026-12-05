import React, { useEffect } from 'react'
import { CadWorkspaceCanvas } from '@renderer/canvas/CadWorkspaceCanvas'
import { captureStagePngDataUrl } from '@renderer/canvas/canvasExportBridge'
import { BottomStatusBar } from '@renderer/components/BottomStatusBar'
import { CommandPaletteModal } from '@renderer/components/CommandPaletteModal'
import { DeleteDeviceGuardModal } from '@renderer/components/DeleteDeviceGuardModal'
import { EngineeringAuditModal } from '@renderer/components/EngineeringAuditModal'
import { ExportHandoverModal } from '@renderer/components/ExportHandoverModal'
import { ExportToast } from '@renderer/components/ExportToast'
import { FloorModal } from '@renderer/components/FloorModal'
import { HydropowerBomModal } from '@renderer/components/HydropowerBomModal'
import { ImportUnderlayModal } from '@renderer/components/ImportUnderlayModal'
import { LeftSidebar } from '@renderer/components/LeftSidebar'
import { ProductCatalogModal } from '@renderer/components/ProductCatalogModal'
import { ProjectModal } from '@renderer/components/ProjectModal'
import { QuickGuideModal } from '@renderer/components/QuickGuideModal'
import { RightInspector } from '@renderer/components/RightInspector'
import { TopToolbar } from '@renderer/components/TopToolbar'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/**
 * 5 区固定布局主工作台（严格遵循规则 05）
 * 1. 顶部工具栏 (44px)
 * 2. 左侧上下文工具栏 (260px 可折叠)
 * 3. 中央双模式 Konva 画布 (弹性占满)
 * 4. 右侧属性检视器 (300px 可折叠)
 * 5. 底部命令与状态栏 (28px)
 */
export const App: React.FC = () => {
  const {
    theme,
    initApp,
    exportCanvasPng,
    setStatusMessage,
    commandPaletteOpen,
    setCommandPaletteOpen
  } = useWorkbenchStore()

  useEffect(() => {
    void initApp()
  }, [initApp])

  // 全局绑定 Ctrl+K / Cmd+K 呼出快速命令与设备搜索面板
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCommandPaletteOpen(!commandPaletteOpen)
      }
    }
    window.addEventListener('keydown', onGlobalKey)
    return () => window.removeEventListener('keydown', onGlobalKey)
  }, [commandPaletteOpen, setCommandPaletteOpen])

  const handleExportPngFromCanvas = () => {
    const dataUrl = captureStagePngDataUrl()
    if (!dataUrl) {
      setStatusMessage('请先切换至 2D CAD 或智能展示画布后再导出 PNG')
      return
    }
    void exportCanvasPng(dataUrl)
  }

  return (
    <div
      data-theme={theme}
      className="flex h-screen w-screen flex-col overflow-hidden bg-cad-bg text-cad-text"
    >
      <TopToolbar />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <LeftSidebar />
        <CadWorkspaceCanvas />
        <RightInspector />
      </div>
      <BottomStatusBar />
      <ProjectModal />
      <ImportUnderlayModal />
      <FloorModal />
      <ProductCatalogModal />
      <DeleteDeviceGuardModal />
      <ExportHandoverModal onExportPngFromCanvas={handleExportPngFromCanvas} />
      <HydropowerBomModal />
      <EngineeringAuditModal />
      <CommandPaletteModal />
      <QuickGuideModal />
      <ExportToast />
    </div>
  )
}

export default App
