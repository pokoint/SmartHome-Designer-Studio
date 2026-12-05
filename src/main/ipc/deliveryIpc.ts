import { dialog, shell } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc/channels'
import {
  createHandoverTaskInputSchema,
  deleteHandoverTaskInputSchema,
  emptyInputSchema,
  exportFloorDeliveryInputSchema,
  exportPngInputSchema,
  exportProjectDeliveryInputSchema,
  importShdsInputSchema,
  projectIdInputSchema,
  setOdaSettingsInputSchema,
  showInFolderInputSchema,
  updateHandoverStatusInputSchema
} from '../../shared/ipc/schemas'
import type { AppDatabase } from '../db/client'
import type { DeliveryService } from '../services/deliveryService'
import { createFourFloorSampleProject } from '../services/sampleProjectSeeder'
import { executeValidatedHandler, registerIpcHandler } from './registerIpcHandler'

/**
 * 构建 Slice 4 交付导出、6 角色交底与样本项目 IPC 处理器（供 Vitest 直测）
 */
export function createDeliveryIpcHandlers(
  db: AppDatabase,
  deliveryService: DeliveryService,
  resolveSavePathImpl?: (defaultName: string) => Promise<string | null>,
  pickShdsPathImpl?: () => Promise<string | null>
) {
  const defaultSaveResolver = resolveSavePathImpl ?? (async () => null)

  return {
    [IPC_CHANNELS.PROJECT_CREATE_SAMPLE]: (rawInput?: unknown) =>
      executeValidatedHandler(emptyInputSchema, rawInput, () =>
        createFourFloorSampleProject(db)
      ),
    [IPC_CHANNELS.HANDOVER_LIST]: (rawInput: unknown) =>
      executeValidatedHandler(projectIdInputSchema, rawInput, (input) =>
        deliveryService.listHandoverTasks(input.projectId)
      ),
    [IPC_CHANNELS.HANDOVER_AUTO_GENERATE]: (rawInput: unknown) =>
      executeValidatedHandler(projectIdInputSchema, rawInput, (input) =>
        deliveryService.autoGenerateHandover(input.projectId)
      ),
    [IPC_CHANNELS.HANDOVER_CREATE]: (rawInput: unknown) =>
      executeValidatedHandler(createHandoverTaskInputSchema, rawInput, (input) =>
        deliveryService.createHandoverTask(input)
      ),
    [IPC_CHANNELS.HANDOVER_UPDATE_STATUS]: (rawInput: unknown) =>
      executeValidatedHandler(updateHandoverStatusInputSchema, rawInput, (input) =>
        deliveryService.updateHandoverStatus(input)
      ),
    [IPC_CHANNELS.HANDOVER_DELETE]: (rawInput: unknown) =>
      executeValidatedHandler(deleteHandoverTaskInputSchema, rawInput, (input) =>
        deliveryService.deleteHandoverTask(input.taskId)
      ),
    [IPC_CHANNELS.EXPORT_DXF]: (rawInput: unknown) =>
      executeValidatedHandler(exportFloorDeliveryInputSchema, rawInput, (input) =>
        deliveryService.exportDxf(input, defaultSaveResolver)
      ),
    [IPC_CHANNELS.EXPORT_DWG_VIA_ODA]: (rawInput: unknown) =>
      executeValidatedHandler(exportFloorDeliveryInputSchema, rawInput, (input) =>
        deliveryService.exportDwgViaOda(input, defaultSaveResolver)
      ),
    [IPC_CHANNELS.EXPORT_PDF]: (rawInput: unknown) =>
      executeValidatedHandler(exportFloorDeliveryInputSchema, rawInput, (input) =>
        deliveryService.exportPdf(input, defaultSaveResolver)
      ),
    [IPC_CHANNELS.EXPORT_EXCEL]: (rawInput: unknown) =>
      executeValidatedHandler(exportProjectDeliveryInputSchema, rawInput, (input) =>
        deliveryService.exportExcel(input, defaultSaveResolver)
      ),
    [IPC_CHANNELS.EXPORT_SVG]: (rawInput: unknown) =>
      executeValidatedHandler(exportFloorDeliveryInputSchema, rawInput, (input) =>
        deliveryService.exportSvg(input, defaultSaveResolver)
      ),
    [IPC_CHANNELS.EXPORT_PNG]: (rawInput: unknown) =>
      executeValidatedHandler(exportPngInputSchema, rawInput, (input) =>
        deliveryService.exportPng(input, defaultSaveResolver)
      ),
    [IPC_CHANNELS.EXPORT_SHDS]: (rawInput: unknown) =>
      executeValidatedHandler(exportProjectDeliveryInputSchema, rawInput, (input) =>
        deliveryService.exportShds(input, defaultSaveResolver)
      ),
    [IPC_CHANNELS.IMPORT_SHDS]: (rawInput: unknown) =>
      executeValidatedHandler(importShdsInputSchema, rawInput, (input) =>
        deliveryService.importShds(input, pickShdsPathImpl)
      ),
    [IPC_CHANNELS.SETTINGS_GET_ODA]: (rawInput?: unknown) =>
      executeValidatedHandler(emptyInputSchema, rawInput, () =>
        deliveryService.getOdaSettings()
      ),
    [IPC_CHANNELS.SETTINGS_SET_ODA]: (rawInput: unknown) =>
      executeValidatedHandler(setOdaSettingsInputSchema, rawInput, (input) =>
        deliveryService.setOdaSettings(input.odaConverterPath)
      ),
    [IPC_CHANNELS.SHELL_SHOW_IN_FOLDER]: (rawInput: unknown) =>
      executeValidatedHandler(showInFolderInputSchema, rawInput, (input) => ({
        shown: Boolean(input.targetPath)
      }))
  }
}

