import { describe, expect, it } from 'vitest'
import {
  getMarqueeMode,
  isDeviceMatchedByMarquee,
  isEntityMatchedByMarquee,
  segmentIntersectsRect,
  selectItemsInMarquee,
  type RectBoundsMm
} from '@shared/cad/selection'
import type { CadEntityRecord, DeviceInstanceRecord } from '@shared/types/domain'

function makeLine(id: string, x1: number, y1: number, x2: number, y2: number, layerId = 'layer-1'): CadEntityRecord {
  return {
    id,
    floorId: 'floor-1',
    layerId,
    entityType: 'line',
    geometry: {
      type: 'line',
      start: { xMm: x1, yMm: y1 },
      end: { xMm: x2, yMm: y2 }
    },
    style: {},
    source: 'manual',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
}

function makeDevice(id: string, xMm: number, yMm: number, layerId = 'layer-dev'): DeviceInstanceRecord {
  return {
    id,
    projectId: 'proj-1',
    floorId: 'floor-1',
    roomId: null,
    layerId,
    catalogSkuId: 'sku-1',
    deviceCode: id.toUpperCase(),
    label: `设备-${id}`,
    positionXMm: xMm,
    positionYMm: yMm,
    rotationDeg: 0,
    installHeightMm: 1300,
    snapshot: {
      brandName: 'Demo',
      category: 'switch',
      modelName: 'Switch',
      symbolCode: 'SW_1G',
      skuCode: 'SKU-1',
      variantName: '默认',
      unitPriceCny: 100,
      protocol: 'Zigbee',
      powerMode: '220V_AC',
      ratedPowerW: 2,
      poeWatts: 0,
      portCount: 0,
      defaultInstallHeightMm: 1300
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
}

describe('CAD 双模式框选算法 (Window / Crossing)', () => {
  it('向右拖拽为窗选(window)，向左拖拽为交叉选(crossing)', () => {
    expect(getMarqueeMode(100, 300)).toBe('window')
    expect(getMarqueeMode(300, 100)).toBe('crossing')
    expect(getMarqueeMode(100, 100)).toBe('window')
  })

  it('window 窗选仅命中完全包含在框内的线段与设备', () => {
    const rect: RectBoundsMm = { minX: 1000, minY: 1000, maxX: 2000, maxY: 2000 }
    const insideLine = makeLine('inside', 1200, 1200, 1800, 1800)
    const partialLine = makeLine('partial', 500, 1500, 1500, 1500)
    const devInside = makeDevice('d1', 1500, 1500)
    const devOutsideEdge = makeDevice('d2', 2050, 1500)

    expect(isEntityMatchedByMarquee(insideLine, rect, 'window')).toBe(true)
    expect(isEntityMatchedByMarquee(partialLine, rect, 'window')).toBe(false)
    expect(isDeviceMatchedByMarquee(devInside, rect, 'window')).toBe(true)
    expect(isDeviceMatchedByMarquee(devOutsideEdge, rect, 'window')).toBe(false)
  })

  it('crossing 交叉选精确计算斜线是否真正穿过框，避免包围盒误选', () => {
    const rect: RectBoundsMm = { minX: 1000, minY: 1000, maxX: 1400, maxY: 1400 }
    // 斜线从 (0, 2000) 到 (2000, 0) 会穿过 [1000..1400] x [1000..1400]
    expect(
      segmentIntersectsRect({ xMm: 0, yMm: 2000 }, { xMm: 2000, yMm: 0 }, rect)
    ).toBe(true)

    // 斜线从 (0, 1600) 到 (1600, 3200) 的包围盒虽包含 [0..1600]x[1600..3200] 或另一象限斜线：
    // 从 (0, 500) 到 (2000, 2500) 在 x=1000 时 y=1500 > 1400，并未穿过 [1000..1400]x[1000..1400]
    const missDiag = makeLine('miss-diag', 0, 500, 2000, 2500)
    expect(isEntityMatchedByMarquee(missDiag, rect, 'crossing')).toBe(false)

    // 接触矩形的横线则命中
    const crossHoriz = makeLine('cross-h', 500, 1200, 1100, 1200)
    expect(isEntityMatchedByMarquee(crossHoriz, rect, 'crossing')).toBe(true)
  })

  it('selectItemsInMarquee 能够同时框选设备与图元，并跳过锁定/隐藏图层', () => {
    const rect: RectBoundsMm = { minX: 0, minY: 0, maxX: 3000, maxY: 3000 }
    const entities = [
      makeLine('l-ok', 100, 100, 500, 500, 'layer-open'),
      makeLine('l-locked', 200, 200, 600, 600, 'layer-locked')
    ]
    const devices = [
      makeDevice('dev-ok', 1000, 1000, 'layer-open'),
      makeDevice('dev-locked', 1200, 1200, 'layer-locked'),
      makeDevice('dev-edge', 3060, 1500, 'layer-open')
    ]

    const result = selectItemsInMarquee({
      entities,
      devices,
      lockedOrHiddenLayerIds: new Set(['layer-locked']),
      rect,
      mode: 'crossing'
    })

    expect(result.entityIds).toEqual(['l-ok'])
    expect(result.deviceIds).toEqual(['dev-ok', 'dev-edge'])
  })
})
