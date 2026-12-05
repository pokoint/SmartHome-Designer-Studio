import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ExcelJS from 'exceljs'
import { afterEach, describe, expect, it } from 'vitest'
import { createDatabase, type DatabaseHandle } from '../../src/main/db/client'
import { ensureDefaultCatalogSeed } from '../../src/main/db/repositories/catalogRepo'
import { createCatalogDeviceIpcHandlers } from '../../src/main/ipc/catalogDeviceIpc'
import { createProjectIpcHandlers } from '../../src/main/ipc/projectIpc'
import { createWorkspaceIpcHandlers } from '../../src/main/ipc/workspaceIpc'
import { CatalogDeviceService } from '../../src/main/services/catalogDeviceService'
import { buildCatalogTemplateBuffer } from '../../src/main/services/catalogImportService'
import { ProjectService } from '../../src/main/services/projectService'
import { WorkspaceService } from '../../src/main/services/workspaceService'
import { IPC_CHANNELS } from '../../src/shared/ipc/channels'

/**
 * Slice 2 产品库、Excel/CSV 导入、快照隔离与预留三值 IPC 集成测试
 */

const tempDirs: string[] = []
const handles: DatabaseHandle[] = []

function setupSlice2Context() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shds-slice2-ipc-'))
  tempDirs.push(dir)
  const dbPath = path.join(dir, 'test.db')
  const assetsDir = path.join(dir, 'assets')

  const handle = createDatabase(dbPath)
  handles.push(handle)
  ensureDefaultCatalogSeed(handle.db)

  const projectService = new ProjectService(handle.db)
  const workspaceService = new WorkspaceService(handle.db, assetsDir)
  const catalogDeviceService = new CatalogDeviceService(handle.db)

  const projectHandlers = createProjectIpcHandlers(projectService, () => ({
    appName: 'Smart Home Designer Studio',
    version: '0.1.0',
    platform: 'win32',
    userDataPath: dir
  }))
  const workspaceHandlers = createWorkspaceIpcHandlers(workspaceService)
  const catalogHandlers = createCatalogDeviceIpcHandlers(catalogDeviceService)

  return { dir, projectHandlers, workspaceHandlers, catalogHandlers }
}

