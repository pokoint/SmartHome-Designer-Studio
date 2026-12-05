import DxfParser, {
  type IArcEntity,
  type ICircleEntity,
  type IDimensionEntity,
  type IDxf,
  type IEllipseEntity,
  type IEntity,
  type IInsertEntity,
  type ILineEntity,
  type ILwpolylineEntity,
  type IMtextEntity,
  type IPolylineEntity,
  type ISolidEntity,
  type ISplineEntity,
  type ITextEntity
} from 'dxf-parser'
import { dxfAngleToWorldDeg, dxfToWorld } from '../../shared/geometry/coords'
import type {
  CadEntityGeometry,
  CadEntityStyle,
  CadEntityType,
  PointMm
} from '../../shared/types/domain'

/**
 * DXF 矢量解析与坐标系转换器（规则 02 & 规则 03）
 * - 自动兼容 UTF-8 与中国建筑 CAD 常见的 ANSI_936 / GB18030 / GBK 中文编码
 * - 完整展开 INSERT 图块引用（含嵌套块、基点偏移、旋转、镜像/非等比缩放与阵列）
 * - 完整展开 DIMENSION 尺寸标注块、LWPOLYLINE/POLYLINE 圆弧凸度(bulge)、ELLIPSE、SPLINE、SOLID
 * - 自动过滤 PaperSpace 图纸空间图元，防止模型空间与图纸空间坐标混叠
 */

export interface ParsedDxfLayer {
  name: string
  colorHex: string
  visible: boolean
  frozen: boolean
}

export interface ParsedDxfEntity {
  layerName: string
  entityType: CadEntityType
  geometry: CadEntityGeometry
  style: CadEntityStyle
}

export interface ParsedDxfResult {
  layers: ParsedDxfLayer[]
  entities: ParsedDxfEntity[]
  /** 导入图元的最小外接包围盒（内部世界坐标 mm） */
  boundsMm: {
    minX: number
    minY: number
    maxX: number
    maxY: number
  } | null
}

/** 2D 齐次仿射矩阵 [a, b, c, d, tx, ty]：x' = a*x + c*y + tx, y' = b*x + d*y + ty */
type Mat2D = readonly [number, number, number, number, number, number]

const IDENTITY_MAT: Mat2D = [1, 0, 0, 1, 0, 0]

/** 最大解析展开图元数量上限，保护极端损坏 CAD 文件不耗尽内存 */
const MAX_EXPANDED_ENTITIES = 80000

/** AutoCAD 标准 ACI 颜色索引到十六进制颜色映射 */
const ACI_COLOR_MAP: Record<number, string> = {
  1: '#EF4444',
  2: '#FACC15',
  3: '#22C55E',
  4: '#22D3EE',
  5: '#3B82F6',
  6: '#E879F9',
  7: '#E2E8F0',
  8: '#94A3B8',
  9: '#CBD5E1'
}

/**
 * 智能解码 DXF 原始字节流：
 * - 若为合法 UTF-8（无替换乱码符 `\uFFFD`），直接按 UTF-8 解析
 * - 否则回退使用系统原生 `gb18030` 解码（覆盖所有 GBK / ANSI_936 低版本国产天正/CAD DXF）
 */
export function decodeDxfBuffer(buffer: Buffer): string {
  const utf8Text = buffer.toString('utf8')
  if (!utf8Text.includes('\uFFFD')) {
    return utf8Text
  }
  try {
    return new TextDecoder('gb18030').decode(buffer)
  } catch {
    return utf8Text
  }
}

function intColorToHex(colorNumber?: number, colorIndex?: number): string | undefined {
  if (typeof colorIndex === 'number' && colorIndex > 0 && colorIndex < 256) {
    if (ACI_COLOR_MAP[colorIndex]) {
      return ACI_COLOR_MAP[colorIndex]
    }
  }
  if (typeof colorNumber === 'number' && colorNumber > 0) {
    return `#${(colorNumber & 0xffffff).toString(16).padStart(6, '0')}`
  }
  return undefined
}

/** 单位换算：若 DXF Header 指定 $INSUNITS 为米(6)或厘米(5)，自动转为毫米 */
function resolveUnitMultiplier(dxf: IDxf): number {
  const insunits = dxf.header?.['$INSUNITS']
  if (insunits === 5) return 10 // cm -> mm
  if (insunits === 6) return 1000 // m -> mm
  if (insunits === 1) return 25.4 // inch -> mm
  if (insunits === 2) return 304.8 // feet -> mm
  return 1 // 默认按 mm（$INSUNITS=4 或未指定）
}

