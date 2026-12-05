import { getGbSymbol } from '../symbols/gbCatalog'
import type {
  CableKind,
  DeviceInstanceRecord,
  FloorWorkspaceData,
  SmartLinkageRecord,
  SwitchBindingRecord
} from '../types/domain'

/**
 * 水电材料、开槽长度与“一管几线”标准算量引擎（纯 TypeScript）
 * - 依据 GB 50303 规范自动折算：PVC 线管规格、单管内穿线数量、100m/卷电线与 4m/根 PVC 管采购量
 * - 自动汇总墙面立管开槽、地面水平开槽、86 底盒与水路上下水点位数量
 * - 生成每台设备「控谁 / 联谁」直读关系短签，同步显示于图纸与导出 PDF/SVG
 */

export interface ConduitRuleInfo {
  /** PVC 穿线管规格（如 PVC20 / PVC25） */
  conduitSpec: string
  /** 一管内穿几根导线（如 3 根 = L + N + PE） */
  wiresPerConduit: number
  /** 工人直读短描述（如 PVC20 1管3线） */
  label: string
}

export interface MaterialWireBomRow {
  cableSpec: string
  cableKind: CableKind
  conduitSpec: string
  wiresPerConduit: number
  conduitRuleLabel: string
  /** 分色采购说明（如 强电 3 芯分红火线/蓝零线/黄绿地线） */
  colorRollDetail: string
  runCount: number
  estimatedMeters: number
  reserveMeters: number
  purchaseConduitMeters: number
  conduitSticks4m: number
  totalWireMeters: number
  wireRolls100m: number
}

export interface DeviceBomSummaryRow {
  symbolCode: string
  symbolName: string
  category: string
  brandName: string
  modelName: string
  installHeightMm: number
  quantity: number
  deviceCodes: string[]
  needsBackBox: boolean
  unitPriceCny: number
  subtotalCny: number
}

export interface SlotAndAccessorySummary {
  /** 强电墙面立管开槽总长（m） */
  powerWallChaseMeters: number
  /** 弱电墙面立管开槽总长（m） */
  weakWallChaseMeters: number
  /** 强电水平地面开槽/敷设参考长（m） */
  powerFloorMeters: number
  /** 弱电水平地面开槽/敷设参考长（m） */
  weakFloorMeters: number
  /** 给排水管路估算参考总长（m，冷/热/排水） */
  waterPipeMeters: number
  /** 合计开槽工程量参考（m） */
  totalChaseMeters: number
  /** 86 型底盒总数（开关+插座+面板+温控） */
  box86Count: number
  /** 强/弱电暗装箱（AL/TD）数量 */
  distributionBoxCount: number
  /** 冷热水给水/热水器水路点位数 */
  waterSupplyPointCount: number
  /** 地漏/下水排水点位数 */
  waterDrainPointCount: number
}

export interface RelationTableRow {
  floorName: string
  kind: '控灯关系' | '智能联动'
  sourceCode: string
  sourceName: string
  targetCode: string
  targetName: string
  detail: string
}

export interface HydropowerBomReport {
  wireRows: MaterialWireBomRow[]
  deviceRows: DeviceBomSummaryRow[]
  slotSummary: SlotAndAccessorySummary
  relations: RelationTableRow[]
  totalDeviceCount: number
  totalBudgetCny: number
}

/**
 * 解析线缆与水路管径规格对应的一管几线规则（GB 50303：电线总截面积 <= 管内截面积 40%）
 */
