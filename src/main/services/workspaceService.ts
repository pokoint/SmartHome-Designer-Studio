import fs from 'node:fs'
import path from 'node:path'
import type {
  CreateFloorInput,
  CreateRoomInput,
  ImportUnderlayInput,
  SaveFloorCadSnapshotInput,
  UpdateFloorInput,
  UpdateLayerInput,
  UpdateRoomInput,
  UpdateUnderlayCalibrationInput
} from '../../shared/ipc/schemas'
import type {
  CadEntityRecord,
  DrawingUnderlayRecord,
  FloorSummary,
  FloorWorkspaceData,
  LayerSummary,
  RoomRecord
} from '../../shared/types/domain'
import type { AppDatabase } from '../db/client'
import {
  createFloorRecord,
  createImportedUnderlayRecord,
  createRoomRecord,
  deleteFloorRecord,
  deleteRoomRecord,
  deleteUnderlayRecord,
  getDrawingUnderlayById,
  getFloorWorkspaceRecord,
  getMediaAssetRecord,
  saveFloorCadSnapshotRecord,
  unlockDxfUnderlayToEditableRecord,
  updateFloorRecord,
  updateLayerRecord,
  updateRoomRecord,
  updateUnderlayCalibrationRecord
} from '../db/repositories/floorWorkspaceRepo'
import { parseDxfAsync } from '../parsers/parseDxfAsync'
import { decodeDxfBuffer, type ParsedDxfResult } from '../parsers/dxfConverter'
import { archiveUnderlayBuffer, readArchivedMediaBuffer } from './mediaArchive'
import { AppServiceError } from './projectService'

/**
 * 楼层工作区与底图导入业务服务层
 */
export class WorkspaceService {
  constructor(
    private readonly db: AppDatabase,
    private readonly assetsRootDir: string
  ) {}

  getFloorWorkspace(floorId: string): FloorWorkspaceData {
    const workspace = getFloorWorkspaceRecord(this.db, floorId)
    if (!workspace) {
      throw new AppServiceError('NOT_FOUND', '未找到指定楼层数据')
    }
    return workspace
  }

  createFloor(input: CreateFloorInput): { floor: FloorSummary; layers: LayerSummary[] } {
    return createFloorRecord(this.db, input)
  }

  updateFloor(input: UpdateFloorInput): FloorSummary {
    const updated = updateFloorRecord(this.db, input)
    if (!updated) {
      throw new AppServiceError('NOT_FOUND', '要修改的楼层不存在')
    }
    return updated
  }

  deleteFloor(floorId: string): {
    nextActiveFloorId: string
    remainingFloors: FloorSummary[]
  } {
    const result = deleteFloorRecord(this.db, floorId)
    if (!result.ok) {
      if (result.reason === 'LAST_FLOOR') {
        throw new AppServiceError('VALIDATION_ERROR', '项目至少需要保留 1 个楼层，无法删除')
      }
      throw new AppServiceError('NOT_FOUND', '要删除的楼层不存在')
    }
    return {
      nextActiveFloorId: result.nextActiveFloorId,
      remainingFloors: result.remainingFloors
    }
  }

  createRoom(input: CreateRoomInput): RoomRecord {
    return createRoomRecord(this.db, input)
  }

  updateRoom(input: UpdateRoomInput): RoomRecord {
    const updated = updateRoomRecord(this.db, input)
    if (!updated) {
      throw new AppServiceError('NOT_FOUND', '要修改的房间不存在')
    }
    return updated
  }

  deleteRoom(roomId: string): { deleted: true } {
    const ok = deleteRoomRecord(this.db, roomId)
    if (!ok) {
      throw new AppServiceError('NOT_FOUND', '要删除的房间不存在')
    }
    return { deleted: true }
  }

  updateLayer(input: UpdateLayerInput): LayerSummary {
    const updated = updateLayerRecord(this.db, input)
    if (!updated) {
      throw new AppServiceError('NOT_FOUND', '要更新的图层不存在')
    }
    return updated
  }

  saveFloorCadSnapshot(input: SaveFloorCadSnapshotInput): {
    savedCount: number
    updatedAt: string
  } {
    return saveFloorCadSnapshotRecord(this.db, input)
  }

