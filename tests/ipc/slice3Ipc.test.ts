import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createDatabase, type DatabaseHandle } from '../../src/main/db/client'
import { ensureDefaultCatalogSeed } from '../../src/main/db/repositories/catalogRepo'
import { createCatalogDeviceIpcHandlers } from '../../src/main/ipc/catalogDeviceIpc'
import { createProjectIpcHandlers } from '../../src/main/ipc/projectIpc'
import { createWiringNetworkIpcHandlers } from '../../src/main/ipc/wiringNetworkIpc'
import { createWorkspaceIpcHandlers } from '../../src/main/ipc/workspaceIpc'
import { CatalogDeviceService } from '../../src/main/services/catalogDeviceService'
import { ProjectService } from '../../src/main/services/projectService'
import { WiringNetworkService } from '../../src/main/services/wiringNetworkService'
import { WorkspaceService } from '../../src/main/services/workspaceService'
import { IPC_CHANNELS } from '../../src/shared/ipc/channels'

/**
 * Slice 3 强弱电回路、控制弧线、四维走线、PoE 与删除防呆 IPC 集成测试
 */

const tempDirs: string[] = []
const handles: DatabaseHandle[] = []

function setupSlice3Context() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shds-slice3-ipc-'))
  tempDirs.push(dir)
  const handle = createDatabase(path.join(dir, 'test.db'))
  handles.push(handle)
  ensureDefaultCatalogSeed(handle.db)

  const projectService = new ProjectService(handle.db)
  const workspaceService = new WorkspaceService(handle.db, path.join(dir, 'assets'))
  const catalogDeviceService = new CatalogDeviceService(handle.db)
  const wiringNetworkService = new WiringNetworkService(handle.db)

  return {
    projectHandlers: createProjectIpcHandlers(projectService, () => ({
      appName: 'Smart Home Designer Studio',
      version: '0.1.0',
      platform: 'win32',
      userDataPath: dir
    })),
    workspaceHandlers: createWorkspaceIpcHandlers(workspaceService),
    catalogHandlers: createCatalogDeviceIpcHandlers(catalogDeviceService),
    wiringHandlers: createWiringNetworkIpcHandlers(wiringNetworkService)
  }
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