function multiplyMat(m1: Mat2D, m2: Mat2D): Mat2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
  ]
}

function applyMat(m: Mat2D, x: number, y: number): { x: number; y: number } {
  return {
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5]
  }
}

function dxfPtToWorldMm(pt: { x: number; y: number }, unitScale: number): PointMm {
  return dxfToWorld({ x: pt.x * unitScale, y: pt.y * unitScale })
}

/** 判断仿射矩阵是否为保持朝向的等比缩放+旋转矩阵（无镜像/无拉扁），决定圆弧是否可保留为原生圆弧 */
function getUniformPositiveScaleAndRot(
  m: Mat2D
): { scale: number; rotationDeg: number } | null {
  const sx = Math.hypot(m[0], m[1])
  const sy = Math.hypot(m[2], m[3])
  const det = m[0] * m[3] - m[1] * m[2]
  if (det <= 0 || sx < 1e-6 || sy < 1e-6) {
    return null
  }
  if (Math.abs(sx - sy) / Math.max(sx, sy) > 0.015) {
    return null
  }
  const rotationDeg = (Math.atan2(m[1], m[0]) * 180) / Math.PI
  return { scale: (sx + sy) / 2, rotationDeg }
}

/** 根据 DXF 多段线顶点凸度 bulge 生成两点间的圆弧折线采样点（不含起点、含终点） */
function sampleBulgeSegment(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  bulge: number
): Array<{ x: number; y: number }> {
  const dx = p2.x - p1.x
  const dy = p2.y - p1.y
  const chord = Math.hypot(dx, dy)
  if (chord < 1e-6 || Math.abs(bulge) < 1e-5) {
    return [p2]
  }

  const theta = 4 * Math.atan(bulge)
  const sinHalf = Math.sin(theta / 2)
  if (Math.abs(sinHalf) < 1e-6) {
    return [p2]
  }

  const cotHalf = Math.cos(theta / 2) / sinHalf
  const mx = (p1.x + p2.x) / 2
  const my = (p1.y + p2.y) / 2
  const cx = mx - (dy * cotHalf) / 2
  const cy = my + (dx * cotHalf) / 2

  const startAngle = Math.atan2(p1.y - cy, p1.x - cx)
  const radius = Math.hypot(p1.x - cx, p1.y - cy)
  const segments = Math.max(4, Math.min(24, Math.ceil(Math.abs(theta) / (Math.PI / 12))))

  const pts: Array<{ x: number; y: number }> = []
  for (let s = 1; s < segments; s += 1) {
    const a = startAngle + (theta * s) / segments
    pts.push({
      x: cx + radius * Math.cos(a),
      y: cy + radius * Math.sin(a)
    })
  }
  pts.push(p2)
  return pts
}

/** 展开带 bulge 凸度的 DXF 顶点序列 */
function expandBulgeVertices(
  vertices: Array<{ x: number; y: number; bulge?: number }>,
  closed: boolean
): Array<{ x: number; y: number }> {
  if (vertices.length === 0) return []
  const result: Array<{ x: number; y: number }> = [{ x: vertices[0].x, y: vertices[0].y }]

  for (let i = 0; i < vertices.length - 1; i += 1) {
    const cur = vertices[i]
    const next = vertices[i + 1]
    if (cur.bulge && Math.abs(cur.bulge) > 1e-5) {
      result.push(...sampleBulgeSegment(cur, next, cur.bulge))
    } else {
      result.push({ x: next.x, y: next.y })
    }
  }

  if (closed && vertices.length >= 2) {
    const last = vertices[vertices.length - 1]
    const first = vertices[0]
    if (last.bulge && Math.abs(last.bulge) > 1e-5) {
      result.push(...sampleBulgeSegment(last, first, last.bulge))
    }
  }

  return result
}

