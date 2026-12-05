import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createDatabase, type DatabaseHandle } from '../../src/main/db/client'
import { createProjectIpcHandlers } from '../../src/main/ipc/projectIpc'
import { createWorkspaceIpcHandlers } from '../../src/main/ipc/workspaceIpc'
import { ProjectService } from '../../src/main/services/projectService'
import { WorkspaceService } from '../../src/main/services/workspaceService'
import { IPC_CHANNELS } from '../../src/shared/ipc/channels'

/**
 * Slice 1 工作区 IPC 全链路集成测试（tests/ipc/slice1Ipc.test.ts）
 * 覆盖：
 * 1. 楼层创建/更新/删除（含禁止删除最后 1 个楼层）
 * 2. 房间多边形创建（自动算平方米面积）与删除
 * 3. 图层显隐/锁定持久化与 cad:saveFloorSnapshot 事务保存
 * 4. PNG 与 DXF 底图导入（SHA-256 归档 + 可编辑 DXF 图元写入 + 伪造文件头拦截）
 */

const tempDirs: string[] = []
const handles: DatabaseHandle[] = []

function setupContext() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shds-slice1-ipc-'))
  tempDirs.push(dir)
  const dbPath = path.join(dir, 'test.db')
  const assetsDir = path.join(dir, 'assets')

  const handle = createDatabase(dbPath)
  handles.push(handle)

  const projectService = new ProjectService(handle.db)
  const workspaceService = new WorkspaceService(handle.db, assetsDir)

  const projectHandlers = createProjectIpcHandlers(projectService, () => ({
    appName: 'Smart Home Designer Studio',
    version: '0.1.0',
    platform: 'win32',
    userDataPath: dir
  }))
  const workspaceHandlers = createWorkspaceIpcHandlers(workspaceService)

  return { dir, assetsDir, projectHandlers, workspaceHandlers }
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

