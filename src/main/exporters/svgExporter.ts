import { buildProjectDrawingAnnotations } from '../../shared/engineering/drawingAnnotations'
import { computeControlArcCurve } from '../../shared/engineering/electricalNetwork'
import { buildDeviceRelationLabels, describeConduitRule } from '../../shared/engineering/hydropowerBom'
import { getRoomTypeLabel } from '../../shared/engineering/roomGrouping'
import { computeWallPolygon } from '../../shared/geometry/coords'
import { getGbSymbol } from '../../shared/symbols/gbCatalog'
import type { FloorWorkspaceData, PointMm, ProjectSummary } from '../../shared/types/domain'
import type { ExportUnderlayPayload } from './underlayLoader'

/**
 * 离线矢量 SVG 施工图导出器（含底图矢量/图片、一管几线、开关联动与设备关系标注）
 */

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function buildFloorSvgString(
  project: ProjectSummary,
  workspace: FloorWorkspaceData,
  underlays?: ExportUnderlayPayload
): string {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  const touch = (pt: PointMm) => {
    if (!Number.isFinite(pt.xMm) || !Number.isFinite(pt.yMm)) return
    if (pt.xMm < minX) minX = pt.xMm
    if (pt.yMm < minY) minY = pt.yMm
    if (pt.xMm > maxX) maxX = pt.xMm
    if (pt.yMm > maxY) maxY = pt.yMm
  }

  const touchGeom = (g: FloorWorkspaceData['cadEntities'][number]['geometry']) => {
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
    }
  }

  workspace.rooms.forEach((r) => r.polygon.forEach(touch))
  workspace.devices.forEach((d) => touch({ xMm: d.positionXMm, yMm: d.positionYMm }))
  workspace.cadEntities.forEach((e) => touchGeom(e.geometry))
  underlays?.vectors.forEach((v) => touchGeom(v.geometry))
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

  const pad = Math.max(600, Math.round((maxX - minX) * 0.04))
  const vx = minX - pad
  const vy = minY - pad
  const vw = Math.max(2000, maxX - minX + pad * 2)
  const vh = Math.max(1500, maxY - minY + pad * 2)
  const strokeUnit = Math.max(12, Math.round(vw / 900))

  const parts: string[] = []
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="1800" height="1100" style="background:#0F1115;font-family:sans-serif">`
  )
  parts.push(
    `<text x="${vx + strokeUnit * 8}" y="${vy + strokeUnit * 16}" fill="#E6EDF3" font-size="${strokeUnit * 11}">${escapeXml(
      `${project.name} - ${workspace.floor.name} (1:${project.defaultScaleDenominator})`
    )}</text>`
  )

  // 1. 导出底层导入的图片与锁定参考 DXF 建筑底图
  if (underlays) {
    for (const img of underlays.images) {
      const b64 = img.buffer.toString('base64')
      const wMm = img.widthPx * img.scaleMmPerPx
      const hMm = img.heightPx * img.scaleMmPerPx
      parts.push(
        `<image href="data:${escapeXml(img.mimeType)};base64,${b64}" x="${img.originOffsetXMm}" y="${img.originOffsetYMm}" width="${wMm}" height="${hMm}" opacity="${Math.max(0.25, img.opacity * 0.75)}" />`
      )
    }

    for (const vec of underlays.vectors) {
      const g = vec.geometry
      if (g.type === 'line' || g.type === 'dim') {
        parts.push(
          `<line x1="${g.start.xMm}" y1="${g.start.yMm}" x2="${g.end.xMm}" y2="${g.end.yMm}" stroke="#64748B" stroke-width="${strokeUnit * 0.8}" />`
        )
      } else if (g.type === 'polyline' && g.points.length >= 2) {
        const pts = g.points.map((p) => `${p.xMm},${p.yMm}`).join(' ')
        const tag = g.closed ? 'polygon' : 'polyline'
        parts.push(
          `<${tag} points="${pts}" fill="none" stroke="#64748B" stroke-width="${strokeUnit * 0.8}" />`
        )
      } else if (g.type === 'rect') {
        parts.push(
          `<rect x="${g.xMm}" y="${g.yMm}" width="${g.widthMm}" height="${g.heightMm}" fill="none" stroke="#64748B" stroke-width="${strokeUnit * 0.8}" />`
        )
      } else if (g.type === 'arc') {
        if (Math.abs(g.endAngleDeg - g.startAngleDeg) >= 359) {
          parts.push(
            `<circle cx="${g.center.xMm}" cy="${g.center.yMm}" r="${g.radiusMm}" fill="none" stroke="#64748B" stroke-width="${strokeUnit * 0.8}" />`
          )
        } else {
          const sweep =
            g.endAngleDeg >= g.startAngleDeg
              ? g.endAngleDeg - g.startAngleDeg
              : g.endAngleDeg - g.startAngleDeg + 360
          const pts: string[] = []
          for (let s = 0; s <= 12; s += 1) {
            const rad = ((g.startAngleDeg + (sweep * s) / 12) * Math.PI) / 180
            pts.push(`${(g.center.xMm + g.radiusMm * Math.cos(rad)).toFixed(1)},${(g.center.yMm + g.radiusMm * Math.sin(rad)).toFixed(1)}`)
          }
          parts.push(
            `<polyline points="${pts.join(' ')}" fill="none" stroke="#64748B" stroke-width="${strokeUnit * 0.8}" />`
          )
        }
      } else if (g.type === 'text') {
        parts.push(
          `<text x="${g.position.xMm}" y="${g.position.yMm}" fill="#94A3B8" font-size="${Math.max(110, vec.style.fontSizeMm ?? 180)}">${escapeXml(g.text.split('\n')[0] || '')}</text>`
        )
      }
    }
  }

  for (const room of workspace.rooms) {
    if (room.polygon.length < 3) continue
    const pts = room.polygon.map((p) => `${p.xMm},${p.yMm}`).join(' ')
    parts.push(
      `<polygon points="${pts}" fill="${escapeXml(room.fillColorHex)}22" stroke="#64748B" stroke-width="${strokeUnit}" />`
    )
    const cx = room.polygon.reduce((s, p) => s + p.xMm, 0) / room.polygon.length
    const cy = room.polygon.reduce((s, p) => s + p.yMm, 0) / room.polygon.length
    parts.push(
      `<text x="${cx}" y="${cy}" text-anchor="middle" fill="#94A3B8" font-size="${strokeUnit * 6.5}">${escapeXml(
        `${room.name} [${getRoomTypeLabel(room.roomType)}]`
      )}</text>`
    )
  }

  for (const ent of workspace.cadEntities) {
    const g = ent.geometry
    if (g.type === 'wall') {
      const poly = computeWallPolygon(g.start, g.end, ent.style.wallThicknessMm ?? 240)
      if (poly.length === 4) {
        const pts = poly.map((p) => `${p.xMm},${p.yMm}`).join(' ')
        parts.push(
          `<polygon points="${pts}" fill="#334155" stroke="#CBD5E1" stroke-width="${strokeUnit}" />`
        )
      }
    } else if (g.type === 'line') {
      parts.push(
        `<line x1="${g.start.xMm}" y1="${g.start.yMm}" x2="${g.end.xMm}" y2="${g.end.yMm}" stroke="#94A3B8" stroke-width="${strokeUnit}" />`
      )
    } else if (g.type === 'polyline' && g.points.length >= 2) {
      const pts = g.points.map((p) => `${p.xMm},${p.yMm}`).join(' ')
      parts.push(
        `<polyline points="${pts}" fill="none" stroke="#94A3B8" stroke-width="${strokeUnit}" />`
      )
    }
  }

  for (const run of workspace.cableRuns) {
    if (run.points.length < 2) continue
    const pts = run.points.map((p) => `${p.xMm},${p.yMm}`).join(' ')
    const color =
      run.cableKind === 'weak'
        ? '#34D399'
        : run.cableKind === 'water_cold'
          ? '#38BDF8'
          : run.cableKind === 'water_hot'
            ? '#F97316'
            : run.cableKind === 'water_drain'
              ? '#A3E635'
              : '#F87171'
    parts.push(
      `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${strokeUnit * 1.4}" />`
    )
    const mid = run.points[Math.floor(run.points.length / 2)]
    const rule = describeConduitRule(run.cableSpec, run.cableKind)
    const specTxt = run.cableKind.startsWith('water_')
      ? `${run.cableSpec} (${rule.conduitSpec})`
      : `${run.cableSpec} (${rule.conduitSpec}·1管${rule.wiresPerConduit}线)`
    parts.push(
      `<text x="${mid.xMm + strokeUnit * 4}" y="${mid.yMm - strokeUnit * 4}" fill="${color}" font-size="${strokeUnit * 5.5}">${escapeXml(
        specTxt
      )}</text>`
    )
  }

  for (const b of workspace.switchBindings) {
    const sw = workspace.devices.find((d) => d.id === b.switchDeviceId)
    const tgt = workspace.devices.find((d) => d.id === b.targetDeviceId)
    if (!sw || !tgt) continue
    const curve = computeControlArcCurve(
      { xMm: sw.positionXMm, yMm: sw.positionYMm },
      { xMm: tgt.positionXMm, yMm: tgt.positionYMm },
      b.arcOffsetMm
    )
    const pts = curve.sampledPoints.map((p) => `${p.xMm},${p.yMm}`).join(' ')
    parts.push(
      `<polyline points="${pts}" fill="none" stroke="#A78BFA" stroke-width="${strokeUnit}" stroke-dasharray="${strokeUnit * 5} ${strokeUnit * 4}" />`
    )
  }

  for (const l of workspace.smartLinkages) {
    const src = workspace.devices.find((d) => d.id === l.sourceDeviceId)
    const tgt = workspace.devices.find((d) => d.id === l.targetDeviceId)
    if (!src || !tgt) continue
    const curve = computeControlArcCurve(
      { xMm: src.positionXMm, yMm: src.positionYMm },
      { xMm: tgt.positionXMm, yMm: tgt.positionYMm },
      450
    )
    const pts = curve.sampledPoints.map((p) => `${p.xMm},${p.yMm}`).join(' ')
    parts.push(
      `<polyline points="${pts}" fill="none" stroke="#E879F9" stroke-width="${strokeUnit}" stroke-dasharray="${strokeUnit * 3} ${strokeUnit * 3}" />`
    )
  }

  const relationMap = buildDeviceRelationLabels(
    workspace.devices,
    workspace.switchBindings,
    workspace.smartLinkages
  )

  for (const dev of workspace.devices) {
    const spec = getGbSymbol(dev.symbolCode)
    const color =
      spec.category === 'light'
        ? '#FBBF24'
        : spec.category === 'switch'
          ? '#38BDF8'
          : spec.category === 'socket'
            ? '#FB7185'
            : '#34D399'
    const rel = relationMap.get(dev.id)?.[0]
    const labelText = rel
      ? `${dev.deviceCode} ${spec.name} H=${dev.installHeightMm} (${rel})`
      : `${dev.deviceCode} ${spec.name} H=${dev.installHeightMm}`
    parts.push(
      `<g transform="translate(${dev.positionXMm},${dev.positionYMm})">` +
        `<circle cx="0" cy="0" r="${strokeUnit * 5}" fill="#161920" stroke="${color}" stroke-width="${strokeUnit * 1.4}" />` +
        `<text x="${strokeUnit * 7}" y="${strokeUnit * 2}" fill="#E6EDF3" font-size="${strokeUnit * 6}">${escapeXml(labelText)}</text>` +
        `</g>`
    )
  }

  // 自动附带设计总说明、集中说明与按房间分组摘要文字在图面下方
  const anno = buildProjectDrawingAnnotations(project, [workspace])
  let noteY = vy + vh - strokeUnit * 42
  for (const line of [...anno.generalNotes.slice(0, 2), ...anno.centralizedNotes.slice(0, 2)]) {
    parts.push(
      `<text x="${vx + strokeUnit * 8}" y="${noteY}" fill="#94A3B8" font-size="${strokeUnit * 5}">${escapeXml(line)}</text>`
    )
    noteY += strokeUnit * 8
  }

  parts.push('</svg>')
  return parts.join('\n')
}
