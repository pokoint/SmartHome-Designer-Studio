import { recognizeWallsFromCad } from '../cad/wallRecognizer'
import { worldToThree3D } from '../geometry/coords'
import { calculate2DLightFootprint, cctKelvinToRgb } from './optics'
import type {
  AmbientPreset,
  CableKind,
  CableRunRecord,
  CadEntityRecord,
  DeviceInstanceRecord,
  LayerSummary,
  LightingSceneDeviceState,
  PointMm,
  RoomRecord
} from '../types/domain'

/**
 * 3D 室内白模与智能灯光渲染几何映射引擎（纯 TypeScript，零 React/Three 依赖）
 *
 * 坐标变换严格遵守规则 02：
 * - Three.js X 轴 = x_mm / 1000
 * - Three.js Y 轴（高度朝上）= height_mm / 1000
 * - Three.js Z 轴 = y_mm / 1000
 */

/** 3D 墙体长方体几何描述（单位：米 m） */
export interface WallBox3D {
  id: string
  centerX: number
  centerY: number
  centerZ: number
  lengthM: number
  thicknessM: number
  heightM: number
  rotationYRad: number
}

/** 3D 房间地面/吊顶多边形描述（单位：米 m） */
export interface RoomShape3D {
  id: string
  name: string
  /** Three.js XZ 平面顶点 */
  pointsXZ: Array<{ x: number; z: number }>
  areaSqm: number
  fillColorHex: string
  ceilingHeightM: number
}

/** 3D 灯具光源参数描述（单位：米 m） */
export interface FixtureLight3D {
  deviceId: string
  deviceCode: string
  label: string
  symbolCode: string
  /** spot: 射灯/筒灯/吊灯聚光灯；strip: 线性灯带 */
  kind: 'spot' | 'strip'
  isOn: boolean
  dimmingPercent: number
  cctK: number
  colorHex: string
  /** 光源位置（m） */
  position: { x: number; y: number; z: number }
  /** 聚光灯目标照射点（m） */
  target: { x: number; y: number; z: number }
  /** 聚光灯半角（弧度） */
  angleRad: number
  /** 边缘柔化度 */
  penumbra: number
  /** Three.js 光源强度 */
  intensity: number
  /** 照射距离（m） */
  distanceM: number
  /** 工作面估算中心照度（lx） */
  estimatedLux: number
  /** 工作面光斑半径（m），用于可选 3D 光锥体预览 */
  coneRadiusM: number
  /** 灯带朝向角（弧度，绕 Y 轴） */
  rotationYRad: number
}

/** 3D 场景包围盒统计 */
export interface SceneBounds3D {
  centerX: number
  centerZ: number
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  spanM: number
}

/** 预设灯光场景草稿（入库前） */
export interface DefaultLightingSceneDraft {
  name: string
  ambientPreset: AmbientPreset
  deviceStates: Record<string, LightingSceneDeviceState>
}

/**
 * 将一段 2D 毫米线段转换为 3D 墙体中心、尺寸与绕 Y 轴旋转角
 */
export function computeWallBox3D(
  id: string,
  start: PointMm,
  end: PointMm,
  thicknessMm = 180,
  heightMm = 2800
): WallBox3D | null {
  const dxMm = end.xMm - start.xMm
  const dyMm = end.yMm - start.yMm
  const lengthMm = Math.hypot(dxMm, dyMm)
  if (lengthMm < 1) {
    return null
  }

  const midMm: PointMm = {
    xMm: (start.xMm + end.xMm) / 2,
    yMm: (start.yMm + end.yMm) / 2
  }
  const safeHeightMm = Math.max(100, heightMm)
  const center = worldToThree3D(midMm, safeHeightMm / 2)

  // Three.js 中绕 Y 轴旋转 rotY 会将局部 +X 映至 (cos(rotY), 0, -sin(rotY))，因此取负 atan2(dz, dx)
  const rotationYRad = -Math.atan2(dyMm, dxMm)

  return {
    id,
    centerX: Number(center.x.toFixed(4)),
    centerY: Number(center.y.toFixed(4)),
    centerZ: Number(center.z.toFixed(4)),
    lengthM: Number((lengthMm / 1000).toFixed(4)),
    thicknessM: Number((Math.max(50, thicknessMm) / 1000).toFixed(4)),
    heightM: Number((safeHeightMm / 1000).toFixed(4)),
    rotationYRad: Number(rotationYRad.toFixed(6))
  }
}

