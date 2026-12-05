import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { OdaSettings } from '../../shared/types/domain'

/**
 * 可选外置 ODA File Converter 适配器（严禁静默静态链接 GPLv3 LibreDWG）
 * - 将导出的标准 .dxf 转换为 AutoCAD .dwg 格式
 * - 设置保存在 userDataDir/settings.json
 */

export function loadOdaSettings(userDataDir: string): OdaSettings {
  const filePath = path.join(userDataDir, 'settings.json')
  if (!fs.existsSync(filePath)) {
    return { odaConverterPath: null }
  }
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<OdaSettings>
    return {
      odaConverterPath:
        typeof raw.odaConverterPath === 'string' && raw.odaConverterPath.trim()
          ? raw.odaConverterPath.trim()
          : null
    }
  } catch {
    return { odaConverterPath: null }
  }
}

export function saveOdaSettings(
  userDataDir: string,
  odaConverterPath: string | null
): OdaSettings {
  const filePath = path.join(userDataDir, 'settings.json')
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const normalized = odaConverterPath?.trim() ? odaConverterPath.trim() : null
  const next: OdaSettings = { odaConverterPath: normalized }
  fs.writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf8')
  return next
}

/**
 * 调用本地外置 ODA File Converter CLI 将 DXF 内容转换为 DWG 文件
 */
export async function convertDxfToDwgViaOda(params: {
  odaConverterPath: string | null
  dxfContent: string
  targetDwgPath: string
}): Promise<{ dwgPath: string; byteSize: number }> {
  const exePath = params.odaConverterPath?.trim()
  if (!exePath) {
    throw new Error(
      '尚未配置本机 ODA File Converter 可执行文件路径；请先在导出设置中指定 ODAFileConverter 路径，或直接使用已导出的标准 .dxf 文件'
    )
  }

  if (!fs.existsSync(exePath)) {
    throw new Error(`指定的 ODA File Converter 路径不存在：${exePath}`)
  }

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'shds-oda-'))
  const inDir = path.join(tempRoot, 'in')
  const outDir = path.join(tempRoot, 'out')
  fs.mkdirSync(inDir, { recursive: true })
  fs.mkdirSync(outDir, { recursive: true })

  const baseName = path.basename(params.targetDwgPath, path.extname(params.targetDwgPath))
  const tempDxfPath = path.join(inDir, `${baseName}.dxf`)
  const tempOutDwgPath = path.join(outDir, `${baseName}.dwg`)
  fs.writeFileSync(tempDxfPath, params.dxfContent, 'utf8')

  try {
    // ODA CLI 参数格式: <InputFolder> <OutputFolder> <ACADVersion> <OutputType> <Recurse> <Audit>
    await new Promise<void>((resolve, reject) => {
      execFile(
        exePath,
        [inDir, outDir, 'ACAD2018', 'DWG', '0', '1'],
        { timeout: 30000 },
        (err) => {
          if (err) {
            reject(new Error(`ODA File Converter 执行失败：${err.message}`))
          } else {
            resolve()
          }
        }
      )
    })

    if (!fs.existsSync(tempOutDwgPath)) {
      throw new Error('ODA 转换未生成目标 .dwg 文件，请检查 ODA 版本及权限')
    }

    fs.mkdirSync(path.dirname(params.targetDwgPath), { recursive: true })
    fs.copyFileSync(tempOutDwgPath, params.targetDwgPath)
    const stat = fs.statSync(params.targetDwgPath)
    return { dwgPath: params.targetDwgPath, byteSize: stat.size }
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true })
  }
}
