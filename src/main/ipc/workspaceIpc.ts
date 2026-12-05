import fs from 'node:fs'
import path from 'node:path'
import { dialog } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc/channels'
import {
  createFloorInputSchema,
  createRoomInputSchema,
  deleteRoomInputSchema,
  deleteUnderlayInputSchema,
  emptyInputSchema,
  floorIdInputSchema,
  importUnderlayInputSchema,
  readUnderlayAssetInputSchema,
  saveFloorCadSnapshotInputSchema,
  unlockUnderlayToEditableInputSchema,
  updateFloorInputSchema,
  updateLayerInputSchema,
  updateRoomInputSchema,
  updateUnderlayCalibrationInputSchema
} from '../../shared/ipc/schemas'
import type { WorkspaceService } from '../services/workspaceService'
import { executeValidatedHandler, registerIpcHandler } from './registerIpcHandler'

/** 弹出文件选择框返回的底图预检信息 */
export interface PickedUnderlayFileInfo {
  filePath: string
  fileName: string
  ext: string
  byteSize: number
  /** 若为 PDF，返回 Base64 供前端 pdfjs-dist 解析总页数与缩略预览 */
  previewBase64?: string
}

/**
 * 构建工作区 IPC 纯函数处理器（供 Vitest 直接测试，无 Electron dialog 强依赖）
 */
export function createWorkspaceIpcHandlers(
  workspaceService: WorkspaceService,
  pickFileImpl?: () => Promise<PickedUnderlayFileInfo | null>
) {
  return {
    [IPC_CHANNELS.FLOOR_GET_WORKSPACE]: (rawInput: unknown) =>
      executeValidatedHandler(floorIdInputSchema, rawInput, (input) =>
        workspaceService.getFloorWorkspace(input.floorId)
      ),
    [IPC_CHANNELS.FLOOR_CREATE]: (rawInput: unknown) =>
      executeValidatedHandler(createFloorInputSchema, rawInput, (input) =>
        workspaceService.createFloor(input)
      ),
    [IPC_CHANNELS.FLOOR_UPDATE]: (rawInput: unknown) =>
      executeValidatedHandler(updateFloorInputSchema, rawInput, (input) =>
        workspaceService.updateFloor(input)
      ),
    [IPC_CHANNELS.FLOOR_DELETE]: (rawInput: unknown) =>
      executeValidatedHandler(floorIdInputSchema, rawInput, (input) =>
        workspaceService.deleteFloor(input.floorId)
      ),
    [IPC_CHANNELS.ROOM_CREATE]: (rawInput: unknown) =>
      executeValidatedHandler(createRoomInputSchema, rawInput, (input) =>
        workspaceService.createRoom(input)
      ),
    [IPC_CHANNELS.ROOM_UPDATE]: (rawInput: unknown) =>
      executeValidatedHandler(updateRoomInputSchema, rawInput, (input) =>
        workspaceService.updateRoom(input)
      ),
    [IPC_CHANNELS.ROOM_DELETE]: (rawInput: unknown) =>
      executeValidatedHandler(deleteRoomInputSchema, rawInput, (input) =>
        workspaceService.deleteRoom(input.roomId)
      ),
    [IPC_CHANNELS.LAYER_UPDATE]: (rawInput: unknown) =>
      executeValidatedHandler(updateLayerInputSchema, rawInput, (input) =>
        workspaceService.updateLayer(input)
      ),
    [IPC_CHANNELS.CAD_SAVE_FLOOR_SNAPSHOT]: (rawInput: unknown) =>
      executeValidatedHandler(saveFloorCadSnapshotInputSchema, rawInput, (input) =>
        workspaceService.saveFloorCadSnapshot(input)
      ),
    [IPC_CHANNELS.UNDERLAY_PICK_FILE]: (rawInput?: unknown) =>
      executeValidatedHandler(emptyInputSchema, rawInput, async () =>
        pickFileImpl ? pickFileImpl() : null
      ),
    [IPC_CHANNELS.UNDERLAY_IMPORT_FILE]: (rawInput: unknown) =>
      executeValidatedHandler(importUnderlayInputSchema, rawInput, (input) =>
        workspaceService.importUnderlay(input)
      ),
    [IPC_CHANNELS.UNDERLAY_UPDATE_CALIBRATION]: (rawInput: unknown) =>
      executeValidatedHandler(updateUnderlayCalibrationInputSchema, rawInput, (input) =>
        workspaceService.updateUnderlayCalibration(input)
      ),
    [IPC_CHANNELS.UNDERLAY_UNLOCK_TO_EDITABLE]: (rawInput: unknown) =>
      executeValidatedHandler(unlockUnderlayToEditableInputSchema, rawInput, (input) =>
        workspaceService.unlockUnderlayToEditable(input.drawingId)
      ),
    [IPC_CHANNELS.UNDERLAY_DELETE]: (rawInput: unknown) =>
      executeValidatedHandler(deleteUnderlayInputSchema, rawInput, (input) =>
        workspaceService.deleteUnderlay(input.drawingId)
      ),
    [IPC_CHANNELS.UNDERLAY_READ_ASSET]: (rawInput: unknown) =>
      executeValidatedHandler(readUnderlayAssetInputSchema, rawInput, (input) =>
        workspaceService.readUnderlayAsset(input.mediaAssetId)
      )
  }
}

