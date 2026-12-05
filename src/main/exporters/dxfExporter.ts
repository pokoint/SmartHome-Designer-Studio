import {
  Colors,
  DxfWriter,
  LWPolylineFlags,
  Units,
  point2d,
  point3d
} from '@tarikjabiri/dxf'
import { DEFAULT_STANDARD_LAYERS } from '../../shared/cad/defaultLayers'
import { buildProjectDrawingAnnotations } from '../../shared/engineering/drawingAnnotations'
import { computeControlArcCurve } from '../../shared/engineering/electricalNetwork'
import { buildDeviceRelationLabels, describeConduitRule } from '../../shared/engineering/hydropowerBom'
import { getRoomTypeLabel } from '../../shared/engineering/roomGrouping'
import {
  computeWallPolygon,
  distanceMm,
  worldAngleToDxfDeg,
  worldToDxf
} from '../../shared/geometry/coords'
import { getGbSymbol } from '../../shared/symbols/gbCatalog'
import type {
  FloorWorkspaceData,
  PointMm
} from '../../shared/types/domain'
import type { ExportUnderlayVectorItem } from './underlayLoader'

/**
 * 模型一键转标准 CAD (.dxf) 导出引擎（严格遵循规则 02、03、04）
 * - 写入 $INSUNITS = 4（毫米 mm），1:1 真实工程比例
 * - 注册全部 9 个国标标准图层（A-WALL / A-ROOM / E-LIGHT / E-SWITCH / E-CTRL / E-POWER / E-WEAK / E-DIM / E-TITLE）
 * - 每种用到的国标符号注册为独立 BLOCK（GB_<symbolCode>），设备以 INSERT 块参照写入准确世界坐标
 * - 图纸右侧自动生成“本图图例与数量统计表”
 */

/** 图块内局部符号单位到真实图纸毫米的缩放倍数（例如半径 10 符号单位 = 120mm 工程圆半径） */
const SYMBOL_BLOCK_UNIT_MM = 12

/** 将十六进制图层颜色映射到标准 AutoCAD ACI 颜色索引 */
function layerCodeToAciColor(code: string): number {
  switch (code) {
    case 'A-WALL':
      return Colors.White
    case 'A-ROOM':
      return Colors.Cyan
    case 'E-LIGHT':
      return Colors.Yellow
    case 'E-SWITCH':
      return Colors.Cyan
    case 'E-CTRL':
      return Colors.Magenta
    case 'E-POWER':
      return Colors.Red
    case 'E-WEAK':
      return Colors.Green
    case 'W-COLD':
    case 'M-HVAC':
      return Colors.Cyan
    case 'W-HOT':
      return Colors.Yellow
    case 'W-DRAIN':
      return Colors.Green
    case 'E-SMART':
      return Colors.Magenta
    case 'E-DIM':
    case 'E-TITLE':
      return Colors.White
    default:
      return Colors.White
  }
}

/** 构造用于 DXF 导出的标准图层及线型定义 */
function ensureStandardLayers(dxf: DxfWriter, workspace: FloorWorkspaceData): Map<string, string> {
  // 注册控制虚线线型（用于 E-CTRL 逻辑控制弧线）
  dxf.addLType('DASHED', 'Dashed __ __ __', [150, -75])

  const layerIdToCode = new Map<string, string>()
  const registeredCodes = new Set<string>()

  for (const spec of DEFAULT_STANDARD_LAYERS) {
    const ltype = spec.lineType === 'DASHED' ? 'DASHED' : 'Continuous'
    dxf.addLayer(spec.code, layerCodeToAciColor(spec.code), ltype)
    registeredCodes.add(spec.code)
  }
  dxf.addLayer('A-UNDERLAY', Colors.White, 'Continuous')
  registeredCodes.add('A-UNDERLAY')
  dxf.addLayer('P-WATER', Colors.Cyan, 'Continuous')
  registeredCodes.add('P-WATER')

  for (const layer of workspace.layers) {
    layerIdToCode.set(layer.id, layer.code)
    if (!registeredCodes.has(layer.code)) {
      const ltype = layer.lineType === 'DASHED' ? 'DASHED' : 'Continuous'
      dxf.addLayer(layer.code, layerCodeToAciColor(layer.code), ltype)
      registeredCodes.add(layer.code)
    }
  }

  return layerIdToCode
}

