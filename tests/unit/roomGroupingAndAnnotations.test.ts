import { describe, expect, it } from 'vitest'
import { buildProjectDrawingAnnotations } from '../../src/shared/engineering/drawingAnnotations'
import { calculateHydropowerBom, describeConduitRule } from '../../src/shared/engineering/hydropowerBom'
import {
  findBestRoomForPoint,
  getRoomTypeLabel,
  groupWorkspaceByRoom,
  isPointInPolygon
} from '../../src/shared/engineering/roomGrouping'
import type {
  DeviceInstanceRecord,
  FloorWorkspaceData,
  ProjectSummary
} from '../../src/shared/types/domain'

const now = '2026-12-03T00:00:00.000Z'

function makeDev(
  id: string,
  code: string,
  symbolCode: string,
  xMm: number,
  yMm: number,
  installHeightMm: number,
  ratedPowerW = 0
): DeviceInstanceRecord {
  return {
    id,
    floorId: 'f1',
    roomId: null,
    layerId: null,
    skuId: `sku-${id}`,
    deviceCode: code,
    label: code,
    symbolCode,
    positionXMm: xMm,
    positionYMm: yMm,
    rotationDeg: 0,
    installHeightMm,
    lighting: null,
    snapshot: {
      skuId: `sku-${id}`,
      skuCode: `GEN-${symbolCode}`,
      brandName: '通用标准件',
      modelName: symbolCode,
      variantName: '免型号通用件',
      category: symbolCode.startsWith('WATER_') ? 'water_hvac' : 'switch',
      protocol: 'none',
      powerMode: '220V',
      ratedPowerW,
      poeWatts: 0,
      portCount: 0,
      unitPriceCny: 0,
      capturedAt: now
    },
    installOverrides: [],
    createdAt: now,
    updatedAt: now
  }
}