export function describeConduitRule(
  cableSpec: string,
  cableKind: CableKind
): ConduitRuleInfo {
  const upper = cableSpec.trim().toUpperCase()
  if (cableKind === 'water_cold') {
    const spec = upper.includes('DN25') ? 'PPR-DN25/20' : 'PPR-DN20'
    return {
      conduitSpec: spec,
      wiresPerConduit: 1,
      label: `${spec} · 冷水给水管`
    }
  }
  if (cableKind === 'water_hot') {
    return {
      conduitSpec: 'PPR-DN20保温',
      wiresPerConduit: 1,
      label: 'PPR DN20 · 热水保温管'
    }
  }
  if (cableKind === 'water_drain') {
    const spec = upper.includes('110') ? 'PVC-DN110' : upper.includes('75') ? 'PVC-DN75' : 'PVC-DN50'
    return {
      conduitSpec: spec,
      wiresPerConduit: 1,
      label: `${spec} · 排水管`
    }
  }
  if (upper.includes('RVH') || upper.includes('音箱')) {
    return {
      conduitSpec: 'PVC20',
      wiresPerConduit: 2,
      label: 'PVC20 · 1管2线(音频线)'
    }
  }
  if (cableKind === 'weak' || upper.includes('CAT') || upper.includes('FIBER') || upper.includes('光纤')) {
    return {
      conduitSpec: 'PVC20',
      wiresPerConduit: 1,
      label: 'PVC20 · 1管1线(弱电单穿)'
    }
  }

  // 精确匹配芯数与截面（例如 BV-3x16 / BV-3x6 / BV-3x4 / BV-3x2.5 / BV-2x1.5 / BV-4x1.5）
  const matchSpec = upper.match(/(\d+)\s*[X×*]\s*(\d+(?:\.\d+)?)/)
  const wires = matchSpec ? Math.max(1, Number.parseInt(matchSpec[1], 10)) : 3
  const gauge = matchSpec ? Number.parseFloat(matchSpec[2]) : null

  if (gauge !== null && gauge >= 10) {
    return {
      conduitSpec: 'PVC32',
      wiresPerConduit: wires,
      label: `PVC32 · 1管${wires}线(${gauge}²入户主干)`
    }
  }
  if (gauge !== null && gauge >= 6) {
    return {
      conduitSpec: 'PVC25',
      wiresPerConduit: wires,
      label: `PVC25 · 1管${wires}线(6²大功率)`
    }
  }
  if (gauge !== null && gauge >= 4) {
    return {
      conduitSpec: wires >= 4 ? 'PVC25' : 'PVC20/25',
      wiresPerConduit: wires,
      label: `${wires >= 4 ? 'PVC25' : 'PVC20/25'} · 1管${wires}线(4²专线)`
    }
  }
  if ((gauge !== null && gauge <= 1.5) || upper.includes('1.5')) {
    const conduit = wires >= 5 ? 'PVC25' : 'PVC20'
    return {
      conduitSpec: conduit,
      wiresPerConduit: wires,
      label: `${conduit} · 1管${wires}线(控制/照明)`
    }
  }
  return {
    conduitSpec: wires >= 4 ? 'PVC25' : 'PVC20',
    wiresPerConduit: wires,
    label: `${wires >= 4 ? 'PVC25' : 'PVC20'} · 1管${wires}线`
  }
}

/**
 * 汇总跨楼层的完整水电材料清单、开槽工程量、一管几线与控灯/联动对照表
 */
