import fs from 'node:fs'
import path from 'node:path'
import PDFDocument from 'pdfkit'
import {
  STRONG_CURRENT_DISCLAIMER,
  calculateCircuitLoad,
  computeControlArcCurve
} from '../../shared/engineering/electricalNetwork'
import { buildProjectDrawingAnnotations } from '../../shared/engineering/drawingAnnotations'
import {
  buildDeviceRelationLabels,
  calculateHydropowerBom,
  describeConduitRule
} from '../../shared/engineering/hydropowerBom'
import { getRoomTypeLabel } from '../../shared/engineering/roomGrouping'
import { computeWallPolygon } from '../../shared/geometry/coords'
import { getGbSymbol } from '../../shared/symbols/gbCatalog'
import type { FloorWorkspaceData, PointMm, ProjectSummary } from '../../shared/types/domain'
import type { ExportUnderlayPayload } from './underlayLoader'

/**
 * 离线中文施工图 PDF 导出引擎（基于 pdfkit）
 * - 跨平台查找本地中文字体（Windows 微软雅黑/黑体、macOS 华文黑体等），确保中文零乱码
 * - 输出内容：工程标题栏、比例尺、2D 施工平面矢量图、本图图例统计表、回路与线缆汇总、强电安全免责审核栏
 */

/** 解析可用中文字体路径（兼容 Windows 10/11、macOS 与 Linux） */
function resolveChineseFontPath(): { path: string; family?: string } | null {
  const candidates: Array<{ path: string; family?: string }> = []

  // 1. 若项目 resources/fonts 目录放置了开源思源黑体，优先使用
  candidates.push({
    path: path.resolve(process.cwd(), 'resources', 'fonts', 'NotoSansSC-Regular.ttf')
  })

  // 2. Windows 系统常见中文字体（微软雅黑 / 黑体 / 宋体）
  const winDir = process.env['WINDIR'] || 'C:\\Windows'
  candidates.push(
    { path: path.join(winDir, 'Fonts', 'msyh.ttc'), family: 'Microsoft YaHei' },
    { path: path.join(winDir, 'Fonts', 'simhei.ttf') },
    { path: path.join(winDir, 'Fonts', 'simsun.ttc'), family: 'SimSun' }
  )

  // 3. macOS 系统常见中文字体
  candidates.push(
    { path: path.join('/System', 'Library', 'Fonts', 'STHeiti Medium.ttc'), family: 'STHeitiSC-Medium' },
    { path: path.join('/System', 'Library', 'Fonts', 'Hiragino Sans GB.ttc'), family: 'HiraginoSansGB-W3' },
    { path: path.join('/Library', 'Fonts', 'Arial Unicode.ttf') }
  )

  // 4. Linux 开源字体兜底
  candidates.push(
    { path: '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', family: 'NotoSansCJKsc-Regular' },
    { path: '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc' }
  )

  for (const item of candidates) {
    if (fs.existsSync(item.path)) {
      return item
    }
  }
  return null
}

/**
 * 导出单个楼层的施工平面图与工程统计 PDF Buffer（含导入底图、一管几线与开槽汇总、控灯/智能联动对照）
 */