/**
 * 从楼层 CAD 矢量实体与房间边界提取 3D 墙体集合
 * 优先使用 CAD 墙体/墙体图层图元；若楼层尚未绘制墙体线，则自动回退到房间多边形轮廓挤出。
 */
export function extractWalls3D(
  cadEntities: CadEntityRecord[],
  layers: LayerSummary[],
  rooms: RoomRecord[],
  defaultFloorElevationMm: number
): WallBox3D[] {
  const layerCodeById = new Map(layers.map((layer) => [layer.id, layer.code]))
  const wallBoxes: WallBox3D[] = []

  for (const entity of cadEntities) {
    const layerCode = layerCodeById.get(entity.layerId)
    const isWallEntity = entity.entityType === 'wall' || layerCode === 'A-WALL'
    if (!isWallEntity) continue

    const thicknessMm = entity.style.wallThicknessMm ?? 180
    const heightMm = entity.style.wallHeightMm ?? defaultFloorElevationMm

    if (
      entity.geometry.type === 'wall' ||
      entity.geometry.type === 'line'
    ) {
      const box = computeWallBox3D(
        entity.id,
        entity.geometry.start,
        entity.geometry.end,
        thicknessMm,
        heightMm
      )
      if (box) wallBoxes.push(box)
    } else if (entity.geometry.type === 'polyline') {
      const pts = entity.geometry.points
      for (let i = 0; i < pts.length - 1; i++) {
        const box = computeWallBox3D(
          `${entity.id}_seg_${i}`,
          pts[i],
          pts[i + 1],
          thicknessMm,
          heightMm
        )
        if (box) wallBoxes.push(box)
      }
      if (entity.geometry.closed && pts.length >= 3) {
        const box = computeWallBox3D(
          `${entity.id}_seg_close`,
          pts[pts.length - 1],
          pts[0],
          thicknessMm,
          heightMm
        )
        if (box) wallBoxes.push(box)
      }
    } else if (entity.geometry.type === 'rect') {
      const { xMm, yMm, widthMm, heightMm: rectHeightMm } = entity.geometry
      const corners: PointMm[] = [
        { xMm, yMm },
        { xMm: xMm + widthMm, yMm },
        { xMm: xMm + widthMm, yMm: yMm + rectHeightMm },
        { xMm, yMm: yMm + rectHeightMm }
      ]
      for (let i = 0; i < corners.length; i++) {
        const box = computeWallBox3D(
          `${entity.id}_rect_${i}`,
          corners[i],
          corners[(i + 1) % corners.length],
          thicknessMm,
          heightMm
        )
        if (box) wallBoxes.push(box)
      }
    }
  }

  // 若图面尚未显式设置 wall 图元，先尝试从普通导入 CAD 图纸中智能识别平行双线墙体 / 建筑外墙
  if (wallBoxes.length === 0 && cadEntities.length > 0) {
    const recognized = recognizeWallsFromCad(
      cadEntities,
      layers,
      defaultFloorElevationMm
    )
    recognized.forEach((seg, idx) => {
      const box = computeWallBox3D(
        `rec_wall_${idx}`,
        seg.start,
        seg.end,
        seg.thicknessMm,
        seg.heightMm
      )
      if (box) wallBoxes.push(box)
    })
  }

  // 若仍无任何墙体实体，但存在房间分区多边形，则自动基于房间外框生成白模隔墙
  if (wallBoxes.length === 0 && rooms.length > 0) {
    for (const room of rooms) {
      if (room.polygon.length < 3) continue
      const roomWallHeightMm = room.ceilingHeightMm ?? defaultFloorElevationMm
      for (let i = 0; i < room.polygon.length; i++) {
        const box = computeWallBox3D(
          `room_wall_${room.id}_${i}`,
          room.polygon[i],
          room.polygon[(i + 1) % room.polygon.length],
          150,
          roomWallHeightMm
        )
        if (box) wallBoxes.push(box)
      }
    }
  }

  return wallBoxes
}

/**
 * 将房间多边形从毫米坐标转换为 3D XZ 平面描述
 */
export function extractRooms3D(
  rooms: RoomRecord[],
  defaultCeilingHeightMm: number
): RoomShape3D[] {
  return rooms
    .filter((room) => room.polygon.length >= 3)
    .map((room) => ({
      id: room.id,
      name: room.name,
      pointsXZ: room.polygon.map((pt) => {
        const p3d = worldToThree3D(pt, 0)
        return { x: Number(p3d.x.toFixed(4)), z: Number(p3d.z.toFixed(4)) }
      }),
      areaSqm: room.areaSqm,
      fillColorHex: room.fillColorHex,
      ceilingHeightM: Number(
        (Math.max(1500, room.ceilingHeightMm ?? defaultCeilingHeightMm) / 1000).toFixed(3)
      )
    }))
}