/** 将内部世界坐标点转换为 DXF 3D 点 */
function toDxf3d(pt: PointMm) {
  const d = worldToDxf(pt)
  return point3d(d.x, d.y, 0)
}

/** 将内部世界坐标点转换为 DXF 2D 点 */
function toDxf2d(pt: PointMm) {
  const d = worldToDxf(pt)
  return point2d(d.x, d.y)
}

/** 为用到的每种国标电气符号注册 DXF BLOCK 图块定义 */
function registerUsedSymbolBlocks(
  dxf: DxfWriter,
  usedSymbolCodes: readonly string[]
): Map<string, string> {
  const codeToBlockName = new Map<string, string>()

  for (const code of usedSymbolCodes) {
    if (codeToBlockName.has(code)) continue
    const blockName = `GB_${code}`
    codeToBlockName.set(code, blockName)

    const spec = getGbSymbol(code)
    const block = dxf.addBlock(blockName)

    for (const prim of spec.primitives) {
      if (prim.kind === 'circle') {
        block.addCircle(
          point3d(prim.cx * SYMBOL_BLOCK_UNIT_MM, -prim.cy * SYMBOL_BLOCK_UNIT_MM, 0),
          prim.r * SYMBOL_BLOCK_UNIT_MM
        )
      } else if (prim.kind === 'line') {
        for (let i = 0; i <= prim.points.length - 4; i += 2) {
          block.addLine(
            point3d(
              prim.points[i] * SYMBOL_BLOCK_UNIT_MM,
              -prim.points[i + 1] * SYMBOL_BLOCK_UNIT_MM,
              0
            ),
            point3d(
              prim.points[i + 2] * SYMBOL_BLOCK_UNIT_MM,
              -prim.points[i + 3] * SYMBOL_BLOCK_UNIT_MM,
              0
            )
          )
        }
      } else if (prim.kind === 'rect') {
        const x1 = prim.x * SYMBOL_BLOCK_UNIT_MM
        const y1 = -prim.y * SYMBOL_BLOCK_UNIT_MM
        const x2 = (prim.x + prim.width) * SYMBOL_BLOCK_UNIT_MM
        const y2 = -(prim.y + prim.height) * SYMBOL_BLOCK_UNIT_MM
        block.addLWPolyline(
          [
            { point: point2d(x1, y1) },
            { point: point2d(x2, y1) },
            { point: point2d(x2, y2) },
            { point: point2d(x1, y2) }
          ],
          { flags: LWPolylineFlags.Closed }
        )
      } else if (prim.kind === 'arc') {
        block.addArc(
          point3d(prim.cx * SYMBOL_BLOCK_UNIT_MM, -prim.cy * SYMBOL_BLOCK_UNIT_MM, 0),
          prim.r * SYMBOL_BLOCK_UNIT_MM,
          worldAngleToDxfDeg(prim.endAngle),
          worldAngleToDxfDeg(prim.startAngle)
        )
      } else if (prim.kind === 'text') {
        block.addText(
          point3d(prim.x * SYMBOL_BLOCK_UNIT_MM, -prim.y * SYMBOL_BLOCK_UNIT_MM, 0),
          Math.max(40, prim.fontSize * SYMBOL_BLOCK_UNIT_MM * 0.8),
          prim.text
        )
      }
    }
  }

  return codeToBlockName
}

export interface ExportDxfMeta {
  dxfContent: string
  blockNames: string[]
  entityCount: number
  deviceCount: number
  legendRows: Array<{ symbolCode: string; name: string; count: number }>
}

/**
 * 将单个楼层的完整工程模型导出为标准 DXF 文本（含参考 CAD 底图与一管几线/联动标注）
 */