/** 清洗 DXF MTEXT / TEXT 格式控制符，保留可读中文文本 */
function cleanCadText(raw: string): string {
  return raw
    .replace(/\\P|\^J/g, '\n')
    .replace(/\{\\[^;]*;/g, '')
    .replace(/\\[A-Za-z][^;\\]*;/g, '')
    .replace(/\\[A-Za-z]/g, '')
    .replace(/[{}]/g, '')
    .replace(/%%c/gi, 'Φ')
    .replace(/%%d/gi, '°')
    .replace(/%%p/gi, '±')
    .trim()
}

/**
 * 构造 INSERT 图块的仿射矩阵（局部 -> 父空间）
 */
function buildInsertMatrix(
  posX: number,
  posY: number,
  baseX: number,
  baseY: number,
  scaleX: number,
  scaleY: number,
  rotationDeg: number
): Mat2D {
  const rad = (rotationDeg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)

  // R * S 乘积
  const a = cos * scaleX
  const b = sin * scaleX
  const c = -sin * scaleY
  const d = cos * scaleY

  // 再乘 T(-base) 后加上 T(pos)
  const tx = posX - (a * baseX + c * baseY)
  const ty = posY - (b * baseX + d * baseY)
  return [a, b, c, d, tx, ty]
}

interface ExpandContext {
  dxf: IDxf
  unitScale: number
  entities: ParsedDxfEntity[]
}

function expandEntityList(
  rawList: readonly IEntity[],
  matrix: Mat2D,
  parentLayer: string,
  parentColor: string | undefined,
  depth: number,
  visitedBlocks: Set<string>,
  ctx: ExpandContext
): void {
  if (depth > 10) return

  for (const entity of rawList) {
    if (ctx.entities.length >= MAX_EXPANDED_ENTITIES) return
    if (entity.inPaperSpace) continue

    // 子块内部在 '0' 图层的实体继承父 INSERT 所在图层
    const effectiveLayer =
      entity.layer && entity.layer !== '0' ? entity.layer : parentLayer || entity.layer || '0'
    const ownColor = intColorToHex(entity.color, entity.colorIndex)
    const effectiveColor = ownColor ?? parentColor

    switch (entity.type) {
      case 'INSERT': {
        const ins = entity as IInsertEntity
        const block = ins.name ? ctx.dxf.blocks?.[ins.name] : undefined
        if (!block || !block.entities || block.entities.length === 0) break
        if (visitedBlocks.has(ins.name)) break

        const baseX = block.position?.x ?? 0
        const baseY = block.position?.y ?? 0
        const sx = ins.xScale && Number.isFinite(ins.xScale) ? ins.xScale : 1
        const sy = ins.yScale && Number.isFinite(ins.yScale) ? ins.yScale : 1
        const rotDeg = ins.rotation ?? 0
        const cols = Math.max(1, Math.min(50, ins.columnCount ?? 1))
        const rows = Math.max(1, Math.min(50, ins.rowCount ?? 1))
        const colSp = ins.columnSpacing ?? 0
        const rowSp = ins.rowSpacing ?? 0
        const rad = (rotDeg * Math.PI) / 180
        const cos = Math.cos(rad)
        const sin = Math.sin(rad)

        const nextVisited = new Set(visitedBlocks)
        nextVisited.add(ins.name)

        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            if (ctx.entities.length >= MAX_EXPANDED_ENTITIES) return
            const lx = c * colSp
            const ly = r * rowSp
            const px = (ins.position?.x ?? 0) + cos * lx - sin * ly
            const py = (ins.position?.y ?? 0) + sin * lx + cos * ly
            const localMat = buildInsertMatrix(px, py, baseX, baseY, sx, sy, rotDeg)
            const combined = multiplyMat(matrix, localMat)
            expandEntityList(
              block.entities,
              combined,
              effectiveLayer,
              effectiveColor,
              depth + 1,
              nextVisited,
              ctx
            )
          }
        }
        break
      }

      case 'DIMENSION': {
        const dim = entity as IDimensionEntity
        const dimBlock = dim.block ? ctx.dxf.blocks?.[dim.block] : undefined
        if (dimBlock?.entities && dimBlock.entities.length > 0 && !visitedBlocks.has(dim.block!)) {
          const nextVisited = new Set(visitedBlocks)
          nextVisited.add(dim.block!)
          expandEntityList(
            dimBlock.entities,
            matrix,
            effectiveLayer,
            effectiveColor,
            depth + 1,
            nextVisited,
            ctx
          )
        } else if (dim.linearOrAngularPoint1 && dim.linearOrAngularPoint2) {
          // 缺省尺寸块时的退化几何显示
          const p1 = applyMat(matrix, dim.linearOrAngularPoint1.x, dim.linearOrAngularPoint1.y)
          const p2 = applyMat(matrix, dim.linearOrAngularPoint2.x, dim.linearOrAngularPoint2.y)
          ctx.entities.push({
            layerName: effectiveLayer,
            entityType: 'dim',
            geometry: {
              type: 'dim',
              start: dxfPtToWorldMm(p1, ctx.unitScale),
              end: dxfPtToWorldMm(p2, ctx.unitScale)
            },
            style: effectiveColor ? { colorHex: effectiveColor } : {}
          })
        }
        break
      }

      case 'LINE': {
        const line = entity as ILineEntity
        if (!line.vertices || line.vertices.length < 2) break
        const p1 = applyMat(matrix, line.vertices[0].x, line.vertices[0].y)
        const p2 = applyMat(matrix, line.vertices[1].x, line.vertices[1].y)
        ctx.entities.push({
          layerName: effectiveLayer,
          entityType: 'line',
          geometry: {
            type: 'line',
            start: dxfPtToWorldMm(p1, ctx.unitScale),
            end: dxfPtToWorldMm(p2, ctx.unitScale)
          },
          style: effectiveColor ? { colorHex: effectiveColor } : {}
        })
        break
      }

      case 'LWPOLYLINE': {
        const poly = entity as ILwpolylineEntity
        if (!poly.vertices || poly.vertices.length < 2) break
        const closed = Boolean(poly.shape)
        const expanded = expandBulgeVertices(poly.vertices, closed)
        ctx.entities.push({
          layerName: effectiveLayer,
          entityType: 'polyline',
          geometry: {
            type: 'polyline',
            points: expanded.map((v) => dxfPtToWorldMm(applyMat(matrix, v.x, v.y), ctx.unitScale)),
            closed
          },
          style: effectiveColor ? { colorHex: effectiveColor } : {}
        })
        break
      }

      case 'POLYLINE': {
        const poly = entity as IPolylineEntity
        if (!poly.vertices || poly.vertices.length < 2) break
        const closed = Boolean(poly.shape)
        const expanded = expandBulgeVertices(poly.vertices, closed)
        ctx.entities.push({
          layerName: effectiveLayer,
          entityType: 'polyline',
          geometry: {
            type: 'polyline',
            points: expanded.map((v) => dxfPtToWorldMm(applyMat(matrix, v.x, v.y), ctx.unitScale)),
            closed
          },
          style: effectiveColor ? { colorHex: effectiveColor } : {}
        })
        break
      }

      case 'ARC': {
        const arc = entity as IArcEntity
        if (!arc.center || !Number.isFinite(arc.radius) || arc.radius <= 0) break
        const uniform = getUniformPositiveScaleAndRot(matrix)
        if (uniform) {
          const startDegDxf = (arc.startAngle * 180) / Math.PI + uniform.rotationDeg
          const endDegDxf = (arc.endAngle * 180) / Math.PI + uniform.rotationDeg
          const c = applyMat(matrix, arc.center.x, arc.center.y)
          ctx.entities.push({
            layerName: effectiveLayer,
            entityType: 'arc',
            geometry: {
              type: 'arc',
              center: dxfPtToWorldMm(c, ctx.unitScale),
              radiusMm: arc.radius * uniform.scale * ctx.unitScale,
              startAngleDeg: dxfAngleToWorldDeg(endDegDxf),
              endAngleDeg: dxfAngleToWorldDeg(startDegDxf)
            },
            style: effectiveColor ? { colorHex: effectiveColor } : {}
          })
        } else {
          // 镜像或非等比缩放块内的圆弧按局部弧度采样再经矩阵精确映射
          let sweep = arc.endAngle - arc.startAngle
          if (sweep <= 0) sweep += Math.PI * 2
          const steps = 18
          const pts: PointMm[] = []
          for (let i = 0; i <= steps; i += 1) {
            const a = arc.startAngle + (sweep * i) / steps
            const p = applyMat(
              matrix,
              arc.center.x + arc.radius * Math.cos(a),
              arc.center.y + arc.radius * Math.sin(a)
            )
            pts.push(dxfPtToWorldMm(p, ctx.unitScale))
          }
          ctx.entities.push({
            layerName: effectiveLayer,
            entityType: 'polyline',
            geometry: { type: 'polyline', points: pts, closed: false },
            style: effectiveColor ? { colorHex: effectiveColor } : {}
          })
        }
        break
      }

      case 'CIRCLE': {
        const circle = entity as ICircleEntity
        if (!circle.center || !Number.isFinite(circle.radius) || circle.radius <= 0) break
        const uniform = getUniformPositiveScaleAndRot(matrix)
        if (uniform) {
          const c = applyMat(matrix, circle.center.x, circle.center.y)
          ctx.entities.push({
            layerName: effectiveLayer,
            entityType: 'arc',
            geometry: {
              type: 'arc',
              center: dxfPtToWorldMm(c, ctx.unitScale),
              radiusMm: circle.radius * uniform.scale * ctx.unitScale,
              startAngleDeg: 0,
              endAngleDeg: 360
            },
            style: effectiveColor ? { colorHex: effectiveColor } : {}
          })
        } else {
          const steps = 24
          const pts: PointMm[] = []
          for (let i = 0; i < steps; i += 1) {
            const a = (Math.PI * 2 * i) / steps
            const p = applyMat(
              matrix,
              circle.center.x + circle.radius * Math.cos(a),
              circle.center.y + circle.radius * Math.sin(a)
            )
            pts.push(dxfPtToWorldMm(p, ctx.unitScale))
          }
          ctx.entities.push({
            layerName: effectiveLayer,
            entityType: 'polyline',
            geometry: { type: 'polyline', points: pts, closed: true },
            style: effectiveColor ? { colorHex: effectiveColor } : {}
          })
        }
        break
      }

      case 'ELLIPSE': {
        const ell = entity as IEllipseEntity
        if (!ell.center || !ell.majorAxisEndPoint) break
        const mx = ell.majorAxisEndPoint.x
        const my = ell.majorAxisEndPoint.y
        const ratio = ell.axisRatio || 1
        const minX = -my * ratio
        const minY = mx * ratio
        const startA = ell.startAngle ?? 0
        let endA = ell.endAngle ?? Math.PI * 2
        if (endA <= startA) endA += Math.PI * 2
        const fullClosed = Math.abs(endA - startA - Math.PI * 2) < 0.02
        const steps = 24
        const pts: PointMm[] = []
        for (let i = 0; i <= (fullClosed ? steps - 1 : steps); i += 1) {
          const t = startA + ((endA - startA) * i) / steps
          const lx = ell.center.x + Math.cos(t) * mx + Math.sin(t) * minX
          const ly = ell.center.y + Math.cos(t) * my + Math.sin(t) * minY
          pts.push(dxfPtToWorldMm(applyMat(matrix, lx, ly), ctx.unitScale))
        }
        ctx.entities.push({
          layerName: effectiveLayer,
          entityType: 'polyline',
          geometry: { type: 'polyline', points: pts, closed: fullClosed },
          style: effectiveColor ? { colorHex: effectiveColor } : {}
        })
        break
      }

      case 'SPLINE': {
        const sp = entity as ISplineEntity
        const rawPts =
          sp.fitPoints && sp.fitPoints.length >= 2
            ? sp.fitPoints
            : sp.controlPoints && sp.controlPoints.length >= 2
              ? sp.controlPoints
              : null
        if (!rawPts) break
        ctx.entities.push({
          layerName: effectiveLayer,
          entityType: 'polyline',
          geometry: {
            type: 'polyline',
            points: rawPts.map((v) => dxfPtToWorldMm(applyMat(matrix, v.x, v.y), ctx.unitScale)),
            closed: Boolean(sp.closed)
          },
          style: effectiveColor ? { colorHex: effectiveColor } : {}
        })
        break
      }

      case 'SOLID': {
        const solid = entity as ISolidEntity
        if (!solid.points || solid.points.length < 3) break
        // DXF SOLID 顶点索引顺序为 (0, 1, 3, 2)
        const ordered =
          solid.points.length >= 4
            ? [solid.points[0], solid.points[1], solid.points[3], solid.points[2]]
            : solid.points
        ctx.entities.push({
          layerName: effectiveLayer,
          entityType: 'polyline',
          geometry: {
            type: 'polyline',
            points: ordered.map((v) => dxfPtToWorldMm(applyMat(matrix, v.x, v.y), ctx.unitScale)),
            closed: true
          },
          style: effectiveColor ? { colorHex: effectiveColor } : {}
        })
        break
      }

      case 'TEXT': {
        const textEnt = entity as ITextEntity
        const pos = textEnt.startPoint ?? textEnt.endPoint
        if (!pos || !textEnt.text) break
        const clean = cleanCadText(textEnt.text)
        if (!clean) break
        const uniform = getUniformPositiveScaleAndRot(matrix)
        const scale = uniform?.scale ?? Math.max(0.2, Math.hypot(matrix[0], matrix[1]))
        const rot = (textEnt.rotation ?? 0) + (uniform?.rotationDeg ?? 0)
        const worldPos = applyMat(matrix, pos.x, pos.y)
        ctx.entities.push({
          layerName: effectiveLayer,
          entityType: 'text',
          geometry: {
            type: 'text',
            position: dxfPtToWorldMm(worldPos, ctx.unitScale),
            text: clean,
            rotationDeg: dxfAngleToWorldDeg(rot)
          },
          style: {
            ...(effectiveColor ? { colorHex: effectiveColor } : {}),
            fontSizeMm: Math.max(80, (textEnt.textHeight || 200) * scale * ctx.unitScale)
          }
        })
        break
      }

      case 'MTEXT': {
        const mtext = entity as IMtextEntity
        if (!mtext.position || !mtext.text) break
        const clean = cleanCadText(mtext.text)
        if (!clean) break
        const uniform = getUniformPositiveScaleAndRot(matrix)
        const scale = uniform?.scale ?? Math.max(0.2, Math.hypot(matrix[0], matrix[1]))
        const rot = (mtext.rotation ?? 0) + (uniform?.rotationDeg ?? 0)
        const worldPos = applyMat(matrix, mtext.position.x, mtext.position.y)
        ctx.entities.push({
          layerName: effectiveLayer,
          entityType: 'text',
          geometry: {
            type: 'text',
            position: dxfPtToWorldMm(worldPos, ctx.unitScale),
            text: clean,
            rotationDeg: dxfAngleToWorldDeg(rot)
          },
          style: {
            ...(effectiveColor ? { colorHex: effectiveColor } : {}),
            fontSizeMm: Math.max(80, (mtext.height || 200) * scale * ctx.unitScale)
          }
        })
        break
      }

      default:
        break
    }
  }
}

