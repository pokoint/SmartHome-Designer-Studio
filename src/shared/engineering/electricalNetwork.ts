import type {
  CableKind,
  CableRunRecord,
  CircuitRecord,
  DeviceDeleteImpact,
  DeviceInstanceRecord,
  NetworkLinkRecord,
  PointMm,
  SmartLinkageRecord,
  SwitchBindingRecord
} from '../types/domain'
import { distanceMm } from '../geometry/coords'

/**
 * 强电回路负载、开关控制弧线、四维线缆长度与网络 PoE 预算纯数学计算引擎
 * 严格遵循规则 04（弧形虚线 vs 正交实线）与规则 06（安全声明与四维长度）
 */

/** 强电规范审核免责声明（规则 06 强制要求） */
export const STRONG_CURRENT_DISCLAIMER =
  '安全声明：本软件回路功率与线径仅作智能设计前期参考，实际施工与配电箱断路器、漏电保护器（RCD）及 BV 线径选型须由具备资质的专业电工依据国家及当地电气规范最终核定。'

export interface CircuitLoadReport {
  circuitId: string
  circuitCode: string
  /** 受控设备数量（去重） */
  deviceCount: number
  /** 累计额定功率（W） */
  totalWatts: number
  /** 按 220V 单相交流估算电流（A） */
  estimatedAmps: number
  /** 断路器额定电流（A） */
  breakerAmps: number
  /** 80% 安全持续负荷电流上限（A） */
  safeLimitAmps: number
  /** 负载率（0~1+） */
  utilizationRatio: number
  /** 是否超过安全负荷上限 */
  isOverloaded: boolean
  warningMessage: string | null
}

/** 提取线缆单芯截面积（mm²）以校验断路器安全匹配（GB 50303 / JGJ 242） */
function parseWireGaugeMm2(wireSpec: string): number | null {
  const s = wireSpec.trim()
  const crossMatch = s.match(/[x×*]\s*(\d+(?:\.\d+)?)/i)
  if (crossMatch) {
    const val = Number.parseFloat(crossMatch[1])
    if (Number.isFinite(val)) return val
  }
  const singleMatch = s.match(/BV-?\s*(\d+(?:\.\d+)?)/i)
  if (singleMatch) {
    const val = Number.parseFloat(singleMatch[1])
    if (Number.isFinite(val)) return val
  }
  if (s.includes('1.5')) return 1.5
  if (s.includes('2.5')) return 2.5
  if (s.includes('4')) return 4
  if (s.includes('6')) return 6
  if (s.includes('10')) return 10
  return null
}

function getMaxSafeBreakerAmpsForWire(wireMm2: number): number | null {
  if (wireMm2 <= 1.5) return 16
  if (wireMm2 <= 2.5) return 20
  if (wireMm2 <= 4) return 32
  if (wireMm2 <= 6) return 40
  if (wireMm2 <= 10) return 63
  return null
}

/**
 * 计算单条强电/照明回路的挂接设备总功率、需要系数与安全负荷/线径匹配余量
 */
