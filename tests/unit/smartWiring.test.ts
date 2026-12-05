import { describe, expect, it } from 'vitest'
import {
  buildOrthogonalCablePath,
  planAutoFloorWiring,
  suggestSmartLinkagePreset
} from '../../src/shared/engineering/smartWiring'
import type { DeviceInstanceRecord } from '../../src/shared/types/domain'

function makeDev(
  id: string,
  code: string,
  symbolCode: string,
  category: DeviceInstanceRecord['snapshot']['category'],
  xMm: number,
  yMm: number
): DeviceInstanceRecord {
  const now = '2026-12-03T00:00:00.000Z'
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
    installHeightMm: 1300,
    lighting: null,
    snapshot: {
      skuId: `sku-${id}`,
      skuCode: `GEN-${symbolCode}`,
      brandName: '通用标准（不限型号）',
      modelName: code,
      variantName: '通用款',
      category,
      protocol: 'Zigbee',
      powerMode: '220V_AC',
      ratedPowerW: symbolCode === 'SKT_16A' ? 2500 : 12,
      poeWatts: 0,
      portCount: symbolCode === 'NET_BOX' ? 8 : 0,
      unitPriceCny: 0,
      capturedAt: now
    },
    installOverrides: [],
    createdAt: now,
    updatedAt: now
  }
}

describe('智能家居联动推荐与一键水电横平竖直走线规划', () => {
  it('根据触发设备与目标设备品类自动生成中文联动条件与执行动作', () => {
    const lock = makeDev('d1', 'LK-001', 'SEC_LOCK', 'sensor', 0, 0)
    const curtain = makeDev('d2', 'CL-001', 'CUR_TRACK', 'curtain', 3000, 0)
    const preset = suggestSmartLinkagePreset(lock, curtain)

    expect(preset.linkageType).toBe('security')
    expect(preset.triggerEvent).toContain('门锁')
    expect(preset.actionDesc).toContain('窗帘')

    const pir = makeDev('d3', 'SN-001', 'SEN_PRESENCE', 'sensor', 1000, 1000)
    const lamp = makeDev('d4', 'LT-001', 'LT_DOWNLIGHT', 'light', 2000, 2000)
    const pirPreset = suggestSmartLinkagePreset(pir, lamp)
    expect(pirPreset.linkageType).toBe('automation')
    expect(pirPreset.actionDesc).toContain('有人自动亮灯')
  })

  it('横平竖直路径只产生水平与垂直段且起终点吻合', () => {
    const pts = buildOrthogonalCablePath({ xMm: 1000, yMm: 1000 }, { xMm: 4500, yMm: 2800 }, 50)
    expect(pts[0]).toEqual({ xMm: 1000, yMm: 1000 })
    expect(pts[pts.length - 1]).toEqual({ xMm: 4500, yMm: 2800 })
    for (let i = 0; i < pts.length - 1; i += 1) {
      const sameX = pts[i].xMm === pts[i + 1].xMm
      const sameY = pts[i].yMm === pts[i + 1].yMm
      expect(sameX || sameY).toBe(true)
    }
  })

  it('一键全屋规划正确区分强电（配电箱->插座/开关、开关->灯具）与弱电（弱电箱->AP/网关）', () => {
    const pwrBox = makeDev('p0', 'AL-001', 'PWR_BOX', 'socket', 500, 500)
    const skt16 = makeDev('s1', 'CZ-001', 'SKT_16A', 'socket', 3000, 500)
    const sw = makeDev('sw1', 'SW-001', 'SW_1G_1W', 'switch', 1500, 1000)
    const lt = makeDev('lt1', 'LT-001', 'LT_SPOT', 'light', 2500, 2000)
    const netBox = makeDev('n0', 'TD-001', 'NET_BOX', 'network', 500, 1500)
    const ap = makeDev('ap1', 'AP-001', 'NET_AP_CEIL', 'network', 4000, 2500)

    const drafts = planAutoFloorWiring(
      [pwrBox, skt16, sw, lt, netBox, ap],
      [
        {
          id: 'b1',
          floorId: 'f1',
          switchDeviceId: sw.id,
          gangIndex: 1,
          targetCircuitId: null,
          targetDeviceId: lt.id,
          controlMode: 'single_way',
          arcOffsetMm: 300,
          createdAt: '2026-12-03T00:00:00.000Z'
        }
      ],
      [],
      'all'
    )

    // 应含：sw->lt 控制线、AL->16A插座(4平方)、AL->开关、TD->AP(Cat6A)
    expect(drafts.some((d) => d.fromDeviceId === sw.id && d.toDeviceId === lt.id && d.cableSpec === 'BV-3x1.5')).toBe(true)
    expect(drafts.some((d) => d.fromDeviceId === pwrBox.id && d.toDeviceId === skt16.id && d.cableSpec === 'BV-3x4')).toBe(true)
    expect(drafts.some((d) => d.fromDeviceId === netBox.id && d.toDeviceId === ap.id && d.cableKind === 'weak')).toBe(true)
  })
})
