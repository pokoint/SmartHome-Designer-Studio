import fs from 'node:fs'
import path from 'node:path'
import { generateRoleHandoverDrafts } from '../../shared/engineering/handover'
import type {
  CreateHandoverTaskInput,
  ExportFloorDeliveryInput,
  ExportPngInput,
  ExportProjectDeliveryInput,
  ImportShdsInput,
  UpdateHandoverStatusInput
} from '../../shared/ipc/schemas'
import type {
  ConstructionTaskRecord,
  ExportDeliveryResult,
  FloorWorkspaceData,
  OdaSettings,
  ShdsImportResult
} from '../../shared/types/domain'
import type { AppDatabase } from '../db/client'
import { getFloorWorkspaceRecord } from '../db/repositories/floorWorkspaceRepo'
import {
  createHandoverTaskRecord,
  deleteHandoverTaskRecord,
  listHandoverTasksRecord,
  replaceAutoHandoverTasksRecord,
  updateHandoverStatusRecord
} from '../db/repositories/handoverRepo'
import { openProjectRecord } from '../db/repositories/projectRepo'
import { buildDeliveryExcelBuffer } from '../exporters/excelExporter'
import { exportDxfAsync } from '../exporters/exportDxfAsync'
import {
  convertDxfToDwgViaOda,
  loadOdaSettings,
  saveOdaSettings
} from '../exporters/odaAdapter'
import { buildFloorPdfBuffer } from '../exporters/pdfExporter'
import { buildShdsArchiveBuffer, importShdsArchiveBuffer } from '../exporters/shdsArchive'
import { buildFloorSvgString } from '../exporters/svgExporter'
import { loadFloorExportUnderlays } from '../exporters/underlayLoader'
import { AppServiceError } from './projectService'

/**
 * 施工交底中心与全套离线文件导出/归档服务
 */
export class DeliveryService {
  constructor(
    private readonly db: AppDatabase,
    private readonly userDataDir: string,
    private readonly assetsRootDir: string
  ) {}

  private loadProjectAndWorkspaces(projectId: string) {
    const projectDetail = openProjectRecord(this.db, projectId)
    if (!projectDetail) {
      throw new AppServiceError('NOT_FOUND', '指定的项目不存在')
    }
    const workspaces: FloorWorkspaceData[] = []
    for (const fl of projectDetail.floors) {
      const ws = getFloorWorkspaceRecord(this.db, fl.id)
      if (ws) workspaces.push(ws)
    }
    return { projectDetail, workspaces }
  }