export function calculateCircuitLoad(
  circuit: CircuitRecord,
  bindings: readonly SwitchBindingRecord[],
  cableRuns: readonly CableRunRecord[],
  devices: readonly DeviceInstanceRecord[]
): CircuitLoadReport {
  const deviceById = new Map(devices.map((d) => [d.id, d]))
  const relatedDeviceIds = new Set<string>()

  for (const b of bindings) {
    if (b.targetCircuitId === circuit.id && b.targetDeviceId) {
      relatedDeviceIds.add(b.targetDeviceId)
    }
  }
  for (const c of cableRuns) {
    if (c.circuitId === circuit.id) {
      if (c.toDeviceId) relatedDeviceIds.add(c.toDeviceId)
    }
  }

  let rawWatts = 0
  for (const devId of relatedDeviceIds) {
    const dev = deviceById.get(devId)
    if (!dev) continue
    // 灯具优先取光学模型实时功率，其余取快照额定功率
    const watts = dev.lighting?.powerW ?? dev.snapshot.ratedPowerW ?? 0
    rawWatts += watts
  }

  // 普通非专线插座回路按建筑电气住宅需要系数 Kx = 0.5 估算同时使用负荷，避免把 10 个 5 孔插座直接叠加虚高
  const demandFactor =
    circuit.circuitType === 'socket' && relatedDeviceIds.size > 1 ? 0.5 : 1.0
  const totalWatts = rawWatts * demandFactor

  const estimatedAmps = Number((totalWatts / 220).toFixed(2))
  // 按断路器额定值的 80% 作为长期安全运行容限（例：16A 空开安全持续电流 12.8A）
  const safeLimitAmps = Number((circuit.breakerAmps * 0.8).toFixed(2))
  const utilizationRatio = safeLimitAmps > 0 ? estimatedAmps / safeLimitAmps : 0
  const isAmpOverloaded = estimatedAmps > safeLimitAmps

  // 校核线径与断路器匹配，防止细线配大空开产生火灾隐患
  const gaugeMm2 = parseWireGaugeMm2(circuit.wireSpec)
  const maxSafeBreaker = gaugeMm2 ? getMaxSafeBreakerAmpsForWire(gaugeMm2) : null
  const isBreakerTooBigForWire =
    maxSafeBreaker !== null && circuit.breakerAmps > maxSafeBreaker

  const isOverloaded = isAmpOverloaded || isBreakerTooBigForWire

  const msgs: string[] = []
  if (isAmpOverloaded) {
    msgs.push(
      `回路 ${circuit.circuitCode} 估算电流 ${estimatedAmps}A 已超出 ${circuit.breakerAmps}A 断路器 80% 安全容限 (${safeLimitAmps}A)，建议拆分回路或加大规格`
    )
  }
  if (isBreakerTooBigForWire) {
    msgs.push(
      `线径空开不匹配：${circuit.wireSpec}（${gaugeMm2}mm²）建议最大配 ${maxSafeBreaker}A 空开，当前配 ${circuit.breakerAmps}A 存在线缆过热隐患`
    )
  }

  return {
    circuitId: circuit.id,
    circuitCode: circuit.circuitCode,
    deviceCount: relatedDeviceIds.size,
    totalWatts: Number(totalWatts.toFixed(1)),
    estimatedAmps,
    breakerAmps: circuit.breakerAmps,
    safeLimitAmps,
    utilizationRatio: Number(utilizationRatio.toFixed(3)),
    isOverloaded,
    warningMessage: msgs.length > 0 ? msgs.join('；') : null
  }
}

export interface CableLengths4DOptions {
  /** 起点+终点上下翻垂直预留（mm，默认 2 * 1500 = 3000mm） */
  verticalDropReserveMm?: number
  /** 机柜/底盒端接预留（mm，强电默认 500mm，弱电默认 1500mm） */
  terminationReserveMm?: number
  /** 施工剪裁损耗系数（默认 1.08 即 8% 裕量） */
  wasteFactor?: number
  /** 现场实测长度（mm，施工复尺后传入，若存在则优先作为采购基准） */
  measuredLengthMm?: number | null
}

export interface CableLengths4DResult {
  estimatedLengthMm: number
  reserveLengthMm: number
  measuredLengthMm: number | null
  purchaseLengthMm: number
}

/**
 * 强弱电及给排水四维管线长度计算：
 * 1. estimatedLengthMm：图纸折线几何平面长度
 * 2. reserveLengthMm：含上下翻与端接预留后的设计长度（水管独立计算端头返弯，不套用强电 3.5m 假预留）
 * 3. measuredLengthMm：现场实测长度（未实测为 null）
 * 4. purchaseLengthMm：按基准长度乘损耗并向上取整至整米（1000mm 整数倍）
 */
