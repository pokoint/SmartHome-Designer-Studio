import type {
  FloorWorkspaceData,
  HandoverRole
} from '../types/domain'
import {
  STRONG_CURRENT_DISCLAIMER,
  calculateCircuitLoad,
  evaluateSwitchPoeBudget,
  summarizeCableBom
} from './electricalNetwork'
import { evaluateInstallReserve } from './installReserve'

/**
 * 6 角色施工交底清单自动生成引擎（严格遵循规则 06）
 * 覆盖：室内设计师 / 水电工 / 弱电施工 / 木工吊顶 / 安装调试 / 业主
 */

export interface HandoverRoleMeta {
  role: HandoverRole
  label: string
  shortHint: string
}

export const HANDOVER_ROLES: readonly HandoverRoleMeta[] = [
  { role: 'interior_designer', label: '室内设计师', shortHint: '风格融合、点位居中与吊顶造型核对' },
  { role: 'electrician', label: '水电工', shortHint: '强电零火线、底盒开孔深度与回路布管' },
  { role: 'weak_current', label: '弱电施工', shortHint: '网线 Cat6A 走线、弱电箱与 PoE 供电' },
  { role: 'carpenter', label: '木工吊顶', shortHint: '灯具开孔、磁吸轨道槽与灯槽遮挡复尺' },
  { role: 'commissioning', label: '安装调试', shortHint: '协议入网、开关按键映射与场景调试' },
  { role: 'owner', label: '业主确认', shortHint: '预算确认、重点灯光位置与使用习惯核对' }
] as const

export interface HandoverTaskDraft {
  floorId: string
  targetRole: HandoverRole
  title: string
  content: string
  deviceInstanceId: string | null
}

/**
 * 基于项目各楼层的真实设备、预留三值、回路、控制绑定、四维走线和 PoE 链路
 * 自动生成 6 角色结构化施工交底任务草稿
 */
