import { distanceMm } from '../geometry/coords'
import type {
  CadEntityRecord,
  LayerSummary,
  PointMm
} from '../types/domain'

/**
 * CAD 平面图墙体自动识别、设备贴墙朝向对齐与智能安装高度推断引擎（纯 TypeScript）
 * 解决外部导入 DXF/CAD 建筑图仅含普通图层线条、进入 3D 白模时墙体缺失及设备标高不全的问题
 */

export interface RecognizedWallSegment {
  start: PointMm
  end: PointMm
  thicknessMm: number
  heightMm: number
  source: 'wall_layer' | 'double_line' | 'outline'
}

interface FlatSegment {
  start: PointMm
  end: PointMm
  dx: number
  dy: number
  len: number
  angleRad: number
  ux: number
  uy: number
  nx: number
  ny: number
}

function toFlatSegment(start: PointMm, end: PointMm): FlatSegment | null {
  const dx = end.xMm - start.xMm
  const dy = end.yMm - start.yMm
  const len = Math.hypot(dx, dy)
  if (!Number.isFinite(len) || len < 120) return null
  // 将角度归一化到 [0, Math.PI) 便于判断平行关系
  let angleRad = Math.atan2(dy, dx)
  if (angleRad < 0) angleRad += Math.PI
  if (angleRad >= Math.PI - 1e-6) angleRad = 0
  const ux = dx / len
  const uy = dy / len
  return {
    start,
    end,
    dx,
    dy,
    len,
    angleRad,
    ux,
    uy,
    nx: -uy,
    ny: ux
  }
}

function extractEntitySegments(entity: CadEntityRecord): FlatSegment[] {
  const out: FlatSegment[] = []
  const g = entity.geometry
  if (g.type === 'line' || g.type === 'wall') {
    const seg = toFlatSegment(g.start, g.end)
    if (seg) out.push(seg)
  } else if (g.type === 'polyline') {
    for (let i = 0; i < g.points.length - 1; i++) {
      const seg = toFlatSegment(g.points[i], g.points[i + 1])
      if (seg) out.push(seg)
    }
    if (g.closed && g.points.length >= 3) {
      const seg = toFlatSegment(g.points[g.points.length - 1], g.points[0])
      if (seg) out.push(seg)
    }
  } else if (g.type === 'rect') {
    const corners: PointMm[] = [
      { xMm: g.xMm, yMm: g.yMm },
      { xMm: g.xMm + g.widthMm, yMm: g.yMm },
      { xMm: g.xMm + g.widthMm, yMm: g.yMm + g.heightMm },
      { xMm: g.xMm, yMm: g.yMm + g.heightMm }
    ]
    for (let i = 0; i < 4; i++) {
      const seg = toFlatSegment(corners[i], corners[(i + 1) % 4])
      if (seg) out.push(seg)
    }
  }
  return out
}

function deduplicateWallSegments(items: RecognizedWallSegment[]): RecognizedWallSegment[] {
  const angleThreshold = (15 * Math.PI) / 180
  const bins = new Map<
    number,
    Array<{ midX: number; midY: number; len: number; angle: number }>
  >()
  const out: RecognizedWallSegment[] = []

  for (const w of items) {
    const midX = (w.start.xMm + w.end.xMm) * 0.5
    const midY = (w.start.yMm + w.end.yMm) * 0.5
    const len = distanceMm(w.start, w.end)
    if (len < 120) continue
    let angle = Math.atan2(w.end.yMm - w.start.yMm, w.end.xMm - w.start.xMm)
    if (angle < 0) angle += Math.PI
    if (angle >= Math.PI - 1e-6) angle = 0

    const bin = Math.min(11, Math.floor((angle / Math.PI) * 12))
    let dup = false
    for (const checkBin of [(bin + 11) % 12, bin, (bin + 1) % 12]) {
      const bucket = bins.get(checkBin)
      if (!bucket) continue
      for (const prev of bucket) {
        if (
          Math.abs(midX - prev.midX) >= 90 ||
          Math.abs(midY - prev.midY) >= 90 ||
          Math.abs(len - prev.len) >= 160
        ) {
          continue
        }
        let dAngle = Math.abs(angle - prev.angle)
        if (dAngle > Math.PI / 2) dAngle = Math.PI - dAngle
        if (
          dAngle < angleThreshold &&
          Math.hypot(midX - prev.midX, midY - prev.midY) < 90
        ) {
          dup = true
          break
        }
      }
      if (dup) break
    }
    if (!dup) {
      out.push(w)
      const list = bins.get(bin) ?? []
      list.push({ midX, midY, len, angle })
      bins.set(bin, list)
      if (out.length >= 800) break
    }
  }
  return out
}