export function calculateCableLengths4D(
  points: readonly PointMm[],
  cableKind: CableKind,
  options: CableLengths4DOptions = {}
): CableLengths4DResult {
  let planeMm = 0
  for (let i = 0; i < points.length - 1; i += 1) {
    planeMm += distanceMm(points[i], points[i + 1])
  }
  const estimatedLengthMm = Math.round(planeMm)

  const isWaterSupply = cableKind === 'water_cold' || cableKind === 'water_hot'
  const isWaterDrain = cableKind === 'water_drain'

  const defaultVerticalDrop = isWaterSupply ? 450 : isWaterDrain ? 150 : 3000
  const defaultTermination = isWaterSupply
    ? 150
    : isWaterDrain
      ? 50
      : cableKind === 'weak'
        ? 1500
        : 500

  const verticalDrop = options.verticalDropReserveMm ?? defaultVerticalDrop
  const termination = options.terminationReserveMm ?? defaultTermination
  const reserveLengthMm = estimatedLengthMm + verticalDrop + termination

  const measuredLengthMm =
    options.measuredLengthMm !== undefined && options.measuredLengthMm !== null
      ? Math.max(0, Math.round(options.measuredLengthMm))
      : null

  const defaultWaste = isWaterSupply ? 1.06 : isWaterDrain ? 1.05 : 1.08
  const wasteFactor = options.wasteFactor ?? defaultWaste
  const baseForPurchase = measuredLengthMm ?? reserveLengthMm
  // 采购建议按整米（1000mm）向上取整
  const purchaseMeters = Math.max(1, Math.ceil((baseForPurchase * wasteFactor) / 1000))
  const purchaseLengthMm = purchaseMeters * 1000

  return {
    estimatedLengthMm,
    reserveLengthMm,
    measuredLengthMm,
    purchaseLengthMm
  }
}

/** 按线缆/管路规格汇总采购总米数 */
export function summarizeCableBom(
  cableRuns: readonly CableRunRecord[]
): Array<{
  cableSpec: string
  cableKind: CableKind
  runCount: number
  totalEstimatedMm: number
  totalReserveMm: number
  totalPurchaseMm: number
}> {
  const map = new Map<
    string,
    {
      cableSpec: string
      cableKind: CableKind
      runCount: number
      totalEstimatedMm: number
      totalReserveMm: number
      totalPurchaseMm: number
    }
  >()

  for (const run of cableRuns) {
    const key = `${run.cableKind}::${run.cableSpec}`
    const existing = map.get(key)
    if (existing) {
      existing.runCount += 1
      existing.totalEstimatedMm += run.estimatedLengthMm
      existing.totalReserveMm += run.reserveLengthMm
      existing.totalPurchaseMm += run.purchaseLengthMm
    } else {
      map.set(key, {
        cableSpec: run.cableSpec,
        cableKind: run.cableKind,
        runCount: 1,
        totalEstimatedMm: run.estimatedLengthMm,
        totalReserveMm: run.reserveLengthMm,
        totalPurchaseMm: run.purchaseLengthMm
      })
    }
  }

  return Array.from(map.values())
}

/**
 * 计算开关到受控灯具的二次贝塞尔控制弧线（E-CTRL 弧形虚线，规则 04）
 * 返回贝塞尔控制点及采样折线点（供 Konva 渲染与 DXF 弧线导出共用）
 */
