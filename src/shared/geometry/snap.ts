import type {
  CadEntityRecord,
  PointMm,
  SnapKind,
  SnapResult
} from '../types/domain'
import { distanceMm } from './coords'

/**
 * CAD 精准对象捕捉（F3 OSNAP）与正交锁定（F8 ORTHO）纯数学内核
 * 支持：端点(endpoint)、交点(intersection)、中点(midpoint)、垂足(perpendicular)、网格点(grid)
 */

export interface SegmentMm {
  a: PointMm
  b: PointMm
}

export interface SnapOptions {
  /** 是否开启对象捕捉（F3） */
  osnapEnabled: boolean
  /** 世界坐标系捕捉容差半径（mm，通常随视口缩放换算） */
  toleranceMm: number
  /** 当前绘制锚点（用于计算垂足） */
  anchorPoint?: PointMm | null
  /** 网格捕捉间距（mm，如 100mm，不传或 <=0 则不启用网格捕捉） */
  gridStepMm?: number
  /** 允许的捕捉类型（默认全部开启） */
  enabledKinds?: SnapKind[]
}

/**
 * F8 正交约束：以锚点为原点，将目标点约束到水平（0°/180°）或垂直（90°/270°）方向
 */
export function applyOrthoConstraint(anchor: PointMm, target: PointMm): PointMm {
  const dx = target.xMm - anchor.xMm
  const dy = target.yMm - anchor.yMm
  if (Math.abs(dx) >= Math.abs(dy)) {
    return { xMm: target.xMm, yMm: anchor.yMm }
  }
  return { xMm: anchor.xMm, yMm: target.yMm }
}

/**
 * 命令行数值输入专用：从锚点出发，沿当前鼠标指示方向精确前进 lengthMm 毫米
 */
export function projectDistanceAlongDirection(
  anchor: PointMm,
  cursor: PointMm,
  lengthMm: number
): PointMm {
  const dx = cursor.xMm - anchor.xMm
  const dy = cursor.yMm - anchor.yMm
  const dist = Math.hypot(dx, dy)
  // 若鼠标正好与锚点重合，默认沿 X 正方向（向右）延伸
  if (dist <= 1e-6) {
    return { xMm: anchor.xMm + lengthMm, yMm: anchor.yMm }
  }
  return {
    xMm: Number((anchor.xMm + (dx / dist) * lengthMm).toFixed(3)),
    yMm: Number((anchor.yMm + (dy / dist) * lengthMm).toFixed(3))
  }
}

/** 从 CAD 图元列表提取可用于捕捉的线段集合 */
export function extractSnapSegments(entities: readonly CadEntityRecord[]): SegmentMm[] {
  const segments: SegmentMm[] = []

  for (const entity of entities) {
    const g = entity.geometry
    if (g.type === 'line' || g.type === 'wall' || g.type === 'dim') {
      segments.push({ a: g.start, b: g.end })
    } else if (g.type === 'polyline') {
      for (let i = 0; i < g.points.length - 1; i += 1) {
        segments.push({ a: g.points[i], b: g.points[i + 1] })
      }
      if (g.closed && g.points.length >= 3) {
        segments.push({ a: g.points[g.points.length - 1], b: g.points[0] })
      }
    } else if (g.type === 'rect') {
      const p1: PointMm = { xMm: g.xMm, yMm: g.yMm }
      const p2: PointMm = { xMm: g.xMm + g.widthMm, yMm: g.yMm }
      const p3: PointMm = { xMm: g.xMm + g.widthMm, yMm: g.yMm + g.heightMm }
      const p4: PointMm = { xMm: g.xMm, yMm: g.yMm + g.heightMm }
      segments.push({ a: p1, b: p2 }, { a: p2, b: p3 }, { a: p3, b: p4 }, { a: p4, b: p1 })
    }
  }

  return segments
}

/** 计算两线段之间的精确交点（不相交或共线返回 null） */
export function intersectSegments(s1: SegmentMm, s2: SegmentMm): PointMm | null {
  const x1 = s1.a.xMm
  const y1 = s1.a.yMm
  const x2 = s1.b.xMm
  const y2 = s1.b.yMm
  const x3 = s2.a.xMm
  const y3 = s2.a.yMm
  const x4 = s2.b.xMm
  const y4 = s2.b.yMm

  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4)
  if (Math.abs(denom) <= 1e-9) {
    return null
  }

  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom

  if (t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) {
    return {
      xMm: x1 + t * (x2 - x1),
      yMm: y1 + t * (y2 - y1)
    }
  }

  return null
}