/** 对平行双线线段做配对合成墙体中心线（按 5° 角度分桶 + AABB 剪枝，支持千级线秒级识别） */
function pairDoubleLineWalls(
  segments: FlatSegment[],
  defaultFloorElevationMm: number
): RecognizedWallSegment[] {
  const longSegs = segments
    .filter((s) => s.len >= 250)
    .sort((a, b) => b.len - a.len)
    .slice(0, 1200)

  const BIN_COUNT = 36
  const segBoxes = longSegs.map((s) => ({
    minX: Math.min(s.start.xMm, s.end.xMm),
    maxX: Math.max(s.start.xMm, s.end.xMm),
    minY: Math.min(s.start.yMm, s.end.yMm),
    maxY: Math.max(s.start.yMm, s.end.yMm),
    bin: Math.min(BIN_COUNT - 1, Math.floor((s.angleRad / Math.PI) * BIN_COUNT))
  }))

  const bins = new Map<number, number[]>()
  segBoxes.forEach((box, idx) => {
    const arr = bins.get(box.bin) ?? []
    arr.push(idx)
    bins.set(box.bin, arr)
  })

  const pairedWalls: RecognizedWallSegment[] = []
  const usedAsShortSide = new Set<number>()
  const maxAngleDiff = (4 * Math.PI) / 180

  for (let i = 0; i < longSegs.length; i++) {
    if (usedAsShortSide.has(i)) continue
    const a = longSegs[i]
    const boxA = segBoxes[i]
    const matchedRanges: Array<[number, number]> = []

    const candidateIndices: number[] = []
    for (const delta of [-1, 0, 1]) {
      const targetBin = (boxA.bin + delta + BIN_COUNT) % BIN_COUNT
      const bucket = bins.get(targetBin)
      if (!bucket) continue
      for (const idx of bucket) {
        if (idx > i && !usedAsShortSide.has(idx)) {
          candidateIndices.push(idx)
        }
      }
    }

    for (const j of candidateIndices) {
      if (usedAsShortSide.has(j)) continue
      const boxB = segBoxes[j]
      if (
        boxB.maxX < boxA.minX - 360 ||
        boxB.minX > boxA.maxX + 360 ||
        boxB.maxY < boxA.minY - 360 ||
        boxB.minY > boxA.maxY + 360
      ) {
        continue
      }
      const b = longSegs[j]

      let dAngle = Math.abs(a.angleRad - b.angleRad)
      if (dAngle > Math.PI / 2) dAngle = Math.PI - dAngle
      if (dAngle > maxAngleDiff) continue

      const vx = b.start.xMm - a.start.xMm
      const vy = b.start.yMm - a.start.yMm
      const perpDist = Math.abs(vx * a.nx + vy * a.ny)
      if (perpDist < 80 || perpDist > 360) continue

      const a0 = 0
      const a1 = a.len
      const b0 = vx * a.ux + vy * a.uy
      const b1 =
        (b.end.xMm - a.start.xMm) * a.ux + (b.end.yMm - a.start.yMm) * a.uy
      const bMin = Math.min(b0, b1)
      const bMax = Math.max(b0, b1)
      const overlapStart = Math.max(a0, bMin)
      const overlapEnd = Math.min(a1, bMax)
      const overlapLen = overlapEnd - overlapStart
      if (overlapLen < 280) continue

      // 避免与同一长墙已匹配过高度重合的区间重复配对
      const alreadyCovered = matchedRanges.some(
        ([rs, re]) => Math.min(re, overlapEnd) - Math.max(rs, overlapStart) > overlapLen * 0.6
      )
      if (alreadyCovered) continue

      const signedOffset = (vx * a.nx + vy * a.ny) * 0.5
      const start: PointMm = {
        xMm: Math.round(a.start.xMm + a.ux * overlapStart + a.nx * signedOffset),
        yMm: Math.round(a.start.yMm + a.uy * overlapStart + a.ny * signedOffset)
      }
      const end: PointMm = {
        xMm: Math.round(a.start.xMm + a.ux * overlapEnd + a.nx * signedOffset),
        yMm: Math.round(a.start.yMm + a.uy * overlapEnd + a.ny * signedOffset)
      }

      pairedWalls.push({
        start,
        end,
        thicknessMm: Math.round(perpDist),
        heightMm: defaultFloorElevationMm,
        source: 'double_line'
      })
      matchedRanges.push([overlapStart, overlapEnd])
      usedAsShortSide.add(j)

      // 若已覆盖超过线段 a 总长的 85%，则不再继续为 a 找更多配对段
      const totalMatched = matchedRanges.reduce((acc, [s, e]) => acc + (e - s), 0)
      if (totalMatched >= a.len * 0.85) {
        usedAsShortSide.add(i)
        break
      }
    }
  }

  return pairedWalls
}

