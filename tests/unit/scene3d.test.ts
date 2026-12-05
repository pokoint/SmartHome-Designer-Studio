import { describe, expect, it } from 'vitest'
import {
  buildDefaultLightingScenes,
  computeFixtureLight3D,
  computeSceneBounds3D,
  computeWallBox3D,
  extractCablePaths3D,
  extractDevices3D,
  extractRooms3D,
  extractWalls3D
} from '../../src/shared/lighting/scene3d'
import type {
  CableRunRecord,
  CadEntityRecord,
  DeviceInstanceRecord,
  LayerSummary,
  RoomRecord
} from '../../src/shared/types/domain'

function makeFixture(overrides?: Partial<DeviceInstanceRecord>): DeviceInstanceRecord {
  const now = '2026-12-03T00:00:00.000Z'
  return {
    id: 'dev-spot-1',
    floorId: 'floor-1',
    roomId: 'room-1',
    layerId: 'layer-light',
    skuId: 'sku-spot',
    deviceCode: 'LT-001',
    label: '客厅深防眩射灯',
    symbolCode: 'LT_SPOT',
    positionXMm: 2000,
    positionYMm: 1500,
    rotationDeg: 0,
    installHeightMm: 2600,
    lighting: {
      beamAngleDeg: 24,
      tiltAngleDeg: 20,
      aimAzimuthDeg: 0,
      luminousFluxLm: 900,
      powerW: 12,
      cctMinK: 2700,
      cctMaxK: 6000,
      previewCctK: 3500,
      workPlaneHeightMm: 0,
      dimmingPercent: 80
    },
    snapshot: {
      skuId: 'sku-spot',
      skuCode: 'SP-01',
      brandName: 'Yeelight Pro',
      modelName: 'M2 射灯',
      variantName: '24° 12W',
      category: 'light',
      protocol: 'DALI',
      powerMode: 'AC220V',
      ratedPowerW: 12,
      poeWatts: 0,
      portCount: 0,
      unitPriceCny: 280,
      capturedAt: now
    },
    installOverrides: [],
    createdAt: now,
    updatedAt: now,
    ...overrides
  }
}

