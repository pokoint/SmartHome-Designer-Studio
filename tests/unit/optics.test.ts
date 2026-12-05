import { describe, expect, it } from 'vitest'
import {
  calculate2DLightFootprint,
  cctKelvinToRgb
} from '../../src/shared/lighting/optics'
import type { LightingOpticalParams } from '../../src/shared/types/domain'

const baseOptics: LightingOpticalParams = {
  beamAngleDeg: 60,
  tiltAngleDeg: 0,
  aimAzimuthDeg: 0,
  luminousFluxLm: 1000,
  powerW: 12,
  cctMinK: 2700,
  cctMaxK: 6500,
  previewCctK: 3500,
  workPlaneHeightMm: 0,
  dimmingPercent: 100
}

/**
 * 2D 灯光光束角光斑投影与色温映射单元测试（tests/unit/optics.test.ts）
 */
describe('智能灯光 2D 光斑投影公式', () => {
  it('垂直向下照射时：光斑半径严格等于 d * tan(beamAngle / 2)', () => {
    // 吊顶 2700mm，工作面 700mm -> 垂直距离 d = 2000mm，光束角 60° -> tan(30°) * 2000 ≈ 1154.7mm
    const fp = calculate2DLightFootprint({ xMm: 3000, yMm: 2000 }, 2700, {
      ...baseOptics,
      beamAngleDeg: 60,
      tiltAngleDeg: 0,
      workPlaneHeightMm: 700
    })

    expect(fp.verticalDistanceMm).toBe(2000)
    expect(fp.offsetMm).toBe(0)
    expect(fp.center).toEqual({ xMm: 3000, yMm: 2000 })
    expect(fp.baseRadiusMm).toBeCloseTo(2000 * Math.tan((30 * Math.PI) / 180), 1)
    expect(fp.semiMajorMm).toBeCloseTo(fp.baseRadiusMm, 1)
    expect(fp.semiMinorMm).toBeCloseTo(fp.baseRadiusMm, 1)
  })

  it('有偏转角洗墙时：光斑中心沿照射方位角偏移 Δ = d * tan(tiltAngle)', () => {
    // d = 2600mm, tilt = 20°, azimuth = 90°(+Y方向), beamAngle = 24°
    const fp = calculate2DLightFootprint({ xMm: 1000, yMm: 1000 }, 2600, {
      ...baseOptics,
      beamAngleDeg: 24,
      tiltAngleDeg: 20,
      aimAzimuthDeg: 90,
      workPlaneHeightMm: 0
    })

    const expectedOffset = 2600 * Math.tan((20 * Math.PI) / 180)
    expect(fp.offsetMm).toBeCloseTo(expectedOffset, 1)
    expect(fp.center.xMm).toBeCloseTo(1000, 1)
    expect(fp.center.yMm).toBeCloseTo(1000 + expectedOffset, 1)
    expect(fp.semiMajorMm).toBeGreaterThan(fp.baseRadiusMm)
  })

  it('色温 RGB 映射：暖白(2700K)偏红黄，冷白(6500K)偏蓝白', () => {
    const warm = cctKelvinToRgb(2700)
    const cool = cctKelvinToRgb(6500)

    expect(warm.r).toBeGreaterThan(warm.b)
    expect(cool.b).toBeGreaterThanOrEqual(cool.r)
    expect(warm.hex).toMatch(/^#[0-9A-F]{6}$/)
  })
})
