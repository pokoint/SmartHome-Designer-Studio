import React from 'react'
import { AlertTriangle, Trash2, X } from 'lucide-react'
import { useModalEscape } from '@renderer/components/ui/UiPrimitives'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/**
 * 删除防呆拦截弹窗（规则 05：所有破坏性操作删除被回路/线缆/网络引用的设备时必须弹出影响清单确认）
 */
export const DeleteDeviceGuardModal: React.FC = () => {
  const { pendingDeleteGuard, cancelDeleteGuard, confirmForceDeleteDevice } =
    useWorkbenchStore()

  useModalEscape(Boolean(pendingDeleteGuard), cancelDeleteGuard)

  if (!pendingDeleteGuard) return null

  const { device, impact } = pendingDeleteGuard

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) cancelDeleteGuard()
      }}
    >
      <div className="glass-modal animate-modal-in w-full max-w-md overflow-hidden rounded-xl border border-cad-danger/60 shadow-2xl">
        <div className="flex items-center justify-between border-b border-cad-border/70 bg-cad-danger/10 px-4 py-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-cad-danger">
            <AlertTriangle className="h-4 w-4" />
            <span>删除设备影响确认（防误删保护）</span>
          </div>
          <button
            type="button"
            onClick={cancelDeleteGuard}
            className="btn-ghost rounded-lg p-1.5 text-cad-muted hover:text-cad-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs">
          <p className="text-cad-text">
            设备{' '}
            <span className="font-mono font-semibold text-cad-accent">
              {device.deviceCode} ({device.label})
            </span>{' '}
            当前已被以下工程数据引用：
          </p>

          <ul className="space-y-1.5 rounded border border-cad-danger/40 bg-cad-danger/10 p-3 text-[11px] text-cad-text">
            {impact.summaryLines.map((line, idx) => (
              <li key={idx}>• {line}</li>
            ))}
          </ul>

          <p className="text-[11px] text-cad-muted">
            点击“确认强制删除”将同步清理关联的开关控制绑定与网络链路，请确认是否继续。
          </p>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={cancelDeleteGuard}
              className="rounded border border-cad-border px-3 py-1.5 text-cad-text hover:border-cad-accent"
            >
              取消（保留设备）
            </button>
            <button
              type="button"
              onClick={() => void confirmForceDeleteDevice()}
              className="flex items-center gap-1 rounded bg-cad-danger px-3 py-1.5 font-semibold text-white hover:brightness-110"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>确认强制删除</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
