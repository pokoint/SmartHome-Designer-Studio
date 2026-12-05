import { describe, expect, it } from 'vitest'
import {
  analyzeDeviceDeleteImpact,
  calculateCableLengths4D,
  calculateCircuitLoad,
  computeControlArcCurve,
  evaluateSwitchPoeBudget,
  summarizeCableBom
} from '../../src/shared/engineering/electricalNetwork'
import type {
  CableRunRecord,
  CircuitRecord,
  DeviceInstanceRecord,
  NetworkLinkRecord,
  SwitchBindingRecord
} from '../../src/shared/types/domain'

function makeDummyDevice(
  id: string,
  code: string,
  powerW: number,
  portCount = 0
): DeviceInstanceRecord {
  const now = '2026-12-03T00:00:00.000Z'
  return {
    id,
    floorId: 'f1',
    roomId: null,
    layerId: 'l1',
    skuId: 'sku-1',
    deviceCode: code,
    label: code,
    symbolCode: code.startsWith('LT') ? 'LT_SPOT' : 'NET_BOX',
    positionXMm: 0,
    positionYMm: 0,
    rotationDeg: 0,
    installHeightMm: 2600,
    lighting: code.startsWith('LT')
      ? {
          beamAngleDeg: 24,
          tiltAngleDeg: 0,
          aimAzimuthDeg: 0,
          luminousFluxLm: 900,
          powerW,
          cctMinK: 2700,
          cctMaxK: 6500,
          previewCctK: 3500,
          workPlaneHeightMm: 0,
          dimmingPercent: 100
        }
      : null,
    snapshot: {
      skuId: 'sku-1',
      skuCode: 'SKU-1',
      brandName: 'Test',
      modelName: code,
      variantName: 'V1',
      category: code.startsWith('LT') ? 'light' : 'network',
      protocol: 'PoE',
      powerMode: '220V_AC',
      ratedPowerW: powerW,
      poeWatts: 0,
      portCount,
      unitPriceCny: 100,
      capturedAt: now
    },
    installOverrides: [],
    createdAt: now,
    updatedAt: now
  }
}

/**
 * 强电回路功率、四维线缆、控制弧线与网络 PoE 校核单元测试
 */
