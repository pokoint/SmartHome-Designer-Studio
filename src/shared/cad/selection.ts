import type { CadEntityRecord, DeviceInstanceRecord, PointMm } from '@shared/types/domain'

/**
 * CAD 经典双模式框选（Window 窗选 vs Crossing 交叉选）纯数学算法
 * - 从左向右拖拽：window（蓝色实线框），仅选中完全包含在矩形内的图元/设备
 * - 从右向左拖拽：crossing（绿色虚线框），选中与矩形精确相交或包含的图元/设备
 */

export type MarqueeSelectMode = 'window' | 'crossing'

export interface RectBoundsMm {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** 根据拖框水平方向判定经典 CAD 窗选/交叉选模式 */
export function getMarqueeMode(startX: number, endX: number): MarqueeSelectMode {
  return endX >= startX ? 'window' : 'crossing'
}

/** 计算单个 CAD 矢量图元的外接毫米包围盒 */
export function getCadEntityBoundsMm(entity: CadEntityRecord): RectBoundsMm {
  const g = entity.geometry
  if (g.type === 'line' || g.type === 'wall' || g.type === 'dim') {
    return {
      minX: Math.min(g.start.xMm, g.end.xMm),
      minY: Math.min(g.start.yMm, g.end.yMm),
      maxX: Math.max(g.start.xMm, g.end.xMm),
      maxY: Math.max(g.start.yMm, g.end.yMm)
    }
  }
  if (g.type === 'polyline') {
    if (g.points.length === 0) {
      return { minX: 0, minY: 0, maxX: 0, maxY: 0 }
    }
    const xs = g.points.map((p) => p.xMm)
    const ys = g.points.map((p) => p.yMm)
    return {
      minX: Math.min(...xs),
      minY: Math.min(...ys),
      maxX: Math.max(...xs),
      maxY: Math.max(...ys)
    }
  }
  if (g.type === 'rect') {
    return {
      minX: Math.min(g.xMm, g.xMm + g.widthMm),
      minY: Math.min(g.yMm, g.yMm + g.heightMm),
      maxX: Math.max(g.xMm, g.xMm + g.widthMm),
      maxY: Math.max(g.yMm, g.yMm + g.heightMm)
    }
  }
  if (g.type === 'arc') {
    return {
      minX: g.center.xMm - g.radiusMm,
      minY: g.center.yMm - g.radiusMm,
      maxX: g.center.xMm + g.radiusMm,
      maxY: g.center.yMm + g.radiusMm
    }
  }
  const fontSize = Math.max(120, entity.style.fontSizeMm ?? 200)
  const approxWidth = Math.max(fontSize, g.text.length * fontSize * 0.65)
  return {
    minX: g.position.xMm,
    minY: g.position.yMm,
    maxX: g.position.xMm + approxWidth,
    maxY: g.position.yMm + fontSize * 1.2
  }
}

function rectsIntersect(a: RectBoundsMm, b: RectBoundsMm): boolean {
  return a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY
}

function rectContains(outer: RectBoundsMm, inner: RectBoundsMm): boolean {
  return (
    inner.minX >= outer.minX &&
    inner.maxX <= outer.maxX &&
    inner.minY >= outer.minY &&
    inner.maxY <= outer.maxY
  )
}

/**
 * Liang-Barsky 精确线段与轴对齐矩形相交判定
 * 避免仅用外接包围盒判断斜线导致绿框交叉选误中空白区域的对角线
 */
export function segmentIntersectsRect(a: PointMm, b: PointMm, rect: RectBoundsMm): boolean {
  const dx = b.xMm - a.xMm
  const dy = b.yMm - a.yMm

  const p = [-dx, dx, -dy, dy]
  const q = [a.xMm - rect.minX, rect.maxX - a.xMm, a.yMm - rect.minY, rect.maxY - a.yMm]

  let t0 = 0
  let t1 = 1

  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-9) {
      if (q[i] < 0) return false
    } else {
      const r = q[i] / p[i]
      if (p[i] < 0) {
        if (r > t1) return false
        if (r > t0) t0 = r
      } else {
        if (r < t0) return false
        if (r < t1) t1 = r
      }
    }
  }

  return t0 <= t1
}

/** 判定 CAD 矢量图元是否命中框选 */
export function isEntityMatchedByMarquee(
  entity: CadEntityRecord,
  rect: RectBoundsMm,
  mode: MarqueeSelectMode
): boolean {
  const bounds = getCadEntityBoundsMm(entity)
  if (mode === 'window') {
    return rectContains(rect, bounds)
  }

  if (!rectsIntersect(bounds, rect)) {
    return false
  }

  const g = entity.geometry
  if (g.type === 'line' || g.type === 'wall' || g.type === 'dim') {
    return segmentIntersectsRect(g.start, g.end, rect)
  }

  if (g.type === 'polyline') {
    if (g.points.length === 0) return false
    if (g.points.length === 1) {
      const p = g.points[0]
      return p.xMm >= rect.minX && p.xMm <= rect.maxX && p.yMm >= rect.minY && p.yMm <= rect.maxY
    }
    for (let i = 0; i < g.points.length - 1; i++) {
      if (segmentIntersectsRect(g.points[i], g.points[i + 1], rect)) {
        return true
      }
    }
    if (g.closed && g.points.length >= 3) {
      return segmentIntersectsRect(g.points[g.points.length - 1], g.points[0], rect)
    }
    return false
  }

  return true
}

/** 判定智能设备点位是否命中框选 */
export function isDeviceMatchedByMarquee(
  device: DeviceInstanceRecord,
  rect: RectBoundsMm,
  mode: MarqueeSelectMode,
  deviceHalfSizeMm = 120
): boolean {
  const x = device.positionXMm
  const y = device.positionYMm

  if (mode === 'window') {
    return x >= rect.minX && x <= rect.maxX && y >= rect.minY && y <= rect.maxY
  }

  const devBounds: RectBoundsMm = {
    minX: x - deviceHalfSizeMm,
    minY: y - deviceHalfSizeMm,
    maxX: x + deviceHalfSizeMm,
    maxY: y + deviceHalfSizeMm
  }
  return rectsIntersect(devBounds, rect)
}

/** 一次性计算框选范围内的 CAD 图元与智能设备 ID（自动跳过锁定或隐藏图层） */
export function selectItemsInMarquee(params: {
  entities: CadEntityRecord[]
  devices: DeviceInstanceRecord[]
  lockedOrHiddenLayerIds: Set<string>
  rect: RectBoundsMm
  mode: MarqueeSelectMode
}): { entityIds: string[]; deviceIds: string[] } {
  const { entities, devices, lockedOrHiddenLayerIds, rect, mode } = params

  const entityIds = entities
    .filter((ent) => {
      if (lockedOrHiddenLayerIds.has(ent.layerId)) return false
      return isEntityMatchedByMarquee(ent, rect, mode)
    })
    .map((ent) => ent.id)

  const deviceIds = devices
    .filter((dev) => {
      if (dev.layerId && lockedOrHiddenLayerIds.has(dev.layerId)) return false
      return isDeviceMatchedByMarquee(dev, rect, mode)
    })
    .map((dev) => dev.id)

  return { entityIds, deviceIds }
}