export function generateFloorDxfContent(
  projectName: string,
  workspace: FloorWorkspaceData,
  extraUnderlayVectors?: readonly ExportUnderlayVectorItem[]
): ExportDxfMeta {
  const dxf = new DxfWriter()
  // 规则 03：明确写入 $INSUNITS = 4（毫米 mm）
  dxf.setUnits(Units.Millimeters)

  const layerIdToCode = ensureStandardLayers(dxf, workspace)
  let entityCount = 0

  // 计算工作区外接包围盒，用于右侧排版图框与图例统计表（动态初始值避免负坐标原始图纸偏移）
  let maxXMm = -Infinity
  let minYMm = Infinity
  const expandBounds = (pt: PointMm) => {
    if (!Number.isFinite(pt.xMm) || !Number.isFinite(pt.yMm)) return
    if (pt.xMm > maxXMm) maxXMm = pt.xMm
    if (pt.yMm < minYMm) minYMm = pt.yMm
  }

  // 0. 输出已导入的参考 DXF 底图几何至 A-UNDERLAY 图层，确保导出的图纸不丢建筑墙体与门窗
  if (extraUnderlayVectors && extraUnderlayVectors.length > 0) {
    for (const vec of extraUnderlayVectors) {
      const g = vec.geometry
      if (g.type === 'line' || g.type === 'dim') {
        expandBounds(g.start)
        expandBounds(g.end)
        dxf.addLine(toDxf3d(g.start), toDxf3d(g.end), { layerName: 'A-UNDERLAY' })
        entityCount += 1
      } else if (g.type === 'polyline' && g.points.length >= 2) {
        g.points.forEach(expandBounds)
        dxf.addLWPolyline(
          g.points.map((p) => ({ point: toDxf2d(p) })),
          {
            layerName: 'A-UNDERLAY',
            flags: g.closed ? LWPolylineFlags.Closed : LWPolylineFlags.None
          }
        )
        entityCount += 1
      } else if (g.type === 'rect') {
        const pts: PointMm[] = [
          { xMm: g.xMm, yMm: g.yMm },
          { xMm: g.xMm + g.widthMm, yMm: g.yMm },
          { xMm: g.xMm + g.widthMm, yMm: g.yMm + g.heightMm },
          { xMm: g.xMm, yMm: g.yMm + g.heightMm }
        ]
        pts.forEach(expandBounds)
        dxf.addLWPolyline(
          pts.map((p) => ({ point: toDxf2d(p) })),
          { layerName: 'A-UNDERLAY', flags: LWPolylineFlags.Closed }
        )
        entityCount += 1
      } else if (g.type === 'arc') {
        expandBounds({ xMm: g.center.xMm + g.radiusMm, yMm: g.center.yMm })
        const sweep = Math.abs(g.endAngleDeg - g.startAngleDeg)
        if (sweep >= 359.5) {
          dxf.addCircle(toDxf3d(g.center), g.radiusMm, { layerName: 'A-UNDERLAY' })
        } else {
          dxf.addArc(
            toDxf3d(g.center),
            g.radiusMm,
            worldAngleToDxfDeg(g.endAngleDeg),
            worldAngleToDxfDeg(g.startAngleDeg),
            { layerName: 'A-UNDERLAY' }
          )
        }
        entityCount += 1
      } else if (g.type === 'text') {
        expandBounds(g.position)
        dxf.addText(
          toDxf3d(g.position),
          Math.max(110, vec.style.fontSizeMm ?? 160),
          g.text.split('\n')[0] || g.text,
          { layerName: 'A-UNDERLAY', rotation: worldAngleToDxfDeg(g.rotationDeg) }
        )
        entityCount += 1
      }
    }
  }

  // 1. 输出 CAD 矢量图元（墙体/直线/多段线/矩形/弧线/尺寸标注/文字）
  for (const ent of workspace.cadEntities) {
    const layerName = layerIdToCode.get(ent.layerId) ?? 'A-WALL'
    const g = ent.geometry

    if (g.type === 'line') {
      expandBounds(g.start)
      expandBounds(g.end)
      dxf.addLine(toDxf3d(g.start), toDxf3d(g.end), { layerName })
      entityCount += 1
    } else if (g.type === 'wall') {
      expandBounds(g.start)
      expandBounds(g.end)
      const poly = computeWallPolygon(g.start, g.end, ent.style.wallThicknessMm ?? 240)
      if (poly.length === 4) {
        dxf.addLWPolyline(
          poly.map((p) => ({ point: toDxf2d(p) })),
          { layerName: 'A-WALL', flags: LWPolylineFlags.Closed }
        )
        entityCount += 1
      }
    } else if (g.type === 'polyline') {
      g.points.forEach(expandBounds)
      dxf.addLWPolyline(
        g.points.map((p) => ({ point: toDxf2d(p) })),
        {
          layerName,
          flags: g.closed ? LWPolylineFlags.Closed : LWPolylineFlags.None
        }
      )
      entityCount += 1
    } else if (g.type === 'rect') {
      const pts: PointMm[] = [
        { xMm: g.xMm, yMm: g.yMm },
        { xMm: g.xMm + g.widthMm, yMm: g.yMm },
        { xMm: g.xMm + g.widthMm, yMm: g.yMm + g.heightMm },
        { xMm: g.xMm, yMm: g.yMm + g.heightMm }
      ]
      pts.forEach(expandBounds)
      dxf.addLWPolyline(
        pts.map((p) => ({ point: toDxf2d(p) })),
        { layerName, flags: LWPolylineFlags.Closed }
      )
      entityCount += 1
    } else if (g.type === 'arc') {
      expandBounds({ xMm: g.center.xMm + g.radiusMm, yMm: g.center.yMm })
      const sweep = Math.abs(g.endAngleDeg - g.startAngleDeg)
      if (sweep >= 359.5) {
        dxf.addCircle(toDxf3d(g.center), g.radiusMm, { layerName })
      } else {
        dxf.addArc(
          toDxf3d(g.center),
          g.radiusMm,
          worldAngleToDxfDeg(g.endAngleDeg),
          worldAngleToDxfDeg(g.startAngleDeg),
          { layerName }
        )
      }
      entityCount += 1
    } else if (g.type === 'dim') {
      expandBounds(g.start)
      expandBounds(g.end)
      dxf.addLine(toDxf3d(g.start), toDxf3d(g.end), { layerName: 'E-DIM' })
      const mid: PointMm = {
        xMm: (g.start.xMm + g.end.xMm) / 2,
        yMm: (g.start.yMm + g.end.yMm) / 2 - 120
      }
      const lenMm = Math.round(distanceMm(g.start, g.end))
      dxf.addText(toDxf3d(mid), 150, `${lenMm} mm`, { layerName: 'E-DIM' })
      entityCount += 1
    } else if (g.type === 'text') {
      expandBounds(g.position)
      dxf.addText(
        toDxf3d(g.position),
        Math.max(120, ent.style.fontSizeMm ?? 180),
        g.text,
        {
          layerName,
          rotation: worldAngleToDxfDeg(g.rotationDeg)
        }
      )
      entityCount += 1
    }
  }

  // 2. 输出房间边界与名称面积标注（A-ROOM）
  for (const room of workspace.rooms) {
    if (room.polygon.length < 3) continue
    room.polygon.forEach(expandBounds)
    dxf.addLWPolyline(
      room.polygon.map((p) => ({ point: toDxf2d(p) })),
      { layerName: 'A-ROOM', flags: LWPolylineFlags.Closed }
    )
    const cx =
      room.polygon.reduce((s, p) => s + p.xMm, 0) / room.polygon.length
    const cy =
      room.polygon.reduce((s, p) => s + p.yMm, 0) / room.polygon.length
    dxf.addText(
      toDxf3d({ xMm: cx - 420, yMm: cy }),
      180,
      `${room.name} [${getRoomTypeLabel(room.roomType)}] (${room.areaSqm.toFixed(1)}m2)`,
      { layerName: 'A-ROOM' }
    )
  }

  // 3. 注册所有用到的国标电气图块 BLOCK，并输出全部设备实例 INSERT
  const usedSymbolCodes = Array.from(new Set(workspace.devices.map((d) => d.symbolCode)))
  const codeToBlockName = registerUsedSymbolBlocks(dxf, usedSymbolCodes)

  const relationMap = buildDeviceRelationLabels(
    workspace.devices,
    workspace.switchBindings,
    workspace.smartLinkages
  )
  const symbolCounts = new Map<string, number>()
  for (const dev of workspace.devices) {
    const devPt: PointMm = { xMm: dev.positionXMm, yMm: dev.positionYMm }
    expandBounds(devPt)

    const spec = getGbSymbol(dev.symbolCode)
    const blockName = codeToBlockName.get(dev.symbolCode) ?? `GB_${dev.symbolCode}`
    const targetLayer = spec.defaultLayerCode

    dxf.addInsert(blockName, toDxf3d(devPt), {
      layerName: targetLayer,
      rotationAngle: worldAngleToDxfDeg(dev.rotationDeg)
    })

    // 附带编号、安装高度以及控灯/智能联动短签
    const rel = relationMap.get(dev.id)?.[0]
    const labelStr = rel
      ? `${dev.deviceCode} H=${dev.installHeightMm} (${rel})`
      : `${dev.deviceCode} H=${dev.installHeightMm}`
    dxf.addText(
      toDxf3d({ xMm: dev.positionXMm + 180, yMm: dev.positionYMm - 80 }),
      110,
      labelStr,
      { layerName: 'E-DIM' }
    )

    symbolCounts.set(dev.symbolCode, (symbolCounts.get(dev.symbolCode) ?? 0) + 1)
  }

  // 4. 输出开关控制弧线与智能联动弧线（E-CTRL 虚线）
  for (const binding of workspace.switchBindings) {
    const sw = workspace.devices.find((d) => d.id === binding.switchDeviceId)
    const tgt = workspace.devices.find((d) => d.id === binding.targetDeviceId)
    if (!sw || !tgt) continue

    const curve = computeControlArcCurve(
      { xMm: sw.positionXMm, yMm: sw.positionYMm },
      { xMm: tgt.positionXMm, yMm: tgt.positionYMm },
      binding.arcOffsetMm
    )
    dxf.addLWPolyline(
      curve.sampledPoints.map((p) => ({ point: toDxf2d(p) })),
      { layerName: 'E-CTRL', lineType: 'DASHED' }
    )
  }

  for (const linkage of workspace.smartLinkages) {
    const src = workspace.devices.find((d) => d.id === linkage.sourceDeviceId)
    const tgt = workspace.devices.find((d) => d.id === linkage.targetDeviceId)
    if (!src || !tgt) continue

    const curve = computeControlArcCurve(
      { xMm: src.positionXMm, yMm: src.positionYMm },
      { xMm: tgt.positionXMm, yMm: tgt.positionYMm },
      450
    )
    dxf.addLWPolyline(
      curve.sampledPoints.map((p) => ({ point: toDxf2d(p) })),
      { layerName: 'E-CTRL', lineType: 'DASHED' }
    )
    const mid = curve.sampledPoints[Math.floor(curve.sampledPoints.length / 2)]
    dxf.addText(toDxf3d(mid), 95, linkage.actionDesc, { layerName: 'E-CTRL' })
  }

  // 5. 输出强弱电穿管走线与给排水管路（E-POWER / E-WEAK / W-COLD / W-HOT / W-DRAIN 实线，带一管几线与管径原位标号）
  for (const run of workspace.cableRuns) {
    if (run.points.length < 2) continue
    run.points.forEach(expandBounds)
    const layerName =
      run.cableKind === 'weak'
        ? 'E-WEAK'
        : run.cableKind === 'water_cold'
          ? 'W-COLD'
          : run.cableKind === 'water_hot'
            ? 'W-HOT'
            : run.cableKind === 'water_drain'
              ? 'W-DRAIN'
              : 'E-POWER'
    dxf.addLWPolyline(
      run.points.map((p) => ({ point: toDxf2d(p) })),
      { layerName }
    )
    const mid = run.points[Math.floor(run.points.length / 2)]
    const rule = describeConduitRule(run.cableSpec, run.cableKind)
    const suffix = run.cableKind.startsWith('water_')
      ? rule.conduitSpec
      : `${rule.conduitSpec}·1管${rule.wiresPerConduit}线`
    dxf.addText(
      toDxf3d({ xMm: mid.xMm + 80, yMm: mid.yMm - 80 }),
      100,
      `${run.cableSpec} (${suffix} ${(run.purchaseLengthMm / 1000).toFixed(0)}m)`,
      { layerName }
    )
  }

  // 6. 输出网络链路（E-WEAK）
  for (const link of workspace.networkLinks) {
    const up = workspace.devices.find((d) => d.id === link.uplinkDeviceId)
    const down = workspace.devices.find((d) => d.id === link.downlinkDeviceId)
    if (!up || !down) continue
    const corner: PointMm = { xMm: down.positionXMm, yMm: up.positionYMm }
    dxf.addLWPolyline(
      [
        { point: toDxf2d({ xMm: up.positionXMm, yMm: up.positionYMm }) },
        { point: toDxf2d(corner) },
        { point: toDxf2d({ xMm: down.positionXMm, yMm: down.positionYMm }) }
      ],
      { layerName: 'E-WEAK' }
    )
  }

  // 7. 在图纸右侧 E-TITLE 图层生成标题栏与“本图图例与数量统计表”
  const safeMaxX = Number.isFinite(maxXMm) ? maxXMm : 8000
  const safeMinY = Number.isFinite(minYMm) ? minYMm : 0
  const tableOriginX = safeMaxX + 1200
  const tableOriginY = safeMinY
  const tableWidth = 3600
  const rowHeight = 360

  const legendRows = Array.from(symbolCounts.entries()).map(([symbolCode, count]) => ({
    symbolCode,
    name: getGbSymbol(symbolCode).name,
    count
  }))

  const totalTableRows = Math.max(3, legendRows.length + 3)
  const tableHeight = totalTableRows * rowHeight

  // 外框线
  const boxPts: PointMm[] = [
    { xMm: tableOriginX, yMm: tableOriginY },
    { xMm: tableOriginX + tableWidth, yMm: tableOriginY },
    { xMm: tableOriginX + tableWidth, yMm: tableOriginY + tableHeight },
    { xMm: tableOriginX, yMm: tableOriginY + tableHeight }
  ]
  dxf.addLWPolyline(
    boxPts.map((p) => ({ point: toDxf2d(p) })),
    { layerName: 'E-TITLE', flags: LWPolylineFlags.Closed }
  )

  dxf.addText(
    toDxf3d({ xMm: tableOriginX + 120, yMm: tableOriginY + 240 }),
    160,
    `${projectName} - ${workspace.floor.name} 智能电气施工图`,
    { layerName: 'E-TITLE' }
  )
  dxf.addText(
    toDxf3d({ xMm: tableOriginX + 120, yMm: tableOriginY + rowHeight + 240 }),
    140,
    '本图图例与数量统计表 (单位: mm)',
    { layerName: 'E-TITLE' }
  )

  legendRows.forEach((row, index) => {
    const rowY = tableOriginY + (index + 2) * rowHeight
    dxf.addLine(
      toDxf3d({ xMm: tableOriginX, yMm: rowY }),
      toDxf3d({ xMm: tableOriginX + tableWidth, yMm: rowY }),
      { layerName: 'E-TITLE' }
    )
    dxf.addText(
      toDxf3d({ xMm: tableOriginX + 120, yMm: rowY + 240 }),
      130,
      `${row.symbolCode}  ${row.name}  x ${row.count}`,
      { layerName: 'E-TITLE' }
    )
  })

  // 8. 自动输出设计总说明、集中说明与按房间分组集中标注栏（E-TITLE）
  const notesX = tableOriginX
  let notesY = tableOriginY + tableHeight + 480
  const anno = buildProjectDrawingAnnotations(
    {
      id: workspace.floor.projectId,
      name: projectName,
      clientName: null,
      address: null,
      description: null,
      defaultScaleDenominator: 100,
      floorCount: 1,
      createdAt: '',
      updatedAt: ''
    },
    [workspace]
  )
  const noteLines: string[] = [
    '=== 一、设计总说明 ===',
    ...anno.generalNotes,
    '=== 二、集中说明 ===',
    ...anno.centralizedNotes,
    '=== 三、按房间功能分组集中标注 ===',
    ...anno.roomSchedules.map(
      (rs) =>
        `[${rs.roomName}-${rs.roomTypeLabel}] 共${rs.deviceCount}处 ${Math.round(rs.totalPowerW)}W: ${rs.deviceCodes}`
    )
  ]
  noteLines.forEach((lineText) => {
    dxf.addText(toDxf3d({ xMm: notesX, yMm: notesY }), 120, lineText, {
      layerName: 'E-TITLE'
    })
    notesY += 260
  })

  return {
    dxfContent: dxf.stringify(),
    blockNames: Array.from(codeToBlockName.values()),
    entityCount,
    deviceCount: workspace.devices.length,
    legendRows
  }
}
