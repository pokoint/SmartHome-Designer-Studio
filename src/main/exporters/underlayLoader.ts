import { eq } from 'drizzle-orm'
import type {
  CadEntityGeometry,
  CadEntityStyle,
  FloorWorkspaceData
} from '../../shared/types/domain'
import type { AppDatabase } from '../db/client'
import { mediaAssets } from '../db/schema'
import { decodeDxfBuffer, parseDxfContent } from '../parsers/dxfConverter'
import { readArchivedMediaBuffer } from '../services/mediaArchive'

/**
 * 施工图导出专用底图加载器（同时支持参考 DXF 矢量底图与 PNG/JPG 图片底图）
 */

export interface ExportUnderlayVectorItem {
  layerName: string
  geometry: CadEntityGeometry
  style: CadEntityStyle
}

export interface ExportUnderlayImageItem {
  name: string
  mimeType: string
  buffer: Buffer
  widthPx: number
  heightPx: number
  originOffsetXMm: number
  originOffsetYMm: number
  scaleMmPerPx: number
  opacity: number
}

export interface ExportUnderlayPayload {
  vectors: ExportUnderlayVectorItem[]
  images: ExportUnderlayImageItem[]
}

/** 纯二进制解析 PNG / JPEG 宽高像素，避免引入外部图像库即可精确按比例映射毫米尺寸 */
export function readImageDimensionsPx(buf: Buffer): { width: number; height: number } {
  // PNG 签名与 IHDR 块（第 16~23 字节为宽高 uint32BE）
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    const width = buf.readUInt32BE(16)
    const height = buf.readUInt32BE(20)
    if (width > 0 && height > 0) return { width, height }
  }

  // JPEG SOF0 / SOF2 帧头扫描
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) break
      const marker = buf[offset + 1]
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        const height = buf.readUInt16BE(offset + 5)
        const width = buf.readUInt16BE(offset + 7)
        if (width > 0 && height > 0) return { width, height }
        break
      }
      const segLen = buf.readUInt16BE(offset + 2)
      if (segLen < 2) break
      offset += 2 + segLen
    }
  }

  return { width: 1600, height: 1200 }
}

/**
 * 加载楼层全部关联底图资源（参考 DXF 展开为矢量图元 + PNG/JPG 读取原始像素与校准比例）
 */
export function loadFloorExportUnderlays(
  db: AppDatabase,
  assetsRootDir: string,
  workspace: FloorWorkspaceData
): ExportUnderlayPayload {
  const vectors: ExportUnderlayVectorItem[] = []
  const images: ExportUnderlayImageItem[] = []

  for (const drawing of workspace.drawings) {
    if (!drawing.mediaAssetId) continue
    const asset = db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, drawing.mediaAssetId))
      .get()
    if (!asset) continue

    let buf: Buffer
    try {
      buf = readArchivedMediaBuffer(assetsRootDir, asset.relativePath)
    } catch {
      continue
    }

    if (asset.assetKind === 'underlay_dxf' && drawing.drawingType === 'dxf_reference') {
      try {
        const parsed = parseDxfContent(decodeDxfBuffer(buf))
        for (const ent of parsed.entities) {
          vectors.push({
            layerName: ent.layerName,
            geometry: ent.geometry,
            style: ent.style
          })
        }
      } catch {
        // 忽略单个损坏参考底图，保持主导出流程稳定
      }
    } else if (
      asset.assetKind === 'underlay_image' &&
      (asset.mimeType.includes('png') ||
        asset.mimeType.includes('jpeg') ||
        asset.mimeType.includes('jpg'))
    ) {
      const dims = readImageDimensionsPx(buf)
      images.push({
        name: drawing.name,
        mimeType: asset.mimeType,
        buffer: buf,
        widthPx: dims.width,
        heightPx: dims.height,
        originOffsetXMm: drawing.originOffsetXMm,
        originOffsetYMm: drawing.originOffsetYMm,
        scaleMmPerPx: drawing.scaleMmPerPx,
        opacity: drawing.opacity
      })
    }
  }

  return { vectors, images }
}