describe('强弱电回路、四维线缆与 PoE 校核', () => {
  it('回路功率统计：超过断路器 80% 安全持续负荷时必须触发超载告警', () => {
    const circuit: CircuitRecord = {
      id: 'c1',
      floorId: 'f1',
      circuitCode: 'WL-1',
      name: '照明主回路',
      circuitType: 'lighting',
      wireSpec: 'BV-3x2.5',
      breakerAmps: 10, // 80% 安全容限 = 8A (约 1760W)
      colorHex: '#F59E0B',
      createdAt: '',
      updatedAt: ''
    }

    const lt1 = makeDummyDevice('d1', 'LT-001', 1200)
    const lt2 = makeDummyDevice('d2', 'LT-002', 800)
    const bindings: SwitchBindingRecord[] = [
      {
        id: 'b1',
        floorId: 'f1',
        switchDeviceId: 'sw1',
        gangIndex: 1,
        targetCircuitId: 'c1',
        targetDeviceId: 'd1',
        controlMode: 'single_way',
        arcOffsetMm: 300,
        createdAt: ''
      },
      {
        id: 'b2',
        floorId: 'f1',
        switchDeviceId: 'sw1',
        gangIndex: 2,
        targetCircuitId: 'c1',
        targetDeviceId: 'd2',
        controlMode: 'single_way',
        arcOffsetMm: 300,
        createdAt: ''
      }
    ]

    const report = calculateCircuitLoad(circuit, bindings, [], [lt1, lt2])
    expect(report.deviceCount).toBe(2)
    expect(report.totalWatts).toBe(2000)
    expect(report.estimatedAmps).toBeCloseTo(9.09, 2)
    expect(report.isOverloaded).toBe(true)
    expect(report.warningMessage).toContain('超出')
  })

  it('四维线缆长度分离：图纸估算 / 含预留 / 实测覆写 / 采购向上取整米', () => {
    // 水平 3000mm + 垂直 2000mm => 估算 5000mm
    const points = [
      { xMm: 0, yMm: 0 },
      { xMm: 3000, yMm: 0 },
      { xMm: 3000, yMm: 2000 }
    ]

    // 强电：默认上下翻 3000 + 端接 500 => reserve = 8500mm；8500 * 1.08 = 9180 => 采购 10000mm (10m)
    const powerRes = calculateCableLengths4D(points, 'power')
    expect(powerRes.estimatedLengthMm).toBe(5000)
    expect(powerRes.reserveLengthMm).toBe(8500)
    expect(powerRes.measuredLengthMm).toBeNull()
    expect(powerRes.purchaseLengthMm).toBe(10000)

    // 若现场实测为 11200mm，采购建议应基于实测重算：11200 * 1.08 = 12096 => 13000mm (13m)
    const measuredRes = calculateCableLengths4D(points, 'power', {
      measuredLengthMm: 11200
    })
    expect(measuredRes.measuredLengthMm).toBe(11200)
    expect(measuredRes.purchaseLengthMm).toBe(13000)

    const bom = summarizeCableBom([
      {
        id: 'r1',
        floorId: 'f1',
        circuitId: null,
        fromDeviceId: null,
        toDeviceId: null,
        cableKind: 'power',
        cableSpec: 'BV-3x2.5',
        points,
        ...powerRes,
        createdAt: '',
        updatedAt: ''
      }
    ])
    expect(bom[0].totalPurchaseMm).toBe(10000)
  })

  it('交换机端口余量、重复端口冲突与 PoE 总功率超载告警准确', () => {
    const switchDev = makeDummyDevice('sw-core', 'TD-001', 30, 2) // 2 口、总预算 30W
    const links: NetworkLinkRecord[] = [
      {
        id: 'n1',
        floorId: 'f1',
        uplinkDeviceId: 'sw-core',
        downlinkDeviceId: 'ap-1',
        portLabel: 'Port-01',
        vlanTag: 'VLAN10',
        poePowerW: 18,
        linkMedia: 'Cat6A',
        createdAt: ''
      },
      {
        id: 'n2',
        floorId: 'f1',
        uplinkDeviceId: 'sw-core',
        downlinkDeviceId: 'ap-2',
        portLabel: 'Port-01', // 故意重复端口
        vlanTag: 'VLAN10',
        poePowerW: 18, // 累计 36W > 30W 超载
        linkMedia: 'Cat6A',
        createdAt: ''
      },
      {
        id: 'n3',
        floorId: 'f1',
        uplinkDeviceId: 'sw-core',
        downlinkDeviceId: 'ap-3',
        portLabel: 'Port-02', // 3 条链路 > 2 口超限
        vlanTag: null,
        poePowerW: 0,
        linkMedia: 'Cat6A',
        createdAt: ''
      }
    ]

    const poeReport = evaluateSwitchPoeBudget(switchDev, links)
    expect(poeReport.usedPorts).toBe(3)
    expect(poeReport.remainingPorts).toBe(-1)
    expect(poeReport.isPortExceeded).toBe(true)
    expect(poeReport.isPoeOverloaded).toBe(true)
    expect(poeReport.duplicatePorts).toContain('PORT-01')
    expect(poeReport.warnings.length).toBeGreaterThanOrEqual(3)
  })

  it('控制弧线贝塞尔采样与删除影响清单统计准确', () => {
    const curve = computeControlArcCurve(
      { xMm: 0, yMm: 0 },
      { xMm: 2000, yMm: 0 },
      300
    )
    expect(curve.sampledPoints).toHaveLength(17)
    expect(curve.controlPoint.yMm).toBe(300)

    const impact = analyzeDeviceDeleteImpact(
      'dev-x',
      [
        {
          id: 'b1',
          floorId: 'f1',
          switchDeviceId: 'dev-x',
          gangIndex: 1,
          targetCircuitId: null,
          targetDeviceId: 'd2',
          controlMode: 'single_way',
          arcOffsetMm: 300,
          createdAt: ''
        }
      ],
      [
        {
          id: 'c1',
          floorId: 'f1',
          circuitId: null,
          fromDeviceId: 'dev-x',
          toDeviceId: null,
          cableKind: 'power',
          cableSpec: 'BV-3x2.5',
          points: [
            { xMm: 0, yMm: 0 },
            { xMm: 1000, yMm: 0 }
          ],
          estimatedLengthMm: 1000,
          reserveLengthMm: 4500,
          measuredLengthMm: null,
          purchaseLengthMm: 5000,
          createdAt: '',
          updatedAt: ''
        } as CableRunRecord
      ],
      []
    )
    expect(impact.hasReferences).toBe(true)
    expect(impact.switchBindingCount).toBe(1)
    expect(impact.cableRunCount).toBe(1)
    expect(impact.networkLinkCount).toBe(0)
  })

  it('扩展校核：非 PoE 设备告警、四维冷热水/排水管算量、插座 Kx=0.5 需用系数及线径-空开安全校核', () => {
    // 1. 非 PoE 网关/路由器 (poeWatts=0) 不应误放 120W 预算，并提示非 PoE
    const normalRouter = makeDummyDevice('rtr', 'NET-RTR', 12, 4)
    normalRouter.snapshot.poeWatts = 0
    const nonPoeReport = evaluateSwitchPoeBudget(normalRouter, [
      {
        id: 'nl-x',
        floorId: 'f1',
        uplinkDeviceId: 'rtr',
        downlinkDeviceId: 'ap1',
        portLabel: 'PORT-1',
        poePowerW: 15,
        linkMedia: 'Cat6A',
        vlanTag: null,
        createdAt: ''
      }
    ])
    expect(nonPoeReport.poeBudgetW).toBe(0)
    expect(nonPoeReport.isPoeOverloaded).toBe(true)
    expect(nonPoeReport.warnings.some((w) => w.includes('不具备 PoE 供电能力'))).toBe(true)

    // 2. 四维水管长度：5000mm 水平冷水/排水管预留不同且不按电线 3000mm 立管多算
    const pts = [
      { xMm: 0, yMm: 0 },
      { xMm: 5000, yMm: 0 }
    ]
    const coldRes = calculateCableLengths4D(pts, 'water_cold')
    const drainRes = calculateCableLengths4D(pts, 'water_drain')
    expect(coldRes.reserveLengthMm).toBe(5000 + 450 + 150)
    expect(drainRes.reserveLengthMm).toBe(5000 + 150 + 50)

    // 3. 插座回路 Kx=0.5 需用系数与线径-空开过载校核 (1.5mm² 搭配 20A 空开告警)
    const sktCircuit: CircuitRecord = {
      id: 'c-skt',
      floorId: 'f1',
      circuitCode: 'WX-1',
      name: '危险插座',
      circuitType: 'socket',
      wireSpec: 'BV-3x1.5',
      breakerAmps: 20,
      colorHex: '#EF4444',
      createdAt: '',
      updatedAt: ''
    }
    const skt1 = makeDummyDevice('s1', 'SKT-001', 1500)
    const skt2 = makeDummyDevice('s2', 'SKT-002', 1500)
    const runs: CableRunRecord[] = [
      {
        id: 'cr-s',
        floorId: 'f1',
        circuitId: 'c-skt',
        fromDeviceId: 's1',
        toDeviceId: 's2',
        cableKind: 'power',
        cableSpec: 'BV-3x1.5',
        points: pts,
        estimatedLengthMm: 5000,
        reserveLengthMm: 6000,
        measuredLengthMm: null,
        purchaseLengthMm: 6000,
        createdAt: '',
        updatedAt: ''
      }
    ]
    const sktLoad = calculateCircuitLoad(sktCircuit, [], runs, [skt1, skt2])
    expect(sktLoad.totalWatts).toBe(1500) // (1500+1500) * 0.5
    expect(sktLoad.isOverloaded).toBe(true)
    expect(sktLoad.warningMessage).toContain('BV-3x1.5')
  })
})
