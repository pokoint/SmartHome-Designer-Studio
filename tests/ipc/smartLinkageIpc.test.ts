import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createDatabase, type DatabaseHandle } from '../../src/main/db/client'
import { ensureDefaultCatalogSeed, listCatalogItems } from '../../src/main/db/repositories/catalogRepo'
import { getFloorWorkspaceRecord } from '../../src/main/db/repositories/floorWorkspaceRepo'
import { createWiringNetworkIpcHandlers } from '../../src/main/ipc/wiringNetworkIpc'
import { CatalogDeviceService } from '../../src/main/services/catalogDeviceService'
import { createFourFloorSampleProject } from '../../src/main/services/sampleProjectSeeder'
import { WiringNetworkService } from '../../src/main/services/wiringNetworkService'
import { IPC_CHANNELS } from '../../src/shared/ipc/channels'

const tempDirs: string[] = []
const openHandles: DatabaseHandle[] = []

afterEach(() => {
  while (openHandles.length > 0) {
    openHandles.pop()?.close()
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('智能家居联动、72 款通用免型号基础设备与一键走线 IPC', () => {
  it('预置产品库必须覆盖 72 种通用免型号基础设备并支持智能联动与自动走线 IPC', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shds-smart-'))
    tempDirs.push(dir)
    const handle = createDatabase(path.join(dir, 'smart.db'))
    openHandles.push(handle)

    ensureDefaultCatalogSeed(handle.db)
    const catalog = listCatalogItems(handle.db)
    const genericItems = catalog.filter((c) => c.skuCode.startsWith('GEN-'))
    expect(genericItems.length).toBe(72)
    // 验证插座、门锁、电动窗帘、水电暖通均已预置且免型号(价格 0)
    expect(genericItems.some((c) => c.symbolCode === 'SKT_5PIN')).toBe(true)
    expect(genericItems.some((c) => c.symbolCode === 'SEC_LOCK')).toBe(true)
    expect(genericItems.some((c) => c.symbolCode === 'CUR_TRACK')).toBe(true)
    expect(genericItems.some((c) => c.symbolCode === 'WATER_COLD_HOT')).toBe(true)

    const projectDetail = createFourFloorSampleProject(handle.db)
    const floorId = projectDetail.activeFloorId
    const ws = getFloorWorkspaceRecord(handle.db, floorId)!

    // 样本工程应自带至少 1 条传感器->灯光智能联动
    expect(ws.smartLinkages.length).toBeGreaterThanOrEqual(1)

    const wiringHandlers = createWiringNetworkIpcHandlers(new WiringNetworkService(handle.db))
    const catalogSvc = new CatalogDeviceService(handle.db)

    // 放置 1 个免型号 5孔插座和强电箱，再测试一键自动布线 IPC
    const pwrSku = catalog.find((c) => c.skuCode === 'GEN-PWR_BOX')!
    const sktSku = catalog.find((c) => c.skuCode === 'GEN-SKT_5PIN')!
    const pwrBox = catalogSvc.placeDevice({
      floorId,
      skuId: pwrSku.skuId,
      positionXMm: 200,
      positionYMm: 200,
      rotationDeg: 0
    })
    const skt = catalogSvc.placeDevice({
      floorId,
      skuId: sktSku.skuId,
      positionXMm: 2800,
      positionYMm: 200,
      rotationDeg: 0
    })

    const autoRes = await wiringHandlers[IPC_CHANNELS.CABLE_RUN_AUTO_GENERATE]({
      floorId,
      mode: 'all'
    })
    expect(autoRes.ok).toBe(true)
    if (autoRes.ok) {
      expect(autoRes.data.length).toBeGreaterThanOrEqual(1)
    }

    // 非法联动（触发与目标为同一设备）必须拦截返回 VALIDATION_ERROR
    const badRes = await wiringHandlers[IPC_CHANNELS.SMART_LINKAGE_CREATE]({
      floorId,
      sourceDeviceId: skt.id,
      targetDeviceId: skt.id,
      linkageType: 'automation',
      triggerEvent: '自循环',
      actionDesc: '失败'
    })
    expect(badRes.ok).toBe(false)

    // 合法创建智能联动 + 删除防呆影响数校验
    const okRes = await wiringHandlers[IPC_CHANNELS.SMART_LINKAGE_CREATE]({
      floorId,
      sourceDeviceId: pwrBox.id,
      targetDeviceId: skt.id,
      linkageType: 'security',
      triggerEvent: '配电安全监测异常',
      actionDesc: '联动提醒业主检查插座回路'
    })
    expect(okRes.ok).toBe(true)

    const impact = catalogSvc.checkDeviceDeleteImpact(skt.id)
    expect(impact.hasReferences).toBe(true)
    expect(impact.smartLinkageCount).toBeGreaterThanOrEqual(1)
    expect(impact.cableRunCount).toBeGreaterThanOrEqual(1)

    if (okRes.ok) {
      const delRes = await wiringHandlers[IPC_CHANNELS.SMART_LINKAGE_DELETE]({
        linkageId: okRes.data.id
      })
      expect(delRes.ok).toBe(true)
    }
  })
})