/**
 * 从楼层 CAD 矢量实体智能识别墙体中心线与墙厚
 * 1. 优先识别显式 wall 图元或名称含墙/WALL的图层图元（若图层上是建筑双线同样智能配对去重，防止 3D 重叠闪烁）
 * 2. 对外部导入的无特定图层 CAD 线自动执行“平行双线墙体配对识别”（间距 80~360mm）
 * 3. 若仍未识别到双线，则将长度 >= 600mm 的建筑主轮廓直线提取为标准墙体
 */
export function recognizeWallsFromCad(
  cadEntities: readonly CadEntityRecord[],
  layers: readonly LayerSummary[],
  defaultFloorElevationMm = 2800
): RecognizedWallSegment[] {
  const layerMap = new Map(layers.map((l) => [l.id, l]))
  const manualWalls: RecognizedWallSegment[] = []
  const wallLayerLineSegs: FlatSegment[] = []
  const candidateSegments: FlatSegment[] = []

  const wallLayerRegex = /wall|墙|struct|承重|隔墙|a-wall/i

  for (const ent of cadEntities) {
    const layer = layerMap.get(ent.layerId)
    if (layer && !layer.visible) continue

    const isWallLayer = layer ? wallLayerRegex.test(layer.code) || wallLayerRegex.test(layer.name) : false
    const segs = extractEntitySegments(ent)

    if (ent.entityType === 'wall') {
      const thicknessMm = ent.style.wallThicknessMm ?? 180
      const heightMm = ent.style.wallHeightMm ?? defaultFloorElevationMm
      for (const s of segs) {
        manualWalls.push({
          start: s.start,
          end: s.end,
          thicknessMm,
          heightMm,
          source: 'wall_layer'
        })
      }
    } else if (isWallLayer && ent.entityType !== 'dim' && ent.entityType !== 'text') {
      wallLayerLineSegs.push(...segs)
    } else if (ent.entityType !== 'dim' && ent.entityType !== 'text') {
      candidateSegments.push(...segs)
    }
  }

  if (manualWalls.length > 0 && wallLayerLineSegs.length === 0) {
    return deduplicateWallSegments(manualWalls)
  }

  if (wallLayerLineSegs.length > 0) {
    const pairedFromWallLayer = pairDoubleLineWalls(wallLayerLineSegs, defaultFloorElevationMm)
    if (pairedFromWallLayer.length > 0) {
      return deduplicateWallSegments([...manualWalls, ...pairedFromWallLayer])
    }
    const singleWallSegs: RecognizedWallSegment[] = wallLayerLineSegs.map((s) => ({
      start: s.start,
      end: s.end,
      thicknessMm: 180,
      heightMm: defaultFloorElevationMm,
      source: 'wall_layer'
    }))
    return deduplicateWallSegments([...manualWalls, ...singleWallSegs])
  }

  // 第 2 步：对导入普通图层线段执行平行双线墙体识别
  const pairedWalls = pairDoubleLineWalls(candidateSegments, defaultFloorElevationMm)
  if (pairedWalls.length > 0) {
    return deduplicateWallSegments(pairedWalls)
  }

  // 第 3 步：兜底提取长建筑外轮廓线段转为 180mm 标准白模墙体
  const outlineWalls = candidateSegments
    .filter((s) => s.len >= 600)
    .sort((a, b) => b.len - a.len)
    .slice(0, 1200)
    .map<RecognizedWallSegment>((s) => ({
      start: s.start,
      end: s.end,
      thicknessMm: 180,
      heightMm: defaultFloorElevationMm,
      source: 'outline'
    }))

  return deduplicateWallSegments(outlineWalls)
}

/**
 * 放置或移动墙装设备（开关/插座/热水器/空调等）时，检测最近墙体方向角，帮助符号与 3D 模型贴墙朝向整齐
 */
