import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import DxfParser, { type IInsertEntity } from 'dxf-parser'
import { afterEach, describe, expect, it } from 'vitest'
import { createDatabase, type DatabaseHandle } from '../../src/main/db/client'
import { getFloorWorkspaceRecord } from '../../src/main/db/repositories/floorWorkspaceRepo'
import { generateFloorDxfContent } from '../../src/main/exporters/dxfExporter'
import { createFourFloorSampleProject } from '../../src/main/services/sampleProjectSeeder'
import { dxfToWorld } from '../../src/shared/geometry/coords'

/**
 * 关键闭环测试：模型一键转标准 DXF 后立即使用 dxf-parser 回读校验
 * 校验内容：
 * 1. $INSUNITS === 4（毫米 mm）
 * 2. 9 个标准国标 CAD 图层均存在
 * 3. 所有设备对应的国标图块 BLOCK 已注册且数量匹配
 * 4. 每个 INSERT 块参照坐标逆转回世界坐标后误差 < 0.01mm
 */

const tempDirs: string[] = []
const handles: DatabaseHandle[] = []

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

describe('模型一键转标准 DXF 闭环回读校验', () => {
  it('导出的 .dxf 用 dxf-parser 回读后，标准图层、BLOCK 数量及 INSERT 坐标误差 < 0.01mm', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shds-dxf-roundtrip-'))
    tempDirs.push(dir)
    const handle = createDatabase(path.join(dir, 'sample.db'))
    handles.push(handle)

    const sample = createFourFloorSampleProject(handle.db)
    const floor1Ws = getFloorWorkspaceRecord(handle.db, sample.activeFloorId)!
    expect(floor1Ws.devices.length).toBeGreaterThanOrEqual(6)

    const exportMeta = generateFloorDxfContent(sample.project.name, floor1Ws)

    // 立即使用独立的 dxf-parser 回读验证生成的 DXF 文本
    const parser = new DxfParser()
    const reparsed = parser.parseSync(exportMeta.dxfContent)
    expect(reparsed).not.toBeNull()
    if (!reparsed) return

    // 1. 单位必须为毫米 ($INSUNITS = 4)
    expect(reparsed.header['$INSUNITS']).toBe(4)

    // 2. 9 个标准图层必须全部存在
    const layerNames = Object.keys(reparsed.tables?.layer?.layers ?? {})
    for (const expectedLayer of [
      'A-WALL',
      'A-ROOM',
      'E-LIGHT',
      'E-SWITCH',
      'E-CTRL',
      'E-POWER',
      'E-WEAK',
      'E-DIM',
      'E-TITLE'
    ]) {
      expect(layerNames).toContain(expectedLayer)
    }

    // 3. 验证国标符号 BLOCK 均已定义
    const blockNames = Object.keys(reparsed.blocks ?? {})
    for (const expectedBlock of exportMeta.blockNames) {
      expect(blockNames).toContain(expectedBlock)
    }

    // 4. 验证导出的 INSERT 实体数量与世界坐标精度 (< 0.01mm)
    const inserts = reparsed.entities.filter(
      (e): e is IInsertEntity => e.type === 'INSERT'
    )
    expect(inserts).toHaveLength(floor1Ws.devices.length)

    for (const dev of floor1Ws.devices) {
      const expectedBlock = `GB_${dev.symbolCode}`
      const matched = inserts.find((ins) => {
        if (ins.name !== expectedBlock) return false
        const backWorld = dxfToWorld({
          x: ins.position.x,
          y: ins.position.y
        })
        return (
          Math.abs(backWorld.xMm - dev.positionXMm) < 0.01 &&
          Math.abs(backWorld.yMm - dev.positionYMm) < 0.01
        )
      })
      expect(matched).toBeDefined()
    }

    // 5. E-TITLE 图层包含图例统计表文字
    const titleTexts = reparsed.entities.filter(
      (e) => e.layer === 'E-TITLE' && e.type === 'TEXT'
    )
    expect(titleTexts.length).toBeGreaterThanOrEqual(2)
  })
})