  async importUnderlay(input: ImportUnderlayInput): Promise<{
    drawing: DrawingUnderlayRecord
    addedLayers: LayerSummary[]
    addedEntities: CadEntityRecord[]
    parsedDxfBoundsMm: ParsedDxfResult['boundsMm']
  }> {
    let buffer: Buffer
    let originalName: string

    if (input.filePath) {
      if (!fs.existsSync(input.filePath)) {
        throw new AppServiceError('NOT_FOUND', '选定的本地文件不存在或已被移动')
      }
      originalName = input.fileName ?? path.basename(input.filePath)
      buffer = fs.readFileSync(input.filePath)
    } else if (input.contentBase64 && input.fileName) {
      originalName = input.fileName
      buffer = Buffer.from(input.contentBase64, 'base64')
    } else {
      throw new AppServiceError('VALIDATION_ERROR', '请先选择要导入的底图文件')
    }

    let archived
    try {
      archived = archiveUnderlayBuffer({
        assetsRootDir: this.assetsRootDir,
        projectId: input.projectId,
        originalName,
        buffer
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : '底图校验失败'
      throw new AppServiceError('VALIDATION_ERROR', msg)
    }

    let parsedDxf: ParsedDxfResult | undefined
    if (archived.assetKind === 'underlay_dxf') {
      try {
        parsedDxf = await parseDxfAsync(decodeDxfBuffer(archived.buffer))
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'DXF 解析失败'
        throw new AppServiceError('VALIDATION_ERROR', msg)
      }
    }

    const displayName = input.name?.trim() || archived.originalName
    const created = createImportedUnderlayRecord(this.db, {
      projectId: input.projectId,
      floorId: input.floorId,
      name: displayName,
      assetKind: archived.assetKind,
      originalName: archived.originalName,
      mimeType: archived.mimeType,
      sha256: archived.sha256,
      relativePath: archived.relativePath,
      byteSize: archived.byteSize,
      pdfPageNumber: input.pdfPageNumber,
      dxfImportMode: input.dxfImportMode,
      parsedDxf
    })

    return {
      drawing: created.drawing,
      addedLayers: created.addedLayers,
      addedEntities: created.addedEntities,
      parsedDxfBoundsMm: parsedDxf?.boundsMm ?? null
    }
  }

  updateUnderlayCalibration(input: UpdateUnderlayCalibrationInput): DrawingUnderlayRecord {
    const updated = updateUnderlayCalibrationRecord(this.db, input)
    if (!updated) {
      throw new AppServiceError('NOT_FOUND', '底图记录不存在')
    }
    return updated
  }

  /** 将锁定参考模式导入的 DXF 底图解锁为可编辑 CAD 矢量图元 */
  async unlockUnderlayToEditable(drawingId: string): Promise<{
    drawing: DrawingUnderlayRecord
    addedLayers: LayerSummary[]
    addedEntities: CadEntityRecord[]
    convertedCount: number
  }> {
    const drawing = getDrawingUnderlayById(this.db, drawingId)
    if (!drawing || !drawing.mediaAssetId) {
      throw new AppServiceError('NOT_FOUND', '未找到要解锁的底图记录')
    }
    if (drawing.drawingType !== 'dxf_reference') {
      throw new AppServiceError(
        'VALIDATION_ERROR',
        '该图纸已是可编辑模式或属于位图底图（仅锁定参考 DXF 支持一键转为可编辑线条）'
      )
    }

    const asset = getMediaAssetRecord(this.db, drawing.mediaAssetId)
    if (!asset || asset.assetKind !== 'underlay_dxf') {
      throw new AppServiceError('VALIDATION_ERROR', '仅支持将 DXF 矢量底图解锁为可编辑图元')
    }

    const buf = readArchivedMediaBuffer(this.assetsRootDir, asset.relativePath)
    const parsedDxf = await parseDxfAsync(decodeDxfBuffer(buf))
    const unlocked = unlockDxfUnderlayToEditableRecord(this.db, {
      drawingId,
      parsedDxf
    })
    if (!unlocked) {
      throw new AppServiceError('NOT_FOUND', '解锁失败：底图记录不存在')
    }
    return unlocked
  }

  deleteUnderlay(drawingId: string): { deleted: true } {
    const ok = deleteUnderlayRecord(this.db, drawingId)
    if (!ok) {
      throw new AppServiceError('NOT_FOUND', '要删除的底图不存在')
    }
    return { deleted: true }
  }

  async readUnderlayAsset(mediaAssetId: string): Promise<{
    assetKind: string
    mimeType: string
    originalName: string
    contentBase64: string
    parsedDxf?: ParsedDxfResult
  }> {
    const asset = getMediaAssetRecord(this.db, mediaAssetId)
    if (!asset) {
      throw new AppServiceError('NOT_FOUND', '底图资源记录不存在')
    }

    const buf = readArchivedMediaBuffer(this.assetsRootDir, asset.relativePath)
    let parsedDxf: ParsedDxfResult | undefined
    if (asset.assetKind === 'underlay_dxf') {
      parsedDxf = await parseDxfAsync(decodeDxfBuffer(buf))
    }

    return {
      assetKind: asset.assetKind,
      mimeType: asset.mimeType,
      originalName: asset.originalName,
      contentBase64: asset.assetKind === 'underlay_dxf' ? '' : buf.toString('base64'),
      parsedDxf
    }
  }
}