describe('Slice 3 回路控制、四维线缆、网络 PoE 与删除防呆 IPC', () => {
  it('完整打通回路创建、开关控制弧线、四维走线实测更新与 PoE 链路落库', async () => {
    const { projectHandlers, workspaceHandlers, catalogHandlers, wiringHandlers } =
      setupSlice3Context()

    const projRes = await projectHandlers[IPC_CHANNELS.PROJECT_CREATE]({ name: '水电测试项目' })
    if (!projRes.ok) throw new Error('create project failed')
    const floorId = projRes.data.activeFloorId

    const catRes = await catalogHandlers[IPC_CHANNELS.CATALOG_LIST]()
    if (!catRes.ok) throw new Error('catalog list failed')

    const swSku = catRes.data.find((i) => i.symbolCode === 'SW_2G_1W')!
    const ltSku = catRes.data.find((i) => i.symbolCode === 'LT_SPOT')!
    const boxSku = catRes.data.find((i) => i.symbolCode === 'NET_BOX')!
    const apSku = catRes.data.find((i) => i.symbolCode === 'NET_AP_CEIL')!

    const sw = await catalogHandlers[IPC_CHANNELS.DEVICE_PLACE]({
      floorId,
      skuId: swSku.skuId,
      positionXMm: 500,
      positionYMm: 500
    })
    const lt = await catalogHandlers[IPC_CHANNELS.DEVICE_PLACE]({
      floorId,
      skuId: ltSku.skuId,
      positionXMm: 2500,
      positionYMm: 1500
    })
    const box = await catalogHandlers[IPC_CHANNELS.DEVICE_PLACE]({
      floorId,
      skuId: boxSku.skuId,
      positionXMm: 200,
      positionYMm: 2000
    })
    const ap = await catalogHandlers[IPC_CHANNELS.DEVICE_PLACE]({
      floorId,
      skuId: apSku.skuId,
      positionXMm: 3500,
      positionYMm: 2000
    })
    if (!sw.ok || !lt.ok || !box.ok || !ap.ok) throw new Error('place failed')

    // 1. 创建强电回路
    const cirRes = await wiringHandlers[IPC_CHANNELS.CIRCUIT_CREATE]({
      floorId,
      circuitCode: 'WL-1',
      name: '客厅射灯主路',
      breakerAmps: 16
    })
    expect(cirRes.ok).toBe(true)
    if (!cirRes.ok) return

    // 2. 创建开关控制弧线
    const bindRes = await wiringHandlers[IPC_CHANNELS.SWITCH_BINDING_CREATE]({
      floorId,
      switchDeviceId: sw.data.id,
      gangIndex: 1,
      targetCircuitId: cirRes.data.id,
      targetDeviceId: lt.data.id
    })
    expect(bindRes.ok).toBe(true)

    // 3. 创建强电走线并更新现场实测长度
    const cableRes = await wiringHandlers[IPC_CHANNELS.CABLE_RUN_CREATE]({
      floorId,
      circuitId: cirRes.data.id,
      fromDeviceId: sw.data.id,
      toDeviceId: lt.data.id,
      cableKind: 'power',
      cableSpec: 'BV-3x2.5',
      points: [
        { xMm: 500, yMm: 500 },
        { xMm: 2500, yMm: 500 },
        { xMm: 2500, yMm: 1500 }
      ]
    })
    expect(cableRes.ok).toBe(true)
    if (!cableRes.ok) return
    expect(cableRes.data.estimatedLengthMm).toBe(3000)

    const updCableRes = await wiringHandlers[IPC_CHANNELS.CABLE_RUN_UPDATE_MEASURED]({
      cableRunId: cableRes.data.id,
      measuredLengthMm: 9500
    })
    expect(updCableRes.ok).toBe(true)
    if (updCableRes.ok) {
      expect(updCableRes.data.measuredLengthMm).toBe(9500)
      expect(updCableRes.data.purchaseLengthMm).toBe(11000)
    }

    // 3.5 通过 cableRun:update 更新单段线缆规格，并测试创建冷热水给水管路
    const editCableRes = await wiringHandlers[IPC_CHANNELS.CABLE_RUN_UPDATE]({
      cableRunId: cableRes.data.id,
      cableSpec: 'BV-3x4.0'
    })
    expect(editCableRes.ok).toBe(true)
    if (editCableRes.ok) {
      expect(editCableRes.data.cableSpec).toBe('BV-3x4.0')
    }

    const pipeRes = await wiringHandlers[IPC_CHANNELS.CABLE_RUN_CREATE]({
      floorId,
      fromDeviceId: sw.data.id,
      toDeviceId: lt.data.id,
      cableKind: 'water_hot',
      cableSpec: 'PPR DN20 热水管',
      points: [
        { xMm: 500, yMm: 500 },
        { xMm: 2500, yMm: 1500 }
      ]
    })
    expect(pipeRes.ok).toBe(true)
    if (pipeRes.ok) {
      expect(pipeRes.data.cableKind).toBe('water_hot')
    }

    // 4. 创建 PoE 网络链路
    const netRes = await wiringHandlers[IPC_CHANNELS.NETWORK_LINK_CREATE]({
      floorId,
      uplinkDeviceId: box.data.id,
      downlinkDeviceId: ap.data.id,
      portLabel: 'Port-01',
      poePowerW: 13.5
    })
    expect(netRes.ok).toBe(true)

    // 5. 验证工作区完整读取
    const wsRes = await workspaceHandlers[IPC_CHANNELS.FLOOR_GET_WORKSPACE]({ floorId })
    expect(wsRes.ok).toBe(true)
    if (!wsRes.ok) return
    expect(wsRes.data.circuits).toHaveLength(1)
    expect(wsRes.data.switchBindings).toHaveLength(1)
    expect(wsRes.data.cableRuns).toHaveLength(2)
    expect(wsRes.data.networkLinks).toHaveLength(1)

    // 6. 删除防呆测试：直接删除被引用的开关必须被拦截
    const impactRes = await catalogHandlers[IPC_CHANNELS.DEVICE_CHECK_DELETE_IMPACT]({
      deviceId: sw.data.id
    })
    expect(impactRes.ok).toBe(true)
    if (impactRes.ok) {
      expect(impactRes.data.hasReferences).toBe(true)
      expect(impactRes.data.switchBindingCount).toBe(1)
      expect(impactRes.data.cableRunCount).toBe(2)
    }

    const blockedDelete = await catalogHandlers[IPC_CHANNELS.DEVICE_DELETE]({
      deviceId: sw.data.id
    })
    expect(blockedDelete.ok).toBe(false)
    if (!blockedDelete.ok) {
      expect(blockedDelete.error.code).toBe('VALIDATION_ERROR')
    }

    // 7. 确认后强制删除成功并级联清理 switchBindings
    const forceDelete = await catalogHandlers[IPC_CHANNELS.DEVICE_DELETE]({
      deviceId: sw.data.id,
      force: true
    })
    expect(forceDelete.ok).toBe(true)

    const wsAfter = await workspaceHandlers[IPC_CHANNELS.FLOOR_GET_WORKSPACE]({ floorId })
    if (wsAfter.ok) {
      expect(wsAfter.data.switchBindings).toHaveLength(0)
    }
  })
})
