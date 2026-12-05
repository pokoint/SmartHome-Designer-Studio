import { useEffect, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { CadEntityGeometry, CadEntityStyle, CadEntityType, DrawingUnderlayRecord } from '@shared/types/domain'

/**
 * 离线 PDF / 图片 / 参考 DXF 底图渲染加载器
 * - 使用本地打包的 pdf.worker.min.mjs，完全离线零外网请求
 */
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export interface RenderedUnderlayItem {
  drawing: DrawingUnderlayRecord
  imageElement: HTMLImageElement | HTMLCanvasElement | null
  widthPx: number
  heightPx: number
  /** 若为只读 DXF 参考底图，保存其解析后的图元 */
  referenceDxfEntities?: Array<{
    layerName: string
    entityType: CadEntityType
    geometry: CadEntityGeometry
    style: CadEntityStyle
  }>
  boundsMm?: {
    minX: number
    minY: number
    maxX: number
    maxY: number
  } | null
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64)
  const len = binary.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

/** 读取本地 PDF 文件总页数，用于导入选页弹窗 */
export async function getPdfPageCount(base64: string): Promise<number> {
  const data = base64ToUint8Array(base64)
  const loadingTask = pdfjsLib.getDocument({ data })
  const pdf = await loadingTask.promise
  const total = pdf.numPages
  await pdf.destroy()
  return total
}

/** 将 PDF 指定页渲染为离屏高清 Canvas */
async function renderPdfPageToCanvas(
  base64: string,
  pageNumber: number
): Promise<HTMLCanvasElement> {
  const data = base64ToUint8Array(base64)
  const loadingTask = pdfjsLib.getDocument({ data })
  const pdf = await loadingTask.promise
  const safePage = Math.min(Math.max(1, pageNumber), pdf.numPages)
  const page = await pdf.getPage(safePage)
  const viewport = page.getViewport({ scale: 2 })

  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  const ctx = canvas.getContext('2d')
  if (ctx) {
    await page.render({ canvasContext: ctx, viewport }).promise
  }
  await pdf.destroy()
  return canvas
}

/** 加载 HTMLImageElement */
function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('底图图片解码失败'))
    img.src = dataUrl
  })
}

/**
 * React Hook：自动监听当前楼层 drawings 列表并异步加载可渲染的 Konva 图像或参考 DXF 矢量
 */
export function useUnderlayImages(drawings: readonly DrawingUnderlayRecord[]): RenderedUnderlayItem[] {
  const [items, setItems] = useState<RenderedUnderlayItem[]>([])

  useEffect(() => {
    let cancelled = false

    async function loadAll() {
      if (!window.api || drawings.length === 0) {
        setItems([])
        return
      }

      const loaded: RenderedUnderlayItem[] = []
      for (const drawing of drawings) {
        if (!drawing.mediaAssetId) continue
        // 已解锁转为可编辑图元的 DXF 由第 3 层矢量渲染，无需重复 IPC 读取原始大资产
        if (drawing.drawingType === 'dxf_unlocked') continue
        const res = await window.api.underlay.readAsset({
          mediaAssetId: drawing.mediaAssetId
        })
        if (!res.ok || cancelled) continue

        const asset = res.data
        if (asset.assetKind === 'underlay_image') {
          try {
            const dataUrl = `data:${asset.mimeType};base64,${asset.contentBase64}`
            const img = await loadImageFromDataUrl(dataUrl)
            loaded.push({
              drawing,
              imageElement: img,
              widthPx: img.naturalWidth || img.width || 1000,
              heightPx: img.naturalHeight || img.height || 800
            })
          } catch {
            // 忽略单个损坏图片，保持其余图层正常渲染
          }
        } else if (asset.assetKind === 'underlay_pdf') {
          try {
            const canvas = await renderPdfPageToCanvas(
              asset.contentBase64,
              drawing.pdfPageNumber
            )
            loaded.push({
              drawing,
              imageElement: canvas,
              widthPx: canvas.width,
              heightPx: canvas.height
            })
          } catch {
            // 忽略单个损坏 PDF
          }
        } else if (
          asset.assetKind === 'underlay_dxf' &&
          drawing.drawingType === 'dxf_reference' &&
          asset.parsedDxf
        ) {
          loaded.push({
            drawing,
            imageElement: null,
            widthPx: 0,
            heightPx: 0,
            referenceDxfEntities: asset.parsedDxf.entities,
            boundsMm: asset.parsedDxf.boundsMm
          })
        }
      }

      if (!cancelled) {
        setItems(loaded)
      }
    }

    void loadAll()
    return () => {
      cancelled = true
    }
  }, [drawings])

  return items
}
