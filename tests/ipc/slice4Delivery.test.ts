import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ExcelJS from 'exceljs'
import { afterEach, describe, expect, it } from 'vitest'
import { createDatabase, type DatabaseHandle } from '../../src/main/db/client'
import { assertNoPlaintextSecretsInArchive } from '../../src/main/exporters/shdsArchive'
import { createCatalogDeviceIpcHandlers } from '../../src/main/ipc/catalogDeviceIpc'
import { createDeliveryIpcHandlers } from '../../src/main/ipc/deliveryIpc'
import { createWorkspaceIpcHandlers } from '../../src/main/ipc/workspaceIpc'
import { CatalogDeviceService } from '../../src/main/services/catalogDeviceService'
import { DeliveryService } from '../../src/main/services/deliveryService'
import { WorkspaceService } from '../../src/main/services/workspaceService'
import { IPC_CHANNELS } from '../../src/shared/ipc/channels'

/**
 * Slice 4 交付导出、6 角色交底、样本项目与 .shds 无损归档闭环测试
 */

const tempDirs: string[] = []
const handles: DatabaseHandle[] = []

function setupSlice4Context() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shds-slice4-ipc-'))
  tempDirs.push(dir)
  const assetsDir = path.join(dir, 'assets')
  const outDir = path.join(dir, 'exports')

  const handle = createDatabase(path.join(dir, 'test.db'))
  handles.push(handle)

  const workspaceService = new WorkspaceService(handle.db, assetsDir)
  const catalogDeviceService = new CatalogDeviceService(handle.db)
  const deliveryService = new DeliveryService(handle.db, dir, assetsDir)

  const deliveryHandlers = createDeliveryIpcHandlers(
    handle.db,
    deliveryService,
    async (defaultName) => path.join(outDir, defaultName)
  )
  const workspaceHandlers = createWorkspaceIpcHandlers(workspaceService)
  const catalogHandlers = createCatalogDeviceIpcHandlers(catalogDeviceService)

  return { dir, outDir, deliveryHandlers, workspaceHandlers, catalogHandlers }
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

