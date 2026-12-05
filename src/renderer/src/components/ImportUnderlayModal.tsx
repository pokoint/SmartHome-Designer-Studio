import React, { useEffect, useState } from 'react'
import { FileUp, Layers, Lock, X } from 'lucide-react'
import { getPdfPageCount } from '@renderer/canvas/useUnderlayImages'
import { useModalEscape } from '@renderer/components/ui/UiPrimitives'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'
import type { DxfImportMode } from '@shared/types/domain'

/**
 * 导入底图弹窗（支持 PNG / JPG / SVG / 多页 PDF 选页 / DXF 参考或可编辑导入）
 */
export const ImportUnderlayModal: React.FC = () => {
  const {
    importModalOpen,
    setImportModalOpen,
    importUnderlay,
    isLoading,
    errorMessage
  } = useWorkbenchStore()

  useModalEscape(importModalOpen, () => setImportModalOpen(false))

  const [pickedFile, setPickedFile] = useState<{
    filePath: string
    fileName: string
    ext: string
    byteSize: number
  } | null>(null)
  const [pdfPageCount, setPdfPageCount] = useState<number>(1)
  const [pdfPageNumber, setPdfPageNumber] = useState<number>(1)
  // 默认作为锁定参考底图：完整渲染全部图块/门窗/标注且不卡顿，最适合直接放设备与画线
  const [dxfImportMode, setDxfImportMode] = useState<DxfImportMode>('reference')
  const [customName, setCustomName] = useState('')

  useEffect(() => {
    if (!importModalOpen) {
      setPickedFile(null)
      setCustomName('')
      setPdfPageCount(1)
      setPdfPageNumber(1)
    }
  }, [importModalOpen])

  if (!importModalOpen) return null

  const handlePickFile = async () => {
    if (!window.api) return
    const res = await window.api.underlay.pickFile()
    if (!res.ok || !res.data) return

    setPickedFile({
      filePath: res.data.filePath,
      fileName: res.data.fileName,
      ext: res.data.ext,
      byteSize: res.data.byteSize
    })
    setCustomName(res.data.fileName)
    setPdfPageNumber(1)

    if (res.data.ext === '.pdf' && res.data.previewBase64) {
      try {
        const count = await getPdfPageCount(res.data.previewBase64)
        setPdfPageCount(Math.max(1, count))
      } catch {
        setPdfPageCount(1)
      }
    } else {
      setPdfPageCount(1)
    }
  }

  const handleConfirmImport = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!pickedFile) return

    const ok = await importUnderlay({
      filePath: pickedFile.filePath,
      fileName: pickedFile.fileName,
      pdfPageNumber,
      dxfImportMode,
      name: customName.trim() || pickedFile.fileName
    })

    if (ok) {
      setPickedFile(null)
      setCustomName('')
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) setImportModalOpen(false)
      }}
    >
      <div className="glass-modal animate-modal-in w-full max-w-lg overflow-hidden rounded-xl border border-cad-border/80 shadow-2xl">
        <div className="flex items-center justify-between border-b border-cad-border/70 bg-cad-panelAlt/40 px-4 py-3">
          <h3 className="text-xs font-semibold text-cad-text">
            导入户型底图 / CAD 图纸（PNG / JPG / SVG / PDF / DXF）
          </h3>
          <button
            type="button"
            onClick={() => setImportModalOpen(false)}
            className="btn-ghost rounded-lg p-1.5 text-cad-muted hover:text-cad-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {errorMessage && (
          <div className="mx-4 mt-3 rounded border border-cad-danger/50 bg-cad-danger/10 px-3 py-2 text-xs text-cad-danger">
            {errorMessage}
          </div>
        )}

        <form onSubmit={handleConfirmImport} className="space-y-4 p-4 text-xs">
          {/* 文件选择框 */}
          <div className="rounded border border-dashed border-cad-border bg-cad-bg/60 p-4 text-center">
            {pickedFile ? (
              <div className="space-y-1">
                <div className="font-semibold text-cad-accent">{pickedFile.fileName}</div>
                <div className="font-mono text-[11px] text-cad-muted">
                  体积：{(pickedFile.byteSize / 1024).toFixed(1)} KB · 格式：{pickedFile.ext.toUpperCase()}
                </div>
                <button
                  type="button"
                  onClick={() => void handlePickFile()}
                  className="mt-2 rounded border border-cad-border px-3 py-1 text-[11px] text-cad-text hover:border-cad-accent"
                >
                  重新选择文件
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handlePickFile()}
                className="inline-flex items-center gap-2 rounded bg-cad-accent px-4 py-2 font-semibold text-slate-950 transition hover:brightness-110"
              >
                <FileUp className="h-4 w-4" />
                <span>浏览本地图纸文件（最大 50MB）</span>
              </button>
            )}
          </div>

          {pickedFile && (
            <>
              <div>
                <label className="mb-1 block text-cad-muted">底图显示名称</label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  className="w-full rounded border border-cad-border bg-cad-bg px-3 py-1.5 text-xs text-cad-text focus:border-cad-accent focus:outline-none"
                />
              </div>

              {/* PDF 选页控制 */}
              {pickedFile.ext === '.pdf' && (
                <div>
                  <label className="mb-1 block text-cad-muted">
                    PDF 页码选择（共 {pdfPageCount} 页）
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={pdfPageCount}
                      value={pdfPageNumber}
                      onChange={(e) =>
                        setPdfPageNumber(
                          Math.min(pdfPageCount, Math.max(1, Number(e.target.value) || 1))
                        )
                      }
                      className="w-24 rounded border border-cad-border bg-cad-bg px-2.5 py-1.5 font-mono text-xs text-cad-text focus:border-cad-accent focus:outline-none"
                    />
                    <span className="text-[11px] text-cad-muted">
                      将高清渲染第 {pdfPageNumber} 页作为描图底图
                    </span>
                  </div>
                </div>
              )}

              {/* DXF 导入策略选择 */}
              {pickedFile.ext === '.dxf' && (
                <div className="space-y-2">
                  <div className="text-cad-muted">DXF 导入模式</div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDxfImportMode('reference')}
                      className={`rounded border p-2.5 text-left transition ${
                        dxfImportMode === 'reference'
                          ? 'border-cad-accent bg-cad-accent/15 text-cad-text'
                          : 'border-cad-border bg-cad-bg text-cad-muted'
                      }`}
                    >
                      <div className="mb-1 flex items-center gap-1.5 font-semibold">
                        <Lock className="h-3.5 w-3.5 text-cad-warning" />
                        <span>推荐：锁定完整底图</span>
                      </div>
                      <p className="text-[11px] leading-snug opacity-80">
                        高速完整渲染全部图块/门窗/文字，不易误删原图，适合直接点选布置设备。
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDxfImportMode('editable')}
                      className={`rounded border p-2.5 text-left transition ${
                        dxfImportMode === 'editable'
                          ? 'border-cad-accent bg-cad-accent/15 text-cad-text'
                          : 'border-cad-border bg-cad-bg text-cad-muted'
                      }`}
                    >
                      <div className="mb-1 flex items-center gap-1.5 font-semibold">
                        <Layers className="h-3.5 w-3.5 text-cad-accent" />
                        <span>转为可编辑 CAD 图元</span>
                      </div>
                      <p className="text-[11px] leading-snug opacity-80">
                        导入并保留原生图层，可自由隐藏各图层及修补墙体。
                      </p>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setImportModalOpen(false)}
              className="rounded border border-cad-border px-3 py-1.5 text-cad-muted hover:text-cad-text"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!pickedFile || isLoading}
              className="rounded bg-cad-accent px-4 py-1.5 font-semibold text-slate-950 transition hover:brightness-110 disabled:opacity-50"
            >
              {isLoading ? '解析导入中...' : '确认导入到当前楼层'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
