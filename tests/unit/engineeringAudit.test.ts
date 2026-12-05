import { describe, expect, it } from 'vitest'
import { runFloorEngineeringAudit } from '../../src/shared/engineering/engineeringAudit'
import type {
  DeviceInstanceRecord,
  FloorWorkspaceData
} from '../../src/shared/types/domain'

const now = '2026-12-03T00:00:00.000Z'

function makeDev(
  id: string,
  code: string,
  symbolCode: string,
  xMm: number,
  yMm: number,
  opts: Partial<DeviceInstanceRecord> = {}
): DeviceInstanceRecord {
  const isLight = symbolCode.startsWith('LT_')
  return {
    id,
    floorId: 'f1',
    roomId: null,
    layerId: null,
    skuId: null,
    deviceCode: code,
    label: code,
    symbolCode,
    positionXMm: xMm,
    positionYMm: yMm,
    rotationDeg: 0,
    installHeightMm: opts.installHeightMm ?? 1300,
    wallThicknessMm: null,
    roomName: null,
    lighting:
      opts.lighting !== undefined
        ? opts.lighting
        : isLight
          ? {
              beamAngleDeg: 24,
              tiltAngleDeg: 0,
              aimAzimuthDeg: 0,
              luminousFluxLm: 800,
              powerW: 12,
              cctMinK: 2700,
              cctMaxK: 6000,
              previewCctK: 4000,
              workPlaneHeightMm: 0,
              dimmingPercent: 100
            }
          : null,
    snapshot: {
      skuId: 'sku-' + id,
      skuCode: 'GEN-' + symbolCode,
      brandName: '通用',
      modelName: code,
      variantName: '标准',
      category: isLight ? 'light' : 'socket',
      protocol: 'Zigbee',
      powerMode: '220V_AC',
      ratedPowerW: 12,
      poeWatts: 0,
      portCount: 0,
      unitPriceCny: 100,
      capturedAt: now,
      ...opts.snapshot
    },
    installOverrides: opts.installOverrides ?? [],
    createdAt: now,
    updatedAt: now
  }
}

function makeBaseWorkspace(): FloorWorkspaceData {
  return {
    floor: {
      id: 'f1',
      projectId: 'p1',
      name: '1F 一层',
      sortOrder: 1,
      elevationMm: 2900,
      ceilingHeightMm: 2600
    },
    layers: [],
    rooms: [],
    drawings: [],
    cadEntities: [],
    devices: [],
    circuits: [],
    switchBindings: [],
    cableRuns: [],
    networkLinks: [],
    smartLinkages: [],
    lightingScenes: []
  }
}