export function calculateHydropowerBom(
  workspaces: readonly FloorWorkspaceData[]
): HydropowerBomReport {
  const wireMap = new Map<
    string,
    {
      cableSpec: string
      cableKind: CableKind
      runCount: number
      estMm: number
      resMm: number
      purMm: number
    }
  >()

  const devGroupMap = new Map<string, DeviceBomSummaryRow>()
  const relations: RelationTableRow[] = []

  let powerWallChaseMm = 0
  let weakWallChaseMm = 0
  let powerFloorMm = 0
  let weakFloorMm = 0
  let waterPipeMm = 0
  let box86Count = 0
  let distributionBoxCount = 0
  let waterSupplyPointCount = 0
  let waterDrainPointCount = 0
  let totalDeviceCount = 0
  let totalBudgetCny = 0

  for (const ws of workspaces) {
    const devById = new Map(ws.devices.map((d) => [d.id, d]))
    const ceilingMm = ws.floor.ceilingHeightMm || 2600

    for (const run of ws.cableRuns) {
      const key = `${run.cableKind}:${run.cableSpec}`
      const cur = wireMap.get(key) ?? {
        cableSpec: run.cableSpec,
        cableKind: run.cableKind,
        runCount: 0,
        estMm: 0,
        resMm: 0,
        purMm: 0
      }
      cur.runCount += 1
      cur.estMm += run.estimatedLengthMm
      cur.resMm += run.reserveLengthMm
      cur.purMm += run.purchaseLengthMm
      wireMap.set(key, cur)

      if (run.cableKind === 'weak') {
        weakFloorMm += run.estimatedLengthMm
      } else if (
        run.cableKind === 'water_cold' ||
        run.cableKind === 'water_hot' ||
        run.cableKind === 'water_drain'
      ) {
        waterPipeMm += run.estimatedLengthMm
      } else {
        powerFloorMm += run.estimatedLengthMm
      }
    }

    for (const dev of ws.devices) {
      totalDeviceCount += 1
      const spec = getGbSymbol(dev.symbolCode)
      const price = dev.snapshot.unitPriceCny || 0
      totalBudgetCny += price

      // 无线电池传感器 / 贴墙无线开关无需墙面混凝土开槽与 86 底盒
      const isWirelessBattery =
        (dev.symbolCode === 'SEN_DOOR' ||
          dev.symbolCode === 'SEN_PIR' ||
          dev.symbolCode === 'SEN_TEMP' ||
          dev.symbolCode === 'SEN_WATER' ||
          dev.symbolCode === 'SEC_LOCK' ||
          dev.symbolCode === 'SW_SCENE') &&
        /battery|无线|锂电|干电池/i.test(dev.snapshot.powerMode || '')

      const isCeiling = dev.installHeightMm >= ceilingMm - 250
      const isWallPoint =
        !isCeiling &&
        !isWirelessBattery &&
        dev.symbolCode !== 'SKT_FLOOR' &&
        dev.symbolCode !== 'WATER_DRAIN'
      const needsBackBox =
        !isWirelessBattery &&
        (spec.category === 'switch' ||
          spec.category === 'socket' ||
          dev.symbolCode === 'NET_AP_WALL' ||
          dev.symbolCode === 'SEC_INTERCOM')
      const isDistBox = dev.symbolCode === 'PWR_BOX' || dev.symbolCode === 'NET_BOX'

      if (isDistBox) {
        distributionBoxCount += 1
      } else if (needsBackBox) {
        box86Count += 1
      }

      if (isWallPoint) {
        // 立管走顶时开槽长度约 (吊顶高 - 安装高度)，走地插座约安装高度本身
        const chaseMm =
          dev.installHeightMm <= 600
            ? Math.max(300, dev.installHeightMm)
            : Math.max(400, ceilingMm - dev.installHeightMm)
        const isPurePlumbing =
          dev.symbolCode === 'WATER_COLD_HOT' ||
          dev.symbolCode === 'WATER_COLD_ONLY' ||
          dev.symbolCode === 'WATER_VALVE_MAIN' ||
          dev.symbolCode === 'HVAC_MANIFOLD'
        if (spec.defaultLayerCode === 'E-WEAK') {
          weakWallChaseMm += chaseMm
        } else if (!isPurePlumbing) {
          powerWallChaseMm += chaseMm
        }
      }

      if (dev.symbolCode === 'WATER_COLD_HOT') {
        waterSupplyPointCount += 2 // 冷水 + 热水共 2 处水口/角阀
      } else if (
        dev.symbolCode === 'WATER_COLD_ONLY' ||
        dev.symbolCode === 'WATER_HEATER_GAS' ||
        dev.symbolCode === 'WATER_HEATER_ELEC' ||
        dev.symbolCode === 'WATER_VALVE_MAIN' ||
        dev.symbolCode === 'APP_SWEEPER' ||
        dev.symbolCode === 'APP_PURIFIER' ||
        dev.symbolCode === 'APP_DRYER'
      ) {
        waterSupplyPointCount += 1
      }
      if (
        dev.symbolCode === 'WATER_DRAIN' ||
        dev.symbolCode === 'APP_SWEEPER' ||
        dev.symbolCode === 'APP_DRYER' ||
        dev.symbolCode === 'APP_PURIFIER'
      ) {
        waterDrainPointCount += 1
      }

      const groupKey = `${dev.symbolCode}::${dev.snapshot.skuCode}::${dev.installHeightMm}`
      const existing = devGroupMap.get(groupKey)
      if (existing) {
        existing.quantity += 1
        existing.deviceCodes.push(dev.deviceCode)
        existing.subtotalCny = Number((existing.subtotalCny + price).toFixed(2))
      } else {
        devGroupMap.set(groupKey, {
          symbolCode: dev.symbolCode,
          symbolName: spec.name,
          category: spec.category,
          brandName: dev.snapshot.brandName,
          modelName: dev.snapshot.modelName,
          installHeightMm: dev.installHeightMm,
          quantity: 1,
          deviceCodes: [dev.deviceCode],
          needsBackBox: needsBackBox && !isDistBox,
          unitPriceCny: price,
          subtotalCny: price
        })
      }
    }

    for (const b of ws.switchBindings) {
      const sw = devById.get(b.switchDeviceId)
      const tgt = b.targetDeviceId ? devById.get(b.targetDeviceId) : undefined
      relations.push({
        floorName: ws.floor.name,
        kind: '控灯关系',
        sourceCode: sw?.deviceCode ?? '?',
        sourceName: sw?.label ?? '开关面板',
        targetCode: tgt?.deviceCode ?? '回路',
        targetName: tgt?.label ?? '照明回路',
        detail: `第 ${b.gangIndex} 键控制（${b.controlMode === 'two_way' ? '双控' : b.controlMode === 'scene' ? '场景' : '单控'}）`
      })
    }

    for (const s of ws.smartLinkages) {
      const src = devById.get(s.sourceDeviceId)
      const tgt = devById.get(s.targetDeviceId)
      relations.push({
        floorName: ws.floor.name,
        kind: '智能联动',
        sourceCode: src?.deviceCode ?? '?',
        sourceName: src?.label ?? '触发设备',
        targetCode: tgt?.deviceCode ?? '?',
        targetName: tgt?.label ?? '执行设备',
        detail: `${s.triggerEvent} → ${s.actionDesc}`
      })
    }
  }

  const wireRows: MaterialWireBomRow[] = Array.from(wireMap.values()).map((item) => {
    const rule = describeConduitRule(item.cableSpec, item.cableKind)
    const purchaseConduitMeters = Number((item.purMm / 1000).toFixed(1))
    const isWater =
      item.cableKind === 'water_cold' ||
      item.cableKind === 'water_hot' ||
      item.cableKind === 'water_drain'
    const totalWireMeters = isWater
      ? 0
      : Number((purchaseConduitMeters * rule.wiresPerConduit).toFixed(1))
    const perColorMeters =
      !isWater && rule.wiresPerConduit > 0
        ? Number((totalWireMeters / rule.wiresPerConduit).toFixed(1))
        : 0
    const rollsPerColor = isWater ? 0 : Math.max(1, Math.ceil(perColorMeters / 100))
    const colorRollDetail = isWater
      ? '管材成品按 4m/根'
      : rule.wiresPerConduit === 1
        ? `单芯 ${totalWireMeters}m（约 ${Math.max(1, Math.ceil(totalWireMeters / 100))} 卷）`
        : rule.wiresPerConduit === 2
          ? `双色各 ${perColorMeters}m（各 ${rollsPerColor} 卷）`
          : `L红/N蓝/PE黄绿等 ${rule.wiresPerConduit} 色各 ${perColorMeters}m（各 ${rollsPerColor} 卷）`
    return {
      cableSpec: item.cableSpec,
      cableKind: item.cableKind,
      conduitSpec: rule.conduitSpec,
      wiresPerConduit: rule.wiresPerConduit,
      conduitRuleLabel: rule.label,
      colorRollDetail,
      runCount: item.runCount,
      estimatedMeters: Number((item.estMm / 1000).toFixed(1)),
      reserveMeters: Number((item.resMm / 1000).toFixed(1)),
      purchaseConduitMeters,
      conduitSticks4m: Math.max(1, Math.ceil(purchaseConduitMeters / 4)),
      totalWireMeters,
      wireRolls100m: isWater ? 0 : Math.max(1, Math.ceil(totalWireMeters / 100))
    }
  })

  const powerWallChaseMeters = Number((powerWallChaseMm / 1000).toFixed(1))
  const weakWallChaseMeters = Number((weakWallChaseMm / 1000).toFixed(1))
  const powerFloorMeters = Number((powerFloorMm / 1000).toFixed(1))
  const weakFloorMeters = Number((weakFloorMm / 1000).toFixed(1))
  const waterPipeMeters = Number((waterPipeMm / 1000).toFixed(1))

  return {
    wireRows,
    deviceRows: Array.from(devGroupMap.values()),
    slotSummary: {
      powerWallChaseMeters,
      weakWallChaseMeters,
      powerFloorMeters,
      weakFloorMeters,
      waterPipeMeters,
      totalChaseMeters: Number((powerWallChaseMeters + weakWallChaseMeters).toFixed(1)),
      box86Count,
      distributionBoxCount,
      waterSupplyPointCount,
      waterDrainPointCount
    },
    relations,
    totalDeviceCount,
    totalBudgetCny: Number(totalBudgetCny.toFixed(2))
  }
}

