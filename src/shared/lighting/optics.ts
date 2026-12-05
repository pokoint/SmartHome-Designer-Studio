import type { LightingOpticalParams, PointMm } from '../types/domain'

/**
 * 智能灯光 2D 平面光斑投影与色温映射计算引擎（严格遵循规则 06）
 *
 * - 垂直距离 d = max(100, H - H_w)（mm）
 * - 垂直向下时（tilt = 0）：光斑半径 r = d * tan(beamAngle / 2)
 * - 有偏转角时（tilt > 0）：中心沿照射方位角偏移 Δ = d * tan(tilt)，
 *   并按倾斜投影估算椭圆长半轴与短半轴
 */

export interface LightFootprint2D {
  /** 光斑投射在工作面上的中心世界坐标（mm） */
  center: PointMm
  /** 光斑中心相对灯具垂直投影点的偏移距离（mm） */
  offsetMm: number
  /** 垂直向下照射时的标准圆形光斑半径（mm） */
  baseRadiusMm: number
  /** 椭圆长半轴（mm，沿照射方向拉伸） */
  semiMajorMm: number
  /** 椭圆短半轴（mm） */
  semiMinorMm: number
  /** 照射方位角（度） */
  azimuthDeg: number
  /** 有效投射垂直距离 d（mm） */
  verticalDistanceMm: number
  /** 估算光斑中心照度（lx） */
  estimatedCenterLux: number
  /** 预览色温对应的 Hex 颜色 */
  cctColorHex: string
  /** 结合亮度百分比后的渲染透明度（0~0.75） */
  renderOpacity: number
}

const DEG_TO_RAD = Math.PI / 180

/**
 * 计算灯具在 2D 平面工作面上的光斑几何与照度估算
 */
export function calculate2DLightFootprint(
  fixturePos: PointMm,
  installHeightMm: number,
  optics: LightingOpticalParams
): LightFootprint2D {
  const verticalDistanceMm = Math.max(100, installHeightMm - optics.workPlaneHeightMm)

  // 限制光束角与偏转角在物理有效范围内，防止 tan(90°) 溢出
  const clampedBeam = Math.min(160, Math.max(5, optics.beamAngleDeg))
  const clampedTilt = Math.min(70, Math.max(0, optics.tiltAngleDeg))

  const halfBeamRad = (clampedBeam / 2) * DEG_TO_RAD
  const tiltRad = clampedTilt * DEG_TO_RAD
  const azimuthRad = optics.aimAzimuthDeg * DEG_TO_RAD

  const baseRadiusMm = verticalDistanceMm * Math.tan(halfBeamRad)
  const offsetMm = verticalDistanceMm * Math.tan(tiltRad)

  // 计算倾斜投射后近端与远端在工作面上的投影半径，得到椭圆长半轴
  const farEdgeAngleRad = Math.min(82 * DEG_TO_RAD, tiltRad + halfBeamRad)
  const nearEdgeAngleRad = Math.max(-82 * DEG_TO_RAD, tiltRad - halfBeamRad)
  const farDistMm = verticalDistanceMm * Math.tan(farEdgeAngleRad)
  const nearDistMm = verticalDistanceMm * Math.tan(nearEdgeAngleRad)

  const semiMajorMm =
    clampedTilt <= 0.1
      ? baseRadiusMm
      : Math.max(baseRadiusMm, Math.abs(farDistMm - nearDistMm) / 2)
  const semiMinorMm =
    clampedTilt <= 0.1 ? baseRadiusMm : baseRadiusMm / Math.max(0.4, Math.cos(tiltRad))

  const center: PointMm = {
    xMm: Number((fixturePos.xMm + offsetMm * Math.cos(azimuthRad)).toFixed(2)),
    yMm: Number((fixturePos.yMm + offsetMm * Math.sin(azimuthRad)).toFixed(2))
  }

  // 根据圆锥体面积 A = pi * a * b (m²) 与调光百分比估算平均中心照度（lx）
  const areaSqm = Math.max(0.05, Math.PI * (semiMajorMm / 1000) * (semiMinorMm / 1000))
  const dimFactor = Math.min(1, Math.max(0, optics.dimmingPercent / 100))
  const effectiveLumens = optics.luminousFluxLm * dimFactor
  const estimatedCenterLux = Math.round(effectiveLumens / areaSqm)

  const cctColorHex = cctKelvinToRgb(optics.previewCctK).hex
  const renderOpacity = Number((0.08 + dimFactor * 0.5).toFixed(3))

  return {
    center,
    offsetMm: Number(offsetMm.toFixed(2)),
    baseRadiusMm: Number(baseRadiusMm.toFixed(2)),
    semiMajorMm: Number(semiMajorMm.toFixed(2)),
    semiMinorMm: Number(semiMinorMm.toFixed(2)),
    azimuthDeg: optics.aimAzimuthDeg,
    verticalDistanceMm,
    estimatedCenterLux,
    cctColorHex,
    renderOpacity
  }
}

/**
 * 将色温（2000K ~ 7000K）映射为直观的视觉 RGB 与 Hex 颜色
 * - 2700K：温暖琥珀黄
 * - 4000K：自然中性光
 * - 6500K：清爽冷白蓝光
 */
export function cctKelvinToRgb(kelvin: number): {
  r: number
  g: number
  b: number
  hex: string
} {
  const k = Math.min(7000, Math.max(2000, kelvin))

  // 分段线性插值（符合人眼室内照明视觉感知）
  const stops: Array<{ k: number; r: number; g: number; b: number }> = [
    { k: 2000, r: 255, g: 162, b: 78 },
    { k: 2700, r: 255, g: 196, b: 120 },
    { k: 3500, r: 255, g: 222, b: 168 },
    { k: 4000, r: 255, g: 236, b: 208 },
    { k: 5000, r: 252, g: 247, b: 242 },
    { k: 6500, r: 224, g: 239, b: 255 },
    { k: 7000, r: 212, g: 232, b: 255 }
  ]

  let low = stops[0]
  let high = stops[stops.length - 1]
  for (let i = 0; i < stops.length - 1; i += 1) {
    if (k >= stops[i].k && k <= stops[i + 1].k) {
      low = stops[i]
      high = stops[i + 1]
      break
    }
  }

  const ratio = high.k === low.k ? 0 : (k - low.k) / (high.k - low.k)
  const r = Math.round(low.r + (high.r - low.r) * ratio)
  const g = Math.round(low.g + (high.g - low.g) * ratio)
  const b = Math.round(low.b + (high.b - low.b) * ratio)

  const toHex = (n: number) => n.toString(16).padStart(2, '0').toUpperCase()
  return {
    r,
    g,
    b,
    hex: `#${toHex(r)}${toHex(g)}${toHex(b)}`
  }
}
