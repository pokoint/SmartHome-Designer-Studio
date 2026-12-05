import React, { useEffect } from 'react'
import { X } from 'lucide-react'

/**
 * 统一设计系统基础 UI 原语（UiPrimitives）
 * 遵循现代开源专业工作台美学，保持简洁统一与低视觉噪音
 */

/** 统一弹窗 Esc 键关闭辅助 Hook（使用捕获/冒泡并阻断事件穿透至底层画布） */
export function useModalEscape(open: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, onClose])
}

export const ModalShell: React.FC<{
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  icon?: React.ReactNode
  maxWidthClass?: string
  footer?: React.ReactNode
  children: React.ReactNode
}> = ({
  open,
  onClose,
  title,
  subtitle,
  icon,
  maxWidthClass = 'max-w-2xl',
  footer,
  children
}) => {
  useModalEscape(open, onClose)
  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`glass-modal animate-modal-in flex max-h-[88vh] w-full flex-col overflow-hidden rounded-xl text-xs ${maxWidthClass}`}
      >
        <div className="flex items-center justify-between border-b border-cad-border/80 bg-cad-panel/60 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && (
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cad-accent/15 text-cad-accent">
                {icon}
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold text-cad-text">{title}</div>
              {subtitle && (
                <div className="truncate text-[11px] text-cad-muted">{subtitle}</div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-cad-muted transition hover:bg-cad-panelAlt hover:text-cad-text"
            title="关闭弹窗 (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">{children}</div>

        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-cad-border/80 bg-cad-panel/50 px-4 py-2.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}

export const SectionHeader: React.FC<{
  title: string
  right?: React.ReactNode
  icon?: React.ReactNode
}> = ({ title, right, icon }) => (
  <div className="mb-2 flex items-center justify-between gap-2">
    <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-cad-muted">
      {icon}
      <span>{title}</span>
    </div>
    {right}
  </div>
)

export type BadgeTone = 'cyan' | 'emerald' | 'amber' | 'rose' | 'fuchsia' | 'slate'

const TONE_CLASS: Record<BadgeTone, string> = {
  cyan: 'border-sky-500/35 bg-sky-500/15 text-sky-300',
  emerald: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
  amber: 'border-amber-500/35 bg-amber-500/15 text-amber-300',
  rose: 'border-rose-500/35 bg-rose-500/15 text-rose-300',
  fuchsia: 'border-fuchsia-500/35 bg-fuchsia-500/15 text-fuchsia-300',
  slate: 'border-cad-border bg-cad-panelAlt text-cad-muted'
}

export const StatusBadge: React.FC<{
  tone?: BadgeTone
  children: React.ReactNode
  className?: string
}> = ({ tone = 'slate', children, className = '' }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${TONE_CLASS[tone]} ${className}`}
  >
    {children}
  </span>
)

export const KbdHint: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className="inline-flex items-center rounded border border-cad-border bg-cad-bg/90 px-1.5 py-0.5 font-mono text-[10px] font-medium text-cad-muted shadow-inner">
    {children}
  </kbd>
)

export const ProgressBar: React.FC<{
  value: number
  max: number
  tone?: 'cyan' | 'emerald' | 'amber' | 'rose'
  heightClass?: string
}> = ({ value, max, tone = 'cyan', heightClass = 'h-1.5' }) => {
  const safeMax = Math.max(0.001, max)
  const ratio = Math.min(100, Math.max(0, (value / safeMax) * 100))
  const barColor =
    ratio > 95 || tone === 'rose'
      ? 'bg-rose-400'
      : ratio > 78 || tone === 'amber'
        ? 'bg-amber-400'
        : tone === 'emerald'
          ? 'bg-emerald-400'
          : 'bg-sky-400'

  return (
    <div className={`w-full overflow-hidden rounded-full bg-cad-bg ${heightClass}`}>
      <div
        className={`h-full rounded-full transition-all duration-300 ${barColor}`}
        style={{ width: `${ratio}%` }}
      />
    </div>
  )
}
