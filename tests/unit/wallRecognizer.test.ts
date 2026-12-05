import { describe, expect, it } from 'vitest'
import {
  inferSmartInstallHeightMm,
  recognizeWallsFromCad,
  snapDeviceToNearestWall
} from '../../src/shared/cad/wallRecognizer'
import type { CadEntityRecord, LayerSummary } from '../../src/shared/types/domain'

const now = '2026-12-03T00:00:00.000Z'

const baseLayers: LayerSummary[] = [
  {
    id: 'l-plain',
    floorId: 'f1',
    code: 'DXF-0',
    name: '建筑轮廓',
    colorHex: '#94A3B8',
    lineType: 'CONTINUOUS',
    visible: true,
    locked: false,
    sortOrder: 1
  }
]

describe('CAD 墙体识别、设备贴墙朝向与智能高度引擎', () => {
  it('能从普通平行双线精确识别出中心线、厚度 240mm 与预设高度', () => {
    const entities: CadEntityRecord[] = [
      {
        id: 'line-top',
        floorId: 'f1',
        layerId: 'l-plain',
        entityType: 'line',
        geometry: { type: 'line', start: { xMm: 0, yMm: 0 }, end: { xMm: 5000, yMm: 0 } },
        style: {},
        source: 'dxf_import',
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'line-bot',
        floorId: 'f1',
        layerId: 'l-plain',
        entityType: 'line',
        geometry: { type: 'line', start: { xMm: 200, yMm: 240 }, end: { xMm: 4800, yMm: 240 } },
        style: {},
        source: 'dxf_import',
        createdAt: now,
        updatedAt: now
      }
    ]

    const walls = recognizeWallsFromCad(entities, baseLayers, 3000)
    expect(walls).toHaveLength(1)
    expect(walls[0].source).toBe('double_line')
    expect(walls[0].thicknessMm).toBe(240)
    expect(walls[0].heightMm).toBe(3000)
    expect(walls[0].start.yMm).toBe(120)
    expect(walls[0].start.xMm).toBe(200)
    expect(walls[0].end.xMm).toBe(4800)
  })

  it('放置墙装开关时能对齐最近竖向墙体倾角，且吊顶灯具自动适配吊顶高度', () => {
    const vWall: CadEntityRecord = {
      id: 'wall-v',
      floorId: 'f1',
      layerId: 'l-plain',
      entityType: 'wall',
      geometry: { type: 'wall', start: { xMm: 1000, yMm: 0 }, end: { xMm: 1000, yMm: 4000 } },
      style: { wallThicknessMm: 200 },
      source: 'manual',
      createdAt: now,
      updatedAt: now
    }

    const snap = snapDeviceToNearestWall({ xMm: 1120, yMm: 2000 }, [vWall], baseLayers, 300)
    expect(snap.snapped).toBe(true)
    expect(snap.rotationDeg).toBe(90)
    expect(snap.wallPoint.xMm).toBe(1000)

    expect(inferSmartInstallHeightMm('LT_SPOT', 2550, 2600)).toBe(2550)
    expect(inferSmartInstallHeightMm('SW_1G_1W', 2550, 1300)).toBe(1300)
    expect(inferSmartInstallHeightMm('WATER_DRAIN', 2550, 0)).toBe(0)
  })

  it('2000 条高密建筑线段下 recognizeWallsFromCad 与 snapDeviceToNearestWall 均保持快速完成', () => {
    const denseLines: CadEntityRecord[] = []
    for (let i = 0; i < 500; i += 1) {
      const yBase = i * 800
      denseLines.push(
        {
          id: `dl-a-${i}`,
          floorId: 'f1',
          layerId: 'l-plain',
          entityType: 'line',
          geometry: { type: 'line', start: { xMm: 0, yMm: yBase }, end: { xMm: 4000, yMm: yBase } },
          style: {},
          source: 'dxf_import',
          createdAt: now,
          updatedAt: now
        },
        {
          id: `dl-b-${i}`,
          floorId: 'f1',
          layerId: 'l-plain',
          entityType: 'line',
          geometry: {
            type: 'line',
            start: { xMm: 0, yMm: yBase + 200 },
            end: { xMm: 4000, yMm: yBase + 200 }
          },
          style: {},
          source: 'dxf_import',
          createdAt: now,
          updatedAt: now
        },
        {
          id: `dl-c-${i}`,
          floorId: 'f1',
          layerId: 'l-plain',
          entityType: 'line',
          geometry: {
            type: 'line',
            start: { xMm: i * 50, yMm: 0 },
            end: { xMm: i * 50, yMm: 300 }
          },
          style: {},
          source: 'dxf_import',
          createdAt: now,
          updatedAt: now
        },
        {
          id: `dl-d-${i}`,
          floorId: 'f1',
          layerId: 'l-plain',
          entityType: 'line',
          geometry: {
            type: 'line',
            start: { xMm: 4500, yMm: yBase },
            end: { xMm: 6000, yMm: yBase + 150 }
          },
          style: {},
          source: 'dxf_import',
          createdAt: now,
          updatedAt: now
        }
      )
    }

    const t0 = performance.now()
    const recognized = recognizeWallsFromCad(denseLines, baseLayers, 2800)
    const snapRes = snapDeviceToNearestWall({ xMm: 1000, yMm: 140 }, denseLines, baseLayers, 300)
    const elapsedMs = performance.now() - t0

    expect(recognized.length).toBeGreaterThan(100)
    expect(snapRes.snapped).toBe(true)
    expect(elapsedMs).toBeLessThan(500)
  })
})
