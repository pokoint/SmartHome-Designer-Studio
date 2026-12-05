import { describe, expect, it } from 'vitest'
import {
  applyOrthoConstraint,
  findBestSnapPoint,
  projectDistanceAlongDirection
} from '../../src/shared/geometry/snap'
import type { CadEntityRecord } from '../../src/shared/types/domain'

function makeLineEntity(
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): CadEntityRecord {
  const now = '2026-12-03T00:00:00.000Z'
  return {
    id,
    floorId: 'f1',
    layerId: 'l1',
    entityType: 'line',
    geometry: {
      type: 'line',
      start: { xMm: x1, yMm: y1 },
      end: { xMm: x2, yMm: y2 }
    },
    style: {},
    source: 'manual',
    createdAt: now,
    updatedAt: now
  }
}

/**
 * 对象捕捉（F3 OSNAP）与正交锁定（F8 ORTHO）单元测试
 */
describe('CAD 对象捕捉与正交约束', () => {
  const entities: CadEntityRecord[] = [
    makeLineEntity('l1', 0, 1000, 4000, 1000),
    makeLineEntity('l2', 2000, 0, 2000, 2000)
  ]

  it('优先捕捉端点，其次交点、中点、垂足与网格', () => {
    // 靠近 (4000, 1000) 端点
    const endpointHit = findBestSnapPoint({ xMm: 3985, yMm: 1012 }, entities, {
      osnapEnabled: true,
      toleranceMm: 30
    })
    expect(endpointHit?.kind).toBe('endpoint')
    expect(endpointHit?.point).toEqual({ xMm: 4000, yMm: 1000 })

    // 靠近两线交点 (2000, 1000)（同时也是 l1/l2 中点，交点优先级高于中点）
    const intersectionHit = findBestSnapPoint({ xMm: 2010, yMm: 990 }, entities, {
      osnapEnabled: true,
      toleranceMm: 30
    })
    expect(intersectionHit?.kind).toBe('intersection')
    expect(intersectionHit?.point).toEqual({ xMm: 2000, yMm: 1000 })

    // 垂足捕捉：从锚点 (1200, 2500) 向水平线 y=1000 下落垂足 (1200, 1000)
    const perpHit = findBestSnapPoint({ xMm: 1208, yMm: 1005 }, [entities[0]], {
      osnapEnabled: true,
      toleranceMm: 30,
      anchorPoint: { xMm: 1200, yMm: 2500 }
    })
    expect(perpHit?.kind).toBe('perpendicular')
    expect(perpHit?.point).toEqual({ xMm: 1200, yMm: 1000 })

    // 网格捕捉
    const gridHit = findBestSnapPoint({ xMm: 506, yMm: 396 }, [], {
      osnapEnabled: true,
      toleranceMm: 20,
      gridStepMm: 100
    })
    expect(gridHit?.kind).toBe('grid')
    expect(gridHit?.point).toEqual({ xMm: 500, yMm: 400 })
  })

  it('关闭 F3 时不返回任何捕捉点', () => {
    const res = findBestSnapPoint({ xMm: 0, yMm: 1000 }, entities, {
      osnapEnabled: false,
      toleranceMm: 50
    })
    expect(res).toBeNull()
  })

  it('F8 正交锁定与精确毫米长度投影准确', () => {
    const orthoHorizontal = applyOrthoConstraint(
      { xMm: 1000, yMm: 1000 },
      { xMm: 3500, yMm: 1250 }
    )
    expect(orthoHorizontal).toEqual({ xMm: 3500, yMm: 1000 })

    const orthoVertical = applyOrthoConstraint(
      { xMm: 1000, yMm: 1000 },
      { xMm: 1150, yMm: 3800 }
    )
    expect(orthoVertical).toEqual({ xMm: 1000, yMm: 3800 })

    // 沿正右方精确绘制 3200mm
    const exactEnd = projectDistanceAlongDirection(
      { xMm: 500, yMm: 500 },
      { xMm: 900, yMm: 500 },
      3200
    )
    expect(exactEnd).toEqual({ xMm: 3700, yMm: 500 })
  })

  it('4000+ 条大批量图元下 findBestSnapPoint 依然毫秒级精准捕捉（空间剪枝防 O(N²) 卡死）', () => {
    const bulk: typeof entities = []
    for (let i = 0; i < 4000; i += 1) {
      const y = i * 50
      bulk.push({
        ...entities[0],
        id: `bulk-${i}`,
        geometry: {
          type: 'line',
          start: { xMm: 0, yMm: y },
          end: { xMm: 3000, yMm: y }
        }
      })
    }
    bulk.push({
      ...entities[0],
      id: 'bulk-cross',
      geometry: {
        type: 'line',
        start: { xMm: 1500, yMm: 0 },
        end: { xMm: 1500, yMm: 1000 }
      }
    })

    const t0 = performance.now()
    const hit = findBestSnapPoint({ xMm: 1504, yMm: 504 }, bulk, {
      osnapEnabled: true,
      toleranceMm: 30
    })
    const elapsedMs = performance.now() - t0
    expect(hit?.kind).toBe('intersection')
    expect(hit?.point).toEqual({ xMm: 1500, yMm: 500 })
    expect(elapsedMs).toBeLessThan(200)
  })
})
