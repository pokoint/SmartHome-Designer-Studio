import { distanceMm } from '../geometry/coords'
import type {
  FloorWorkspaceData,
  PointMm
} from '../types/domain'
import {
  calculateCircuitLoad,
  evaluateSwitchPoeBudget
} from './electricalNetwork'
import { resolveDeviceRoom } from './roomGrouping'

/**
 * 施工前一键体检（DRC 设计规则检查）与全屋水电智能避坑自检引擎
 * - 强弱电干扰检测（平行间距 < 300mm / 管线交叉）
 * - 强电安全与回路匹配（大功率电器专线、空开-线径校核、湿区防溅与等电位）
 * - 弱电与智能家居避坑（PoE 负载、孤儿灯具、开关超键、窗帘电源、网关覆盖、网口漏连）
 */

export type AuditSeverity = 'error' | 'warning' | 'info'

export interface EngineeringAuditIssue {
  id: string
  severity: AuditSeverity
  category: '强弱电干扰' | '电路安全' | '智能联动' | '水暖湿区' | '点位规范'
  title: string
  detail: string
  suggestion: string
  deviceId?: string
  cableRunId?: string
}

export interface EngineeringAuditReport {
  floorName: string
  score: number
  errorCount: number
  warningCount: number
  infoCount: number
  issues: EngineeringAuditIssue[]
}

function orientation(a: PointMm, b: PointMm, c: PointMm): number {
  const val = (b.yMm - a.yMm) * (c.xMm - b.xMm) - (b.xMm - a.xMm) * (c.yMm - b.yMm)
  if (Math.abs(val) < 1e-6) return 0
  return val > 0 ? 1 : 2
}

function onSegment(a: PointMm, b: PointMm, c: PointMm): boolean {
  return (
    b.xMm <= Math.max(a.xMm, c.xMm) + 1e-4 &&
    b.xMm >= Math.min(a.xMm, c.xMm) - 1e-4 &&
    b.yMm <= Math.max(a.yMm, c.yMm) + 1e-4 &&
    b.yMm >= Math.min(a.yMm, c.yMm) - 1e-4
  )
}

function segmentsIntersect(p1: PointMm, q1: PointMm, p2: PointMm, q2: PointMm): boolean {
  const o1 = orientation(p1, q1, p2)
  const o2 = orientation(p1, q1, q2)
  const o3 = orientation(p2, q2, p1)
  const o4 = orientation(p2, q2, q1)
  if (o1 !== o2 && o3 !== o4) return true
  if (o1 === 0 && onSegment(p1, p2, q1)) return true
  if (o2 === 0 && onSegment(p1, q2, q1)) return true
  if (o3 === 0 && onSegment(p2, p1, q2)) return true
  if (o4 === 0 && onSegment(p2, q1, q2)) return true
  return false
}

function checkParallelCloseSegments(
  a1: PointMm,
  a2: PointMm,
  b1: PointMm,
  b2: PointMm
): { tooCloseParallel: boolean; distanceMm: number; overlapMm: number } {
  const adx = a2.xMm - a1.xMm
  const ady = a2.yMm - a1.yMm
  const alen = Math.hypot(adx, ady)
  const bdx = b2.xMm - b1.xMm
  const bdy = b2.yMm - b1.yMm
  const blen = Math.hypot(bdx, bdy)
  if (alen < 100 || blen < 100) {
    return { tooCloseParallel: false, distanceMm: Infinity, overlapMm: 0 }
  }

  const ux = adx / alen
  const uy = ady / alen
  const nx = -uy
  const ny = ux
  const bux = bdx / blen
  const buy = bdy / blen
  const cos = Math.abs(ux * bux + uy * buy)
  // 近似平行（夹角 <= 12°）
  if (cos < 0.978) {
    return { tooCloseParallel: false, distanceMm: Infinity, overlapMm: 0 }
  }

  const vx = b1.xMm - a1.xMm
  const vy = b1.yMm - a1.yMm
  const perpDist = Math.abs(vx * nx + vy * ny)
  if (perpDist >= 300) {
    return { tooCloseParallel: false, distanceMm: perpDist, overlapMm: 0 }
  }

  const p0 = vx * ux + vy * uy
  const p1 = (b2.xMm - a1.xMm) * ux + (b2.yMm - a1.yMm) * uy
  const overlapMm = Math.min(alen, Math.max(p0, p1)) - Math.max(0, Math.min(p0, p1))
  return {
    tooCloseParallel: overlapMm > 500,
    distanceMm: Math.round(perpDist),
    overlapMm: Math.round(overlapMm)
  }
}

function switchGangCapacity(symbolCode: string): number {
  if (symbolCode.includes('_4G')) return 4
  if (symbolCode.includes('_3G')) return 3
  if (symbolCode.includes('_2G')) return 2
  if (symbolCode.includes('_1G')) return 1
  if (symbolCode === 'SW_SCENE' || symbolCode === 'SW_SCREEN') return 12
  return 2
}

