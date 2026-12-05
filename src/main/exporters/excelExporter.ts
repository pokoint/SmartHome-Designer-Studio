import ExcelJS from 'exceljs'
import {
  STRONG_CURRENT_DISCLAIMER,
  calculateCircuitLoad,
  evaluateSwitchPoeBudget
} from '../../shared/engineering/electricalNetwork'
import { HANDOVER_ROLES } from '../../shared/engineering/handover'
import { buildProjectDrawingAnnotations } from '../../shared/engineering/drawingAnnotations'
import {
  calculateHydropowerBom,
  calculateProjectBudgetEstimate
} from '../../shared/engineering/hydropowerBom'
import { evaluateInstallReserve } from '../../shared/engineering/installReserve'
import { getRoomTypeLabel, resolveDeviceRoom } from '../../shared/engineering/roomGrouping'
import { getGbSymbol } from '../../shared/symbols/gbCatalog'
import type {
  ConstructionTaskRecord,
  FloorWorkspaceData,
  ProjectSummary
} from '../../shared/types/domain'

/**
 * 全套施工交付 Excel (.xlsx) 导出引擎（基于 exceljs）
 * 包含 5 个标准工作表：
 * 1. 设备采购与报价清单（严格读取设备 snapshot 快照）
 * 2. 安装预留三值核对表（厂家最小缺失固定标注“待核实”）
 * 3. 强弱电四维线缆统计表
 * 4. 强电回路功率与 PoE 预算校核表（附带安全免责声明）
 * 5. 6 角色施工交底清单
 */