describe('Slice 1 楼层、房间、CAD 快照与底图导入 IPC', () => {
  it('楼层管理：支持新建 2F、修改层高，禁止删除最后一个楼层', async () => {
    const { projectHandlers, workspaceHandlers } = setupContext()
    const projRes = await projectHandlers[IPC_CHANNELS.PROJECT_CREATE]({ name: '测试别墅' })
    expect(projRes.ok).toBe(true)
    if (!projRes.ok) return

    const projectId = projRes.data.project.id
    const floor1Id = projRes.data.activeFloorId

    // 只有 1 层时删除必须被拦截
    const delLastRes = await workspaceHandlers[IPC_CHANNELS.FLOOR_DELETE]({ floorId: floor1Id })
    expect(delLastRes.ok).toBe(false)
    if (!delLastRes.ok) {
      expect(delLastRes.error.code).toBe('VALIDATION_ERROR')
    }

    // 新建 2F，应自动生成 14 个标准图层
    const floor2Res = await workspaceHandlers[IPC_CHANNELS.FLOOR_CREATE]({
      projectId,
      name: '2F 二层',
      elevationMm: 3000,
      ceilingHeightMm: 2700
    })
    expect(floor2Res.ok).toBe(true)
    if (!floor2Res.ok) return
    expect(floor2Res.data.layers).toHaveLength(14)

    // 更新层高
    const updRes = await workspaceHandlers[IPC_CHANNELS.FLOOR_UPDATE]({
      floorId: floor2Res.data.floor.id,
      elevationMm: 3200
    })
    expect(updRes.ok).toBe(true)
    if (updRes.ok) {
      expect(updRes.data.elevationMm).toBe(3200)
    }

    // 现在可以删除 2F
    const delRes = await workspaceHandlers[IPC_CHANNELS.FLOOR_DELETE]({
      floorId: floor2Res.data.floor.id
    })
    expect(delRes.ok).toBe(true)
    if (delRes.ok) {
      expect(delRes.data.nextActiveFloorId).toBe(floor1Id)
      expect(delRes.data.remainingFloors).toHaveLength(1)
    }
  })

  it('支持图层锁定持久化、房间面积计算与 CAD 矢量事务快照保存', async () => {
    const { projectHandlers, workspaceHandlers } = setupContext()
    const projRes = await projectHandlers[IPC_CHANNELS.PROJECT_CREATE]({ name: '平层样板' })
    if (!projRes.ok) throw new Error('create project failed')

    const floorId = projRes.data.activeFloorId
    const wallLayer = projRes.data.layers.find((l) => l.code === 'A-WALL')!

    const layerRes = await workspaceHandlers[IPC_CHANNELS.LAYER_UPDATE]({
      layerId: wallLayer.id,
      locked: true
    })
    expect(layerRes.ok).toBe(true)
    if (layerRes.ok) expect(layerRes.data.locked).toBe(true)

    const roomRes = await workspaceHandlers[IPC_CHANNELS.ROOM_CREATE]({
      floorId,
      name: '客厅',
      roomType: 'living',
      polygon: [
        { xMm: 0, yMm: 0 },
        { xMm: 6000, yMm: 0 },
        { xMm: 6000, yMm: 4500 },
        { xMm: 0, yMm: 4500 }
      ]
    })
    expect(roomRes.ok).toBe(true)
    if (roomRes.ok) expect(roomRes.data.areaSqm).toBe(27)

    const saveRes = await workspaceHandlers[IPC_CHANNELS.CAD_SAVE_FLOOR_SNAPSHOT]({
      floorId,
      entities: [
        {
          id: 'wall-1',
          floorId,
          layerId: wallLayer.id,
          entityType: 'wall',
          geometry: {
            type: 'wall',
            start: { xMm: 0, yMm: 0 },
            end: { xMm: 6000, yMm: 0 }
          },
          style: { wallThicknessMm: 240 },
          source: 'manual',
          createdAt: '2026-12-03T00:00:00.000Z',
          updatedAt: '2026-12-03T00:00:00.000Z'
        }
      ]
    })
    expect(saveRes.ok).toBe(true)

    const wsRes = await workspaceHandlers[IPC_CHANNELS.FLOOR_GET_WORKSPACE]({ floorId })
    expect(wsRes.ok).toBe(true)
    if (!wsRes.ok) return
    expect(wsRes.data.rooms).toHaveLength(1)
    expect(wsRes.data.cadEntities).toHaveLength(1)
    expect(wsRes.data.layers.find((l) => l.id === wallLayer.id)?.locked).toBe(true)
  })

  it('底图导入：校验 PNG 魔数归档、DXF 转为可编辑图元，并拦截伪造文件头', async () => {
    const { projectHandlers, workspaceHandlers } = setupContext()
    const projRes = await projectHandlers[IPC_CHANNELS.PROJECT_CREATE]({ name: '底图测试' })
    if (!projRes.ok) throw new Error('create project failed')

    const projectId = projRes.data.project.id
    const floorId = projRes.data.activeFloorId

    // 1. 合法 PNG 文件头导入 + 比例校准
    const minimalPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d
    ])
    const pngRes = await workspaceHandlers[IPC_CHANNELS.UNDERLAY_IMPORT_FILE]({
      projectId,
      floorId,
      fileName: '户型图.png',
      contentBase64: minimalPng.toString('base64')
    })
    expect(pngRes.ok).toBe(true)
    if (!pngRes.ok) return

    const calRes = await workspaceHandlers[IPC_CHANNELS.UNDERLAY_UPDATE_CALIBRATION]({
      drawingId: pngRes.data.drawing.id,
      scaleMmPerPx: 8.5,
      opacity: 0.6
    })
    expect(calRes.ok).toBe(true)
    if (calRes.ok) {
      expect(calRes.data.scaleMmPerPx).toBe(8.5)
      expect(calRes.data.opacity).toBe(0.6)
    }

    // 2. 伪造扩展名（文本冒充 PNG）必须被拦截
    const fakePngRes = await workspaceHandlers[IPC_CHANNELS.UNDERLAY_IMPORT_FILE]({
      projectId,
      floorId,
      fileName: 'bad.png',
      contentBase64: Buffer.from('not-a-png').toString('base64')
    })
    expect(fakePngRes.ok).toBe(false)
    if (!fakePngRes.ok) {
      expect(fakePngRes.error.code).toBe('VALIDATION_ERROR')
    }

    // 3. 可编辑 DXF 导入并入库
    const dxfBody = `0\nSECTION\n2\nENTITIES\n0\nLINE\n8\nWALLS\n10\n0\n20\n0\n11\n3000\n21\n0\n0\nENDSEC\n0\nEOF\n`
    const dxfRes = await workspaceHandlers[IPC_CHANNELS.UNDERLAY_IMPORT_FILE]({
      projectId,
      floorId,
      fileName: 'plan.dxf',
      contentBase64: Buffer.from(dxfBody, 'utf8').toString('base64'),
      dxfImportMode: 'editable'
    })
    expect(dxfRes.ok).toBe(true)
    if (dxfRes.ok) {
      expect(dxfRes.data.addedEntities).toHaveLength(1)
      expect(dxfRes.data.addedLayers.some((l) => l.code === 'DXF-WALLS')).toBe(true)
    }

    // 4. 先以锁定参考模式(reference)导入 DXF，再测试一键解锁为可编辑矢量图元
    const refDxfRes = await workspaceHandlers[IPC_CHANNELS.UNDERLAY_IMPORT_FILE]({
      projectId,
      floorId,
      fileName: 'locked-ref.dxf',
      contentBase64: Buffer.from(dxfBody, 'utf8').toString('base64'),
      dxfImportMode: 'reference'
    })
    expect(refDxfRes.ok).toBe(true)
    if (!refDxfRes.ok) return
    expect(refDxfRes.data.drawing.drawingType).toBe('dxf_reference')
    expect(refDxfRes.data.addedEntities).toHaveLength(0)

    const unlockRes = await workspaceHandlers[IPC_CHANNELS.UNDERLAY_UNLOCK_TO_EDITABLE]({
      drawingId: refDxfRes.data.drawing.id
    })
    expect(unlockRes.ok).toBe(true)
    if (unlockRes.ok) {
      expect(unlockRes.data.convertedCount).toBe(1)
      expect(unlockRes.data.drawing.drawingType).toBe('dxf_unlocked')
      expect(unlockRes.data.addedEntities).toHaveLength(1)
    }
  })
})
