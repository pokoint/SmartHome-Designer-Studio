import path from 'node:path'
import { dialog } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc/channels'
import {
  deleteDeviceInputSchema,
  emptyInputSchema,
  importCatalogFileInputSchema,
  listCatalogInputSchema,
  placeDeviceInputSchema,
  updateDeviceInputSchema,
  upsertCatalogSkuInputSchema,
  upsertInstallOverrideInputSchema
} from '../../shared/ipc/schemas'
import type { CatalogDeviceService } from '../services/catalogDeviceService'
import { executeValidatedHandler, registerIpcHandler } from './registerIpcHandler'

export interface PickedCatalogFileInfo {
  filePath: string
  fileName: string
}

/**
 * 构建产品库与设备实例 IPC 纯函数处理器映射（供 Vitest 直测）
 */
export function createCatalogDeviceIpcHandlers(
  service: CatalogDeviceService,
  pickFileImpl?: () => Promise<PickedCatalogFileInfo | null>,
  pickSaveTemplatePathImpl?: () => Promise<string | null>
) {
  return {
    [IPC_CHANNELS.CATALOG_LIST]: (rawInput?: unknown) =>
      executeValidatedHandler(listCatalogInputSchema, rawInput, (input) =>
        service.listCatalog(input)
      ),
    [IPC_CHANNELS.CATALOG_UPSERT_SKU]: (rawInput: unknown) =>
      executeValidatedHandler(upsertCatalogSkuInputSchema, rawInput, (input) =>
        service.upsertCatalogSku(input)
      ),
    [IPC_CHANNELS.CATALOG_PICK_IMPORT_FILE]: (rawInput?: unknown) =>
      executeValidatedHandler(emptyInputSchema, rawInput, async () =>
        pickFileImpl ? pickFileImpl() : null
      ),
    [IPC_CHANNELS.CATALOG_IMPORT_FILE]: (rawInput: unknown) =>
      executeValidatedHandler(importCatalogFileInputSchema, rawInput, (input) =>
        service.importCatalogFile(input)
      ),
    [IPC_CHANNELS.CATALOG_EXPORT_TEMPLATE]: (rawInput?: unknown) =>
      executeValidatedHandler(emptyInputSchema, rawInput, async () => {
        if (!pickSaveTemplatePathImpl) return null
        const target = await pickSaveTemplatePathImpl()
        if (!target) return null
        return service.exportCatalogTemplateToPath(target)
      }),
    [IPC_CHANNELS.DEVICE_PLACE]: (rawInput: unknown) =>
      executeValidatedHandler(placeDeviceInputSchema, rawInput, (input) =>
        service.placeDevice(input)
      ),
    [IPC_CHANNELS.DEVICE_UPDATE]: (rawInput: unknown) =>
      executeValidatedHandler(updateDeviceInputSchema, rawInput, (input) =>
        service.updateDevice(input)
      ),
    [IPC_CHANNELS.DEVICE_DELETE]: (rawInput: unknown) =>
      executeValidatedHandler(deleteDeviceInputSchema, rawInput, (input) =>
        service.deleteDevice(input.deviceId, input.force ?? false)
      ),
    [IPC_CHANNELS.DEVICE_CHECK_DELETE_IMPACT]: (rawInput: unknown) =>
      executeValidatedHandler(deleteDeviceInputSchema, rawInput, (input) =>
        service.checkDeviceDeleteImpact(input.deviceId)
      ),
    [IPC_CHANNELS.DEVICE_UPSERT_INSTALL_OVERRIDE]: (rawInput: unknown) =>
      executeValidatedHandler(upsertInstallOverrideInputSchema, rawInput, (input) =>
        service.upsertInstallOverride(input)
      )
  }
}

async function openCatalogImportDialog(): Promise<PickedCatalogFileInfo | null> {
  const res = await dialog.showOpenDialog({
    title: '选择产品库 Excel 或 CSV 文件',
    properties: ['openFile'],
    filters: [{ name: 'Excel / CSV 表格', extensions: ['xlsx', 'csv'] }]
  })
  if (res.canceled || res.filePaths.length === 0) return null
  return {
    filePath: res.filePaths[0],
    fileName: path.basename(res.filePaths[0])
  }
}

async function saveTemplateDialog(): Promise<string | null> {
  const res = await dialog.showSaveDialog({
    title: '保存产品库导入模板 (.xlsx)',
    defaultPath: 'SmartHome_产品库导入模板.xlsx',
    filters: [{ name: 'Excel 工作簿', extensions: ['xlsx'] }]
  })
  if (res.canceled || !res.filePath) return null
  return res.filePath
}

/** 在 Electron 主进程注册全部 Slice 2 白名单 IPC 通道 */
export function registerCatalogDeviceIpc(service: CatalogDeviceService): void {
  registerIpcHandler(IPC_CHANNELS.CATALOG_LIST, listCatalogInputSchema, (input) =>
    service.listCatalog(input)
  )
  registerIpcHandler(IPC_CHANNELS.CATALOG_UPSERT_SKU, upsertCatalogSkuInputSchema, (input) =>
    service.upsertCatalogSku(input)
  )
  registerIpcHandler(IPC_CHANNELS.CATALOG_PICK_IMPORT_FILE, emptyInputSchema, () =>
    openCatalogImportDialog()
  )
  registerIpcHandler(IPC_CHANNELS.CATALOG_IMPORT_FILE, importCatalogFileInputSchema, (input) =>
    service.importCatalogFile(input)
  )
  registerIpcHandler(IPC_CHANNELS.CATALOG_EXPORT_TEMPLATE, emptyInputSchema, async () => {
    const target = await saveTemplateDialog()
    if (!target) return null
    return service.exportCatalogTemplateToPath(target)
  })
  registerIpcHandler(IPC_CHANNELS.DEVICE_PLACE, placeDeviceInputSchema, (input) =>
    service.placeDevice(input)
  )
  registerIpcHandler(IPC_CHANNELS.DEVICE_UPDATE, updateDeviceInputSchema, (input) =>
    service.updateDevice(input)
  )
  registerIpcHandler(IPC_CHANNELS.DEVICE_DELETE, deleteDeviceInputSchema, (input) =>
    service.deleteDevice(input.deviceId, input.force ?? false)
  )
  registerIpcHandler(
    IPC_CHANNELS.DEVICE_CHECK_DELETE_IMPACT,
    deleteDeviceInputSchema,
    (input) => service.checkDeviceDeleteImpact(input.deviceId)
  )
  registerIpcHandler(
    IPC_CHANNELS.DEVICE_UPSERT_INSTALL_OVERRIDE,
    upsertInstallOverrideInputSchema,
    (input) => service.upsertInstallOverride(input)
  )
}