export async function buildFloorPdfBuffer(
  project: ProjectSummary,
  workspace: FloorWorkspaceData,
  underlays?: ExportUnderlayPayload
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A3',
      layout: 'landscape',
      margin: 28,
      info: {
        Title: `${project.name} - ${workspace.floor.name} 智能电气施工图`,
        Author: 'Smart Home Designer Studio V3.1'
      }
    })

    const chunks: Buffer[] = []
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', (err) => reject(err))

    // 注册并启用中文字体，异常时安全降级为 Helvetica 防止导出崩溃
    const fontInfo = resolveChineseFontPath()
    if (fontInfo) {
      try {
        if (fontInfo.family) {
          doc.registerFont('CJK', fontInfo.path, fontInfo.family)
        } else {
          doc.registerFont('CJK', fontInfo.path)
        }
        doc.font('CJK')
      } catch {
        doc.font('Helvetica')
      }
    }

    const pageW = doc.page.width
    const pageH = doc.page.height

    // 1. 外图框与顶部标题栏
    doc.rect(20, 20, pageW - 40, pageH - 40).lineWidth(1.2).stroke('#1E293B')
    doc.rect(20, 20, pageW - 40, 44).fillAndStroke('#F1F5F9', '#1E293B')
    doc
      .fillColor('#0F172A')
      .fontSize(14)
      .text(
        `${project.name}  —  ${workspace.floor.name} 智能照明与强弱电施工平面图`,
        32,
        32,
        { width: pageW - 360 }
      )
    doc
      .fontSize(9)
      .fillColor('#475569')
      .text(
        `层高: ${workspace.floor.elevationMm}mm   吊顶: ${workspace.floor.ceilingHeightMm}mm   比例: 1:${project.defaultScaleDenominator}   导出日期: ${new Date().toISOString().slice(0, 10)}`,
        pageW - 360,
        36,
        { width: 328, align: 'right' }
      )

    // 2. 左侧 2D 平面矢量施工图区
    const drawX = 32
    const drawY = 76
    const drawW = pageW - 340
    const drawH = pageH - 180
    doc.rect(drawX, drawY, drawW, drawH).lineWidth(0.6).stroke('#CBD5E1')

    // 计算世界坐标包围盒并映射到画图区
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    const touch = (pt: PointMm) => {
      if (pt.xMm < minX) minX = pt.xMm
      if (pt.yMm < minY) minY = pt.yMm
      if (pt.xMm > maxX) maxX = pt.xMm
      if (pt.yMm > maxY) maxY = pt.yMm
    }

    workspace.rooms.forEach((r) => r.polygon.forEach(touch))
    workspace.devices.forEach((d) => touch({ xMm: d.positionXMm, yMm: d.positionYMm }))

    const touchGeometry = (g: FloorWorkspaceData['cadEntities'][number]['geometry']) => {
      if (g.type === 'line' || g.type === 'wall' || g.type === 'dim') {
        touch(g.start)
        touch(g.end)
      } else if (g.type === 'polyline') {
        g.points.forEach(touch)
      } else if (g.type === 'rect') {
        touch({ xMm: g.xMm, yMm: g.yMm })
        touch({ xMm: g.xMm + g.widthMm, yMm: g.yMm + g.heightMm })
      } else if (g.type === 'arc') {
        touch({ xMm: g.center.xMm - g.radiusMm, yMm: g.center.yMm - g.radiusMm })
        touch({ xMm: g.center.xMm + g.radiusMm, yMm: g.center.yMm + g.radiusMm })
      } else if (g.type === 'text') {
        touch(g.position)
      }
    }

    workspace.cadEntities.forEach((e) => touchGeometry(e.geometry))
    underlays?.vectors.forEach((v) => touchGeometry(v.geometry))
    underlays?.images.forEach((img) => {
      touch({ xMm: img.originOffsetXMm, yMm: img.originOffsetYMm })
      touch({
        xMm: img.originOffsetXMm + img.widthPx * img.scaleMmPerPx,
        yMm: img.originOffsetYMm + img.heightPx * img.scaleMmPerPx
      })
    })

    if (!Number.isFinite(minX)) {
      minX = 0
      minY = 0
      maxX = 8000
      maxY = 6000
    }

    const spanX = Math.max(1000, maxX - minX)
    const spanY = Math.max(1000, maxY - minY)
    const pad = 26
    const scale = Math.min((drawW - pad * 2) / spanX, (drawH - pad * 2) / spanY)
    const mapPt = (pt: PointMm) => ({
      x: drawX + pad + (pt.xMm - minX) * scale,
      y: drawY + pad + (pt.yMm - minY) * scale
    })

    // 2.0 底层：渲染已导入的底图图片与锁定参考 DXF 矢量建筑底图
    if (underlays) {
      for (const img of underlays.images) {
        try {
          const topLeft = mapPt({ xMm: img.originOffsetXMm, yMm: img.originOffsetYMm })
          doc.save()
          doc.opacity(Math.max(0.25, Math.min(1, img.opacity * 0.65)))
          doc.image(img.buffer, topLeft.x, topLeft.y, {
            width: img.widthPx * img.scaleMmPerPx * scale,
            height: img.heightPx * img.scaleMmPerPx * scale
          })
          doc.restore()
        } catch {
          // 忽略异常图片帧
        }
      }

      for (const vec of underlays.vectors) {
        const g = vec.geometry
        if (g.type === 'line' || g.type === 'wall' || g.type === 'dim') {
          const p1 = mapPt(g.start)
          const p2 = mapPt(g.end)
          doc.moveTo(p1.x, p1.y).lineTo(p2.x, p2.y).lineWidth(0.35).stroke('#94A3B8')
        } else if (g.type === 'polyline' && g.points.length >= 2) {
          const pts = g.points.map(mapPt)
          doc.moveTo(pts[0].x, pts[0].y)
          for (let i = 1; i < pts.length; i += 1) doc.lineTo(pts[i].x, pts[i].y)
          if (g.closed) doc.closePath()
          doc.lineWidth(0.35).stroke('#94A3B8')
        } else if (g.type === 'rect') {
          const p1 = mapPt({ xMm: g.xMm, yMm: g.yMm })
          doc.rect(p1.x, p1.y, g.widthMm * scale, g.heightMm * scale).lineWidth(0.35).stroke('#94A3B8')
        } else if (g.type === 'arc') {
          const c = mapPt(g.center)
          const r = g.radiusMm * scale
          if (r >= 0.8 && Math.abs(g.endAngleDeg - g.startAngleDeg) >= 359) {
            doc.circle(c.x, c.y, r).lineWidth(0.35).stroke('#94A3B8')
          } else if (r >= 0.8) {
            // 按小段近似弧线绘制确保门窗开启方向与屏显 100% 一致
            const sweep =
              g.endAngleDeg >= g.startAngleDeg
                ? g.endAngleDeg - g.startAngleDeg
                : g.endAngleDeg - g.startAngleDeg + 360
            const steps = 12
            for (let s = 0; s <= steps; s += 1) {
              const rad = ((g.startAngleDeg + (sweep * s) / steps) * Math.PI) / 180
              const px = c.x + r * Math.cos(rad)
              const py = c.y + r * Math.sin(rad)
              if (s === 0) doc.moveTo(px, py)
              else doc.lineTo(px, py)
            }
            doc.lineWidth(0.35).stroke('#94A3B8')
          }
        }
      }
    }

    // 绘制房间轮廓与名称
    for (const room of workspace.rooms) {
      if (room.polygon.length < 3) continue
      const pts = room.polygon.map(mapPt)
      doc.moveTo(pts[0].x, pts[0].y)
      for (let i = 1; i < pts.length; i += 1) doc.lineTo(pts[i].x, pts[i].y)
      doc.closePath().lineWidth(0.5).stroke('#94A3B8')
      const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length
      const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length
      doc
        .fillColor('#64748B')
        .fontSize(8)
        .text(
          `${room.name} [${getRoomTypeLabel(room.roomType)}] (${room.areaSqm}m²)`,
          cx - 48,
          cy - 5,
          { width: 96, align: 'center' }
        )
    }

    // 绘制墙体与 CAD 线段
    for (const ent of workspace.cadEntities) {
      const g = ent.geometry
      if (g.type === 'wall') {
        const poly = computeWallPolygon(g.start, g.end, ent.style.wallThicknessMm ?? 240)
        if (poly.length === 4) {
          const pts = poly.map(mapPt)
          doc.moveTo(pts[0].x, pts[0].y)
          for (let i = 1; i < 4; i += 1) doc.lineTo(pts[i].x, pts[i].y)
          doc.closePath().lineWidth(1.2).fillAndStroke('#CBD5E1', '#1E293B')
        }
      } else if (g.type === 'line' || g.type === 'dim') {
        const p1 = mapPt(g.start)
        const p2 = mapPt(g.end)
        doc.moveTo(p1.x, p1.y).lineTo(p2.x, p2.y).lineWidth(0.8).stroke('#334155')
      } else if (g.type === 'polyline' && g.points.length >= 2) {
        const pts = g.points.map(mapPt)
        doc.moveTo(pts[0].x, pts[0].y)
        for (let i = 1; i < pts.length; i += 1) doc.lineTo(pts[i].x, pts[i].y)
        if (g.closed) doc.closePath()
        doc.lineWidth(0.8).stroke('#334155')
      } else if (g.type === 'rect') {
        const p1 = mapPt({ xMm: g.xMm, yMm: g.yMm })
        doc.rect(p1.x, p1.y, g.widthMm * scale, g.heightMm * scale).lineWidth(0.8).stroke('#334155')
      } else if (g.type === 'arc') {
        const c = mapPt(g.center)
        const r = g.radiusMm * scale
        if (r >= 0.8 && Math.abs(g.endAngleDeg - g.startAngleDeg) >= 359) {
          doc.circle(c.x, c.y, r).lineWidth(0.8).stroke('#334155')
        } else if (r >= 0.8) {
          const sweep =
            g.endAngleDeg >= g.startAngleDeg
              ? g.endAngleDeg - g.startAngleDeg
              : g.endAngleDeg - g.startAngleDeg + 360
          const steps = 16
          for (let s = 0; s <= steps; s += 1) {
            const rad = ((g.startAngleDeg + (sweep * s) / steps) * Math.PI) / 180
            const px = c.x + r * Math.cos(rad)
            const py = c.y + r * Math.sin(rad)
            if (s === 0) doc.moveTo(px, py)
            else doc.lineTo(px, py)
          }
          doc.lineWidth(0.8).stroke('#334155')
        }
      } else if (g.type === 'text') {
        const p1 = mapPt(g.position)
        const fontSize = Math.min(14, Math.max(5.5, (ent.style.fontSizeMm ?? 200) * scale * 0.9))
        doc.fillColor('#0F172A').fontSize(fontSize).text(g.text, p1.x, p1.y)
      }
    }

    // 绘制实际穿管走线与给排水管路（实线 + 原位一管几线/管径标号）
    for (const run of workspace.cableRuns) {
      if (run.points.length < 2) continue
      const pts = run.points.map(mapPt)
      const strokeColor =
        run.cableKind === 'weak'
          ? '#059669'
          : run.cableKind === 'water_cold'
            ? '#0284C7'
            : run.cableKind === 'water_hot'
              ? '#EA580C'
              : run.cableKind === 'water_drain'
                ? '#65A30D'
                : '#DC2626'
      doc.moveTo(pts[0].x, pts[0].y)
      for (let i = 1; i < pts.length; i += 1) doc.lineTo(pts[i].x, pts[i].y)
      doc.lineWidth(1).stroke(strokeColor)

      const mid = pts[Math.floor(pts.length / 2)]
      const rule = describeConduitRule(run.cableSpec, run.cableKind)
      doc
        .fillColor(strokeColor)
        .fontSize(5.5)
        .text(
          `${run.cableSpec} (${rule.conduitSpec}${run.cableKind.startsWith('water_') ? '' : `·1管${rule.wiresPerConduit}线`})`,
          mid.x + 2,
          mid.y - 6
        )
    }

    // 绘制开关控制弧线（紫色虚线）
    for (const binding of workspace.switchBindings) {
      const sw = workspace.devices.find((d) => d.id === binding.switchDeviceId)
      const tgt = workspace.devices.find((d) => d.id === binding.targetDeviceId)
      if (!sw || !tgt) continue
      const curve = computeControlArcCurve(
        { xMm: sw.positionXMm, yMm: sw.positionYMm },
        { xMm: tgt.positionXMm, yMm: tgt.positionYMm },
        binding.arcOffsetMm
      )
      const pts = curve.sampledPoints.map(mapPt)
      doc.save()
      doc.moveTo(pts[0].x, pts[0].y)
      for (let i = 1; i < pts.length; i += 1) doc.lineTo(pts[i].x, pts[i].y)
      doc.dash(3, { space: 3 }).lineWidth(0.8).stroke('#7C3AED')
      doc.restore()
    }

    // 绘制智能家居联动弧线（品红虚线）
    for (const linkage of workspace.smartLinkages) {
      const src = workspace.devices.find((d) => d.id === linkage.sourceDeviceId)
      const tgt = workspace.devices.find((d) => d.id === linkage.targetDeviceId)
      if (!src || !tgt) continue
      const curve = computeControlArcCurve(
        { xMm: src.positionXMm, yMm: src.positionYMm },
        { xMm: tgt.positionXMm, yMm: tgt.positionYMm },
        450
      )
      const pts = curve.sampledPoints.map(mapPt)
      doc.save()
      doc.moveTo(pts[0].x, pts[0].y)
      for (let i = 1; i < pts.length; i += 1) doc.lineTo(pts[i].x, pts[i].y)
      doc.dash(2, { space: 2 }).lineWidth(0.8).stroke('#DB2777')
      doc.restore()
    }

    // 绘制智能设备点位、编号、施工高度以及“控谁/联谁”关系短签
    const relationMap = buildDeviceRelationLabels(
      workspace.devices,
      workspace.switchBindings,
      workspace.smartLinkages
    )
    const legendCounts = new Map<string, number>()
    for (const dev of workspace.devices) {
      const p = mapPt({ xMm: dev.positionXMm, yMm: dev.positionYMm })
      const spec = getGbSymbol(dev.symbolCode)
      const color =
        spec.category === 'light'
          ? '#D97706'
          : spec.category === 'switch'
            ? '#0284C7'
            : spec.category === 'socket'
              ? '#DC2626'
              : '#059669'
      doc.circle(p.x, p.y, 4).fillAndStroke(color, '#0F172A')
      const rel = relationMap.get(dev.id)?.[0]
      const labelText = rel
        ? `${dev.deviceCode} H=${dev.installHeightMm} [${rel}]`
        : `${dev.deviceCode} ${spec.name} H=${dev.installHeightMm}`
      doc
        .fillColor('#0F172A')
        .fontSize(6)
        .text(labelText, p.x + 6, p.y - 4)
      legendCounts.set(dev.symbolCode, (legendCounts.get(dev.symbolCode) ?? 0) + 1)
    }

    // 3. 右侧栏：本图图例统计表 + 开槽与一管几线汇总
    const sideX = drawX + drawW + 14
    const sideW = pageW - sideX - 32
    let cursorY = drawY

    doc.rect(sideX, cursorY, sideW, drawH).lineWidth(0.6).stroke('#CBD5E1')
    doc.fillColor('#0F172A').fontSize(10).text('本图图例与数量统计', sideX + 8, cursorY + 8)
    cursorY += 24

    for (const [symbolCode, count] of legendCounts.entries()) {
      if (cursorY > drawY + drawH - 190) break
      const spec = getGbSymbol(symbolCode)
      doc
        .fontSize(7.5)
        .fillColor('#334155')
        .text(`${spec.code}  ${spec.name}`, sideX + 8, cursorY, { width: sideW - 50 })
      doc
        .fillColor('#0F172A')
        .text(`x ${count}`, sideX + sideW - 40, cursorY, { width: 32, align: 'right' })
      cursorY += 13
    }

    cursorY += 6
    doc.fillColor('#0F172A').fontSize(9.5).text('开槽算量 / 一管几线 / 回路汇总', sideX + 8, cursorY)
    cursorY += 16

    const bomReport = calculateHydropowerBom([workspace])
    doc
      .fontSize(7.5)
      .fillColor('#0F172A')
      .text(
        `墙面开槽参考: 约 ${bomReport.slotSummary.totalChaseMeters}m (86底盒 ${bomReport.slotSummary.box86Count} 个 · 给水 ${bomReport.slotSummary.waterSupplyPointCount} · 排水 ${bomReport.slotSummary.waterDrainPointCount})`,
        sideX + 8,
        cursorY,
        { width: sideW - 16 }
      )
    cursorY += 22

    for (const c of workspace.circuits) {
      if (cursorY > drawY + drawH - 65) break
      const load = calculateCircuitLoad(c, workspace.switchBindings, workspace.cableRuns, workspace.devices)
      doc
        .fontSize(7)
        .fillColor(load.isOverloaded ? '#DC2626' : '#334155')
        .text(
          `${c.circuitCode} ${c.name}: ${load.totalWatts}W / ${load.estimatedAmps}A (${c.breakerAmps}A)`,
          sideX + 8,
          cursorY,
          { width: sideW - 16 }
        )
      cursorY += 12
    }

    for (const w of bomReport.wireRows) {
      if (cursorY > drawY + drawH - 20) break
      doc
        .fontSize(7)
        .fillColor('#0F172A')
        .text(
          `${w.cableSpec} (${w.conduitRuleLabel}): 管 ${w.purchaseConduitMeters}m(${w.conduitSticks4m}根) / 线 ${w.totalWireMeters}m`,
          sideX + 8,
          cursorY,
          { width: sideW - 16 }
        )
      cursorY += 12
    }

    // 4. 底部强电安全规范审核栏与签字框（规则 06 强制要求）
    const footerY = pageH - 92
    doc.rect(32, footerY, pageW - 64, 56).fillAndStroke('#FFFBEB', '#F59E0B')
    doc
      .fillColor('#92400E')
      .fontSize(8)
      .text(STRONG_CURRENT_DISCLAIMER, 42, footerY + 8, { width: pageW - 300 })
    doc
      .fillColor('#0F172A')
      .fontSize(8)
      .text(
        '持证电工核定签字：_______________   现场复尺日期：____________',
        pageW - 250,
        footerY + 24,
        { width: 210 }
      )

    // 5. 第 2 页：自动生成“设计总说明、集中说明、按房间功能分组集中标注与原位标注规范”
    const anno = buildProjectDrawingAnnotations(project, [workspace])
    doc.addPage({ size: 'A3', layout: 'landscape', margin: 28 })
    doc.rect(20, 20, pageW - 40, pageH - 40).lineWidth(1.2).stroke('#1E293B')
    doc.rect(20, 20, pageW - 40, 40).fillAndStroke('#F1F5F9', '#1E293B')
    doc
      .fillColor('#0F172A')
      .fontSize(13)
      .text(
        `${project.name} (${workspace.floor.name}) — 设计总说明、集中说明与按房间集中标注表`,
        32,
        32,
        { width: pageW - 120 }
      )

    const colW = (pageW - 84) / 2
    const leftColX = 32
    const rightColX = 32 + colW + 20
    let yL = 74
    let yR = 74

    // 左栏上：一、设计总说明
    doc.fillColor('#0F172A').fontSize(10.5).text('一、水电与智能家居设计总说明', leftColX, yL)
    yL += 18
    for (const line of anno.generalNotes) {
      doc.fillColor('#334155').fontSize(8).text(line, leftColX, yL, { width: colW })
      yL += doc.heightOfString(line, { width: colW }) + 5
    }

    yL += 10
    doc.fillColor('#0F172A').fontSize(10.5).text('二、集中说明（图例 / 一管几线 / 开槽汇总）', leftColX, yL)
    yL += 18
    for (const line of anno.centralizedNotes) {
      doc.fillColor('#334155').fontSize(8).text(line, leftColX, yL, { width: colW })
      yL += doc.heightOfString(line, { width: colW }) + 5
    }

    yL += 8
    doc.fillColor('#0F172A').fontSize(10).text('三、图面原位标注阅读规则', leftColX, yL)
    yL += 16
    for (const line of anno.inSituSummaryLines) {
      doc.fillColor('#475569').fontSize(7.8).text(line, leftColX, yL, { width: colW })
      yL += doc.heightOfString(line, { width: colW }) + 4
    }

    // 右栏上：四、按房间功能类型分组集中标注表
    doc.fillColor('#0F172A').fontSize(10.5).text('四、按房间功能类型分组集中标注清单', rightColX, yR)
    yR += 18
    for (const rs of anno.roomSchedules.slice(0, 14)) {
      if (yR > pageH - 220) break
      const header = `【${rs.roomName} · ${rs.roomTypeLabel}】${rs.areaSqm > 0 ? `${rs.areaSqm}m² ` : ''}共 ${rs.deviceCount} 处 · ${Math.round(rs.totalPowerW)}W (${rs.summaryText})`
      doc.fillColor('#0369A1').fontSize(8.2).text(header, rightColX, yR, { width: colW })
      yR += doc.heightOfString(header, { width: colW }) + 2
      doc.fillColor('#475569').fontSize(7.2).text(`点位明细: ${rs.deviceCodes}`, rightColX + 8, yR, { width: colW - 8 })
      yR += doc.heightOfString(`点位明细: ${rs.deviceCodes}`, { width: colW - 8 }) + 6
    }

    // 右栏下：五、控灯与智能家居联动集中标注表
    yR += 6
    doc.fillColor('#0F172A').fontSize(10).text('五、开关控灯与智能联动集中标注表', rightColX, yR)
    yR += 16
    if (anno.relationSchedules.length === 0) {
      doc.fillColor('#64748B').fontSize(8).text('暂未设置控灯与智能联动关系。', rightColX, yR)
    } else {
      for (const rel of anno.relationSchedules.slice(0, 14)) {
        if (yR > pageH - 44) break
        const rowTxt = `[${rel.kind}] ${rel.sourceCode}(${rel.sourceName}) → ${rel.targetCode}(${rel.targetName})：${rel.detail}`
        doc.fillColor('#334155').fontSize(7.5).text(rowTxt, rightColX, yR, { width: colW })
        yR += doc.heightOfString(rowTxt, { width: colW }) + 3
      }
    }

    doc.end()
  })
}
