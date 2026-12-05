import React from 'react'
import { AlertCircle, CheckCircle2, FolderOpen, Loader2, X } from 'lucide-react'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/**
 * 右下角非阻塞导出进度与完成提示 Toast（玻璃拟态 + 左侧状态色条 + 一键定位文件）
 */
export const ExportToast: React.FC = () => {
  const { exportToast, dismissExportToast, showFileInFolder } = useWorkbenchStore()

  if (!exportToast || !exportToast.visible) return null

  const barColor =
    exportToast.status === 'success'
      ? 'bg-emerald-400'
      : exportToast.status === 'error'
        ? 'bg-rose-400'
        : 'bg-sky-400'

  return (
    <div className="glass-hud animate-float-up fixed bottom-10 right-4 z-50 w-80 overflow-hidden rounded-xl text-xs">
      <div className="flex">
        <div className={`w-1 shrink-0 ${barColor}`} />
        <div className="flex-1 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-cad-text">
              {exportToast.status === 'running' && (
                <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
              )}
              {exportToast.status === 'success' && (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              )}
              {exportToast.status === 'error' && (
                <AlertCircle className="h-4 w-4 text-rose-400" />
              )}
              <span className="truncate">{exportToast.title}</span>
            </div>
            <button
              type="button"
              onClick={dismissExportToast}
              className="rounded p-0.5 text-cad-muted transition hover:bg-cad-panelAlt hover:text-cad-text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <p className="mt-1.5 text-[11px] leading-relaxed text-cad-muted">
            {exportToast.detail}
          </p>

          {exportToast.savedPath && (
            <div className="mt-2.5 flex justify-end">
              <button
                type="button"
                onClick={() => void showFileInFolder(exportToast.savedPath!)}
                className="flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-500/15 px-2.5 py-1 text-[11px] font-medium text-sky-300 transition hover:bg-sky-500/25"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>打开所在文件夹</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