export function generateRoleHandoverDrafts(
  workspaces: readonly FloorWorkspaceData[]
): HandoverTaskDraft[] {
  const drafts: HandoverTaskDraft[] = []

  for (const ws of workspaces) {
    const floorTag = ws.floor.name
    const switches = ws.devices.filter((d) => d.symbolCode.startsWith('SW_'))
    const lights = ws.devices.filter((d) => d.symbolCode.startsWith('LT_'))
    const sockets = ws.devices.filter(
      (d) =>
        d.snapshot.category === 'socket' ||
        d.symbolCode === 'WATER_HEATER_ELEC' ||
        d.symbolCode === 'APP_OVEN' ||
        d.symbolCode === 'HVAC_INDOOR'
    )
    const waterDevices = ws.devices.filter(
      (d) =>
        d.symbolCode.startsWith('WATER_') ||
        d.symbolCode === 'APP_PURIFIER' ||
        d.symbolCode === 'APP_DRYER' ||
        d.symbolCode === 'HVAC_MANIFOLD'
    )
    const netDevices = ws.devices.filter(
      (d) =>
        d.snapshot.category === 'network' ||
        d.snapshot.category === 'gateway' ||
        d.symbolCode === 'SEC_CAM' ||
        d.symbolCode === 'AUDIO_SPK' ||
        d.symbolCode === 'APP_TV_WALL'
    )
    const carpenterCheckDevices = ws.devices.filter(
      (d) =>
        d.symbolCode.startsWith('LT_') ||
        d.symbolCode === 'CUR_TRACK' ||
        d.symbolCode === 'CUR_ROLLER' ||
        d.symbolCode === 'HVAC_INDOOR' ||
        d.symbolCode === 'HVAC_FRESH' ||
        d.symbolCode === 'NET_AP_CEIL' ||
        d.symbolCode === 'AUDIO_SPK' ||
        d.symbolCode === 'APP_YUBA' ||
        d.symbolCode === 'APP_CLOTHES_RACK'
    )

    // 1. 室内设计师交底：房间净高、吊顶与点位对称关系
    if (lights.length > 0 || ws.rooms.length > 0) {
      drafts.push({
        floorId: ws.floor.id,
        targetRole: 'interior_designer',
        title: `[${floorTag}] 空间净高与无主灯点位美学核对`,
        content:
          `本层结构层高 ${ws.floor.elevationMm}mm，设计完成吊顶 ${ws.floor.ceilingHeightMm}mm，共 ${ws.rooms.length} 个功能区、${lights.length} 盏灯具。` +
          `请结合立面造型与窗帘盒位置复核射灯离墙距离（建议 250~350mm）与洗墙角度。`,
        deviceInstanceId: null
      })
    }

    // 2. 水电工交底：开关零火、插座专线、给排水试压与强电安全免责声明
    if (switches.length > 0 || sockets.length > 0 || waterDevices.length > 0 || ws.circuits.length > 0) {
      const circuitLines = ws.circuits.map((c) => {
        const load = calculateCircuitLoad(c, ws.switchBindings, ws.cableRuns, ws.devices)
        return `${c.circuitCode}(${c.name}, ${c.wireSpec}, 预计 ${load.totalWatts}W / ${load.estimatedAmps}A)`
      })
      const waterSummary =
        waterDevices.length > 0
          ? ` 给排水点位 ${waterDevices.length} 处，冷热水遵从“左热右冷”间距 150mm，试压 0.8MPa 稳压 30 分钟无压降后封槽。`
          : ''
      drafts.push({
        floorId: ws.floor.id,
        targetRole: 'electrician',
        title: `[${floorTag}] 强电开关插座、专线回路与给排水施工交底`,
        content:
          `本层共 ${switches.length} 个开关面板（H=1300~1350mm，智能开关底盒须预留 L+N 零线与 60mm 深底盒）、${sockets.length} 个插座及大功率点位（16A/电热水器/蒸烤箱/空调须单独 4mm² 专线配 30mA 漏保）。` +
          (circuitLines.length > 0 ? ` 回路清单：${circuitLines.join('；')}。` : '') +
          waterSummary +
          ` ${STRONG_CURRENT_DISCLAIMER}`,
        deviceInstanceId: switches[0]?.id ?? sockets[0]?.id ?? null
      })
    }

    // 3. 弱电施工交底：网线规格、PoE 交换机预算与线缆采购汇总
    const weakBom = summarizeCableBom(ws.cableRuns.filter((r) => r.cableKind === 'weak'))
    if (netDevices.length > 0 || ws.networkLinks.length > 0 || weakBom.length > 0) {
      const poeWarnings = ws.devices
        .filter((d) => d.snapshot.portCount > 0 || d.symbolCode === 'NET_BOX')
        .flatMap((d) => evaluateSwitchPoeBudget(d, ws.networkLinks).warnings)
      const bomDesc = weakBom
        .map((b) => `${b.cableSpec} 建议采购 ${(b.totalPurchaseMm / 1000).toFixed(0)}m`)
        .join('，')
      drafts.push({
        floorId: ws.floor.id,
        targetRole: 'weak_current',
        title: `[${floorTag}] 弱电布线与 PoE 网络端口交底`,
        content:
          `本层弱电设备 ${netDevices.length} 台、网络链路 ${ws.networkLinks.length} 条。` +
          (bomDesc ? `线缆采购参考：${bomDesc}。` : '') +
          (poeWarnings.length > 0 ? ` ⚠ 注意：${poeWarnings.join('；')}` : ' 强弱电管间距 ≥300mm，交叉包锡箔纸屏蔽，全部网线做好通断与编号标签。'),
        deviceInstanceId: netDevices[0]?.id ?? null
      })
    }

    // 4. 木工吊顶交底：汇总灯具、窗帘盒、中央空调/新风、吸顶AP/浴霸等预留三值及待核实项
    if (carpenterCheckDevices.length > 0) {
      const pendingItems: string[] = []
      const verifiedItems: string[] = []
      for (const dev of carpenterCheckDevices) {
        for (const ov of dev.installOverrides) {
          const ev = evaluateInstallReserve({
            manufacturerMinMm: ov.manufacturerMinMm,
            designRecommendedMm: ov.designRecommendedMm,
            projectConfirmedMm: ov.projectConfirmedMm,
            measurementDatum: ov.measurementDatum
          })
          const desc = `${dev.deviceCode}(${ov.ruleName}: 厂家最小=${ev.manufacturerDisplay}, 设计推荐=${ev.designDisplay}, 现场确认=${ev.confirmedDisplay})`
          if (ev.verifyStatus === 'verified') verifiedItems.push(desc)
          else pendingItems.push(desc)
        }
      }

      const curtainCount = ws.devices.filter(
        (d) => d.symbolCode === 'CUR_TRACK' || d.symbolCode === 'CUR_ROLLER'
      ).length
      const acCount = ws.devices.filter(
        (d) => d.symbolCode === 'HVAC_INDOOR' || d.symbolCode === 'HVAC_FRESH'
      ).length

      drafts.push({
        floorId: ws.floor.id,
        targetRole: 'carpenter',
        title: `[${floorTag}] 木工吊顶开孔、窗帘盒与设备检修口交底`,
        content:
          `本层需木工配合预留 ${lights.length} 处灯具开孔、${curtainCount} 处电动窗帘盒（单轨净宽≥180mm / 双轨≥220~250mm 顶部加木工板加固）、${acCount} 处空调风口及检修口（含磁吸/LED恒压电源检修口）。` +
          (verifiedItems.length > 0 ? `已确认项：${verifiedItems.join('；')}。` : '') +
          (pendingItems.length > 0
            ? ` ⚠ 以下项目尚需现场复尺确认：${pendingItems.join('；')}。`
            : ''),
        deviceInstanceId: carpenterCheckDevices[0]?.id ?? null
      })
    }

    // 5. 安装调试交底：开关按键绑定、智能联动与灯光情景
    if (ws.switchBindings.length > 0 || ws.smartLinkages.length > 0 || ws.lightingScenes.length > 0 || ws.devices.length > 0) {
      const bindingSummary = ws.switchBindings.map((b) => {
        const sw = ws.devices.find((d) => d.id === b.switchDeviceId)
        const tgt = ws.devices.find((d) => d.id === b.targetDeviceId)
        return `${sw?.deviceCode ?? '?'}[第${b.gangIndex}键]->${tgt?.deviceCode ?? '回路'}`
      })
      const linkageSummary = ws.smartLinkages.map((l) => {
        const src = ws.devices.find((d) => d.id === l.sourceDeviceId)
        const tgt = ws.devices.find((d) => d.id === l.targetDeviceId)
        return `${src?.deviceCode ?? '?'}(${l.triggerEvent})->${tgt?.deviceCode ?? '?'}`
      })
      const sceneNames = ws.lightingScenes.map((s) => s.name).join('、')
      drafts.push({
        floorId: ws.floor.id,
        targetRole: 'commissioning',
        title: `[${floorTag}] 智能设备入网、按键映射与自动化联动调试`,
        content:
          `本层共计 ${ws.devices.length} 台智能设备，需配置 ${ws.switchBindings.length} 组开关控制、${ws.smartLinkages.length} 条智能联动。` +
          (bindingSummary.length > 0 ? ` 按键映射：${bindingSummary.join('，')}。` : '') +
          (linkageSummary.length > 0 ? ` 自动化联动：${linkageSummary.join('；')}。` : '') +
          (sceneNames ? ` 情景模式(${sceneNames})调试时逐一验证色温与防频闪。` : ''),
        deviceInstanceId: null
      })
    }

    // 6. 业主确认交底：全层设备清单与参考造价汇总
    const totalPrice = ws.devices.reduce((sum, d) => sum + (d.snapshot.unitPriceCny || 0), 0)
    drafts.push({
      floorId: ws.floor.id,
      targetRole: 'owner',
      title: `[${floorTag}] 业主点位与产品预算确认单`,
      content:
        `本层共配置智能设备 ${ws.devices.length} 台（灯具 ${lights.length} / 开关 ${switches.length} / 弱电 ${netDevices.length}），` +
        `按当前产品下单快照计算设备参考预算 ¥${totalPrice.toFixed(2)}（不含线材及辅材人工）。请核对主要出入口开关位置与重点灯具氛围需求。`,
      deviceInstanceId: null
    })
  }

  return drafts
}