/** 计算参考点到线段上的垂足点（若垂足落在线段范围之外返回 null） */
export function perpendicularPointOnSegment(
  fromPoint: PointMm,
  seg: SegmentMm
): PointMm | null {
  const dx = seg.b.xMm - seg.a.xMm
  const dy = seg.b.yMm - seg.a.yMm
  const lenSq = dx * dx + dy * dy
  if (lenSq <= 1e-9) {
    return null
  }

  const t = ((fromPoint.xMm - seg.a.xMm) * dx + (fromPoint.yMm - seg.a.yMm) * dy) / lenSq
  if (t < 0 || t > 1) {
    return null
  }

  return {
    xMm: seg.a.xMm + t * dx,
    yMm: seg.a.yMm + t * dy
  }
}

const SNAP_PRIORITY: Record<SnapKind, number> = {
  endpoint: 1,
  intersection: 2,
  midpoint: 3,
  perpendicular: 4,
  grid: 5
}

const SNAP_LABELS: Record<SnapKind, string> = {
  endpoint: '端点',
  intersection: '交点',
  midpoint: '中点',
  perpendicular: '垂足',
  grid: '网格'
}

/**
 * 搜索鼠标附近最佳捕捉点（优先级：端点 > 交点 > 中点 > 垂足 > 网格）
 */
export function findBestSnapPoint(
  cursor: PointMm,
  entities: readonly CadEntityRecord[],
  options: SnapOptions
): SnapResult | null {
  if (!options.osnapEnabled) {
    return null
  }

  const allowed = new Set<SnapKind>(
    options.enabledKinds ?? ['endpoint', 'intersection', 'midpoint', 'perpendicular', 'grid']
  )
  const tolerance = Math.max(1, options.toleranceMm)
  const segments = extractSnapSegments(entities)

  const candidates: Array<{ point: PointMm; kind: SnapKind; dist: number }> = []

  // 1. 端点与中点捕捉
  for (const seg of segments) {
    if (allowed.has('endpoint')) {
      const dA = distanceMm(cursor, seg.a)
      if (dA <= tolerance) candidates.push({ point: seg.a, kind: 'endpoint', dist: dA })
      const dB = distanceMm(cursor, seg.b)
      if (dB <= tolerance) candidates.push({ point: seg.b, kind: 'endpoint', dist: dB })
    }

    if (allowed.has('midpoint')) {
      const mid: PointMm = {
        xMm: (seg.a.xMm + seg.b.xMm) / 2,
        yMm: (seg.a.yMm + seg.b.yMm) / 2
      }
      const dMid = distanceMm(cursor, mid)
      if (dMid <= tolerance) candidates.push({ point: mid, kind: 'midpoint', dist: dMid })
    }

    if (allowed.has('perpendicular') && options.anchorPoint) {
      const foot = perpendicularPointOnSegment(options.anchorPoint, seg)
      if (foot) {
        const dFoot = distanceMm(cursor, foot)
        if (dFoot <= tolerance) {
          candidates.push({ point: foot, kind: 'perpendicular', dist: dFoot })
        }
      }
    }
  }

  // 补充孤立文字和圆弧圆心端点捕捉
  if (allowed.has('endpoint')) {
    for (const entity of entities) {
      if (entity.geometry.type === 'text') {
        const d = distanceMm(cursor, entity.geometry.position)
        if (d <= tolerance) {
          candidates.push({ point: entity.geometry.position, kind: 'endpoint', dist: d })
        }
      } else if (entity.geometry.type === 'arc') {
        const d = distanceMm(cursor, entity.geometry.center)
        if (d <= tolerance) {
          candidates.push({ point: entity.geometry.center, kind: 'endpoint', dist: d })
        }
      }
    }
  }

  // 2. 线段交点捕捉（仅对邻近线段求交）
  if (allowed.has('intersection') && segments.length > 1) {
    for (let i = 0; i < segments.length; i += 1) {
      for (let j = i + 1; j < segments.length; j += 1) {
        const pt = intersectSegments(segments[i], segments[j])
        if (pt) {
          const d = distanceMm(cursor, pt)
          if (d <= tolerance) {
            candidates.push({ point: pt, kind: 'intersection', dist: d })
          }
        }
      }
    }
  }

  // 3. 工程网格点捕捉
  if (allowed.has('grid') && options.gridStepMm && options.gridStepMm > 0) {
    const step = options.gridStepMm
    const gridPt: PointMm = {
      xMm: Math.round(cursor.xMm / step) * step,
      yMm: Math.round(cursor.yMm / step) * step
    }
    const dGrid = distanceMm(cursor, gridPt)
    if (dGrid <= tolerance) {
      candidates.push({ point: gridPt, kind: 'grid', dist: dGrid })
    }
  }

  if (candidates.length === 0) {
    return null
  }

  candidates.sort((a, b) => {
    const priorityDiff = SNAP_PRIORITY[a.kind] - SNAP_PRIORITY[b.kind]
    if (priorityDiff !== 0) return priorityDiff
    return a.dist - b.dist
  })

  const best = candidates[0]
  return {
    point: best.point,
    kind: best.kind,
    label: SNAP_LABELS[best.kind]
  }
}