/**
 * 为图纸上的每一台设备汇总「控谁 / 被谁控 / 联动谁」短签，确保图面与导出图纸同步清晰可见
 */
export function buildDeviceRelationLabels(
  devices: readonly DeviceInstanceRecord[],
  switchBindings: readonly SwitchBindingRecord[],
  smartLinkages: readonly SmartLinkageRecord[]
): Map<string, string[]> {
  const byId = new Map(devices.map((d) => [d.id, d]))
  const out = new Map<string, string[]>()

  const pushLine = (deviceId: string, text: string) => {
    const arr = out.get(deviceId) ?? []
    if (arr.length < 6 && !arr.includes(text)) {
      arr.push(text)
      out.set(deviceId, arr)
    }
  }

  for (const b of switchBindings) {
    const sw = byId.get(b.switchDeviceId)
    const tgt = b.targetDeviceId ? byId.get(b.targetDeviceId) : undefined
    if (sw && tgt) {
      pushLine(sw.id, `控:${b.gangIndex}键→${tgt.deviceCode}`)
      pushLine(tgt.id, `受控:${sw.deviceCode}(${b.gangIndex}键)`)
    }
  }

  for (const l of smartLinkages) {
    const src = byId.get(l.sourceDeviceId)
    const tgt = byId.get(l.targetDeviceId)
    if (src && tgt) {
      pushLine(src.id, `联→${tgt.deviceCode}`)
      pushLine(tgt.id, `联动←${src.deviceCode}`)
    }
  }

  return out
}

