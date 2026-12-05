import { getGbSymbol } from '../symbols/gbCatalog'
import type { FloorWorkspaceData, ProjectSummary } from '../types/domain'
import {
  calculateHydropowerBom,
  type RelationTableRow
} from './hydropowerBom'
import { groupWorkspaceByRoom } from './roomGrouping'

/**
 * 施工图四类专业说明自动生成器（纯 TypeScript）
 * 根据项目方案与真实 SSOT 数据自动输出：
 * 1. 设计总说明（工程概况、设计依据、标高规范、强弱电与给排水施工通则）
 * 2. 集中说明（本案图例表、一管几线与管径规定、配电箱/弱电箱汇总）
 * 3. 集中标注（按房间功能类型分组的设备与负荷清单）
 * 4. 原位标注规则（图纸内每个点位/管线旁应标注与核对的内容）
 */

export interface RoomCentralizedScheduleItem {
  floorName: string
  roomName: string
  roomTypeLabel: string
  areaSqm: number
  deviceCount: number
  totalPowerW: number
  summaryText: string
  deviceCodes: string
}

export interface ProjectDrawingAnnotationPack {
  generalNotes: string[]
  centralizedNotes: string[]
  roomSchedules: RoomCentralizedScheduleItem[]
  relationSchedules: RelationTableRow[]
  inSituSummaryLines: string[]
}