function makeElectronSavePicker(
  title: string,
  filterName: string,
  extensions: string[]
) {
  return async (defaultName: string): Promise<string | null> => {
    const res = await dialog.showSaveDialog({
      title,
      defaultPath: defaultName,
      filters: [{ name: filterName, extensions }]
    })
    return res.canceled || !res.filePath ? null : res.filePath
  }
}

async function pickShdsOpenPath(): Promise<string | null> {
  const res = await dialog.showOpenDialog({
    title: '选择 .shds 项目归档文件',
    properties: ['openFile'],
    filters: [{ name: 'SmartHome 归档包 (.shds)', extensions: ['shds'] }]
  })
  return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0]
}

/** 在 Electron 主进程注册全部 Slice 4 白名单 IPC 通道 */
export function registerDeliveryIpc(
  db: AppDatabase,
  deliveryService: DeliveryService
): void {
  registerIpcHandler(IPC_CHANNELS.PROJECT_CREATE_SAMPLE, emptyInputSchema, () =>
    createFourFloorSampleProject(db)
  )
  registerIpcHandler(IPC_CHANNELS.HANDOVER_LIST, projectIdInputSchema, (input) =>
    deliveryService.listHandoverTasks(input.projectId)
  )
  registerIpcHandler(IPC_CHANNELS.HANDOVER_AUTO_GENERATE, projectIdInputSchema, (input) =>
    deliveryService.autoGenerateHandover(input.projectId)
  )
  registerIpcHandler(IPC_CHANNELS.HANDOVER_CREATE, createHandoverTaskInputSchema, (input) =>
    deliveryService.createHandoverTask(input)
  )
  registerIpcHandler(
    IPC_CHANNELS.HANDOVER_UPDATE_STATUS,
    updateHandoverStatusInputSchema,
    (input) => deliveryService.updateHandoverStatus(input)
  )
  registerIpcHandler(IPC_CHANNELS.HANDOVER_DELETE, deleteHandoverTaskInputSchema, (input) =>
    deliveryService.deleteHandoverTask(input.taskId)
  )

  registerIpcHandler(IPC_CHANNELS.EXPORT_DXF, exportFloorDeliveryInputSchema, (input) =>
    deliveryService.exportDxf(
      input,
      makeElectronSavePicker('导出标准 CAD (.dxf)', 'AutoCAD DXF 图纸', ['dxf'])
    )
  )
  registerIpcHandler(
    IPC_CHANNELS.EXPORT_DWG_VIA_ODA,
    exportFloorDeliveryInputSchema,
    (input) =>
      deliveryService.exportDwgViaOda(
        input,
        makeElectronSavePicker('通过 ODA 导出 DWG', 'AutoCAD DWG 图纸', ['dwg'])
      )
  )
  registerIpcHandler(IPC_CHANNELS.EXPORT_PDF, exportFloorDeliveryInputSchema, (input) =>
    deliveryService.exportPdf(
      input,
      makeElectronSavePicker('导出离线中文施工图 PDF', 'PDF 文档', ['pdf'])
    )
  )
  registerIpcHandler(IPC_CHANNELS.EXPORT_EXCEL, exportProjectDeliveryInputSchema, (input) =>
    deliveryService.exportExcel(
      input,
      makeElectronSavePicker('导出采购/预留/交底 Excel', 'Excel 工作簿', ['xlsx'])
    )
  )
  registerIpcHandler(IPC_CHANNELS.EXPORT_SVG, exportFloorDeliveryInputSchema, (input) =>
    deliveryService.exportSvg(
      input,
      makeElectronSavePicker('导出矢量 SVG 图纸', 'SVG 矢量图', ['svg'])
    )
  )
  registerIpcHandler(IPC_CHANNELS.EXPORT_PNG, exportPngInputSchema, (input) =>
    deliveryService.exportPng(
      input,
      makeElectronSavePicker('导出高清画布 PNG', 'PNG 图像', ['png'])
    )
  )
  registerIpcHandler(IPC_CHANNELS.EXPORT_SHDS, exportProjectDeliveryInputSchema, (input) =>
    deliveryService.exportShds(
      input,
      makeElectronSavePicker('导出 .shds 归档包', 'SmartHome 归档包', ['shds'])
    )
  )
  registerIpcHandler(IPC_CHANNELS.IMPORT_SHDS, importShdsInputSchema, (input) =>
    deliveryService.importShds(input, pickShdsOpenPath)
  )

  registerIpcHandler(IPC_CHANNELS.SETTINGS_GET_ODA, emptyInputSchema, () =>
    deliveryService.getOdaSettings()
  )
  registerIpcHandler(IPC_CHANNELS.SETTINGS_SET_ODA, setOdaSettingsInputSchema, (input) =>
    deliveryService.setOdaSettings(input.odaConverterPath)
  )
  registerIpcHandler(IPC_CHANNELS.SHELL_SHOW_IN_FOLDER, showInFolderInputSchema, (input) => {
    shell.showItemInFolder(input.targetPath)
    return { shown: true }
  })
}
