import { describe, expect, it } from 'vitest'
import {
  calculatePolygonAreaSqm,
  calculateScaleMmPerPx,
  canvasToWorld,
  computeWallPolygon,
  distanceMm,
  dxfAngleToWorldDeg,
  dxfToWorld,
  screenToWorld,
  worldAngleToDxfDeg,
  worldToCanvas,
  worldToDxf,
  worldToScreen,
  worldToThree3D
} from '../../src/shared/geometry/coords'

/**
 * 坐标系转换与工程几何单元测试（tests/unit/coords.test.ts）
 * 严格校验规则 02：DXF Y 轴翻转往返误差必须 < 0.01mm
 */
describe('毫米世界坐标与三套坐标系精确转换', () => {
  it('mm ↔ canvas(px) ↔ screen(px) 往返误差小于 0.01mm', () => {
    const scaleMmPerPx = 12.5
    const viewport = { scale: 1.6, offsetX: -240, offsetY: 185 }
    const original = { xMm: 4325.75, yMm: 2890.25 }

    const canvasPt = worldToCanvas(original, scaleMmPerPx)
    const backFromCanvas = canvasToWorld(canvasPt, scaleMmPerPx)
    expect(Math.abs(backFromCanvas.xMm - original.xMm)).toBeLessThan(0.01)
    expect(Math.abs(backFromCanvas.yMm - original.yMm)).toBeLessThan(0.01)

    const screenPt = worldToScreen(original, scaleMmPerPx, viewport)
    const backFromScreen = screenToWorld(screenPt, scaleMmPerPx, viewport)
    expect(Math.abs(backFromScreen.xMm - original.xMm)).toBeLessThan(0.01)
    expect(Math.abs(backFromScreen.yMm - original.yMm)).toBeLessThan(0.01)
  })

  it('内部 Y 轴向下 ↔ DXF Y 轴向上 往返误差严格小于 0.01mm，且角度同步取反', () => {
    const samples = [
      { xMm: 0, yMm: 0 },
      { xMm: 3250.123, yMm: 4820.456 },
      { xMm: -1500.5, yMm: 920.75 }
    ]

    for (const pt of samples) {
      const dxfPt = worldToDxf(pt)
      expect(dxfPt.x).toBe(pt.xMm)
      expect(dxfPt.y).toBe(pt.yMm === 0 ? 0 : -pt.yMm)

      const back = dxfToWorld(dxfPt)
      expect(Math.abs(back.xMm - pt.xMm)).toBeLessThan(0.01)
      expect(Math.abs(back.yMm - pt.yMm)).toBeLessThan(0.01)

      // 带自定义 maxYMm 参考基线往返测试
      const dxfWithMax = worldToDxf(pt, 10000)
      const backWithMax = dxfToWorld(dxfWithMax, 10000)
      expect(Math.abs(backWithMax.xMm - pt.xMm)).toBeLessThan(0.01)
      expect(Math.abs(backWithMax.yMm - pt.yMm)).toBeLessThan(0.01)
    }

    expect(dxfAngleToWorldDeg(worldAngleToDxfDeg(35))).toBe(35)
    expect(worldAngleToDxfDeg(45)).toBe(-45)
  })

  it('mm 转 Three.js 3D 米制坐标映射正确', () => {
    const pos3d = worldToThree3D({ xMm: 4500, yMm: 3200 }, 2700)
    expect(pos3d).toEqual({ x: 4.5, y: 2.7, z: 3.2 })
  })

  it('两点已知距离比例校准、墙体双线轮廓与房间面积计算准确', () => {
    const scale = calculateScaleMmPerPx({ xPx: 100, yPx: 200 }, { xPx: 400, yPx: 200 }, 3000)
    expect(scale).toBeCloseTo(10, 6)

    // 4m x 5m 客厅房间应等于 20.00 m²
    const area = calculatePolygonAreaSqm([
      { xMm: 0, yMm: 0 },
      { xMm: 4000, yMm: 0 },
      { xMm: 4000, yMm: 5000 },
      { xMm: 0, yMm: 5000 }
    ])
    expect(area).toBe(20)

    // 水平墙体 240mm 厚应向两侧各偏移 120mm
    const wallPoly = computeWallPolygon({ xMm: 0, yMm: 1000 }, { xMm: 3000, yMm: 1000 }, 240)
    expect(wallPoly).toHaveLength(4)
    expect(distanceMm(wallPoly[0], wallPoly[3])).toBeCloseTo(240, 4)
  })
})