export function snapDeviceToNearestWall(
  pointMm: PointMm,
  cadEntities: readonly CadEntityRecord[],
  layers: readonly LayerSummary[],
  maxDistMm = 320
): { snapped: boolean; rotationDeg: number; wallPoint: PointMm } {
  const searchPad = maxDistMm + 800
  const sMinX = pointMm.xMm - searchPad
  const sMaxX = pointMm.xMm + searchPad
  const sMinY = pointMm.yMm - searchPad
  const sMaxY = pointMm.yMm + searchPad

  // 若画布中已存在显式 wall 图元，直接提取这些墙体做 O(M) 贴墙吸附，避免重复全图双线配对
  const explicitWalls: RecognizedWallSegment[] = []
  for (const ent of cadEntities) {
    if (ent.entityType === 'wall' && ent.geometry.type === 'wall') {
      explicitWalls.push({
        start: ent.geometry.start,
        end: ent.geometry.end,
        thicknessMm: ent.style.wallThicknessMm ?? 180,
        heightMm: ent.style.wallHeightMm ?? 2800,
        source: 'wall_layer'
      })
    }
  }

  const walls =
    explicitWalls.length > 0
      ? explicitWalls
      : recognizeWallsFromCad(
          cadEntities.filter((ent) => {
            const g = ent.geometry
            if (g.type === 'line' || g.type === 'wall') {
              return (
                Math.max(g.start.xMm, g.end.xMm) >= sMinX &&
                Math.min(g.start.xMm, g.end.xMm) <= sMaxX &&
                Math.max(g.start.yMm, g.end.yMm) >= sMinY &&
                Math.min(g.start.yMm, g.end.yMm) <= sMaxY
              )
            }
            if (g.type === 'rect') {
              return (
                g.xMm + g.widthMm >= sMinX &&
                g.xMm <= sMaxX &&
                g.yMm + g.heightMm >= sMinY &&
                g.yMm <= sMaxY
              )
            }
            return g.type === 'polyline'
          }),
          layers
        )
  let bestDist = maxDistMm
  let bestPoint = pointMm
  let bestRot = 0
  let found = false

  for (const w of walls) {
    const dx = w.end.xMm - w.start.xMm
    const dy = w.end.yMm - w.start.yMm
    const lenSq = dx * dx + dy * dy
    if (lenSq < 1) continue

    const t = Math.max(
      0,
      Math.min(
        1,
        ((pointMm.xMm - w.start.xMm) * dx + (pointMm.yMm - w.start.yMm) * dy) /
          lenSq
      )
    )
    const projX = w.start.xMm + t * dx
    const projY = w.start.yMm + t * dy
    const dist = Math.hypot(pointMm.xMm - projX, pointMm.yMm - projY)
    if (dist <= bestDist) {
      bestDist = dist
      bestPoint = { xMm: Math.round(projX), yMm: Math.round(projY) }
      // 规范化到 0 / 90 / 180 / 270 或精确倾角
      const rawDeg = (Math.atan2(dy, dx) * 180) / Math.PI
      bestRot = Math.round((rawDeg + 360) % 360)
      found = true
    }
  }

  return {
    snapped: found,
    rotationDeg: bestRot,
    wallPoint: bestPoint
  }
}

/**
 * 根据楼层吊顶高度与设备符号类型，智能推断符合水电与 3D 预览规范的安装高度（mm）
 */
export function inferSmartInstallHeightMm(
  symbolCode: string,
  ceilingHeightMm: number,
  fallbackHeightMm: number
): number {
  const safeCeiling = Math.max(2000, ceilingHeightMm || 2600)
  const ceilingMounted = new Set([
    'LT_DOWNLIGHT',
    'LT_SPOT',
    'LT_TRACK',
    'LT_STRIP',
    'LT_CHANDELIER',
    'LT_CEILING',
    'LT_GRILLE',
    'LT_PANEL',
    'LT_BALCONY',
    'LT_DRIVER',
    'NET_AP_CEIL',
    'SEN_PRESENCE',
    'SEN_SMOKE',
    'AUDIO_SPK',
    'GW_IR',
    'HVAC_INDOOR',
    'HVAC_FRESH',
    'APP_YUBA',
    'APP_CLOTHES_RACK',
    'SKT_CURTAIN',
    'CUR_TRACK',
    'CUR_ROLLER'
  ])
  if (ceilingMounted.has(symbolCode)) {
    return safeCeiling
  }
  if (symbolCode === 'WATER_DRAIN' || symbolCode === 'SKT_FLOOR') {
    return 0
  }
  if (fallbackHeightMm > 0) {
    return fallbackHeightMm
  }
  return 1300
}