/**
 * 计算单个智能灯具在 3D 场景中的光源位姿、聚光锥参数与实时情景覆盖状态
 */
export function computeFixtureLight3D(
  device: DeviceInstanceRecord,
  defaultCeilingHeightMm: number,
  overrideState?: LightingSceneDeviceState
): FixtureLight3D | null {
  if (!device.lighting && device.snapshot.category !== 'light') {
    return null
  }

  const isStripSymbol =
    device.symbolCode === 'LT_STRIP' || device.symbolCode === 'GB-LT-STRIP'
  const baseLighting = device.lighting ?? {
    beamAngleDeg: isStripSymbol ? 120 : 36,
    tiltAngleDeg: 0,
    aimAzimuthDeg: device.rotationDeg,
    luminousFluxLm: 800,
    powerW: device.snapshot.ratedPowerW || 10,
    cctMinK: 2700,
    cctMaxK: 6000,
    previewCctK: 4000,
    workPlaneHeightMm: 0,
    dimmingPercent: 80
  }

  const isOn = overrideState ? overrideState.on : baseLighting.dimmingPercent > 0
  const dimmingPercent = isOn
    ? Math.min(100, Math.max(0, overrideState?.dimmingPercent ?? baseLighting.dimmingPercent))
    : 0
  const cctK = Math.min(6500, Math.max(1800, overrideState?.cctK ?? baseLighting.previewCctK))

  const effectiveOptics = {
    ...baseLighting,
    dimmingPercent,
    previewCctK: cctK
  }

  const installHeightMm =
    device.installHeightMm > 0 ? device.installHeightMm : defaultCeilingHeightMm
  const fixturePosMm: PointMm = {
    xMm: device.positionXMm,
    yMm: device.positionYMm
  }

  const pos3d = worldToThree3D(fixturePosMm, installHeightMm)
  const footprint = calculate2DLightFootprint(fixturePosMm, installHeightMm, effectiveOptics)
  const target3d = worldToThree3D(footprint.center, baseLighting.workPlaneHeightMm)

  const kind: 'spot' | 'strip' = isStripSymbol ? 'strip' : 'spot'

  const halfAngleRad = (Math.min(150, Math.max(10, baseLighting.beamAngleDeg)) / 2) * (Math.PI / 180)
  const angleRad = Math.min(Math.PI * 0.44, halfAngleRad)

  // Three.js 光源强度折算（匹配 toneMapping + decay=1.35，兼顾真实感与桌面亮度可读性）
  const dimFactor = dimmingPercent / 100
  const baseIntensity = (baseLighting.luminousFluxLm / 95) * dimFactor
  const intensity = isOn ? Number(Math.max(0.25, baseIntensity).toFixed(2)) : 0
  const distanceM = Number(
    (Math.max(3, (installHeightMm - baseLighting.workPlaneHeightMm) / 1000 + 2.5)).toFixed(2)
  )

  return {
    deviceId: device.id,
    deviceCode: device.deviceCode,
    label: device.label,
    symbolCode: device.symbolCode,
    kind,
    isOn,
    dimmingPercent,
    cctK,
    colorHex: cctKelvinToRgb(cctK).hex,
    position: {
      x: Number(pos3d.x.toFixed(4)),
      y: Number(pos3d.y.toFixed(4)),
      z: Number(pos3d.z.toFixed(4))
    },
    target: {
      x: Number(target3d.x.toFixed(4)),
      y: Number(target3d.y.toFixed(4)),
      z: Number(target3d.z.toFixed(4))
    },
    angleRad: Number(angleRad.toFixed(4)),
    penumbra: kind === 'strip' ? 0.9 : 0.55,
    intensity,
    distanceM,
    estimatedLux: isOn ? footprint.estimatedCenterLux : 0,
    coneRadiusM: Number((footprint.baseRadiusMm / 1000).toFixed(3)),
    rotationYRad: Number((-device.rotationDeg * (Math.PI / 180)).toFixed(4))
  }
}