export function buildProjectDrawingAnnotations(
  project: ProjectSummary,
  workspaces: readonly FloorWorkspaceData[]
): ProjectDrawingAnnotationPack {
  const bom = calculateHydropowerBom(workspaces)
  let lightingPowerW = 0
  let heavyApplianceW = 0
  let generalSocketW = 0
  for (const ws of workspaces) {
    for (const d of ws.devices) {
      const sym = d.symbolCode
      // 跳过纯弱电交换机供电总预算与无源设备，避免与下联终端重复计算
      if (sym === 'NET_BOX' || sym === 'NET_SWITCH_POE' || sym === 'PWR_BOX') continue
      const w = d.lighting?.powerW || d.snapshot.ratedPowerW || 0
      if (d.snapshot.category === 'light') {
        lightingPowerW += w
      } else if (
        sym === 'SKT_16A' ||
        sym === 'WATER_HEATER_ELEC' ||
        sym === 'APP_OVEN' ||
        sym === 'HVAC_INDOOR' ||
        sym === 'APP_DRYER' ||
        sym === 'APP_YUBA' ||
        w >= 1800
      ) {
        heavyApplianceW += w
      } else {
        generalSocketW += w
      }
    }
  }
  // 普通五孔插座群按需要系数 Kx = 0.25 折算设计计算功率，大功率专线按 Kx = 0.75，照明按 0.9
  const totalPowerW =
    lightingPowerW * 0.9 + heavyApplianceW * 0.75 + generalSocketW * 0.25
  const totalCircuits = workspaces.reduce((acc, ws) => acc + ws.circuits.length, 0)
  const totalNetLinks = workspaces.reduce((acc, ws) => acc + ws.networkLinks.length, 0)
  const totalPoeW = workspaces.reduce(
    (acc, ws) =>
      acc + ws.networkLinks.reduce((s, l) => s + (l.poePowerW || 0), 0),
    0
  )

  const floorSummary = workspaces
    .map(
      (ws) =>
        `${ws.floor.name}(层高${ws.floor.elevationMm}mm/吊顶${ws.floor.ceilingHeightMm}mm)`
    )
    .join('、')

  const generalNotes: string[] = [
    `1. 工程概况：项目名称「${project.name}」，包含楼层 ${floorSummary || '1F'}，绘图比例 1:${project.defaultScaleDenominator}，设计基准单位为毫米(mm)。`,
    `2. 负荷与点位总计：本方案共布置智能/水电点位 ${bom.totalDeviceCount} 处，计算有功功率约 ${Math.round(totalPowerW)} W（含照明与需要系数折算，参考入户容量配置），强电回路 ${totalCircuits} 路，PoE 供电预算 ${totalPoeW.toFixed(1)} W（${totalNetLinks} 条端口链路）。`,
    `3. 施工依据与强制安全规范：依据 GB 50303-2015《建筑电气工程施工质量验收规范》施工；零线(N)蓝线、保护地线(PE)黄绿双色严禁混用；潮湿区域（厨/卫/阳台）插座须加装防溅盒及 30mA 漏电保护。`,
    `4. 强弱电防干扰距离：强电线管与弱电（网线/音频/传感总线）平行敷设间距不得小于 300mm；交叉处须包裹锡箔纸屏蔽，禁止强弱电共管或共底盒。`,
    `5. 默认安装标高（完成地面起算，特殊以原位标注 H= 为准）：普通五孔插座 H=300mm；开关面板/温控 H=1300mm；厨房台面及热水器插座 H=1200~1500mm；分体/风管机与吸顶灯/传感依吊顶标高嵌装。`,
    `6. 给排水施工通则：冷热水角阀遵循“左热右冷”间距 150mm 水平齐平；排水坡度 ≥ 2%；水管试压 0.8MPa 稳压 30 分钟无渗漏方可封槽。`
  ]

  // 收集本案实际使用的国标符号汇总（集中说明）
  const usedSymbolMap = new Map<string, { code: string; name: string; count: number }>()
  for (const ws of workspaces) {
    for (const dev of ws.devices) {
      const sym = getGbSymbol(dev.symbolCode)
      const cur = usedSymbolMap.get(dev.symbolCode) ?? {
        code: dev.symbolCode,
        name: sym.name,
        count: 0
      }
      cur.count += 1
      usedSymbolMap.set(dev.symbolCode, cur)
    }
  }
  const legendItems = Array.from(usedSymbolMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 40)
    .map((item) => `${item.name}×${item.count}`)
    .join('、')

  const conduitItems = bom.wireRows
    .map(
      (w) =>
        `${w.cableSpec}（${w.conduitRuleLabel}，${w.purchaseConduitMeters}m / 管${w.conduitSticks4m}根）`
    )
    .join('；')

  const centralizedNotes: string[] = [
    `1. 本案选用设备图例集中统计：${legendItems || '暂未布置设备'}。`,
    `2. 穿线管与给排水管材集中要求：${conduitItems || '暂未生成穿管走线，请在画布点击「一键全屋走线」'}。`,
    `3. 开槽与暗盒估算汇总：墙面立管开槽约 ${bom.slotSummary.totalChaseMeters}m（强电 ${bom.slotSummary.powerWallChaseMeters}m / 弱电 ${bom.slotSummary.weakWallChaseMeters}m），86 型暗装底盒 ${bom.slotSummary.box86Count} 个，强弱电暗装箱 ${bom.slotSummary.distributionBoxCount} 台，给排水点位 ${bom.slotSummary.waterSupplyPointCount + bom.slotSummary.waterDrainPointCount} 处。`,
    `4. 一管几线标准：照明与开关控制线一般采用 PVC20 1管3线（L/N/PE 或控制线），16A/厨房/热水器等 4mm² 专线采用 PVC20/25 1管3线，六类及以上网线采用 PVC20 1管1线单独穿管严禁折死弯。`
  ]

  // 按房间功能类型分组的集中标注
  const roomSchedules: RoomCentralizedScheduleItem[] = []
  for (const ws of workspaces) {
    const groups = groupWorkspaceByRoom(ws)
    for (const grp of groups) {
      if (grp.deviceCount === 0 && grp.areaSqm <= 0) continue
      const summaryParts: string[] = []
      if (grp.lightCount > 0) summaryParts.push(`灯具${grp.lightCount}`)
      if (grp.switchCount > 0) summaryParts.push(`开关${grp.switchCount}`)
      if (grp.socketCount > 0) summaryParts.push(`插座${grp.socketCount}`)
      if (grp.waterPointCount > 0) summaryParts.push(`水路/暖通${grp.waterPointCount}`)
      if (grp.smartCount > 0) summaryParts.push(`智能弱电${grp.smartCount}`)

      roomSchedules.push({
        floorName: ws.floor.name,
        roomName: grp.roomName,
        roomTypeLabel: grp.roomTypeLabel,
        areaSqm: grp.areaSqm,
        deviceCount: grp.deviceCount,
        totalPowerW: grp.totalPowerW,
        summaryText: summaryParts.join(' / ') || '空房间',
        deviceCodes: grp.deviceCodesSummary || '无点位'
      })
    }
  }

  const inSituSummaryLines: string[] = [
    '• 设备旁原位标注格式：[编号] [名称] [H=完成面安装标高mm] [控:按键→灯具 / 联→目标]',
    '• 穿管走线原位标注格式：[线缆/管径规格] · [PVC/PPR管径(1管N线)] · [长度m]',
    '• 开关控制弧线原位标注格式：[K按键号·所属回路编号]（紫罗兰虚弧线 E-CTRL）'
  ]

  return {
    generalNotes,
    centralizedNotes,
    roomSchedules,
    relationSchedules: bom.relations,
    inSituSummaryLines
  }
}
