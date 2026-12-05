import fs from 'node:fs'
import path from 'node:path'
import type {
  ImportCatalogFileInput,
  ListCatalogInput,
  PlaceDeviceInput,
  UpdateDeviceInput,
  UpsertCatalogSkuInput,
  UpsertInstallOverrideInput
} from '../../shared/ipc/schemas'
import { isValidGbSymbolCode } from '../../shared/symbols/gbCatalog'
import type {
  DeviceInstallOverrideRecord,
  DeviceInstanceRecord,
  DeviceDeleteImpact,
  ProductCatalogItem
} from '../../shared/types/domain'
import type { AppDatabase } from '../db/client'
import { listCatalogItems, upsertCatalogSkuRecord } from '../db/repositories/catalogRepo'
import {
  deleteDeviceRecord,
  placeDeviceRecord,
  updateDeviceRecord,
  upsertDeviceInstallOverrideRecord
} from '../db/repositories/deviceRepo'
import { inspectDeviceDeleteImpactRecord } from '../db/repositories/wiringNetworkRepo'
import {
  buildCatalogTemplateBuffer,
  importCatalogBuffer,
  type CatalogImportReport
} from './catalogImportService'
import { AppServiceError } from './projectService'

/**
 * 本地产品库与项目设备实例核心业务服务
 */
export class CatalogDeviceService {
  constructor(private readonly db: AppDatabase) {}

  listCatalog(filter?: ListCatalogInput): ProductCatalogItem[] {
    return listCatalogItems(this.db, filter)
  }

  upsertCatalogSku(input: UpsertCatalogSkuInput): ProductCatalogItem {
    if (!isValidGbSymbolCode(input.symbolCode)) {
      throw new AppServiceError('VALIDATION_ERROR', `不支持的国标符号编码：${input.symbolCode}`)
    }
    return upsertCatalogSkuRecord(this.db, input)
  }

  async importCatalogFile(input: ImportCatalogFileInput): Promise<CatalogImportReport> {
    let buffer: Buffer
    let fileName: string

    if (input.filePath) {
      if (!fs.existsSync(input.filePath)) {
        throw new AppServiceError('NOT_FOUND', '选定的 Excel/CSV 文件不存在')
      }
      fileName = input.fileName ?? path.basename(input.filePath)
      buffer = fs.readFileSync(input.filePath)
    } else if (input.contentBase64 && input.fileName) {
      fileName = input.fileName
      buffer = Buffer.from(input.contentBase64, 'base64')
    } else {
      throw new AppServiceError('VALIDATION_ERROR', '请先选择要导入的 Excel/CSV 文件')
    }

    try {
      return await importCatalogBuffer({ db: this.db, fileName, buffer })
    } catch (err) {
      const msg = err instanceof Error ? err.message : '导入产品库表格失败'
      throw new AppServiceError('VALIDATION_ERROR', msg)
    }
  }

  async exportCatalogTemplateToPath(savePath: string): Promise<{ savedPath: string }> {
    const buffer = await buildCatalogTemplateBuffer()
    fs.writeFileSync(savePath, buffer)
    return { savedPath: savePath }
  }

  placeDevice(input: PlaceDeviceInput): DeviceInstanceRecord {
    try {
      return placeDeviceRecord(this.db, input)
    } catch (err) {
      const msg = err instanceof Error ? err.message : '放置设备失败'
      throw new AppServiceError('NOT_FOUND', msg)
    }
  }

  updateDevice(input: UpdateDeviceInput): DeviceInstanceRecord {
    const updated = updateDeviceRecord(this.db, input)
    if (!updated) {
      throw new AppServiceError('NOT_FOUND', '未找到要修改的设备实例')
    }
    return updated
  }

  checkDeviceDeleteImpact(deviceId: string): DeviceDeleteImpact {
    return inspectDeviceDeleteImpactRecord(this.db, deviceId)
  }

  deleteDevice(deviceId: string, force: boolean = false): { deleted: true } {
    if (!force) {
      const impact = inspectDeviceDeleteImpactRecord(this.db, deviceId)
      if (impact.hasReferences) {
        throw new AppServiceError(
          'VALIDATION_ERROR',
          `该设备存在引用（${impact.summaryLines.join('；')}），请先确认影响清单后再强制删除`
        )
      }
    }

    const ok = deleteDeviceRecord(this.db, deviceId)
    if (!ok) {
      throw new AppServiceError('NOT_FOUND', '未找到要删除的设备实例')
    }
    return { deleted: true }
  }

  upsertInstallOverride(input: UpsertInstallOverrideInput): DeviceInstallOverrideRecord {
    return upsertDeviceInstallOverrideRecord(this.db, input)
  }
}