/**
 * 解析 DXF 文本为内部世界坐标（mm）图层与完整展开矢量图元
 */
export function parseDxfContent(dxfText: string): ParsedDxfResult {
  const parser = new DxfParser()
  const parsed = parser.parseSync(dxfText)
  if (!parsed) {
    throw new Error('DXF 文件格式无法解析，请确认其为标准 ASCII DXF 文件')
  }

  const unitScale = resolveUnitMultiplier(parsed)
  const layerRecord = parsed.tables?.layer?.layers ?? {}
  const layers: ParsedDxfLayer[] = Object.values(layerRecord).map((layer) => ({
    name: layer.name,
    colorHex: intColorToHex(layer.color, layer.colorIndex) ?? '#CBD5E1',
    visible: layer.visible !== false,
    frozen: Boolean(layer.frozen)
  }))

  const entities: ParsedDxfEntity[] = []
  const ctx: ExpandContext = {
    dxf: parsed,
    unitScale,
    entities
  }

  expandEntityList(parsed.entities ?? [], IDENTITY_MAT, '0', undefined, 0, new Set(), ctx)

  // 计算外接矩形范围，便于前端导入后自动居中适配视图
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  const touch = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }

  for (const ent of entities) {
    const g = ent.geometry
    if (g.type === 'line' || g.type === 'wall' || g.type === 'dim') {
      touch(g.start.xMm, g.start.yMm)
      touch(g.end.xMm, g.end.yMm)
    } else if (g.type === 'polyline') {
      for (const p of g.points) touch(p.xMm, p.yMm)
    } else if (g.type === 'arc') {
      touch(g.center.xMm - g.radiusMm, g.center.yMm - g.radiusMm)
      touch(g.center.xMm + g.radiusMm, g.center.yMm + g.radiusMm)
    } else if (g.type === 'text') {
      touch(g.position.xMm, g.position.yMm)
    }
  }

  return {
    layers,
    entities,
    boundsMm: Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null
  }
}