afterEach(() => {
  while (handles.length > 0) {
    handles.pop()?.close()
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('Slice 2 产品库、快照隔离、预留三值与 Excel/CSV 导入 IPC', () => {
  it('快照隔离：放置设备后修改主产品库价格与型号，已布置设备 snapshot 保持不变', async () => {
    const { projectHandlers, workspaceHandlers, catalogHandlers } = setupSlice2Context()

    const listRes = await catalogHandlers[IPC_CHANNELS.CATALOG_LIST]()
    expect(listRes.ok).toBe(true)
    if (!listRes.ok) return
    expect(listRes.data.length).toBeGreaterThanOrEqual(10)

    const spotSku = listRes.data.find((item) => item.symbolCode === 'LT_SPOT')!
    const originalPrice = spotSku.unitPriceCny
    const originalModelName = spotSku.modelName

    const projRes = await projectHandlers[IPC_CHANNELS.PROJECT_CREATE]({ name: '快照隔离项目' })
    if (!projRes.ok) throw new Error('create project failed')
    const floorId = projRes.data.activeFloorId

    const placeRes = await catalogHandlers[IPC_CHANNELS.DEVICE_PLACE]({
      floorId,
      skuId: spotSku.skuId,
      positionXMm: 2400,
      positionYMm: 1800,
      rotationDeg: 0
    })
    expect(placeRes.ok).toBe(true)
    if (!placeRes.ok) return

    expect(placeRes.data.deviceCode).toBe('LT-001')
    expect(placeRes.data.snapshot.unitPriceCny).toBe(originalPrice)
    expect(placeRes.data.installOverrides.length).toBeGreaterThan(0)

    // 修改主产品库中该 SKU 的价格和名称
    const updateCatalogRes = await catalogHandlers[IPC_CHANNELS.CATALOG_UPSERT_SKU]({
      skuId: spotSku.skuId,
      brandName: spotSku.brandName,
      category: spotSku.category,
      modelName: '升级版 M20 Pro 射灯',
      symbolCode: spotSku.symbolCode,
      skuCode: spotSku.skuCode,
      variantName: '涨价改款版',
      unitPriceCny: 999
    })
    expect(updateCatalogRes.ok).toBe(true)

    // 重新读取项目工作区，已布置设备快照绝不能被主库更新污染
    const wsRes = await workspaceHandlers[IPC_CHANNELS.FLOOR_GET_WORKSPACE]({ floorId })
    expect(wsRes.ok).toBe(true)
    if (!wsRes.ok) return

    const placedDevice = wsRes.data.devices[0]
    expect(placedDevice.snapshot.unitPriceCny).toBe(originalPrice)
    expect(placedDevice.snapshot.modelName).toBe(originalModelName)
  })

  it('安装预留三值更新与光学参数更新正确持久化', async () => {
    const { projectHandlers, workspaceHandlers, catalogHandlers } = setupSlice2Context()
    const listRes = await catalogHandlers[IPC_CHANNELS.CATALOG_LIST]({ category: 'light' })
    if (!listRes.ok) throw new Error('list failed')
    const stripSku = listRes.data.find((i) => i.symbolCode === 'LT_STRIP')!

    const projRes = await projectHandlers[IPC_CHANNELS.PROJECT_CREATE]({ name: '光学与预留项目' })
    if (!projRes.ok) throw new Error('create project failed')
    const floorId = projRes.data.activeFloorId

    const placeRes = await catalogHandlers[IPC_CHANNELS.DEVICE_PLACE]({
      floorId,
      skuId: stripSku.skuId,
      positionXMm: 1000,
      positionYMm: 1200
    })
    if (!placeRes.ok) throw new Error('place failed')

    // 初始预留规则中 manufacturerMinMm 为 null -> pending_verify
    const ov = placeRes.data.installOverrides[0]
    expect(ov.manufacturerMinMm).toBeNull()
    expect(ov.verifyStatus).toBe('pending_verify')

    // 核实并填写厂家最小 35mm、现场确认 48mm 后，状态变为 verified
    const updOvRes = await catalogHandlers[IPC_CHANNELS.DEVICE_UPSERT_INSTALL_OVERRIDE]({
      deviceInstanceId: placeRes.data.id,
      overrideId: ov.id,
      ruleName: ov.ruleName,
      manufacturerMinMm: 35,
      designRecommendedMm: 45,
      projectConfirmedMm: 48,
      measurementDatum: '完成吊顶'
    })
    expect(updOvRes.ok).toBe(true)
    if (updOvRes.ok) {
      expect(updOvRes.data.verifyStatus).toBe('verified')
      expect(updOvRes.data.projectConfirmedMm).toBe(48)
    }

    // 修改光束角与色温并刷新校验落盘
    const updDevRes = await catalogHandlers[IPC_CHANNELS.DEVICE_UPDATE]({
      deviceId: placeRes.data.id,
      lighting: {
        ...placeRes.data.lighting!,
        beamAngleDeg: 36,
        previewCctK: 4000
      }
    })
    expect(updDevRes.ok).toBe(true)

    const wsRes = await workspaceHandlers[IPC_CHANNELS.FLOOR_GET_WORKSPACE]({ floorId })
    if (!wsRes.ok) throw new Error('ws failed')
    expect(wsRes.data.devices[0].lighting?.beamAngleDeg).toBe(36)
    expect(wsRes.data.devices[0].installOverrides[0].verifyStatus).toBe('verified')
  })

  it('Excel (.xlsx) 模板生成与批量导入 + CSV 错误行拦截报告准确', async () => {
    const { catalogHandlers } = setupSlice2Context()

    // 1. 生成标准模板 Buffer 并追加 1 条错误行后导入
    const templateBuf = await buildCatalogTemplateBuffer()
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(templateBuf)
    workbook.worksheets[0].addRow([
      '测试品牌',
      'switch',
      '错误符号产品',
      'INVALID_CODE',
      'BAD-SKU-001',
      '白色',
      100
    ])
    const modifiedBuf = Buffer.from(await workbook.xlsx.writeBuffer())

    const xlsxImportRes = await catalogHandlers[IPC_CHANNELS.CATALOG_IMPORT_FILE]({
      fileName: 'catalog.xlsx',
      contentBase64: modifiedBuf.toString('base64')
    })
    expect(xlsxImportRes.ok).toBe(true)
    if (xlsxImportRes.ok) {
      expect(xlsxImportRes.data.importedCount).toBe(2)
      expect(xlsxImportRes.data.failedRows).toHaveLength(1)
      expect(xlsxImportRes.data.failedRows[0].skuCode).toBe('BAD-SKU-001')
    }

    // 2. CSV UTF-8 BOM 导入测试
    const csvContent =
      '\uFEFF品牌,品类,型号,符号,SKU,规格,单价,协议,供电,功率,PoE,网口,高度\n' +
      '飞利浦,light,Hue 射灯,LT_SPOT,PH-HUE-01,8W 24°,450,Zigbee,220V_AC,8,0,0,2600\n'
    const csvRes = await catalogHandlers[IPC_CHANNELS.CATALOG_IMPORT_FILE]({
      fileName: 'extra.csv',
      contentBase64: Buffer.from(csvContent, 'utf8').toString('base64')
    })
    expect(csvRes.ok).toBe(true)
    if (csvRes.ok) {
      expect(csvRes.data.importedCount).toBe(1)
      expect(csvRes.data.importedItems[0].skuCode).toBe('PH-HUE-01')
    }

    // 3. 非法符号编码通过 upsertSku 接口必须被拒绝
    const badUpsertRes = await catalogHandlers[IPC_CHANNELS.CATALOG_UPSERT_SKU]({
      brandName: 'Test',
      category: 'switch',
      modelName: 'Bad',
      symbolCode: 'NOT_EXISTS',
      skuCode: 'X1',
      variantName: '白',
      unitPriceCny: 10
    })
    expect(badUpsertRes.ok).toBe(false)
    if (!badUpsertRes.ok) {
      expect(badUpsertRes.error.code).toBe('VALIDATION_ERROR')
    }
  })
})