/** 非灯具水电与智能终端 3D 白模描述 */
export interface Device3DModel {
  deviceId: string
  deviceCode: string
  label: string
  symbolCode: string
  shapeKind:
    | 'panel'
    | 'socket'
    | 'box'
    | 'water_heater'
    | 'tv'
    | 'ac'
    | 'appliance'
    | 'curtain'
    | 'sensor'
    | 'valve'
  position: { x: number; y: number; z: number }
  dimensionsM: { w: number; h: number; d: number }
  rotationYRad: number
  colorHex: string
  installHeightMm: number
}

/** 3D 强弱电及水路三维立管路径描述 */
export interface CablePath3D {
  id: string
  cableKind: CableKind
  cableSpec: string
  colorHex: string
  points3D: Array<{ x: number; y: number; z: number }>
}

/**
 * 将所有非灯具水电与智能终端设备转为带真实安装高度与工程外形的 3D 模型集合
 */
export function extractDevices3D(
  devices: readonly DeviceInstanceRecord[],
  defaultCeilingHeightMm: number
): Device3DModel[] {
  const models: Device3DModel[] = []
  const safeCeilingMm = Math.max(2000, defaultCeilingHeightMm || 2600)

  for (const dev of devices) {
    if (dev.lighting || dev.snapshot.category === 'light') continue
    const code = dev.symbolCode
    let shapeKind: Device3DModel['shapeKind'] = 'panel'
    let dimsM = { w: 0.086, h: 0.086, d: 0.03 }
    let colorHex = '#38bdf8'
    let heightMm = dev.installHeightMm

    if (code === 'PWR_BOX' || code === 'NET_BOX' || code === 'NET_SWITCH_POE') {
      shapeKind = 'box'
      dimsM = { w: 0.42, h: 0.32, d: 0.1 }
      colorHex = code === 'PWR_BOX' ? '#f87171' : '#34d399'
      if (heightMm <= 0) heightMm = 1500
    } else if (code === 'WATER_HEATER_GAS' || code === 'WATER_HEATER_ELEC') {
      shapeKind = 'water_heater'
      dimsM = code === 'WATER_HEATER_ELEC' ? { w: 0.72, h: 0.42, d: 0.38 } : { w: 0.36, h: 0.56, d: 0.18 }
      colorHex = '#38bdf8'
      if (heightMm <= 0) heightMm = 1550
    } else if (code === 'APP_TV_WALL') {
      shapeKind = 'tv'
      dimsM = { w: 1.45, h: 0.82, d: 0.06 }
      colorHex = '#1e293b'
      if (heightMm <= 0) heightMm = 1100
    } else if (code === 'HVAC_INDOOR' || code === 'HVAC_FRESH') {
      shapeKind = 'ac'
      dimsM = { w: 0.92, h: 0.28, d: 0.24 }
      colorHex = '#e2e8f0'
      if (heightMm <= 0) heightMm = Math.max(2100, safeCeilingMm - 250)
    } else if (code === 'APP_FRIDGE' || code === 'APP_OVEN' || code === 'APP_DRYER' || code === 'APP_RANGE_HOOD') {
      shapeKind = 'appliance'
      dimsM =
        code === 'APP_FRIDGE'
          ? { w: 0.82, h: 1.82, d: 0.68 }
          : code === 'APP_RANGE_HOOD'
            ? { w: 0.88, h: 0.45, d: 0.42 }
            : { w: 0.6, h: 0.62, d: 0.56 }
      colorHex = '#94a3b8'
      if (heightMm <= 0) heightMm = code === 'APP_FRIDGE' ? 910 : 1200
      // 落地大件家电（冰箱/洗烘机/落地地插）按底面贴地防止模型下半截沉入楼板以下
      if (code === 'APP_FRIDGE' || code === 'APP_DRYER') {
        heightMm = Math.max(heightMm, Math.round((dimsM.h * 1000) / 2))
      }
    } else if (code === 'APP_YUBA' || code === 'APP_CLOTHES_RACK') {
      shapeKind = 'ac'
      dimsM = code === 'APP_CLOTHES_RACK' ? { w: 1.35, h: 0.14, d: 0.36 } : { w: 0.6, h: 0.18, d: 0.32 }
      colorHex = '#cbd5e1'
      if (heightMm <= 0) heightMm = safeCeilingMm
    } else if (code === 'CUR_TRACK' || code === 'CUR_ROLLER') {
      shapeKind = 'curtain'
      dimsM = { w: 1.8, h: 0.14, d: 0.12 }
      colorHex = '#fb923c'
      if (heightMm <= 0) heightMm = safeCeilingMm
    } else if (code === 'SEN_WATER') {
      // 水浸传感器放置于地面 50mm，不按吸顶圆形盘渲染在天花板
      shapeKind = 'valve'
      dimsM = { w: 0.08, h: 0.04, d: 0.08 }
      colorHex = '#38bdf8'
      heightMm = Math.max(25, heightMm)
    } else if (
      code.startsWith('SEN_') ||
      code === 'NET_AP_CEIL' ||
      code === 'AUDIO_SPK' ||
      code === 'SEC_CAM'
    ) {
      shapeKind = 'sensor'
      dimsM = { w: 0.14, h: 0.045, d: 0.14 }
      colorHex = '#a78bfa'
      if (heightMm <= 0) heightMm = safeCeilingMm
    } else if (
      code === 'WATER_COLD_HOT' ||
      code === 'WATER_COLD_ONLY' ||
      code === 'WATER_DRAIN' ||
      code === 'WATER_VALVE_MAIN' ||
      code === 'APP_PURIFIER' ||
      code === 'GAS_VALVE' ||
      code === 'HVAC_MANIFOLD'
    ) {
      shapeKind = 'valve'
      dimsM = { w: 0.12, h: 0.12, d: 0.09 }
      colorHex = '#22d3ee'
      if (code === 'WATER_DRAIN') {
        heightMm = Math.max(60, heightMm)
      }
    } else if (code.startsWith('SKT_') || code === 'LEB_BOX') {
      shapeKind = 'socket'
      dimsM = { w: 0.086, h: 0.086, d: 0.03 }
      colorHex = '#fb7185'
      if (code === 'SKT_FLOOR') {
        heightMm = Math.max(45, heightMm)
      } else if (heightMm <= 0) {
        heightMm = 300
      }
    }

    const pos3d = worldToThree3D({ xMm: dev.positionXMm, yMm: dev.positionYMm }, heightMm)
    models.push({
      deviceId: dev.id,
      deviceCode: dev.deviceCode,
      label: dev.label,
      symbolCode: dev.symbolCode,
      shapeKind,
      position: {
        x: Number(pos3d.x.toFixed(4)),
        y: Number(pos3d.y.toFixed(4)),
        z: Number(pos3d.z.toFixed(4))
      },
      dimensionsM: dimsM,
      rotationYRad: Number((-dev.rotationDeg * (Math.PI / 180)).toFixed(4)),
      colorHex,
      installHeightMm: heightMm
    })
  }

  return models
}