/** 通过 Electron 系统对话框选择本地底图文件 */
async function openUnderlayFileDialog(): Promise<PickedUnderlayFileInfo | null> {
  const result = await dialog.showOpenDialog({
    title: '选择户型底图或 CAD 图纸',
    properties: ['openFile'],
    filters: [
      {
        name: '支持底图格式 (PNG/JPG/SVG/PDF/DXF)',
        extensions: ['png', 'jpg', 'jpeg', 'svg', 'pdf', 'dxf']
      }
    ]
  })

  if (result.canceled || result.filePaths.length === 0) {
    return null
  }

  const filePath = result.filePaths[0]
  const stat = fs.statSync(filePath)
  const ext = path.extname(filePath).toLowerCase()
  const info: PickedUnderlayFileInfo = {
    filePath,
    fileName: path.basename(filePath),
    ext,
    byteSize: stat.size
  }

  // 若为 PDF 且在安全大小范围内，附带 Base64 供导入弹窗渲染页码选择器
  if (ext === '.pdf' && stat.size <= 50 * 1024 * 1024) {
    info.previewBase64 = fs.readFileSync(filePath).toString('base64')
  }

  return info
}

/** 在 Electron 主进程注册全部工作区白名单 IPC 通道 */
export function registerWorkspaceIpc(workspaceService: WorkspaceService): void {
  registerIpcHandler(
    IPC_CHANNELS.FLOOR_GET_WORKSPACE,
    floorIdInputSchema,
    (input) => workspaceService.getFloorWorkspace(input.floorId)
  )
  registerIpcHandler(
    IPC_CHANNELS.FLOOR_CREATE,
    createFloorInputSchema,
    (input) => workspaceService.createFloor(input)
  )
  registerIpcHandler(
    IPC_CHANNELS.FLOOR_UPDATE,
    updateFloorInputSchema,
    (input) => workspaceService.updateFloor(input)
  )
  registerIpcHandler(
    IPC_CHANNELS.FLOOR_DELETE,
    floorIdInputSchema,
    (input) => workspaceService.deleteFloor(input.floorId)
  )
  registerIpcHandler(
    IPC_CHANNELS.ROOM_CREATE,
    createRoomInputSchema,
    (input) => workspaceService.createRoom(input)
  )
  registerIpcHandler(
    IPC_CHANNELS.ROOM_UPDATE,
    updateRoomInputSchema,
    (input) => workspaceService.updateRoom(input)
  )
  registerIpcHandler(
    IPC_CHANNELS.ROOM_DELETE,
    deleteRoomInputSchema,
    (input) => workspaceService.deleteRoom(input.roomId)
  )
  registerIpcHandler(
    IPC_CHANNELS.LAYER_UPDATE,
    updateLayerInputSchema,
    (input) => workspaceService.updateLayer(input)
  )
  registerIpcHandler(
    IPC_CHANNELS.CAD_SAVE_FLOOR_SNAPSHOT,
    saveFloorCadSnapshotInputSchema,
    (input) => workspaceService.saveFloorCadSnapshot(input)
  )
  registerIpcHandler(
    IPC_CHANNELS.UNDERLAY_PICK_FILE,
    emptyInputSchema,
    () => openUnderlayFileDialog()
  )
  registerIpcHandler(
    IPC_CHANNELS.UNDERLAY_IMPORT_FILE,
    importUnderlayInputSchema,
    (input) => workspaceService.importUnderlay(input)
  )
  registerIpcHandler(
    IPC_CHANNELS.UNDERLAY_UPDATE_CALIBRATION,
    updateUnderlayCalibrationInputSchema,
    (input) => workspaceService.updateUnderlayCalibration(input)
  )
  registerIpcHandler(
    IPC_CHANNELS.UNDERLAY_UNLOCK_TO_EDITABLE,
    unlockUnderlayToEditableInputSchema,
    (input) => workspaceService.unlockUnderlayToEditable(input.drawingId)
  )
  registerIpcHandler(
    IPC_CHANNELS.UNDERLAY_DELETE,
    deleteUnderlayInputSchema,
    (input) => workspaceService.deleteUnderlay(input.drawingId)
  )
  registerIpcHandler(
    IPC_CHANNELS.UNDERLAY_READ_ASSET,
    readUnderlayAssetInputSchema,
    (input) => workspaceService.readUnderlayAsset(input.mediaAssetId)
  )
}
