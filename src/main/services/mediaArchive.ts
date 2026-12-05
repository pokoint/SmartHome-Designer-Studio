import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

/**
 * 底图文件安全校验与 SHA-256 归档服务（严格遵循规则 01）
 * - 允许扩展名：.png / .jpg / .jpeg / .svg / .pdf / .dxf
 * - 体积上限：50MB
 * - 文件头魔数校验：防止伪造扩展名文件导入
 * - 归档路径：统一使用 path.join / path.resolve，兼容 Windows 长路径与反斜杠
 */

/** 最大允许导入体积：50 MB */
export const MAX_UNDERLAY_BYTES = 50 * 1024 * 1024

export interface ArchivedMediaInfo {
  assetKind: 'underlay_image' | 'underlay_pdf' | 'underlay_dxf'
  originalName: string
  mimeType: string
  sha256: string
  relativePath: string
  byteSize: number
  /** 解码后的原始字节 Buffer */
  buffer: Buffer
}

const ALLOWED_EXT_MAP: Record<
  string,
  { assetKind: ArchivedMediaInfo['assetKind']; mimeType: string }
> = {
  '.png': { assetKind: 'underlay_image', mimeType: 'image/png' },
  '.jpg': { assetKind: 'underlay_image', mimeType: 'image/jpeg' },
  '.jpeg': { assetKind: 'underlay_image', mimeType: 'image/jpeg' },
  '.svg': { assetKind: 'underlay_image', mimeType: 'image/svg+xml' },
  '.pdf': { assetKind: 'underlay_pdf', mimeType: 'application/pdf' },
  '.dxf': { assetKind: 'underlay_dxf', mimeType: 'application/dxf' }
}

/** 校验文件头特征，防止扩展名伪装 */
function validateFileSignature(ext: string, buffer: Buffer): void {
  if (buffer.length === 0) {
    throw new Error('导入的文件为空，无法识别')
  }

  if (ext === '.png') {
    const sig = buffer.subarray(0, 8)
    const expected = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    if (!sig.equals(expected)) {
      throw new Error('文件头不符合 PNG 图片格式，请确认文件未损坏')
    }
    return
  }

  if (ext === '.jpg' || ext === '.jpeg') {
    if (buffer.length < 3 || buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) {
      throw new Error('文件头不符合 JPG/JPEG 图片格式')
    }
    return
  }

  if (ext === '.pdf') {
    const head = buffer.subarray(0, 5).toString('ascii')
    if (head !== '%PDF-') {
      throw new Error('文件头不符合 PDF 文档格式')
    }
    return
  }

  if (ext === '.svg') {
    const headText = buffer.subarray(0, 1024).toString('utf8').toLowerCase()
    if (!headText.includes('<svg')) {
      throw new Error('文件内容未包含有效的 <svg> 标签')
    }
    return
  }

  if (ext === '.dxf') {
    const headText = buffer.subarray(0, 4096).toString('utf8')
    if (!headText.includes('SECTION') && !headText.includes('EOF')) {
      throw new Error('文件内容不符合 ASCII DXF 规范（如果是 DWG 文件请先在 CAD 中另存为 DXF）')
    }
  }
}

/**
 * 校验并按 SHA-256 归档底图文件到本地资产目录
 */
export function archiveUnderlayBuffer(params: {
  assetsRootDir: string
  projectId: string
  originalName: string
  buffer: Buffer
}): ArchivedMediaInfo {
  const { assetsRootDir, projectId, originalName, buffer } = params

  if (buffer.length > MAX_UNDERLAY_BYTES) {
    throw new Error('导入文件体积超过 50MB 上限，请压缩或拆分后再试')
  }

  const ext = path.extname(originalName).toLowerCase()
  const spec = ALLOWED_EXT_MAP[ext]
  if (!spec) {
    throw new Error(
      `不支持的文件类型 (${ext || '未知'})，目前仅支持 PNG / JPG / SVG / PDF / DXF`
    )
  }

  validateFileSignature(ext, buffer)

  const sha256 = createHash('sha256').update(buffer).digest('hex')
  // 安全清洗 projectId 防止目录穿越
  const safeProjectFolder = projectId.replace(/[^a-zA-Z0-9_-]/g, '_')
  const fileName = `${sha256}${ext}`
  const relativePath = path.join(safeProjectFolder, fileName)
  const targetAbsPath = path.resolve(assetsRootDir, relativePath)

  // 确认目标路径严格位于 assetsRootDir 之内
  const resolvedRoot = path.resolve(assetsRootDir)
  if (!targetAbsPath.startsWith(resolvedRoot + path.sep)) {
    throw new Error('非法的资源存储路径')
  }

  fs.mkdirSync(path.dirname(targetAbsPath), { recursive: true })
  if (!fs.existsSync(targetAbsPath)) {
    fs.writeFileSync(targetAbsPath, buffer)
  }

  return {
    assetKind: spec.assetKind,
    originalName: path.basename(originalName),
    mimeType: spec.mimeType,
    sha256,
    relativePath,
    byteSize: buffer.length,
    buffer
  }
}

/**
 * 安全读取本地已归档的底图文件字节内容
 */
export function readArchivedMediaBuffer(assetsRootDir: string, relativePath: string): Buffer {
  const resolvedRoot = path.resolve(assetsRootDir)
  const targetAbsPath = path.resolve(resolvedRoot, relativePath)

  if (!targetAbsPath.startsWith(resolvedRoot + path.sep)) {
    throw new Error('非法资源访问路径')
  }
  if (!fs.existsSync(targetAbsPath)) {
    throw new Error('底图资源文件在本地磁盘上缺失')
  }

  return fs.readFileSync(targetAbsPath)
}