describe('Slice 4 四层样本项目、PDF/Excel/SVG 交付与 .shds 归档闭环', () => {
  it('一键生成四层住宅样本项目并完成 Excel / PDF / SVG / DXF / .shds 全套导出与恢复', async () => {
    const { outDir, deliveryHandlers, workspaceHandlers, catalogHandlers } =
      setupSlice4Context()

    // 1. 生成四层样本项目
    const sampleRes = await deliveryHandlers[IPC_CHANNELS.PROJECT_CREATE_SAMPLE]()
    expect(sampleRes.ok).toBe(true)
    if (!sampleRes.ok) return

    const projectId = sampleRes.data.project.id
    const floor1Id = sampleRes.data.activeFloorId
    expect(sampleRes.data.floors).toHaveLength(4)

    // 2. 验证 6 角色施工交底均已生成并支持状态流转
    const listTasksRes = await deliveryHandlers[IPC_CHANNELS.HANDOVER_LIST]({ projectId })
    expect(listTasksRes.ok).toBe(true)
    if (!listTasksRes.ok) return
    const roles = new Set(listTasksRes.data.map((t) => t.targetRole))
    expect(roles.size).toBe(6)

    const updTaskRes = await deliveryHandlers[IPC_CHANNELS.HANDOVER_UPDATE_STATUS]({
      taskId: listTasksRes.data[0].id,
      status: 'confirmed'
    })
    expect(updTaskRes.ok).toBe(true)
    if (updTaskRes.ok) expect(updTaskRes.data.status).toBe('confirmed')

    // 3. 导入一张参考 DXF 底图并自动布线，再导出全套 Excel（7 张表）
    const dxfSample = [
      '0',
      'SECTION',
      '2',
      'ENTITIES',
      '0',
      'LINE',
      '8',
      '0',
      '10',
      '100',
      '20',
      '100',
      '11',
      '5200',
      '21',
      '100',
      '0',
      'ENDSEC',
      '0',
      'EOF'
    ].join('\n')

    const importUnderlayRes = await workspaceHandlers[IPC_CHANNELS.UNDERLAY_IMPORT_FILE]({
      projectId,
      floorId: floor1Id,
      fileName: 'sample-underlay.dxf',
      contentBase64: Buffer.from(dxfSample, 'utf8').toString('base64'),
      dxfImportMode: 'reference'
    })
    expect(importUnderlayRes.ok).toBe(true)

    const excelRes = await deliveryHandlers[IPC_CHANNELS.EXPORT_EXCEL]({ projectId })
    expect(excelRes.ok).toBe(true)
    if (!excelRes.ok || !excelRes.data) return

    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.readFile(excelRes.data.savedPath)
    expect(workbook.worksheets).toHaveLength(8)
    expect(workbook.worksheets[0].name).toContain('设备采购')
    expect(workbook.worksheets[4].name).toContain('6角色施工交底')
    expect(workbook.worksheets[5].name).toContain('水电材料开槽')
    expect(workbook.worksheets[6].name).toContain('控灯与智能联动')
    expect(workbook.worksheets[7].name).toContain('设计总说明与房间分组标注')

    // 4. 导出离线中文 PDF 并验证文件头 %PDF-
    const pdfRes = await deliveryHandlers[IPC_CHANNELS.EXPORT_PDF]({
      projectId,
      floorId: floor1Id
    })
    expect(pdfRes.ok).toBe(true)
    if (!pdfRes.ok || !pdfRes.data) return
    const pdfBuf = fs.readFileSync(pdfRes.data.savedPath)
    expect(pdfBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-')
    expect(pdfBuf.length).toBeGreaterThan(1000)

    // 5. 导出矢量 SVG 与 DXF（均须自动包含导入的参考底图）
    const svgRes = await deliveryHandlers[IPC_CHANNELS.EXPORT_SVG]({
      projectId,
      floorId: floor1Id
    })
    expect(svgRes.ok).toBe(true)
    if (svgRes.ok && svgRes.data) {
      const svgText = fs.readFileSync(svgRes.data.savedPath, 'utf8')
      expect(svgText).toContain('<svg')
      expect(svgText).toContain('LT-001')
      expect(svgText).toContain('<line')
      expect(svgText).toContain('x2="5200"')
    }

    const dxfRes = await deliveryHandlers[IPC_CHANNELS.EXPORT_DXF]({
      projectId,
      floorId: floor1Id
    })
    expect(dxfRes.ok).toBe(true)
    if (dxfRes.ok && dxfRes.data) {
      const dxfText = fs.readFileSync(dxfRes.data.savedPath, 'utf8')
      expect(dxfText).toContain('A-UNDERLAY')
      expect(dxfText).toContain('设计总说明')
    }

    // 6. 导出 PNG DataURL
    const pngRes = await deliveryHandlers[IPC_CHANNELS.EXPORT_PNG]({
      projectId,
      floorId: floor1Id,
      pngDataUrl:
        'data:image/png;base64,' +
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64')
    })
    expect(pngRes.ok).toBe(true)

    // 7. 导出 .shds 归档 -> 校验零明文密钥 -> 再导入恢复并验证 4 层数据无损
    const shdsRes = await deliveryHandlers[IPC_CHANNELS.EXPORT_SHDS]({ projectId })
    expect(shdsRes.ok).toBe(true)
    if (!shdsRes.ok || !shdsRes.data) return

    const shdsBuf = fs.readFileSync(shdsRes.data.savedPath)
    expect(assertNoPlaintextSecretsInArchive(shdsBuf)).toBe(true)

    const importRes = await deliveryHandlers[IPC_CHANNELS.IMPORT_SHDS]({
      filePath: shdsRes.data.savedPath
    })
    expect(importRes.ok).toBe(true)
    if (!importRes.ok || !importRes.data) return

    expect(importRes.data.restoredFloors).toBe(4)
    expect(importRes.data.restoredDevices).toBeGreaterThanOrEqual(24)

    const restoredWs = await workspaceHandlers[IPC_CHANNELS.FLOOR_GET_WORKSPACE]({
      floorId: importRes.data.projectDetail.activeFloorId
    })
    expect(restoredWs.ok).toBe(true)
    if (restoredWs.ok) {
      expect(restoredWs.data.circuits.length).toBeGreaterThanOrEqual(1)
      expect(restoredWs.data.switchBindings.length).toBeGreaterThanOrEqual(2)
      expect(restoredWs.data.cableRuns.length).toBeGreaterThanOrEqual(2)
      expect(restoredWs.data.networkLinks.length).toBeGreaterThanOrEqual(1)
      expect(restoredWs.data.smartLinkages.length).toBeGreaterThanOrEqual(1)
    }

    // 7.5 向楼层添加圆弧、负坐标线段、文字标注与冷水管后，验证 PDF 与 DXF 导出兼容无崩坏
    const saveCadRes = await workspaceHandlers[IPC_CHANNELS.CAD_SAVE_FLOOR_SNAPSHOT]({
      floorId: floor1Id,
      entities: [
        {
          id: 'ent-neg-line',
          floorId: floor1Id,
          layerId: sampleRes.data.layers.find((l) => l.code === 'A-WALL')?.id ?? sampleRes.data.layers[0].id,
          entityType: 'line',
          geometry: {
            type: 'line',
            start: { xMm: -1500, yMm: -800 },
            end: { xMm: 200, yMm: -800 }
          },
          style: {},
          source: 'manual',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        },
        {
          id: 'ent-arc-1',
          floorId: floor1Id,
          layerId: sampleRes.data.layers[0].id,
          entityType: 'arc',
          geometry: {
            type: 'arc',
            center: { xMm: 1000, yMm: 1000 },
            radiusMm: 600,
            startAngleDeg: 0,
            endAngleDeg: 90
          },
          style: {},
          source: 'manual',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        },
        {
          id: 'ent-text-1',
          floorId: floor1Id,
          layerId: sampleRes.data.layers[0].id,
          entityType: 'text',
          geometry: {
            type: 'text',
            position: { xMm: 1200, yMm: 1200 },
            text: '卫生间给排水预留',
            rotationDeg: 0
          },
          style: { fontSizeMm: 240 },
          source: 'manual',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }
      ]
    })
    expect(saveCadRes.ok).toBe(true)

    const pdfWithArcText = await deliveryHandlers[IPC_CHANNELS.EXPORT_PDF]({
      projectId,
      floorId: floor1Id
    })
    expect(pdfWithArcText.ok).toBe(true)
    if (pdfWithArcText.ok && pdfWithArcText.data) {
      const buf2 = fs.readFileSync(pdfWithArcText.data.savedPath)
      expect(buf2.subarray(0, 5).toString('ascii')).toBe('%PDF-')
      expect(buf2.length).toBeGreaterThan(1000)
    }

    const dxfNegRes = await deliveryHandlers[IPC_CHANNELS.EXPORT_DXF]({
      projectId,
      floorId: floor1Id
    })
    expect(dxfNegRes.ok).toBe(true)
    if (dxfNegRes.ok && dxfNegRes.data) {
      const dxfNegText = fs.readFileSync(dxfNegRes.data.savedPath, 'utf8')
      expect(dxfNegText).toContain('W-COLD')
      expect(dxfNegText).toContain('-1500')
    }

    // 8. 未配置 ODA 路径直接转 DWG 必须返回清晰提示（不崩溃）
    const noOdaRes = await deliveryHandlers[IPC_CHANNELS.EXPORT_DWG_VIA_ODA]({
      projectId,
      floorId: floor1Id,
      outputPath: path.join(outDir, 'test.dwg')
    })
    expect(noOdaRes.ok).toBe(false)
    if (!noOdaRes.ok) {
      expect(noOdaRes.error.code).toBe('VALIDATION_ERROR')
    }

    // 验证目录列表与 ODA 设置写入
    const setOdaRes = await deliveryHandlers[IPC_CHANNELS.SETTINGS_SET_ODA]({
      odaConverterPath: 'C:\\ODA\\ODAFileConverter.exe'
    })
    expect(setOdaRes.ok).toBe(true)
    const getOdaRes = await deliveryHandlers[IPC_CHANNELS.SETTINGS_GET_ODA]()
    expect(getOdaRes.ok).toBe(true)
    if (getOdaRes.ok) {
      expect(getOdaRes.data.odaConverterPath).toBe('C:\\ODA\\ODAFileConverter.exe')
    }

    // 防止未使用变量告警
    expect(catalogHandlers).toBeDefined()
  })
})