  private ensureOutputFileWrite(targetPath: string, content: Buffer | string): number {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true })
    fs.writeFileSync(targetPath, content)
    return fs.statSync(targetPath).size
  }

  // --- 6 角色交底中心 ---
  listHandoverTasks(projectId: string): ConstructionTaskRecord[] {
    return listHandoverTasksRecord(this.db, projectId)
  }

  autoGenerateHandover(projectId: string): ConstructionTaskRecord[] {
    const { workspaces } = this.loadProjectAndWorkspaces(projectId)
    const drafts = generateRoleHandoverDrafts(workspaces)
    return replaceAutoHandoverTasksRecord(this.db, projectId, drafts)
  }

  createHandoverTask(input: CreateHandoverTaskInput): ConstructionTaskRecord {
    return createHandoverTaskRecord(this.db, input)
  }

  updateHandoverStatus(input: UpdateHandoverStatusInput): ConstructionTaskRecord {
    const updated = updateHandoverStatusRecord(this.db, input)
    if (!updated) throw new AppServiceError('NOT_FOUND', '交底任务单不存在')
    return updated
  }

  deleteHandoverTask(taskId: string): { deleted: true } {
    const ok = deleteHandoverTaskRecord(this.db, taskId)
    if (!ok) throw new AppServiceError('NOT_FOUND', '交底任务单不存在')
    return { deleted: true }
  }

  // --- ODA 设置 ---
  getOdaSettings(): OdaSettings {
    return loadOdaSettings(this.userDataDir)
  }

  setOdaSettings(odaConverterPath: string | null): OdaSettings {
    return saveOdaSettings(this.userDataDir, odaConverterPath)
  }

  // --- 离线导出 ---
  async exportDxf(
    input: ExportFloorDeliveryInput,
    resolvePath: (defaultName: string) => Promise<string | null>
  ): Promise<ExportDeliveryResult | null> {
    const { projectDetail } = this.loadProjectAndWorkspaces(input.projectId)
    const ws = getFloorWorkspaceRecord(this.db, input.floorId)
    if (!ws) throw new AppServiceError('NOT_FOUND', '目标楼层不存在')

    const defaultName = `${projectDetail.project.name}_${ws.floor.name}.dxf`
    const targetPath = input.outputPath ?? (await resolvePath(defaultName))
    if (!targetPath) return null

    const underlays = loadFloorExportUnderlays(this.db, this.assetsRootDir, ws)
    const meta = await exportDxfAsync(projectDetail.project.name, ws, underlays.vectors)
    const byteSize = this.ensureOutputFileWrite(targetPath, Buffer.from(meta.dxfContent, 'utf8'))

    return {
      savedPath: targetPath,
      fileName: path.basename(targetPath),
      format: 'dxf',
      byteSize,
      summary: `已导出标准 DXF（含 ${underlays.vectors.length} 条参考底图矢量、${meta.blockNames.length} 个国标图块、${meta.deviceCount} 台设备）`
    }
  }

  async exportDwgViaOda(
    input: ExportFloorDeliveryInput,
    resolvePath: (defaultName: string) => Promise<string | null>
  ): Promise<ExportDeliveryResult | null> {
    const { projectDetail } = this.loadProjectAndWorkspaces(input.projectId)
    const ws = getFloorWorkspaceRecord(this.db, input.floorId)
    if (!ws) throw new AppServiceError('NOT_FOUND', '目标楼层不存在')

    const settings = loadOdaSettings(this.userDataDir)
    const defaultName = `${projectDetail.project.name}_${ws.floor.name}.dwg`
    const targetPath = input.outputPath ?? (await resolvePath(defaultName))
    if (!targetPath) return null

    const underlays = loadFloorExportUnderlays(this.db, this.assetsRootDir, ws)
    const meta = await exportDxfAsync(projectDetail.project.name, ws, underlays.vectors)
    try {
      const converted = await convertDxfToDwgViaOda({
        odaConverterPath: settings.odaConverterPath,
        dxfContent: meta.dxfContent,
        targetDwgPath: targetPath
      })
      return {
        savedPath: converted.dwgPath,
        fileName: path.basename(converted.dwgPath),
        format: 'dwg',
        byteSize: converted.byteSize,
        summary: '已通过外置 ODA File Converter 成功转为标准 .dwg'
      }
    } catch (err) {
      throw new AppServiceError(
        'VALIDATION_ERROR',
        err instanceof Error ? err.message : 'DWG 转换失败'
      )
    }
  }

  async exportPdf(
    input: ExportFloorDeliveryInput,
    resolvePath: (defaultName: string) => Promise<string | null>
  ): Promise<ExportDeliveryResult | null> {
    const { projectDetail } = this.loadProjectAndWorkspaces(input.projectId)
    const ws = getFloorWorkspaceRecord(this.db, input.floorId)
    if (!ws) throw new AppServiceError('NOT_FOUND', '目标楼层不存在')

    const defaultName = `${projectDetail.project.name}_${ws.floor.name}_施工图.pdf`
    const targetPath = input.outputPath ?? (await resolvePath(defaultName))
    if (!targetPath) return null

    const underlays = loadFloorExportUnderlays(this.db, this.assetsRootDir, ws)
    const pdfBuf = await buildFloorPdfBuffer(projectDetail.project, ws, underlays)
    const byteSize = this.ensureOutputFileWrite(targetPath, pdfBuf)

    return {
      savedPath: targetPath,
      fileName: path.basename(targetPath),
      format: 'pdf',
      byteSize,
      summary: '已导出离线中文施工平面图 PDF（含图例统计表与强电规范审核栏）'
    }
  }

  async exportExcel(
    input: ExportProjectDeliveryInput,
    resolvePath: (defaultName: string) => Promise<string | null>
  ): Promise<ExportDeliveryResult | null> {
    const { projectDetail, workspaces } = this.loadProjectAndWorkspaces(input.projectId)
    const tasks = listHandoverTasksRecord(this.db, input.projectId)

    const defaultName = `${projectDetail.project.name}_采购预留交底清单.xlsx`
    const targetPath = input.outputPath ?? (await resolvePath(defaultName))
    if (!targetPath) return null

    const excelBuf = await buildDeliveryExcelBuffer({
      project: projectDetail.project,
      workspaces,
      tasks
    })
    const byteSize = this.ensureOutputFileWrite(targetPath, excelBuf)

    return {
      savedPath: targetPath,
      fileName: path.basename(targetPath),
      format: 'xlsx',
      byteSize,
      summary: '已导出全套 5 表单 Excel（报价快照 / 预留三值 / 四维线缆 / 回路PoE / 6角色交底）'
    }
  }

  async exportSvg(
    input: ExportFloorDeliveryInput,
    resolvePath: (defaultName: string) => Promise<string | null>
  ): Promise<ExportDeliveryResult | null> {
    const { projectDetail } = this.loadProjectAndWorkspaces(input.projectId)
    const ws = getFloorWorkspaceRecord(this.db, input.floorId)
    if (!ws) throw new AppServiceError('NOT_FOUND', '目标楼层不存在')

    const defaultName = `${projectDetail.project.name}_${ws.floor.name}.svg`
    const targetPath = input.outputPath ?? (await resolvePath(defaultName))
    if (!targetPath) return null

    const underlays = loadFloorExportUnderlays(this.db, this.assetsRootDir, ws)
    const svg = buildFloorSvgString(projectDetail.project, ws, underlays)
    const byteSize = this.ensureOutputFileWrite(targetPath, Buffer.from(svg, 'utf8'))

    return {
      savedPath: targetPath,
      fileName: path.basename(targetPath),
      format: 'svg',
      byteSize,
      summary: '已导出高清矢量 SVG 平面图纸'
    }
  }

  async exportPng(
    input: ExportPngInput,
    resolvePath: (defaultName: string) => Promise<string | null>
  ): Promise<ExportDeliveryResult | null> {
    const { projectDetail } = this.loadProjectAndWorkspaces(input.projectId)
    const ws = getFloorWorkspaceRecord(this.db, input.floorId)
    if (!ws) throw new AppServiceError('NOT_FOUND', '目标楼层不存在')

    const match = input.pngDataUrl.match(/^data:image\/png;base64,(.+)$/)
    if (!match) {
      throw new AppServiceError('VALIDATION_ERROR', 'PNG 数据格式不正确')
    }

    const defaultName = `${projectDetail.project.name}_${ws.floor.name}.png`
    const targetPath = input.outputPath ?? (await resolvePath(defaultName))
    if (!targetPath) return null

    const buf = Buffer.from(match[1], 'base64')
    const byteSize = this.ensureOutputFileWrite(targetPath, buf)

    return {
      savedPath: targetPath,
      fileName: path.basename(targetPath),
      format: 'png',
      byteSize,
      summary: '已导出高清画布截图 PNG'
    }
  }

  async exportShds(
    input: ExportProjectDeliveryInput,
    resolvePath: (defaultName: string) => Promise<string | null>
  ): Promise<ExportDeliveryResult | null> {
    const { buffer, projectName } = buildShdsArchiveBuffer({
      db: this.db,
      projectId: input.projectId,
      assetsRootDir: this.assetsRootDir
    })

    const defaultName = `${projectName}.shds`
    const targetPath = input.outputPath ?? (await resolvePath(defaultName))
    if (!targetPath) return null

    const byteSize = this.ensureOutputFileWrite(targetPath, buffer)
    return {
      savedPath: targetPath,
      fileName: path.basename(targetPath),
      format: 'shds',
      byteSize,
      summary: '已导出项目完整 .shds 归档包（含 SHA-256 校验，零明文密钥）'
    }
  }

  async importShds(
    input: ImportShdsInput,
    pickShdsPath?: () => Promise<string | null>
  ): Promise<ShdsImportResult | null> {
    let buffer: Buffer
    if (input.contentBase64) {
      buffer = Buffer.from(input.contentBase64, 'base64')
    } else {
      const targetPath = input.filePath ?? (pickShdsPath ? await pickShdsPath() : null)
      if (!targetPath) return null
      if (!fs.existsSync(targetPath)) {
        throw new AppServiceError('NOT_FOUND', '选中的 .shds 归档文件不存在')
      }
      buffer = fs.readFileSync(targetPath)
    }

    try {
      return importShdsArchiveBuffer({
        db: this.db,
        archiveBuffer: buffer,
        assetsRootDir: this.assetsRootDir
      })
    } catch (err) {
      throw new AppServiceError(
        'VALIDATION_ERROR',
        err instanceof Error ? err.message : '.shds 归档包导入失败'
      )
    }
  }
}
