import type { DxfPoint, PointMm, PointPx, ViewportTransform } from '../types/domain'

/**
 * 三套坐标系精确互转公式（集中管理，严禁在其他模块手写转换，遵循规则 02）
 *
 * 1. 内部世界坐标（mm）：Y 轴向下，与 HTML5 Canvas / Konva 一致
 * 2. 画布逻辑坐标（px）：x_canvas = x_mm / scaleMmPerPx
 * 3. 屏幕坐标（px）：x_screen = x_canvas * scale + offsetX
 * 4. 标准 CAD / DXF 坐标（mm）：Y 轴向上，y_dxf = maxYMm - y_mm（默认 maxYMm = 0 即 -y_mm）
 * 5. Three.js 3D 场景坐标（m）：x_3d = x_mm / 1000, y_3d = height_mm / 1000, z_3d = y_mm / 1000
 */

/** 世界坐标（mm）转画布坐标（px） */
export function worldToCanvas(point: PointMm, scaleMmPerPx: number): PointPx {
  const safeScale = scaleMmPerPx > 0 ? scaleMmPerPx : 10
  return {
    xPx: point.xMm / safeScale,
    yPx: point.yMm / safeScale
  }
}

/** 画布坐标（px）转世界坐标（mm） */
export function canvasToWorld(point: PointPx, scaleMmPerPx: number): PointMm {
  const safeScale = scaleMmPerPx > 0 ? scaleMmPerPx : 10
  return {
    xMm: point.xPx * safeScale,
    yMm: point.yPx * safeScale
  }
}

/** 画布坐标（px）转屏幕坐标（px） */
export function canvasToScreen(point: PointPx, viewport: ViewportTransform): PointPx {
  return {
    xPx: point.xPx * viewport.scale + viewport.offsetX,
    yPx: point.yPx * viewport.scale + viewport.offsetY
  }
}

/** 屏幕坐标（px）转画布坐标（px） */
export function screenToCanvas(point: PointPx, viewport: ViewportTransform): PointPx {
  const safeScale = viewport.scale > 0 ? viewport.scale : 1
  return {
    xPx: (point.xPx - viewport.offsetX) / safeScale,
    yPx: (point.yPx - viewport.offsetY) / safeScale
  }
}

/** 世界坐标（mm）一步转屏幕坐标（px） */
export function worldToScreen(
  point: PointMm,
  scaleMmPerPx: number,
  viewport: ViewportTransform
): PointPx {
  return canvasToScreen(worldToCanvas(point, scaleMmPerPx), viewport)
}

/** 屏幕坐标（px）一步转世界坐标（mm） */
export function screenToWorld(
  point: PointPx,
  scaleMmPerPx: number,
  viewport: ViewportTransform
): PointMm {
  return canvasToWorld(screenToCanvas(point, viewport), scaleMmPerPx)
}

/**
 * 内部世界坐标（Y 轴向下，mm）转 DXF 标准坐标（Y 轴向上，mm）
 * @param maxYMm 可选的全局参考高度基线，默认为 0（即 y_dxf = -y_mm）
 */
export function worldToDxf(point: PointMm, maxYMm: number = 0): DxfPoint {
  return {
    x: point.xMm,
    y: maxYMm - point.yMm
  }
}

/**
 * DXF 标准坐标（Y 轴向上，mm）转内部世界坐标（Y 轴向下，mm）
 * 与 worldToDxf 互为严格逆运算，确保往返误差 < 0.01mm
 */
export function dxfToWorld(point: DxfPoint, maxYMm: number = 0): PointMm {
  return {
    xMm: point.x,
    yMm: maxYMm - point.y
  }
}

/** 内部顺时针旋转角（deg）转 DXF 逆时针角（deg） */
export function worldAngleToDxfDeg(angleDeg: number): number {
  const normalized = -angleDeg
  return normalized === 0 ? 0 : normalized
}

/** DXF 逆时针角（deg）转内部顺时针旋转角（deg） */
export function dxfAngleToWorldDeg(dxfAngleDeg: number): number {
  const normalized = -dxfAngleDeg
  return normalized === 0 ? 0 : normalized
}

/** 内部世界坐标（mm）与离地高度（mm）转 Three.js 3D 坐标（m，Y 轴向上） */
export function worldToThree3D(
  point: PointMm,
  installHeightMm: number
): { x: number; y: number; z: number } {
  return {
    x: point.xMm / 1000,
    y: installHeightMm / 1000,
    z: point.yMm / 1000
  }
}

/** 计算两点之间的欧氏距离（mm） */
export function distanceMm(a: PointMm, b: PointMm): number {
  return Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm)
}

/**
 * 两点已知实际距离比例校准公式：
 * 输入底图上两点的像素坐标与实际工程毫米长度，返回新的 scaleMmPerPx
 */
export function calculateScaleMmPerPx(
  p1Px: PointPx,
  p2Px: PointPx,
  knownDistanceMm: number
): number {
  const pixelDist = Math.hypot(p2Px.xPx - p1Px.xPx, p2Px.yPx - p1Px.yPx)
  if (pixelDist <= 1e-6) {
    throw new Error('校准两点距离过近，请重新选取两个明显分离的点')
  }
  if (!Number.isFinite(knownDistanceMm) || knownDistanceMm <= 0) {
    throw new Error('实际长度必须为大于 0 的数值（毫米）')
  }
  return knownDistanceMm / pixelDist
}

/**
 * 使用鞋带公式（Shoelace Formula）计算闭合多边形房间面积（单位：平方米 m²）
 */
export function calculatePolygonAreaSqm(points: readonly PointMm[]): number {
  if (points.length < 3) return 0
  let twiceAreaMm2 = 0
  for (let i = 0; i < points.length; i += 1) {
    const current = points[i]
    const next = points[(i + 1) % points.length]
    twiceAreaMm2 += current.xMm * next.yMm - next.xMm * current.yMm
  }
  const areaMm2 = Math.abs(twiceAreaMm2) / 2
  // 1 平方米 = 1,000,000 平方毫米
  return Number((areaMm2 / 1_000_000).toFixed(2))
}

/**
 * 根据中心线起止点与墙厚（mm）计算双线墙体的 4 个外轮廓顶点
 * 若起止点重合则返回空数组
 */
export function computeWallPolygon(
  start: PointMm,
  end: PointMm,
  thicknessMm: number
): PointMm[] {
  const dx = end.xMm - start.xMm
  const dy = end.yMm - start.yMm
  const length = Math.hypot(dx, dy)
  if (length <= 1e-6) {
    return []
  }

  const half = thicknessMm / 2
  // 单位法向量（垂直于墙体方向）
  const nx = (-dy / length) * half
  const ny = (dx / length) * half

  return [
    { xMm: start.xMm + nx, yMm: start.yMm + ny },
    { xMm: end.xMm + nx, yMm: end.yMm + ny },
    { xMm: end.xMm - nx, yMm: end.yMm - ny },
    { xMm: start.xMm - nx, yMm: start.yMm - ny }
  ]
}