/**
 * 将 2D 强弱电穿管与水路管线转为含墙面立管 + 走顶/走地路径的 3D 三维折线
 */
export function extractCablePaths3D(
  cableRuns: readonly CableRunRecord[],
  devices: readonly DeviceInstanceRecord[],
  defaultCeilingHeightMm: number
): CablePath3D[] {
  const devById = new Map(devices.map((d) => [d.id, d]))
  const ceilingRunM = Number(
    (Math.max(2.0, (defaultCeilingHeightMm || 2600) / 1000) - 0.06).toFixed(3)
  )

  const colorMap: Record<CableKind, string> = {
    power: '#f87171',
    weak: '#34d399',
    water_cold: '#38bdf8',
    water_hot: '#f97316',
    water_drain: '#a3e635'
  }

  const out: CablePath3D[] = []
  for (const run of cableRuns) {
    if (run.points.length < 2) continue
    const fromDev = run.fromDeviceId ? devById.get(run.fromDeviceId) : undefined
    const toDev = run.toDeviceId ? devById.get(run.toDeviceId) : undefined
    const fromH = (fromDev?.installHeightMm ?? 1300) / 1000
    const toH = (toDev?.installHeightMm ?? 1300) / 1000

    // 排水管或纯低位地走点位走地面 0.05m，其余走吊顶 2.5m 左右
    const runPlaneY =
      run.cableKind === 'water_drain' ||
      (run.cableKind === 'weak' && fromH <= 0.6 && toH <= 0.6)
        ? 0.05
        : ceilingRunM

    const pts3D: Array<{ x: number; y: number; z: number }> = []
    const first = worldToThree3D(run.points[0], 0)
    if (Math.abs(fromH - runPlaneY) > 0.08) {
      pts3D.push({ x: first.x, y: Number(fromH.toFixed(3)), z: first.z })
    }
    for (const pt of run.points) {
      const p3 = worldToThree3D(pt, 0)
      pts3D.push({ x: p3.x, y: runPlaneY, z: p3.z })
    }
    const last = worldToThree3D(run.points[run.points.length - 1], 0)
    if (Math.abs(toH - runPlaneY) > 0.08) {
      pts3D.push({ x: last.x, y: Number(toH.toFixed(3)), z: last.z })
    }

    out.push({
      id: run.id,
      cableKind: run.cableKind,
      cableSpec: run.cableSpec,
      colorHex: colorMap[run.cableKind] ?? '#f87171',
      points3D: pts3D
    })
  }
  return out
}