describe('施工前一键体检 DRC 规则检查引擎', () => {
  it('能检出强弱电间距过近、缺少配电箱、线径空开不匹配、PoE 超预算与孤儿灯具', () => {
    const ws = makeBaseWorkspace()
    const lt1 = makeDev('lt1', 'LT-001', 'LT_SPOT', 1500, 1500)
    const poeSw = makeDev('sw1', 'NET-001', 'NET_POE_SW', 500, 500, {
      snapshot: {
        skuId: 's-poe',
        skuCode: 'POE-8',
        brandName: 'TP',
        modelName: '8口PoE',
        variantName: '60W',
        category: 'network',
        protocol: 'PoE',
        powerMode: '220V_AC',
        ratedPowerW: 10,
        poeWatts: 20,
        portCount: 4,
        unitPriceCny: 300,
        capturedAt: now
      }
    })
    const ap = makeDev('ap1', 'AP-001', 'NET_AP_CEIL', 2500, 1500)
    const unverifiedDev = makeDev('cur1', 'CUR-001', 'CUR_TRACK', 3000, 500, {
      installOverrides: [
        {
          id: 'ov1',
          deviceInstanceId: 'cur1',
          ruleName: '窗帘盒宽度',
          manufacturerMinMm: null,
          designRecommendedMm: 220,
          projectConfirmedMm: null,
          verifyStatus: 'pending',
          measurementDatum: '完成墙面',
          updatedAt: now
        }
      ]
    })

    ws.devices = [lt1, poeSw, ap, unverifiedDev]
    ws.circuits = [
      {
        id: 'c1',
        floorId: 'f1',
        circuitCode: 'WL-1',
        name: '危险超标回路',
        circuitType: 'lighting',
        wireSpec: 'BV-3x1.5',
        breakerAmps: 25,
        colorHex: '#EF4444',
        createdAt: now,
        updatedAt: now
      }
    ]
    // 强电与弱电水平平行间距仅 100mm (<300mm)
    ws.cableRuns = [
      {
        id: 'r-pwr',
        floorId: 'f1',
        circuitId: 'c1',
        fromDeviceId: 'sw1',
        toDeviceId: 'lt1',
        cableKind: 'power',
        cableSpec: 'BV-3x1.5',
        points: [
          { xMm: 0, yMm: 1000 },
          { xMm: 4000, yMm: 1000 }
        ],
        estimatedLengthMm: 4000,
        reserveLengthMm: 6000,
        measuredLengthMm: null,
        purchaseLengthMm: 6000,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'r-weak',
        floorId: 'f1',
        circuitId: null,
        fromDeviceId: 'sw1',
        toDeviceId: 'ap1',
        cableKind: 'weak',
        cableSpec: 'Cat6A',
        points: [
          { xMm: 0, yMm: 1100 },
          { xMm: 4000, yMm: 1100 }
        ],
        estimatedLengthMm: 4000,
        reserveLengthMm: 5000,
        measuredLengthMm: null,
        purchaseLengthMm: 5000,
        createdAt: now,
        updatedAt: now
      }
    ]
    ws.networkLinks = [
      {
        id: 'nl1',
        floorId: 'f1',
        uplinkDeviceId: 'sw1',
        downlinkDeviceId: 'ap1',
        portLabel: 'PORT-01',
        poePowerW: 35,
        linkMedia: 'Cat6A',
        vlanTag: null,
        createdAt: now
      }
    ]

    const report = runFloorEngineeringAudit(ws)
    expect(report.score).toBeLessThan(100)
    expect(report.errorCount).toBeGreaterThanOrEqual(2)
    expect(report.warningCount).toBeGreaterThanOrEqual(2)
    expect(report.issues.some((i) => i.id.startsWith('audit-parallel-'))).toBe(true)
    expect(report.issues.some((i) => i.id === 'audit-cir-c1')).toBe(true)
    expect(report.issues.some((i) => i.id === 'audit-poe-sw1')).toBe(true)
    expect(report.issues.some((i) => i.id === 'audit-orphan-light-lt1')).toBe(true)
    expect(report.issues.some((i) => i.id === 'audit-missing-gw')).toBe(true)
  })

  it('规范设计的健康工程应得到 100 分且零严重隐患', () => {
    const ws = makeBaseWorkspace()
    const pwr = makeDev('pwr', 'PWR-001', 'PWR_BOX', 200, 200)
    const net = makeDev('net', 'NET-001', 'NET_BOX', 800, 200)
    const gw = makeDev('gw', 'GW-001', 'GW_HUB', 1000, 200)
    const sw = makeDev('sw1', 'SW-001', 'SW_1G_1W', 1200, 1200)
    const lt = makeDev('lt1', 'LT-001', 'LT_SPOT', 2200, 1200)
    ws.devices = [pwr, net, gw, sw, lt]
    ws.circuits = [
      {
        id: 'c1',
        floorId: 'f1',
        circuitCode: 'WL-1',
        name: '照明',
        circuitType: 'lighting',
        wireSpec: 'BV-3x2.5',
        breakerAmps: 16,
        colorHex: '#F59E0B',
        createdAt: now,
        updatedAt: now
      }
    ]
    ws.switchBindings = [
      {
        id: 'b1',
        floorId: 'f1',
        switchDeviceId: 'sw1',
        gangIndex: 1,
        targetCircuitId: 'c1',
        targetDeviceId: 'lt1',
        controlMode: 'single_way',
        arcOffsetMm: 300,
        createdAt: now
      }
    ]

    const report = runFloorEngineeringAudit(ws)
    expect(report.errorCount).toBe(0)
    expect(report.warningCount).toBe(0)
    expect(report.score).toBe(100)
  })
})