describe('房间功能分组、全套施工说明自动生成与水管算量', () => {
  it('射线法精准判断设备坐标所属房间并按房间功能类型分组统计', () => {
    const kitchenPoly = [
      { xMm: 0, yMm: 0 },
      { xMm: 4000, yMm: 0 },
      { xMm: 4000, yMm: 3000 },
      { xMm: 0, yMm: 3000 }
    ]
    expect(isPointInPolygon({ xMm: 1500, yMm: 1200 }, kitchenPoly)).toBe(true)
    expect(isPointInPolygon({ xMm: 5000, yMm: 1200 }, kitchenPoly)).toBe(false)
    expect(getRoomTypeLabel('kitchen')).toBe('厨房')

    const wh = makeDev('d1', 'PLM-001', 'WATER_HEATER_GAS', 1200, 1200, 1500, 40)
    const outsideSw = makeDev('d2', 'SW-001', 'SW_1G_1W', 6000, 1200, 1300, 0)

    const groups = groupWorkspaceByRoom({
      rooms: [
        {
          id: 'r-k',
          floorId: 'f1',
          name: '中厨房',
          roomType: 'kitchen',
          polygon: kitchenPoly,
          areaSqm: 12,
          ceilingHeightMm: 2400,
          fillColorHex: '#0EA5E9',
          createdAt: now,
          updatedAt: now
        }
      ],
      devices: [wh, outsideSw]
    })

    expect(groups).toHaveLength(2)
    expect(groups[0].roomName).toBe('中厨房')
    expect(groups[0].roomTypeLabel).toBe('厨房')
    expect(groups[0].waterPointCount).toBe(1)
    expect(groups[1].roomKey).toBe('__unassigned__')
    expect(groups[1].switchCount).toBe(1)
  })

  it('冷/热/排水管一管几线与采购根数正确计算，并生成完整四类工程说明', () => {
    const coldRule = describeConduitRule('PPR DN20 冷水管', 'water_cold')
    expect(coldRule.conduitSpec).toBe('PPR-DN20')

    const ws: FloorWorkspaceData = {
      floor: {
        id: 'f1',
        projectId: 'p1',
        name: '一层',
        sortOrder: 1,
        elevationMm: 2900,
        ceilingHeightMm: 2600
      },
      layers: [],
      rooms: [
        {
          id: 'r-bath',
          floorId: 'f1',
          name: '主卫',
          roomType: 'bathroom',
          polygon: [
            { xMm: 0, yMm: 0 },
            { xMm: 3000, yMm: 0 },
            { xMm: 3000, yMm: 2500 },
            { xMm: 0, yMm: 2500 }
          ],
          areaSqm: 7.5,
          ceilingHeightMm: 2400,
          fillColorHex: '#0EA5E9',
          createdAt: now,
          updatedAt: now
        }
      ],
      drawings: [],
      cadEntities: [],
      devices: [makeDev('d-wh', 'PLM-001', 'WATER_HEATER_ELEC', 1000, 1000, 1500, 2500)],
      circuits: [],
      switchBindings: [],
      cableRuns: [
        {
          id: 'cr-w1',
          floorId: 'f1',
          circuitId: null,
          fromDeviceId: 'd-wh',
          toDeviceId: null,
          cableKind: 'water_hot',
          cableSpec: 'PPR DN20 热水管',
          points: [
            { xMm: 1000, yMm: 1000 },
            { xMm: 5000, yMm: 1000 }
          ],
          estimatedLengthMm: 4000,
          reserveLengthMm: 4600,
          measuredLengthMm: null,
          purchaseLengthMm: 4600,
          createdAt: now,
          updatedAt: now
        }
      ],
      networkLinks: [],
      smartLinkages: [],
      lightingScenes: []
    }

    const bom = calculateHydropowerBom([ws])
    expect(bom.slotSummary.waterPipeMeters).toBe(4)
    expect(bom.wireRows[0].wireRolls100m).toBe(0)
    expect(bom.wireRows[0].conduitSticks4m).toBe(2)

    const proj: ProjectSummary = {
      id: 'p1',
      name: '阳光城精装住宅',
      clientName: null,
      address: null,
      description: null,
      defaultScaleDenominator: 100,
      floorCount: 1,
      createdAt: now,
      updatedAt: now
    }
    const pack = buildProjectDrawingAnnotations(proj, [ws])
    expect(pack.generalNotes.some((n) => n.includes('阳光城精装住宅'))).toBe(true)
    expect(pack.centralizedNotes.some((n) => n.includes('一管几线'))).toBe(true)
    expect(pack.roomSchedules[0].roomTypeLabel).toBe('卫生间')
    expect(pack.inSituSummaryLines.length).toBeGreaterThanOrEqual(3)
  })

  it('findBestRoomForPoint 优先命中面积更小的嵌套子房间并支持 150mm 贴墙容差', () => {
    const outerLiving = {
      id: 'r-outer',
      floorId: 'f1',
      name: '全层大空间',
      roomType: 'living' as const,
      polygon: [
        { xMm: 0, yMm: 0 },
        { xMm: 10000, yMm: 0 },
        { xMm: 10000, yMm: 8000 },
        { xMm: 0, yMm: 8000 }
      ],
      areaSqm: 80,
      ceilingHeightMm: 2700,
      fillColorHex: '#38BDF8',
      createdAt: now,
      updatedAt: now
    }
    const innerBath = {
      id: 'r-inner',
      floorId: 'f1',
      name: '客卫',
      roomType: 'bathroom' as const,
      polygon: [
        { xMm: 1000, yMm: 1000 },
        { xMm: 3000, yMm: 1000 },
        { xMm: 3000, yMm: 3000 },
        { xMm: 1000, yMm: 3000 }
      ],
      areaSqm: 4,
      ceilingHeightMm: 2400,
      fillColorHex: '#10B981',
      createdAt: now,
      updatedAt: now
    }

    // 同时位于两个多边形内时应优先命中面积最小的“客卫”
    expect(findBestRoomForPoint({ xMm: 2000, yMm: 2000 }, [outerLiving, innerBath])?.id).toBe(
      'r-inner'
    )
    // 贴外墙偏移 80mm 仍在 150mm 容差内，应匹配到大房间
    expect(findBestRoomForPoint({ xMm: -80, yMm: 4000 }, [outerLiving])?.id).toBe('r-outer')
    // 超过 150mm 容差应返回 null
    expect(findBestRoomForPoint({ xMm: -260, yMm: 4000 }, [outerLiving])).toBeNull()
  })
})