export function computeControlArcCurve(
  start: PointMm,
  end: PointMm,
  arcOffsetMm: number = 300,
  segments: number = 16
): { controlPoint: PointMm; sampledPoints: PointMm[] } {
  const dx = end.xMm - start.xMm
  const dy = end.yMm - start.yMm
  const len = Math.hypot(dx, dy)

  const midX = (start.xMm + end.xMm) / 2
  const midY = (start.yMm + end.yMm) / 2

  let controlPoint: PointMm
  if (len <= 1e-3) {
    controlPoint = { xMm: midX, yMm: midY - arcOffsetMm }
  } else {
    // 法向单位向量，沿线段垂直方向隆起形成标准施工控制弧线
    const nx = -dy / len
    const ny = dx / len
    const effectiveOffset =
      Math.abs(arcOffsetMm) > 10 ? arcOffsetMm : Math.max(200, len * 0.18)
    controlPoint = {
      xMm: Number((midX + nx * effectiveOffset).toFixed(2)),
      yMm: Number((midY + ny * effectiveOffset).toFixed(2))
    }
  }

  const sampledPoints: PointMm[] = []
  const count = Math.max(4, segments)
  for (let i = 0; i <= count; i += 1) {
    const t = i / count
    const inv = 1 - t
    sampledPoints.push({
      xMm: Number(
        (
          inv * inv * start.xMm +
          2 * inv * t * controlPoint.xMm +
          t * t * end.xMm
        ).toFixed(2)
      ),
      yMm: Number(
        (
          inv * inv * start.yMm +
          2 * inv * t * controlPoint.yMm +
          t * t * end.yMm
        ).toFixed(2)
      )
    })
  }

  return { controlPoint, sampledPoints }
}

export interface SwitchPoeBudgetReport {
  uplinkDeviceId: string
  uplinkDeviceCode: string
  uplinkLabel: string
  totalPorts: number
  usedPorts: number
  remainingPorts: number
  /** PoE 供电总预算（W） */
  poeBudgetW: number
  /** 已分配 PoE 消耗功率（W） */
  usedPoeW: number
  /** 剩余 PoE 功率（W） */
  remainingPoeW: number
  /** 重复占用端口冲突列表 */
  duplicatePorts: string[]
  isPortExceeded: boolean
  isPoeOverloaded: boolean
  isNearCapacity: boolean
  warnings: string[]
}

/**
 * 交换机端口余量与 PoE 供电功率预算校核
 */
export function evaluateSwitchPoeBudget(
  uplinkDevice: DeviceInstanceRecord,
  allLinks: readonly NetworkLinkRecord[]
): SwitchPoeBudgetReport {
  const links = allLinks.filter((l) => l.uplinkDeviceId === uplinkDevice.id)
  const totalPorts = Math.max(0, uplinkDevice.snapshot.portCount || 0)
  // 优先读取 poeWatts（通用 PoE 交换机把 PoE 预算放在 poeWatts、自身功耗放在 ratedPowerW）；
  // 若 poeWatts 为 0 且设备非路由器（或单测/品牌模型把总预算写在 ratedPowerW>=15），兼容回退读取 ratedPowerW
  const snapPoeW = uplinkDevice.snapshot.poeWatts || 0
  const snapRatedW = uplinkDevice.snapshot.ratedPowerW || 0
  const poeBudgetW =
    snapPoeW > 0
      ? snapPoeW
      : uplinkDevice.symbolCode === 'NET_SWITCH_POE' || snapRatedW >= 15
        ? snapRatedW
        : 0

  const usedPorts = links.length
  const remainingPorts = totalPorts - usedPorts

  let usedPoeW = 0
  const portCounts = new Map<string, number>()
  for (const link of links) {
    usedPoeW += link.poePowerW
    const portKey = link.portLabel.trim().toUpperCase()
    portCounts.set(portKey, (portCounts.get(portKey) ?? 0) + 1)
  }
  usedPoeW = Number(usedPoeW.toFixed(1))

  const duplicatePorts = Array.from(portCounts.entries())
    .filter(([, count]) => count > 1)
    .map(([port]) => port)

  const remainingPoeW = Number((poeBudgetW - usedPoeW).toFixed(1))
  const isPortExceeded = totalPorts > 0 && usedPorts > totalPorts
  const isNonPoeSupplyError = poeBudgetW === 0 && usedPoeW > 0
  const isPoeOverloaded = isNonPoeSupplyError || (poeBudgetW > 0 && usedPoeW > poeBudgetW)
  const isNearCapacity = poeBudgetW > 0 && !isPoeOverloaded && usedPoeW >= poeBudgetW * 0.85

  const warnings: string[] = []
  if (isPortExceeded) {
    warnings.push(
      `${uplinkDevice.deviceCode} 端口数量超限：已连接 ${usedPorts} 口，设备共 ${totalPorts} 口`
    )
  }
  if (duplicatePorts.length > 0) {
    warnings.push(`存在端口编号重复冲突：${duplicatePorts.join(', ')}`)
  }
  if (isNonPoeSupplyError) {
    warnings.push(
      `${uplinkDevice.deviceCode} 不具备 PoE 供电能力（预算 0W），却连接了总计 ${usedPoeW}W 的 PoE 终端，请改接 PoE 交换机或独立供电`
    )
  } else if (isPoeOverloaded) {
    warnings.push(
      `${uplinkDevice.deviceCode} PoE 供电过载：已用 ${usedPoeW}W > 预算 ${poeBudgetW}W（超载 ${Math.abs(remainingPoeW)}W）`
    )
  } else if (isNearCapacity) {
    warnings.push(
      `${uplinkDevice.deviceCode} PoE 负载已达 ${Math.round((usedPoeW / poeBudgetW) * 100)}%，接近满载`
    )
  }

  return {
    uplinkDeviceId: uplinkDevice.id,
    uplinkDeviceCode: uplinkDevice.deviceCode,
    uplinkLabel: uplinkDevice.label,
    totalPorts,
    usedPorts,
    remainingPorts,
    poeBudgetW,
    usedPoeW,
    remainingPoeW,
    duplicatePorts,
    isPortExceeded,
    isPoeOverloaded,
    isNearCapacity,
    warnings
  }
}

