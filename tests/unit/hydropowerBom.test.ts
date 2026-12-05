import { describe, expect, it } from 'vitest'
import {
  buildDeviceRelationLabels,
  calculateHydropowerBom,
  calculateProjectBudgetEstimate,
  describeConduitRule
} from '../../src/shared/engineering/hydropowerBom'
import type {
  DeviceInstanceRecord,
  FloorWorkspaceData
} from '../../src/shared/types/domain'

function makeDevice(
  id: string,
  code: string,
  symbolCode: string,
  installHeightMm = 1300
): DeviceInstanceRecord {
  return {
    id,
    floorId: 'f1',
    roomId: null,
    layerId: null,
    skuId: null,
    deviceCode: code,
    label: code,
    symbolCode,
    positionXMm: 1000,
    positionYMm: 1000,
    rotationDeg: 0,
    installHeightMm,
    lighting: null,
    snapshot: {
      skuId: `sku-${id}`,
      skuCode: `GEN-${symbolCode}`,
      brandName: '通用标准件',
      modelName: symbolCode,
      variantName: '免型号通用件',
      category: 'switch',
      protocol: 'none',
      powerMode: 'ac_220v',
      ratedPowerW: 0,
      poeWatts: 0,
      portCount: 0,
      unitPriceCny: 120,
      capturedAt: '2026-01-01T00:00:00Z'
    },
    installOverrides: [],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z'
  }
}

describe('水电材料算量、一管几线与设备关系短签引擎', () => {
  it('正确推导常见强弱电线缆的一管几线穿管规格', () => {
    const lightRule = describeConduitRule('WDZ-BYJ 3x1.5mm²', 'power')
    expect(lightRule.conduitSpec).toBe('PVC20')
    expect(lightRule.wiresPerConduit).toBe(3)
    expect(lightRule.label).toContain('1管3线')

    const heavyRule = describeConduitRule('WDZ-BYJ 3x4mm²', 'power')
    expect(heavyRule.conduitSpec).toBe('PVC20/25')
    expect(heavyRule.wiresPerConduit).toBe(3)

    const cat6Rule = describeConduitRule('CAT6 六类非屏蔽网线', 'weak')
    expect(cat6Rule.conduitSpec).toBe('PVC20')
    expect(cat6Rule.wiresPerConduit).toBe(1)
    expect(cat6Rule.label).toContain('1管1线')
  })

  it('准确统计开槽总长、86底盒、热水器给排水点位与控灯联动关系', () => {
    const sw = makeDevice('d-sw', 'SW-001', 'SW_2G_1W', 1300)
    const lt = makeDevice('d-lt', 'LT-001', 'LT_DOWNLIGHT', 2800)
    const wh = makeDevice('d-wh', 'PLM-001', 'WATER_HEATER_GAS', 1500)
    const sen = makeDevice('d-sen', 'SEN-001', 'SEN_PRESENCE', 2800)

    const ws: FloorWorkspaceData = {
      floor: {
        id: 'f1',
        projectId: 'p1',
        name: '一层',
        sortOrder: 1,
        elevationMm: 2800,
        ceilingHeightMm: 2600
      },
      rooms: [],
      layers: [],
      drawings: [],
      cadEntities: [],
      devices: [sw, lt, wh, sen],
      circuits: [],
      switchBindings: [
        {
          id: 'sb-1',
          floorId: 'f1',
          switchDeviceId: 'd-sw',
          gangIndex: 1,
          targetCircuitId: null,
          targetDeviceId: 'd-lt',
          controlMode: 'single_way',
          arcOffsetMm: 280,
          createdAt: '2026-01-01T00:00:00Z'
        }
      ],
      cableRuns: [
        {
          id: 'cr-1',
          floorId: 'f1',
          circuitId: null,
          fromDeviceId: 'd-sw',
          toDeviceId: 'd-lt',
          cableKind: 'power',
          cableSpec: 'WDZ-BYJ 3x1.5mm²',
          points: [
            { xMm: 1000, yMm: 1000 },
            { xMm: 4000, yMm: 1000 }
          ],
          estimatedLengthMm: 3000,
          reserveLengthMm: 3450,
          measuredLengthMm: null,
          purchaseLengthMm: 3450,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z'
        }
      ],
      networkLinks: [],
      lightingScenes: [],
      smartLinkages: [
        {
          id: 'sl-1',
          floorId: 'f1',
          sourceDeviceId: 'd-sen',
          targetDeviceId: 'd-lt',
          linkageType: 'automation',
          triggerEvent: '有人进入',
          actionDesc: '开灯 4000K',
          note: null,
          createdAt: '2026-01-01T00:00:00Z'
        }
      ]
    }

    const report = calculateHydropowerBom([ws])
    expect(report.totalDeviceCount).toBe(4)
    expect(report.wireRows).toHaveLength(1)
    expect(report.wireRows[0].conduitSticks4m).toBeGreaterThanOrEqual(1)
    expect(report.wireRows[0].wireRolls100m).toBeGreaterThanOrEqual(1)
    expect(report.slotSummary.box86Count).toBe(1)
    expect(report.slotSummary.waterSupplyPointCount).toBe(1)
    expect(report.slotSummary.totalChaseMeters).toBeGreaterThan(0)
    expect(report.relations).toHaveLength(2)

    const labels = buildDeviceRelationLabels(
      ws.devices,
      ws.switchBindings,
      ws.smartLinkages
    )
    expect(labels.get('d-sw')?.[0]).toContain('1键→LT-001')
    expect(labels.get('d-lt')?.some((s) => s.includes('受控:SW-001'))).toBe(true)
    expect(labels.get('d-sen')?.[0]).toContain('联→LT-001')

    // 预算造价估算（设备 + 线管 + 人工底盒 + 调试费）应返回合理正数与分项小计
    const budget = calculateProjectBudgetEstimate(report)
    expect(budget.hydropowerMaterialLaborCny).toBeGreaterThan(0)
    expect(budget.smartCommissioningCny).toBeGreaterThan(0)
    expect(budget.grandTotalCny).toBeCloseTo(
      budget.deviceTotalCny +
        budget.hydropowerMaterialLaborCny +
        budget.smartCommissioningCny,
      2
    )
    expect(report.wireRows[0].colorRollDetail).toContain('L红/N蓝/PE黄绿')
  })

  it('电池无线传感免开槽免底盒，冷热双出口记2个给水口而单冷水只记1个', () => {
    const wirelessSensor = makeDevice('ws-1', 'SEN-002', 'SEN_DOOR', 1400)
    wirelessSensor.snapshot.powerMode = 'CR2450_Battery'
    const coldHot = makeDevice('wh-2', 'PLM-002', 'WATER_COLD_HOT', 450)
    const coldOnly = makeDevice('wc-1', 'PLM-003', 'WATER_COLD_ONLY', 450)

    const ws: FloorWorkspaceData = {
      floor: {
        id: 'f1',
        projectId: 'p1',
        name: '1F',
        sortOrder: 1,
        elevationMm: 2800,
        ceilingHeightMm: 2600
      },
      layers: [],
      rooms: [],
      drawings: [],
      cadEntities: [],
      devices: [wirelessSensor, coldHot, coldOnly],
      circuits: [],
      switchBindings: [],
      cableRuns: [],
      networkLinks: [],
      smartLinkages: [],
      lightingScenes: []
    }

    const report = calculateHydropowerBom([ws])
    expect(report.slotSummary.box86Count).toBe(0)
    expect(report.slotSummary.totalChaseMeters).toBe(0)
    expect(report.slotSummary.waterSupplyPointCount).toBe(3)
  })
})