/**
 * 扫描单个楼层的全部工程 SSOT 数据，生成可一键定位的施工避坑体检报告
 */
export function runFloorEngineeringAudit(workspace: FloorWorkspaceData): EngineeringAuditReport {
  const issues: EngineeringAuditIssue[] = []
  const { devices, cableRuns, circuits, switchBindings, networkLinks, rooms } = workspace

  // 1. 强弱电平行过近 / 交叉防干扰检测
  const powerRuns = cableRuns.filter((r) => r.cableKind === 'power')
  const weakRuns = cableRuns.filter((r) => r.cableKind === 'weak')
  const reportedPairKeys = new Set<string>()

  for (const pr of powerRuns) {
    for (const wr of weakRuns) {
      // 同一台设备的接入末梢（如中控屏既接 220V 又接网线）豁免端头处交叉报警
      const sharedEndpoint =
        (pr.fromDeviceId && (pr.fromDeviceId === wr.fromDeviceId || pr.fromDeviceId === wr.toDeviceId)) ||
        (pr.toDeviceId && (pr.toDeviceId === wr.fromDeviceId || pr.toDeviceId === wr.toDeviceId))

      let crossed = false
      let parallelHit: { distanceMm: number; overlapMm: number } | null = null

      for (let i = 0; i < pr.points.length - 1; i += 1) {
        const a1 = pr.points[i]
        const a2 = pr.points[i + 1]
        for (let j = 0; j < wr.points.length - 1; j += 1) {
          const b1 = wr.points[j]
          const b2 = wr.points[j + 1]
          if (!sharedEndpoint && segmentsIntersect(a1, a2, b1, b2)) {
            crossed = true
          }
          const par = checkParallelCloseSegments(a1, a2, b1, b2)
          if (par.tooCloseParallel) {
            parallelHit = { distanceMm: par.distanceMm, overlapMm: par.overlapMm }
          }
        }
      }

      const pairKey = `${pr.id}:${wr.id}`
      if (reportedPairKeys.has(pairKey)) continue
      if (parallelHit) {
        reportedPairKeys.add(pairKey)
        issues.push({
          id: `audit-parallel-${pairKey}`,
          severity: 'warning',
          category: '强弱电干扰',
          title: `强电(${pr.cableSpec})与弱电(${wr.cableSpec})并行间距仅 ${parallelHit.distanceMm}mm`,
          detail: `两管并行重合约 ${(parallelHit.overlapMm / 1000).toFixed(1)}m，低于国标要求的 300mm 安全间距，可能导致 Wi-Fi/音频电流声或信号丢包。`,
          suggestion: '调整弱电走线槽道拉开 ≥300mm 间距，或使用铝箔屏蔽套管隔离。',
          cableRunId: wr.id
        })
      } else if (crossed) {
        reportedPairKeys.add(pairKey)
        issues.push({
          id: `audit-cross-${pairKey}`,
          severity: 'info',
          category: '强弱电干扰',
          title: `强弱电管线存在直角/斜交过桥`,
          detail: `${pr.cableSpec} 与 ${wr.cableSpec} 在平面路径存在交叉点。`,
          suggestion: '现场施工须在交叉处包裹锡箔纸屏蔽（宽度 ≥300mm）并确保强弱电严禁共管。',
          cableRunId: wr.id
        })
      }
    }
  }

  // 2. 强电回路过载与线径-断路器匹配检查
  for (const cir of circuits) {
    const load = calculateCircuitLoad(cir, switchBindings, cableRuns, devices)
    if (load.isOverloaded && load.warningMessage) {
      issues.push({
        id: `audit-cir-${cir.id}`,
        severity: 'error',
        category: '电路安全',
        title: `强电回路 ${cir.circuitCode} (${cir.name}) 存在过载或匹配隐患`,
        detail: load.warningMessage,
        suggestion: '请调大导线截面（如 BV-3x4mm²）或更换匹配的 1P+N/2P 断路器。'
      })
    }
  }

  // 3. PoE 交换机功率超载与非 PoE 设备告警
  for (const dev of devices) {
    if (dev.snapshot.portCount > 0 || dev.symbolCode === 'NET_BOX' || dev.symbolCode === 'NET_SWITCH_POE') {
      const poe = evaluateSwitchPoeBudget(dev, networkLinks)
      if (poe.isPoeOverloaded || poe.isPortExceeded || poe.duplicatePorts.length > 0) {
        issues.push({
          id: `audit-poe-${dev.id}`,
          severity: 'error',
          category: '电路安全',
          title: `${dev.deviceCode} (${dev.label}) PoE 供电/端口异常`,
          detail: poe.warnings.join('；'),
          suggestion: '请升级更高 PoE 总预算的交换机、补充端口或分配独立直流电源。',
          deviceId: dev.id
        })
      }
    }
  }

  // 4. 大功率电器独立 4mm² 专线核查
  const dedicatedNeedSymbols = new Set([
    'SKT_16A',
    'WATER_HEATER_ELEC',
    'APP_OVEN',
    'HVAC_INDOOR',
    'APP_DRYER',
    'APP_YUBA'
  ])
  for (const dev of devices) {
    if (!dedicatedNeedSymbols.has(dev.symbolCode)) continue
    const runs = cableRuns.filter((r) => r.toDeviceId === dev.id || r.fromDeviceId === dev.id)
    const hasHeavyWire = runs.some((r) => /4|6|10|16/.test(r.cableSpec))
    if (runs.length > 0 && !hasHeavyWire) {
      issues.push({
        id: `audit-heavy-${dev.id}`,
        severity: 'warning',
        category: '电路安全',
        title: `大功率点位 ${dev.deviceCode} (${dev.label}) 未见 ≥4mm² 专线`,
        detail: `该点位当前连接的强电线规格为 ${runs.map((r) => r.cableSpec).join('、')}，长期满负荷易发热。`,
        suggestion: '建议改用 BV-3x4mm²（或风管机 BV-3x6mm²）独立专线直连强电箱漏保回路。',
        deviceId: dev.id
      })
    }
  }

  // 5. 孤儿灯具（无任何开关控灯）& 开关超键检查
  for (const dev of devices) {
    const isControlledLight =
      dev.snapshot.category === 'light' &&
      dev.symbolCode !== 'LT_DRIVER' &&
      dev.symbolCode !== 'LT_NIGHT'
    if (isControlledLight) {
      const hasSwitch = switchBindings.some((b) => b.targetDeviceId === dev.id)
      const hasSmartCtrl = workspace.smartLinkages.some((l) => l.targetDeviceId === dev.id)
      if (!hasSwitch && !hasSmartCtrl) {
        issues.push({
          id: `audit-orphan-light-${dev.id}`,
          severity: 'warning',
          category: '智能联动',
          title: `灯具 ${dev.deviceCode} (${dev.label}) 尚未关联控制开关`,
          detail: '施工现场如果不清楚由哪路开关或驱动器控制，容易遗漏控制线或回路编号。',
          suggestion: '使用左侧「控灯连线」点击对应开关面板再点该灯具建立关系，或在属性栏补充绑定。',
          deviceId: dev.id
        })
      }
    }

    if (dev.snapshot.category === 'switch') {
      const cap = switchGangCapacity(dev.symbolCode)
      const boundGangs = new Set(
        switchBindings
          .filter((b) => b.switchDeviceId === dev.id)
          .map((b) => b.gangIndex)
      )
      if (boundGangs.size > cap) {
        issues.push({
          id: `audit-gang-${dev.id}`,
          severity: 'error',
          category: '智能联动',
          title: `开关 ${dev.deviceCode} 绑定按键数(${boundGangs.size})超出面板键位数(${cap}键)`,
          detail: `当前面板为 ${dev.symbolCode}（物理 ${cap} 键），但控制记录已占用 ${boundGangs.size} 个按键。`,
          suggestion: '请更换多位开关面板或将多余灯路合并到同一按键回路。',
          deviceId: dev.id
        })
      }
    }
  }

  // 6. 电动窗帘周边电源核查
  const powerPoints = devices.filter(
    (d) =>
      d.symbolCode === 'SKT_CURTAIN' ||
      d.symbolCode === 'SKT_5PIN' ||
      d.symbolCode === 'SKT_5PIN_SW'
  )
  for (const dev of devices) {
    if (dev.symbolCode === 'CUR_TRACK' || dev.symbolCode === 'CUR_ROLLER') {
      const hasNearbyPower =
        powerPoints.some(
          (p) =>
            distanceMm(
              { xMm: dev.positionXMm, yMm: dev.positionYMm },
              { xMm: p.positionXMm, yMm: p.positionYMm }
            ) <= 1800
        ) || cableRuns.some((r) => r.cableKind === 'power' && (r.toDeviceId === dev.id || r.fromDeviceId === dev.id))

      if (!hasNearbyPower) {
        issues.push({
          id: `audit-curtain-${dev.id}`,
          severity: 'warning',
          category: '智能联动',
          title: `电动窗帘 ${dev.deviceCode} 附近未发现预留电源插座`,
          detail: '电机位置（距离 1.8m 内）未放置窗帘电源插座或引出强电走线。',
          suggestion: '请在窗帘盒端头补充「电动窗帘专用插座 (SKT_CURTAIN)」并备注单轨盒宽≥180mm/双轨≥250mm。',
          deviceId: dev.id
        })
      }
    }
  }

  // 7. 网关覆盖、零火线提醒与有线弱电断链检查
  const hasZigbeeOrBle = devices.some((d) =>
    /zigbee|ble|mesh|matter/i.test(d.snapshot.protocol)
  )
  const hasGateway = devices.some(
    (d) => d.symbolCode === 'GW_HUB' || d.symbolCode === 'SW_SCREEN'
  )
  if (hasZigbeeOrBle && !hasGateway) {
    issues.push({
      id: 'audit-missing-gw',
      severity: 'error',
      category: '智能联动',
      title: '本层已布置 Zigbee / BLE Mesh 智能设备，但缺少多模智能网关 (GW_HUB)',
      detail: '没有本地中枢网关或中控网关屏时，智能开关与传感器无法组建本地自动化闭环。',
      suggestion: '请在客厅或弱电箱附近放置至少 1 台「智能家居多模网关 (GW_HUB)」。'
    })
  }

  for (const dev of devices) {
    if (
      dev.symbolCode === 'NET_AP_CEIL' ||
      dev.symbolCode === 'NET_AP_WALL' ||
      dev.symbolCode === 'SEC_CAM' ||
      dev.symbolCode === 'APP_TV_WALL'
    ) {
      const hasWeakWire =
        networkLinks.some((l) => l.downlinkDeviceId === dev.id) ||
        cableRuns.some((r) => r.cableKind === 'weak' && (r.toDeviceId === dev.id || r.fromDeviceId === dev.id))
      if (!hasWeakWire) {
        issues.push({
          id: `audit-weak-orphan-${dev.id}`,
          severity: 'warning',
          category: '点位规范',
          title: `弱电终端 ${dev.deviceCode} (${dev.label}) 尚未连接至弱电箱/交换机`,
          detail: '未检测到指向该点位的 Cat6A 网线路径或 PoE 端口绑定。',
          suggestion: '请用「弱电走线」工具将其连接至弱电箱/PoE交换机，避免木工封板漏放网线。',
          deviceId: dev.id
        })
      }
    }
  }

  // 8. 厨卫湿区规范与未分区检查
  const bathrooms = rooms.filter((r) => r.roomType === 'bathroom')
  for (const bath of bathrooms) {
    const bathDevices = devices.filter((d) => resolveDeviceRoom(d, rooms)?.id === bath.id)
    const hasLeb = bathDevices.some((d) => d.symbolCode === 'LEB_BOX')
    if (bathDevices.length > 0 && !hasLeb) {
      issues.push({
        id: `audit-bath-leb-${bath.id}`,
        severity: 'info',
        category: '水暖湿区',
        title: `卫生间「${bath.name}」建议标注局部等电位端子箱 (LEB_BOX)`,
        detail: '依据 GB 50096 住宅规范，洗浴区应核对局部等电位联结盒位置并保持可检修。',
        suggestion: '在台盆下方或马桶旁放置 1 个「局部等电位端子箱 (LEB_BOX)」。',
        deviceId: bathDevices[0]?.id
      })
    }
    const bareSocket = bathDevices.find((d) => d.symbolCode === 'SKT_5PIN')
    if (bareSocket) {
      issues.push({
        id: `audit-bath-skt-${bareSocket.id}`,
        severity: 'warning',
        category: '水暖湿区',
        title: `卫生间「${bath.name}」中的 ${bareSocket.deviceCode} 使用了普通五孔而非防溅插座`,
        detail: '潮湿卫生间使用无盖五孔插座存在水汽凝露触电风险。',
        suggestion: '建议替换为「带防溅盒五孔 (SKT_SPLASH)」或「智能马桶防溅 (SKT_TOILET)」。',
        deviceId: bareSocket.id
      })
    }
  }

  const unassignedCount = devices.filter((d) => !resolveDeviceRoom(d, rooms)).length
  if (rooms.length > 0 && unassignedCount > 0) {
    issues.push({
      id: 'audit-unassigned-room',
      severity: 'info',
      category: '点位规范',
      title: `有 ${unassignedCount} 台设备当前未落入任何房间分区内`,
      detail: '未分区的设备在按房间汇总清点与出图分室统计时会归入“公共/未分区”。',
      suggestion: '可将设备微调移入对应房间轮廓内，或补充绘制房间边界。'
    })
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length
  const warningCount = issues.filter((i) => i.severity === 'warning').length
  const infoCount = issues.filter((i) => i.severity === 'info').length
  const penalty = errorCount * 15 + warningCount * 6 + infoCount * 2
  const score = Math.max(0, Math.min(100, 100 - penalty))

  return {
    floorName: workspace.floor.name,
    score,
    errorCount,
    warningCount,
    infoCount,
    issues
  }
}