describe('3D 白模挤出与智能灯光映射计算（Slice 5）', () => {
  it('墙体线段应按毫米转米公式准确转换为 3D 长方体中心与旋转角', () => {
    const wallX = computeWallBox3D('w1', { xMm: 0, yMm: 0 }, { xMm: 4000, yMm: 0 }, 240, 2800)
    expect(wallX).not.toBeNull()
    expect(wallX?.centerX).toBeCloseTo(2.0, 3)
    expect(wallX?.centerY).toBeCloseTo(1.4, 3)
    expect(wallX?.centerZ).toBeCloseTo(0, 3)
    expect(wallX?.lengthM).toBeCloseTo(4.0, 3)
    expect(wallX?.thicknessM).toBeCloseTo(0.24, 3)
    expect(wallX?.heightM).toBeCloseTo(2.8, 3)
    expect(wallX?.rotationYRad).toBeCloseTo(0, 4)

    const wallZ = computeWallBox3D('w2', { xMm: 0, yMm: 0 }, { xMm: 0, yMm: 3000 }, 180, 2800)
    expect(wallZ?.centerX).toBeCloseTo(0, 3)
    expect(wallZ?.centerZ).toBeCloseTo(1.5, 3)
    expect(wallZ?.rotationYRad).toBeCloseTo(-Math.PI / 2, 4)
  })

  it('无显式 CAD 墙体时自动从房间轮廓回退提取 3D 隔墙与楼板几何', () => {
    const now = '2026-12-03T00:00:00.000Z'
    const layers: LayerSummary[] = [
      {
        id: 'l-wall',
        floorId: 'floor-1',
        code: 'A-WALL',
        name: '建筑墙体',
        colorHex: '#94A3B8',
        lineType: 'CONTINUOUS',
        visible: true,
        locked: false,
        sortOrder: 0
      }
    ]
    const rooms: RoomRecord[] = [
      {
        id: 'r1',
        floorId: 'floor-1',
        name: '客厅',
        roomType: 'living',
        polygon: [
          { xMm: 0, yMm: 0 },
          { xMm: 5000, yMm: 0 },
          { xMm: 5000, yMm: 4000 },
          { xMm: 0, yMm: 4000 }
        ],
        areaSqm: 20,
        ceilingHeightMm: 2650,
        fillColorHex: '#3B82F6',
        createdAt: now,
        updatedAt: now
      }
    ]

    const fallbackWalls = extractWalls3D([], layers, rooms, 2800)
    expect(fallbackWalls).toHaveLength(4)
    expect(fallbackWalls[0].heightM).toBeCloseTo(2.65, 2)

    const explicitWall: CadEntityRecord = {
      id: 'ent-1',
      floorId: 'floor-1',
      layerId: 'l-wall',
      entityType: 'wall',
      geometry: { type: 'wall', start: { xMm: 0, yMm: 0 }, end: { xMm: 5000, yMm: 0 } },
      style: { wallThicknessMm: 240, wallHeightMm: 3000 },
      source: 'manual',
      createdAt: now,
      updatedAt: now
    }
    const explicitWalls = extractWalls3D([explicitWall], layers, rooms, 2800)
    expect(explicitWalls).toHaveLength(1)
    expect(explicitWalls[0].heightM).toBeCloseTo(3.0, 2)

    const rooms3D = extractRooms3D(rooms, 2600)
    expect(rooms3D).toHaveLength(1)
    expect(rooms3D[0].pointsXZ[2]).toEqual({ x: 5, z: 4 })
  })

  it('灯具 3D 光源与情景覆盖计算准确且保持原 SSOT 设备坐标不可变', () => {
    const fixture = makeFixture()
    const light = computeFixtureLight3D(fixture, 2600, {
      on: true,
      dimmingPercent: 50,
      cctK: 2700
    })

    expect(light).not.toBeNull()
    expect(light?.kind).toBe('spot')
    expect(light?.position).toEqual({ x: 2, y: 2.6, z: 1.5 })
    // 20 度倾角沿 +X（0°方位角）投射到地面 y=0，X 偏移量应 > 2.0m
    expect(light?.target.x).toBeGreaterThan(2.9)
    expect(light?.target.y).toBe(0)
    expect(light?.target.z).toBeCloseTo(1.5, 3)
    expect(light?.dimmingPercent).toBe(50)
    expect(light?.cctK).toBe(2700)

    // 关闭情景覆盖应将光强与照度清零，且绝不改动原设备 SSOT 字段
    const offLight = computeFixtureLight3D(fixture, 2600, {
      on: false,
      dimmingPercent: 0,
      cctK: 2700
    })
    expect(offLight?.intensity).toBe(0)
    expect(offLight?.estimatedLux).toBe(0)
    expect(fixture.positionXMm).toBe(2000)
    expect(fixture.lighting?.dimmingPercent).toBe(80)

    const strip = makeFixture({
      id: 'dev-strip-1',
      symbolCode: 'GB-LT-STRIP',
      lighting: {
        beamAngleDeg: 120,
        tiltAngleDeg: 0,
        aimAzimuthDeg: 0,
        luminousFluxLm: 1200,
        powerW: 18,
        cctMinK: 2700,
        cctMaxK: 6000,
        previewCctK: 3000,
        workPlaneHeightMm: 0,
        dimmingPercent: 100
      }
    })
    const strip3d = computeFixtureLight3D(strip, 2600)
    expect(strip3d?.kind).toBe('strip')

    const bounds = computeSceneBounds3D([], [], [light!, strip3d!])
    expect(bounds.spanM).toBeGreaterThanOrEqual(4)
  })

  it('默认生成全亮/会客/观影/起夜 4 套标准灯光情景预设', () => {
    const spot = makeFixture()
    const strip = makeFixture({
      id: 'dev-strip-1',
      symbolCode: 'GB-LT-STRIP',
      label: '客厅吊顶灯带'
    })
    const scenes = buildDefaultLightingScenes([spot, strip])

    expect(scenes.map((s) => s.name)).toEqual(['全亮模式', '会客模式', '观影模式', '起夜模式'])
    const movie = scenes.find((s) => s.name === '观影模式')
    expect(movie?.ambientPreset).toBe('night')
    expect(movie?.deviceStates[strip.id].on).toBe(true)
    expect(movie?.deviceStates[strip.id].dimmingPercent).toBe(25)
  })

  it('支持从普通 DXF 平行双线智能识墙挤出 3D，并转换非灯具水电高度模型与 3D 立体管线', () => {
    const now = '2026-12-03T00:00:00.000Z'
    const layers: LayerSummary[] = [
      {
        id: 'l-0',
        floorId: 'f1',
        code: 'DXF-0',
        name: '普通底图线',
        colorHex: '#94A3B8',
        lineType: 'CONTINUOUS',
        visible: true,
        locked: false,
        sortOrder: 0
      }
    ]
    // 两条相距 200mm、长度 4000mm 的平行普通线，应自动识别为墙体挤出 3D
    const entities: CadEntityRecord[] = [
      {
        id: 'e1',
        floorId: 'f1',
        layerId: 'l-0',
        entityType: 'line',
        geometry: { type: 'line', start: { xMm: 0, yMm: 0 }, end: { xMm: 4000, yMm: 0 } },
        style: {},
        source: 'dxf_import',
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'e2',
        floorId: 'f1',
        layerId: 'l-0',
        entityType: 'line',
        geometry: { type: 'line', start: { xMm: 0, yMm: 200 }, end: { xMm: 4000, yMm: 200 } },
        style: {},
        source: 'dxf_import',
        createdAt: now,
        updatedAt: now
      }
    ]
    const walls = extractWalls3D(entities, layers, [], 2900)
    expect(walls).toHaveLength(1)
    expect(walls[0].thicknessM).toBeCloseTo(0.2, 2)
    expect(walls[0].heightM).toBeCloseTo(2.9, 2)

    const wh = makeFixture({
      id: 'dev-wh',
      deviceCode: 'PLM-001',
      label: '电热水器',
      symbolCode: 'WATER_HEATER_ELEC',
      installHeightMm: 1650,
      lighting: null,
      snapshot: {
        skuId: 'sku-wh',
        skuCode: 'GEN-WATER_HEATER_ELEC',
        brandName: '通用',
        modelName: '电热水器',
        variantName: '标准',
        category: 'water_hvac',
        protocol: 'none',
        powerMode: '220V',
        ratedPowerW: 2500,
        poeWatts: 0,
        portCount: 0,
        unitPriceCny: 0,
        capturedAt: now
      }
    })
    const skt = makeFixture({
      id: 'dev-skt',
      deviceCode: 'SKT-001',
      label: '五孔插座',
      symbolCode: 'SKT_5PIN',
      positionXMm: 3500,
      positionYMm: 1500,
      installHeightMm: 300,
      lighting: null,
      snapshot: {
        skuId: 'sku-skt',
        skuCode: 'GEN-SKT_5PIN',
        brandName: '通用',
        modelName: '五孔插座',
        variantName: '标准',
        category: 'socket',
        protocol: 'none',
        powerMode: '220V',
        ratedPowerW: 0,
        poeWatts: 0,
        portCount: 0,
        unitPriceCny: 0,
        capturedAt: now
      }
    })

    const devModels = extractDevices3D([wh, skt], 2600)
    expect(devModels).toHaveLength(2)
    expect(devModels[0].shapeKind).toBe('water_heater')
    expect(devModels[0].position.y).toBeCloseTo(1.65, 2)
    expect(devModels[1].shapeKind).toBe('socket')
    expect(devModels[1].position.y).toBeCloseTo(0.3, 2)

    const pipeRun: CableRunRecord = {
      id: 'run-hot',
      floorId: 'f1',
      circuitId: null,
      fromDeviceId: wh.id,
      toDeviceId: skt.id,
      cableKind: 'water_hot',
      cableSpec: 'PPR DN20 热水管',
      points: [
        { xMm: 2000, yMm: 1500 },
        { xMm: 3500, yMm: 1500 }
      ],
      estimatedLengthMm: 1500,
      reserveLengthMm: 1700,
      measuredLengthMm: null,
      purchaseLengthMm: 1700,
      createdAt: now,
      updatedAt: now
    }
    const paths3D = extractCablePaths3D([pipeRun], [wh, skt], 2600)
    expect(paths3D).toHaveLength(1)
    expect(paths3D[0].colorHex).toBe('#f97316')
    // 含起终点垂直立管高度点 + 顶面水平段（共 4 个 3D 顶点）
    expect(paths3D[0].points3D.length).toBe(4)
  })

  it('支持 LT_STRIP、起夜模式下保留 LT_NIGHT 并关闭非夜灯主灯、以及落地冰箱/地漏高度不穿透地板', () => {
    const stripStandard = makeFixture({
      id: 'd-strip-std',
      symbolCode: 'LT_STRIP'
    })
    expect(computeFixtureLight3D(stripStandard, 2600)?.kind).toBe('strip')

    const nightLight = makeFixture({
      id: 'd-night',
      symbolCode: 'LT_NIGHT',
      label: '起夜感应小夜灯',
      installHeightMm: 300
    })
    const ceilingMain = makeFixture({
      id: 'd-main-spot',
      symbolCode: 'LT_SPOT',
      label: '客厅主射灯'
    })
    const scenes = buildDefaultLightingScenes([stripStandard, nightLight, ceilingMain])
    const nightScene = scenes.find((s) => s.name === '起夜模式')
    expect(nightScene?.deviceStates[nightLight.id].on).toBe(true)
    expect(nightScene?.deviceStates[stripStandard.id].on).toBe(true)
    expect(nightScene?.deviceStates[ceilingMain.id].on).toBe(false)

    const fridge = makeFixture({
      id: 'd-fridge',
      symbolCode: 'APP_FRIDGE',
      installHeightMm: 0,
      lighting: null
    })
    const drain = makeFixture({
      id: 'd-drain',
      symbolCode: 'WATER_DRAIN',
      installHeightMm: 0,
      lighting: null
    })
    const models = extractDevices3D([fridge, drain], 2600)
    for (const m of models) {
      expect(m.position.y - m.dimsM.h / 2).toBeGreaterThanOrEqual(0)
    }
  })
})