/** 工程造价预算参考单价（单位：元） */
export interface ProjectBudgetUnitPrices {
  wallChasePerM: number
  powerCablePerM: number
  weakCablePerM: number
  waterSupplyPerM: number
  waterDrainPerM: number
  box86Each: number
  distBoxEach: number
  commissioningFeePerDevice: number
}

export const DEFAULT_BUDGET_UNIT_PRICES: ProjectBudgetUnitPrices = {
  wallChasePerM: 28,
  powerCablePerM: 38,
  weakCablePerM: 22,
  waterSupplyPerM: 48,
  waterDrainPerM: 65,
  box86Each: 12,
  distBoxEach: 260,
  commissioningFeePerDevice: 35
}

export interface ProjectBudgetLine {
  itemName: string
  specAndQty: string
  unitPriceCny: number
  subtotalCny: number
}

export interface ProjectBudgetEstimate {
  deviceTotalCny: number
  hydropowerMaterialLaborCny: number
  smartCommissioningCny: number
  grandTotalCny: number
  lines: ProjectBudgetLine[]
}

/** 根据 BOM 算量与可调参考单价估算全屋“水电辅材人工 + 智能设备”工程总预算 */
export function calculateProjectBudgetEstimate(
  report: HydropowerBomReport,
  unitPrices: Partial<ProjectBudgetUnitPrices> = {}
): ProjectBudgetEstimate {
  const prices: ProjectBudgetUnitPrices = {
    ...DEFAULT_BUDGET_UNIT_PRICES,
    ...unitPrices
  }

  const powerConduitM = report.wireRows
    .filter((w) => w.cableKind === 'power')
    .reduce((sum, w) => sum + w.purchaseConduitMeters, 0)
  const weakConduitM = report.wireRows
    .filter((w) => w.cableKind === 'weak')
    .reduce((sum, w) => sum + w.purchaseConduitMeters, 0)
  const waterSupplyM = report.wireRows
    .filter((w) => w.cableKind === 'water_cold' || w.cableKind === 'water_hot')
    .reduce((sum, w) => sum + w.purchaseConduitMeters, 0)
  const waterDrainM = report.wireRows
    .filter((w) => w.cableKind === 'water_drain')
    .reduce((sum, w) => sum + w.purchaseConduitMeters, 0)

  const smartDeviceCount = report.deviceRows
    .filter(
      (r) =>
        r.category === 'light' ||
        r.category === 'switch' ||
        r.category === 'curtain' ||
        r.category === 'sensor' ||
        r.category === 'gateway' ||
        r.category === 'network'
    )
    .reduce((sum, r) => sum + r.quantity, 0)

  const lines: ProjectBudgetLine[] = [
    {
      itemName: '墙面开槽与封槽人工',
      specAndQty: `${report.slotSummary.totalChaseMeters} m`,
      unitPriceCny: prices.wallChasePerM,
      subtotalCny: Number((report.slotSummary.totalChaseMeters * prices.wallChasePerM).toFixed(2))
    },
    {
      itemName: '强电穿管布线（含PVC管+BV线+人工）',
      specAndQty: `${powerConduitM.toFixed(1)} m`,
      unitPriceCny: prices.powerCablePerM,
      subtotalCny: Number((powerConduitM * prices.powerCablePerM).toFixed(2))
    },
    {
      itemName: '弱电布管穿线（含PVC管+网线/音频线）',
      specAndQty: `${weakConduitM.toFixed(1)} m`,
      unitPriceCny: prices.weakCablePerM,
      subtotalCny: Number((weakConduitM * prices.weakCablePerM).toFixed(2))
    },
    {
      itemName: 'PPR 冷热给水管铺设与试压',
      specAndQty: `${waterSupplyM.toFixed(1)} m`,
      unitPriceCny: prices.waterSupplyPerM,
      subtotalCny: Number((waterSupplyM * prices.waterSupplyPerM).toFixed(2))
    },
    {
      itemName: 'PVC 排水支管安装',
      specAndQty: `${waterDrainM.toFixed(1)} m`,
      unitPriceCny: prices.waterDrainPerM,
      subtotalCny: Number((waterDrainM * prices.waterDrainPerM).toFixed(2))
    },
    {
      itemName: '86型暗装底盒预埋',
      specAndQty: `${report.slotSummary.box86Count} 个`,
      unitPriceCny: prices.box86Each,
      subtotalCny: Number((report.slotSummary.box86Count * prices.box86Each).toFixed(2))
    },
    {
      itemName: '强弱电暗装箱预埋安装',
      specAndQty: `${report.slotSummary.distributionBoxCount} 台`,
      unitPriceCny: prices.distBoxEach,
      subtotalCny: Number((report.slotSummary.distributionBoxCount * prices.distBoxEach).toFixed(2))
    }
  ]

  const hydropowerMaterialLaborCny = Number(
    lines.reduce((s, l) => s + l.subtotalCny, 0).toFixed(2)
  )
  const smartCommissioningCny = Number(
    (smartDeviceCount * prices.commissioningFeePerDevice).toFixed(2)
  )
  const deviceTotalCny = Number(report.totalBudgetCny.toFixed(2))

  lines.push(
    {
      itemName: '智能家居安装、入网及场景联动调试',
      specAndQty: `${smartDeviceCount} 台设备`,
      unitPriceCny: prices.commissioningFeePerDevice,
      subtotalCny: smartCommissioningCny
    },
    {
      itemName: '工程选型产品/设备快照总价',
      specAndQty: `${report.totalDeviceCount} 处点位`,
      unitPriceCny: 0,
      subtotalCny: deviceTotalCny
    }
  )

  return {
    deviceTotalCny,
    hydropowerMaterialLaborCny,
    smartCommissioningCny,
    grandTotalCny: Number(
      (deviceTotalCny + hydropowerMaterialLaborCny + smartCommissioningCny).toFixed(2)
    ),
    lines
  }
}