export async function buildDeliveryExcelBuffer(params: {
  project: ProjectSummary
  workspaces: readonly FloorWorkspaceData[]
  tasks: readonly ConstructionTaskRecord[]
}): Promise<Buffer> {
  const { project, workspaces, tasks } = params
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Smart Home Designer Studio V3.1'
  workbook.created = new Date()

  // =========================================================================
  // Sheet 1: 设备采购与报价清单（严格取 snapshot 快照 + 按房间功能分组列）
  // =========================================================================
  const s1 = workbook.addWorksheet('1-设备采购与报价清单')
  s1.addRow([
    '楼层',
    '所属房间',
    '房间功能类型',
    '设备编号',
    '设备名称',
    '国标图例',
    '品牌',
    '型号',
    'SKU编码',
    '规格描述',
    '协议',
    '供电方式',
    '参考单价(元)'
  ])
  s1.getRow(1).font = { bold: true }

  let grandTotalCny = 0
  for (const ws of workspaces) {
    const sortedDevices = [...ws.devices].sort((a, b) => {
      const rA = resolveDeviceRoom(a, ws.rooms)?.name ?? '未分区'
      const rB = resolveDeviceRoom(b, ws.rooms)?.name ?? '未分区'
      return rA.localeCompare(rB, 'zh-CN')
    })
    for (const dev of sortedDevices) {
      const matchedRoom = resolveDeviceRoom(dev, ws.rooms)
      const price = dev.snapshot.unitPriceCny || 0
      grandTotalCny += price
      s1.addRow([
        ws.floor.name,
        matchedRoom?.name ?? '公共区域/未分区',
        getRoomTypeLabel(matchedRoom?.roomType),
        dev.deviceCode,
        dev.label,
        `${dev.symbolCode} (${getGbSymbol(dev.symbolCode).name})`,
        dev.snapshot.brandName,
        dev.snapshot.modelName,
        dev.snapshot.skuCode,
        dev.snapshot.variantName,
        dev.snapshot.protocol,
        dev.snapshot.powerMode,
        price
      ])
    }
  }
  s1.addRow(['', '', '', '', '', '', '', '', '', '', '', '合计预算(元)', grandTotalCny])
  s1.columns.forEach((c) => {
    c.width = 18
  })

  // =========================================================================
  // Sheet 2: 安装预留三值核对表
  // =========================================================================
  const s2 = workbook.addWorksheet('2-安装预留三值核对')
  s2.addRow([
    '楼层',
    '设备编号',
    '设备名称',
    '预留项',
    '厂家最小要求',
    '设计推荐预留',
    '现场最终确认',
    '测量基准',
    '核实状态',
    '安全校验提示'
  ])
  s2.getRow(1).font = { bold: true }

  for (const ws of workspaces) {
    for (const dev of ws.devices) {
      for (const ov of dev.installOverrides) {
        const ev = evaluateInstallReserve({
          manufacturerMinMm: ov.manufacturerMinMm,
          designRecommendedMm: ov.designRecommendedMm,
          projectConfirmedMm: ov.projectConfirmedMm,
          measurementDatum: ov.measurementDatum
        })
        s2.addRow([
          ws.floor.name,
          dev.deviceCode,
          dev.label,
          ov.ruleName,
          ev.manufacturerDisplay,
          ev.designDisplay,
          ev.confirmedDisplay,
          ov.measurementDatum,
          ev.verifyStatus === 'verified' ? '已核实' : '待核实',
          ev.warnings.join('；') || '合规'
        ])
      }
    }
  }
  s2.columns.forEach((c) => {
    c.width = 20
  })

  // =========================================================================
  // Sheet 3: 强弱电四维线缆统计表
  // =========================================================================
  const s3 = workbook.addWorksheet('3-四维线缆统计')
  s3.addRow([
    '楼层',
    '系统类型',
    '线缆规格',
    '图纸估算(m)',
    '含预留设计(m)',
    '现场实测(m)',
    '采购建议(m)'
  ])
  s3.getRow(1).font = { bold: true }

  const cableKindLabel = (kind: string): string => {
    switch (kind) {
      case 'weak':
        return '弱电网络'
      case 'water_cold':
        return '冷水给水管'
      case 'water_hot':
        return '热水保温管'
      case 'water_drain':
        return '排水管'
      default:
        return '强电穿管'
    }
  }

  for (const ws of workspaces) {
    for (const run of ws.cableRuns) {
      s3.addRow([
        ws.floor.name,
        cableKindLabel(run.cableKind),
        run.cableSpec,
        Number((run.estimatedLengthMm / 1000).toFixed(2)),
        Number((run.reserveLengthMm / 1000).toFixed(2)),
        run.measuredLengthMm !== null ? Number((run.measuredLengthMm / 1000).toFixed(2)) : '未实测',
        Number((run.purchaseLengthMm / 1000).toFixed(2))
      ])
    }
  }
  s3.columns.forEach((c) => {
    c.width = 18
  })

  // =========================================================================
  // Sheet 4: 回路功率与 PoE 预算校核
  // =========================================================================
  const s4 = workbook.addWorksheet('4-回路功率与PoE校核')
  s4.addRow(['类型', '楼层', '编号/名称', '规格/端口', '负载/消耗', '额定/预算', '校验结论'])
  s4.getRow(1).font = { bold: true }

  for (const ws of workspaces) {
    for (const cir of ws.circuits) {
      const load = calculateCircuitLoad(cir, ws.switchBindings, ws.cableRuns, ws.devices)
      s4.addRow([
        '强电回路',
        ws.floor.name,
        `${cir.circuitCode} ${cir.name}`,
        cir.wireSpec,
        `${load.totalWatts}W / ${load.estimatedAmps}A`,
        `${cir.breakerAmps}A (80%容限 ${load.safeLimitAmps}A)`,
        load.isOverloaded ? load.warningMessage ?? '超载' : '正常'
      ])
    }

    for (const dev of ws.devices.filter((d) => d.snapshot.portCount > 0 || d.symbolCode === 'NET_BOX')) {
      const poe = evaluateSwitchPoeBudget(dev, ws.networkLinks)
      s4.addRow([
        'PoE 交换机',
        ws.floor.name,
        `${poe.uplinkDeviceCode} ${poe.uplinkLabel}`,
        `${poe.usedPorts}/${poe.totalPorts} 口`,
        `${poe.usedPoeW}W`,
        `${poe.poeBudgetW}W`,
        poe.warnings.join('；') || '正常'
      ])
    }
  }
  s4.addRow([])
  s4.addRow([STRONG_CURRENT_DISCLAIMER])
  s4.columns.forEach((c) => {
    c.width = 22
  })

  // =========================================================================
  // Sheet 5: 6 角色施工交底清单
  // =========================================================================
  const s5 = workbook.addWorksheet('5-6角色施工交底')
  s5.addRow(['项目名称', '目标角色', '交底标题', '详细施工要求', '状态'])
  s5.getRow(1).font = { bold: true }

  const roleMap = new Map(HANDOVER_ROLES.map((r) => [r.role, r.label]))
  for (const task of tasks) {
    s5.addRow([
      project.name,
      roleMap.get(task.targetRole) ?? task.targetRole,
      task.title,
      task.content,
      task.status === 'done' ? '已验收' : task.status === 'confirmed' ? '已交底' : '待交底'
    ])
  }
  s5.columns.forEach((c) => {
    c.width = 26
  })

  // =========================================================================
  // Sheet 6: 水电材料、开槽与“一管几线”采购算量表
  // =========================================================================
  const bom = calculateHydropowerBom(workspaces)
  const s6 = workbook.addWorksheet('6-水电材料开槽与一管几线')
  s6.addRow(['一、水电开槽与底盒/水路预留汇总'])
  s6.getRow(1).font = { bold: true }
  s6.addRow(['强电墙面开槽(m)', '弱电墙面开槽(m)', '墙面开槽合计(m)', '强电地面敷设(m)', '弱电地面敷设(m)', '86型底盒数(个)', '强弱电暗装箱(个)', '冷热水点位(处)', '地漏排水点位(处)'])
  s6.addRow([
    bom.slotSummary.powerWallChaseMeters,
    bom.slotSummary.weakWallChaseMeters,
    bom.slotSummary.totalChaseMeters,
    bom.slotSummary.powerFloorMeters,
    bom.slotSummary.weakFloorMeters,
    bom.slotSummary.box86Count,
    bom.slotSummary.distributionBoxCount,
    bom.slotSummary.waterSupplyPointCount,
    bom.slotSummary.waterDrainPointCount
  ])
  s6.addRow([])
  s6.addRow(['二、穿线管规格（一管几线）与电线采购卷数明细'])
  s6.addRow([
    '线缆规格',
    '强弱电',
    '一管几线规则',
    '单管穿线根数',
    '穿管条数',
    'PVC管采购长度(m)',
    'PVC管采购根数(4m/根)',
    '电线总长(m)',
    '电线采购卷数(100m/卷)'
  ])
  for (const w of bom.wireRows) {
    s6.addRow([
      w.cableSpec,
      cableKindLabel(w.cableKind),
      w.conduitRuleLabel,
      w.wiresPerConduit,
      w.runCount,
      w.purchaseConduitMeters,
      w.conduitSticks4m,
      w.totalWireMeters,
      w.wireRolls100m
    ])
  }
  s6.addRow([])
  s6.addRow(['三、点位物料汇总（不含具体型号时可用于水电工按点位算量）'])
  s6.addRow(['点位/符号类型', '型号/通用款', '安装高度(mm)', '数量', '配86底盒', '包含编号'])
  for (const d of bom.deviceRows) {
    s6.addRow([
      d.symbolName,
      `${d.brandName} · ${d.modelName}`,
      d.installHeightMm,
      d.quantity,
      d.needsBackBox ? '需要' : '无需',
      d.deviceCodes.join(', ')
    ])
  }
  const budgetEst = calculateProjectBudgetEstimate(bom)
  s6.addRow([])
  s6.addRow(['四、水电辅材人工与智能设备全屋参考造价估算（元）'])
  s6.addRow(['预算项目', '工程量', '参考单价(元)', '小计金额(元)'])
  for (const line of budgetEst.lines) {
    s6.addRow([
      line.itemName,
      line.specAndQty,
      line.unitPriceCny > 0 ? line.unitPriceCny : '-',
      line.subtotalCny
    ])
  }
  s6.addRow(['预计全屋工程总预算（设备+辅材+人工+调试）', '', '', budgetEst.grandTotalCny])
  s6.columns.forEach((c) => {
    c.width = 20
  })

  // =========================================================================
  // Sheet 7: 开关控灯与智能家居联动对照表（便于电工与调试对照施工）
  // =========================================================================
  const s7 = workbook.addWorksheet('7-控灯与智能联动对照表')
  s7.addRow(['楼层', '关联类型', '控制/触发设备', '目标执行设备', '控制与联动规则详情'])
  s7.getRow(1).font = { bold: true }
  for (const rel of bom.relations) {
    s7.addRow([
      rel.floorName,
      rel.kind,
      `${rel.sourceCode} (${rel.sourceName})`,
      `${rel.targetCode} (${rel.targetName})`,
      rel.detail
    ])
  }
  s7.columns.forEach((c) => {
    c.width = 24
  })

  // =========================================================================
  // Sheet 8: 设计总说明、集中说明与按房间功能类型分组集中标注
  // =========================================================================
  const anno = buildProjectDrawingAnnotations(project, workspaces)
  const s8 = workbook.addWorksheet('8-设计总说明与房间分组标注')
  s8.addRow(['一、设计总说明（由本案项目方案自动生成）'])
  s8.getRow(1).font = { bold: true }
  for (const line of anno.generalNotes) {
    s8.addRow([line])
  }
  s8.addRow([])
  s8.addRow(['二、集中说明（图例 / 一管几线 / 开槽总计）'])
  for (const line of anno.centralizedNotes) {
    s8.addRow([line])
  }
  s8.addRow([])
  s8.addRow(['三、原位标注图面阅读说明'])
  for (const line of anno.inSituSummaryLines) {
    s8.addRow([line])
  }
  s8.addRow([])
  s8.addRow(['四、按房间功能类型分组集中标注表'])
  s8.addRow(['楼层', '房间名称', '功能类型', '面积(m²)', '设备数', '计算功率(W)', '配置概括', '点位明细'])
  for (const rs of anno.roomSchedules) {
    s8.addRow([
      rs.floorName,
      rs.roomName,
      rs.roomTypeLabel,
      rs.areaSqm,
      rs.deviceCount,
      rs.totalPowerW,
      rs.summaryText,
      rs.deviceCodes
    ])
  }
  s8.columns.forEach((c) => {
    c.width = 24
  })

  const buf = await workbook.xlsx.writeBuffer()
  return Buffer.from(buf)
}