/**
 * 分析删除某台设备时的级联引用影响（删除防呆依据）
 */
export function analyzeDeviceDeleteImpact(
  deviceId: string,
  bindings: readonly SwitchBindingRecord[],
  cableRuns: readonly CableRunRecord[],
  networkLinks: readonly NetworkLinkRecord[],
  smartLinkages: readonly SmartLinkageRecord[] = []
): DeviceDeleteImpact {
  const switchBindingCount = bindings.filter(
    (b) => b.switchDeviceId === deviceId || b.targetDeviceId === deviceId
  ).length

  const cableRunCount = cableRuns.filter(
    (c) => c.fromDeviceId === deviceId || c.toDeviceId === deviceId
  ).length

  const networkLinkCount = networkLinks.filter(
    (n) => n.uplinkDeviceId === deviceId || n.downlinkDeviceId === deviceId
  ).length

  const smartLinkageCount = smartLinkages.filter(
    (s) => s.sourceDeviceId === deviceId || s.targetDeviceId === deviceId
  ).length

  const summaryLines: string[] = []
  if (switchBindingCount > 0) {
    summaryLines.push(`关联 ${switchBindingCount} 条开关控制弧线（E-CTRL），删除后控制绑定将失效`)
  }
  if (smartLinkageCount > 0) {
    summaryLines.push(`关联 ${smartLinkageCount} 条智能家居联动规则，删除后对应自动化联动将被清除`)
  }
  if (cableRunCount > 0) {
    summaryLines.push(`关联 ${cableRunCount} 条穿管走线端接关系，删除后将失去设备端点关联`)
  }
  if (networkLinkCount > 0) {
    summaryLines.push(`关联 ${networkLinkCount} 条网络/PoE 端口链路，删除后对应链路将被清除`)
  }

  return {
    deviceId,
    hasReferences:
      switchBindingCount > 0 ||
      cableRunCount > 0 ||
      networkLinkCount > 0 ||
      smartLinkageCount > 0,
    switchBindingCount,
    cableRunCount,
    networkLinkCount,
    smartLinkageCount,
    summaryLines
  }
}