/**
 * 计算整个楼层 3D 场景的外包络盒与推荐观察中心
 */
export function computeSceneBounds3D(
  walls: WallBox3D[],
  rooms: RoomShape3D[],
  lights: FixtureLight3D[],
  extraDevices: Device3DModel[] = []
): SceneBounds3D {
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity

  const pushPoint = (x: number, z: number): void => {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }

  for (const wall of walls) {
    const half = wall.lengthM / 2
    pushPoint(wall.centerX - half, wall.centerZ - half)
    pushPoint(wall.centerX + half, wall.centerZ + half)
  }
  for (const room of rooms) {
    for (const pt of room.pointsXZ) {
      pushPoint(pt.x, pt.z)
    }
  }
  for (const light of lights) {
    pushPoint(light.position.x, light.position.z)
  }
  for (const dev of extraDevices) {
    pushPoint(dev.position.x, dev.position.z)
  }

  if (!Number.isFinite(minX)) {
    return {
      centerX: 5,
      centerZ: 4,
      minX: 0,
      maxX: 10,
      minZ: 0,
      maxZ: 8,
      spanM: 10
    }
  }

  const spanM = Math.max(4, maxX - minX, maxZ - minZ)
  return {
    centerX: Number(((minX + maxX) / 2).toFixed(3)),
    centerZ: Number(((minZ + maxZ) / 2).toFixed(3)),
    minX: Number(minX.toFixed(3)),
    maxX: Number(maxX.toFixed(3)),
    minZ: Number(minZ.toFixed(3)),
    maxZ: Number(maxZ.toFixed(3)),
    spanM: Number(spanM.toFixed(3))
  }
}

/**
 * 为指定楼层设备列表自动生成 4 套标准智能灯光情景模式：
 * 全亮模式 / 会客模式 / 观影模式 / 起夜模式
 */
export function buildDefaultLightingScenes(
  devices: DeviceInstanceRecord[]
): DefaultLightingSceneDraft[] {
  const lightDevices = devices.filter(
    (d) => d.lighting !== null || d.snapshot.category === 'light'
  )

  const makeStates = (
    mapper: (device: DeviceInstanceRecord, index: number) => LightingSceneDeviceState
  ): Record<string, LightingSceneDeviceState> => {
    const result: Record<string, LightingSceneDeviceState> = {}
    lightDevices.forEach((device, index) => {
      result[device.id] = mapper(device, index)
    })
    return result
  }

  return [
    {
      name: '全亮模式',
      ambientPreset: 'day',
      deviceStates: makeStates(() => ({
        on: true,
        dimmingPercent: 100,
        cctK: 4200
      }))
    },
    {
      name: '会客模式',
      ambientPreset: 'dusk',
      deviceStates: makeStates((device) => ({
        on: true,
        dimmingPercent:
          device.symbolCode === 'LT_STRIP' || device.symbolCode === 'GB-LT-STRIP' ? 75 : 85,
        cctK: 3500
      }))
    },
    {
      name: '观影模式',
      ambientPreset: 'night',
      deviceStates: makeStates((device) => {
        const isAmbientStrip =
          device.symbolCode === 'LT_STRIP' ||
          device.symbolCode === 'GB-LT-STRIP' ||
          (device.lighting?.tiltAngleDeg ?? 0) > 5
        return isAmbientStrip
          ? { on: true, dimmingPercent: 25, cctK: 2700 }
          : { on: false, dimmingPercent: 0, cctK: 2700 }
      })
    },
    {
      name: '起夜模式',
      ambientPreset: 'night',
      deviceStates: makeStates((device, index) => {
        const isNightGuide =
          device.symbolCode === 'LT_STRIP' ||
          device.symbolCode === 'GB-LT-STRIP' ||
          device.symbolCode === 'LT_NIGHT' ||
          device.label.includes('灯带') ||
          device.label.includes('走廊') ||
          device.label.includes('玄关') ||
          index === 0
        return isNightGuide
          ? { on: true, dimmingPercent: 10, cctK: 2400 }
          : { on: false, dimmingPercent: 0, cctK: 2400 }
      })
    }
  ]
}
