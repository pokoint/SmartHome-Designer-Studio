import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createDatabase, type DatabaseHandle } from '../../src/main/db/client'
import { getFloorWorkspaceRecord } from '../../src/main/db/repositories/floorWorkspaceRepo'
import { LightingSceneService } from '../../src/main/services/lightingSceneService'
import { createFourFloorSampleProject } from '../../src/main/services/sampleProjectSeeder'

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

describe('Slice 5 智能灯光情景服务与持久化（SSOT 零污染）', () => {
  it('四层样本工程自动包含 4 套灯光情景，且自定义 CRUD 不改写设备坐标', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shds-slice5-'))
    tempDirs.push(dir)
    const handle = createDatabase(path.join(dir, 'slice5.db'))
    openHandles.push(handle)

    const detail = createFourFloorSampleProject(handle.db)
    const firstFloorId = detail.activeFloorId

    const initialWorkspace = getFloorWorkspaceRecord(handle.db, firstFloorId)
    expect(initialWorkspace).not.toBeNull()
    expect(initialWorkspace?.lightingScenes.map((s) => s.name)).toEqual([
      '全亮模式',
      '会客模式',
      '观影模式',
      '起夜模式'
    ])

    const originalDeviceCoords = initialWorkspace!.devices.map((d) => ({
      id: d.id,
      x: d.positionXMm,
      y: d.positionYMm,
      rot: d.rotationDeg
    }))

    const service = new LightingSceneService(handle.db)
    const firstLight = initialWorkspace!.devices.find((d) => d.lighting !== null)!

    // 新建自定义场景
    const created = service.createScene({
      floorId: firstFloorId,
      name: '浪漫晚餐',
      ambientPreset: 'dusk',
      deviceStates: {
        [firstLight.id]: { on: true, dimmingPercent: 35, cctK: 2700 }
      }
    })
    expect(created.name).toBe('浪漫晚餐')
    expect(created.deviceStates[firstLight.id]?.dimmingPercent).toBe(35)

    // 更新场景亮度
    const updated = service.updateScene({
      sceneId: created.id,
      ambientPreset: 'night',
      deviceStates: {
        [firstLight.id]: { on: true, dimmingPercent: 20, cctK: 2400 }
      }
    })
    expect(updated.ambientPreset).toBe('night')
    expect(updated.deviceStates[firstLight.id]?.cctK).toBe(2400)

    // 删除场景
    service.deleteScene({ sceneId: created.id })

    // 重新补齐默认预设应保持幂等（不重复生成）
    const seededAgain = service.seedDefaultScenes({ floorId: firstFloorId })
    expect(seededAgain).toHaveLength(4)

    // 验证 SSOT 设备坐标完全未变动
    const afterWorkspace = getFloorWorkspaceRecord(handle.db, firstFloorId)!
    const afterCoords = afterWorkspace.devices.map((d) => ({
      id: d.id,
      x: d.positionXMm,
      y: d.positionYMm,
      rot: d.rotationDeg
    }))
    expect(afterCoords).toEqual(originalDeviceCoords)
  })
})
