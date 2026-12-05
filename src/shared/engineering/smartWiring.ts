import type {
  CableKind,
  CableRunRecord,
  DeviceInstanceRecord,
  PointMm,
  SmartLinkageType,
  SwitchBindingRecord
} from '../types/domain'

/**
 * 智能家居设备关联自动推荐 & 一键横平竖直水电走线规划引擎（纯 TypeScript，零副作用）
 */

export interface SmartLinkagePresetSuggestion {
  linkageType: SmartLinkageType
  triggerEvent: string
  actionDesc: string
}

/**
 * 根据触发设备与目标设备的品类/符号，自动推荐给小白设计师直观的中文智能联动规则
 */
export function suggestSmartLinkagePreset(
  source: DeviceInstanceRecord,
  target: DeviceInstanceRecord
): SmartLinkagePresetSuggestion {
  const srcSym = source.symbolCode
  const tgtSym = target.symbolCode
  const tgtCat = target.snapshot.category

  if (srcSym === 'SEC_LOCK') {
    return {
      linkageType: 'security',
      triggerEvent: '门锁人脸/指纹验证开门（回家）',
      actionDesc:
        tgtCat === 'curtain'
          ? '自动拉开客厅/卧室电动窗帘'
          : tgtCat === 'light'
            ? '自动亮起玄关与走廊迎宾灯光'
            : tgtCat === 'water_hvac'
              ? '自动开启空调/新风至舒适模式'
              : `触发回家联动：启动 ${target.label}`
    }
  }

  if (srcSym === 'SEN_WATER') {
    return {
      linkageType: 'security',
      triggerEvent: '检测到厨卫地面渗水/漏水',
      actionDesc: `立即推送报警并联动关闭/通知 ${target.label}`
    }
  }

  if (srcSym === 'SEN_SMOKE') {
    return {
      linkageType: 'security',
      triggerEvent: '检测到厨房烟雾/燃气异常',
      actionDesc: `声光告警并联动开启排风 / 通知 ${target.label}`
    }
  }

  if (srcSym === 'SEN_DOOR') {
    return {
      linkageType: 'automation',
      triggerEvent: '门磁检测到推门/开窗动作',
      actionDesc:
        tgtCat === 'water_hvac'
          ? '自动暂停空调/新风避免能耗浪费'
          : tgtCat === 'light'
            ? '推门自动点亮对应区域照明'
            : `联动触发 ${target.label}`
    }
  }

  if (srcSym === 'SEN_PRESENCE' || srcSym === 'SEN_PIR') {
    return {
      linkageType: 'automation',
      triggerEvent: '检测到空间有人进入（无人延时关闭）',
      actionDesc:
        tgtCat === 'light'
          ? '有人自动亮灯，离开延时熄灭'
          : tgtCat === 'curtain'
            ? '自动拉开窗帘或调节透光'
            : `自动开启 ${target.label}`
    }
  }

  if (srcSym === 'SEN_TEMP' || srcSym === 'SW_HVAC' || srcSym === 'SW_FLOOR_HEAT') {
    return {
      linkageType: 'automation',
      triggerEvent: '室内温湿度/空气质量超出舒适阈值',
      actionDesc: `自动调节 ${target.label} 运行风速与温度`
    }
  }

  if (srcSym === 'SW_SCREEN' || srcSym === 'SW_SCENE' || srcSym === 'GW_HUB') {
    return {
      linkageType: 'scene',
      triggerEvent: '中控屏/场景面板一键触发情景',
      actionDesc:
        tgtCat === 'curtain'
          ? '一键开合电动窗帘至指定比例'
          : tgtCat === 'light'
            ? '切换预设亮度与色温（观影/会客/起夜）'
            : `一键协同执行 ${target.label}`
    }
  }

  if (tgtSym === 'CUR_TRACK' || tgtSym === 'CUR_ROLLER') {
    return {
      linkageType: 'scene',
      triggerEvent: `${source.label} 触发控制指令`,
      actionDesc: '自动开合电动窗帘'
    }
  }

  return {
    linkageType: 'automation',
    triggerEvent: `${source.label} 状态变化触发`,
    actionDesc: `自动控制 ${target.label} 执行联动动作`
  }
}

/**
 * 在两台设备之间自动生成“横平竖直”水电穿管直角拐弯路径（含适度平行错开偏移防止完全重叠）
 */
export function buildOrthogonalCablePath(
  from: PointMm,
  to: PointMm,
  channelOffsetMm = 0
): PointMm[] {
  const dx = Math.abs(to.xMm - from.xMm)
  const dy = Math.abs(to.yMm - from.yMm)

  if (dx < 20 && dy < 20) {
    return [
      { xMm: Math.round(from.xMm), yMm: Math.round(from.yMm) },
      { xMm: Math.round(to.xMm), yMm: Math.round(to.yMm) }
    ]
  }

  // 如果水平和垂直距离均较小，走单直角 L 形；如果距离大且有并行偏移，微调拐点横纵线位置
  if (dx >= dy) {
    const cornerX = Math.round(to.xMm + channelOffsetMm)
    return [
      { xMm: Math.round(from.xMm), yMm: Math.round(from.yMm) },
      { xMm: cornerX, yMm: Math.round(from.yMm) },
      { xMm: cornerX, yMm: Math.round(to.yMm) },
      ...(cornerX !== Math.round(to.xMm)
        ? [{ xMm: Math.round(to.xMm), yMm: Math.round(to.yMm) }]
        : [])
    ]
  }

  const cornerY = Math.round(to.yMm + channelOffsetMm)
  return [
    { xMm: Math.round(from.xMm), yMm: Math.round(from.yMm) },
    { xMm: Math.round(from.xMm), yMm: cornerY },
    { xMm: Math.round(to.xMm), yMm: cornerY },
    ...(cornerY !== Math.round(to.yMm)
      ? [{ xMm: Math.round(to.xMm), yMm: Math.round(to.yMm) }]
      : [])
  ]
}

export interface PlannedCableRunDraft {
  fromDeviceId: string
  toDeviceId: string
  cableKind: CableKind
  cableSpec: string
  points: PointMm[]
}

function makePairKey(a: string, b: string, kind: CableKind): string {
  return a < b ? `${kind}:${a}:${b}` : `${kind}:${b}:${a}`
}

/**
 * 为楼层一键自动规划横平竖直强弱电穿管走线（跳过已有起终点走线的设备对）
 * - 强电部分：
 *   1) 开关控制线（按 switchBindings：开关 -> 受控灯具）使用 BV-3x1.5 控制线
 *   2) 强电主配电箱（若无配电箱则选首台开关或中心位附近配电箱）-> 各插座/空调/窗帘/浴霸/网关电源
 * - 弱电部分：
 *   1) 弱电箱/PoE 交换机/主路由器 -> AP、中控屏、智能网关、摄像头、智能门锁/传感器需要网线的点位
 * - 水路部分（mode === 'all' 时同步规划）：
 *   1) 从总水阀引冷水给水管到热水器、冷热水点位、净水器与洗衣烘干/扫地机上下水点位
 *   2) 从燃气/电热水器引热水保温管到全屋冷热水点位
 */
export function planAutoFloorWiring(
  devices: readonly DeviceInstanceRecord[],
  switchBindings: readonly SwitchBindingRecord[],
  existingCableRuns: readonly CableRunRecord[],
  mode: 'all' | 'power' | 'weak' = 'all'
): PlannedCableRunDraft[] {
  const drafts: PlannedCableRunDraft[] = []
  const existingKeys = new Set<string>()
  for (const run of existingCableRuns) {
    if (run.fromDeviceId && run.toDeviceId) {
      existingKeys.add(makePairKey(run.fromDeviceId, run.toDeviceId, run.cableKind))
    }
  }

  const deviceById = new Map(devices.map((d) => [d.id, d]))

  const addDraftIfNew = (
    from: DeviceInstanceRecord,
    to: DeviceInstanceRecord,
    cableKind: CableKind,
    cableSpec: string,
    offsetIndex: number
  ) => {
    if (from.id === to.id) return
    const key = makePairKey(from.id, to.id, cableKind)
    if (existingKeys.has(key)) return
    existingKeys.add(key)

    const offsetMm = ((offsetIndex % 5) - 2) * 45
    drafts.push({
      fromDeviceId: from.id,
      toDeviceId: to.id,
      cableKind,
      cableSpec,
      points: buildOrthogonalCablePath(
        { xMm: from.positionXMm, yMm: from.positionYMm },
        { xMm: to.positionXMm, yMm: to.positionYMm },
        offsetMm
      )
    })
  }

  if (mode === 'all' || mode === 'power') {
    let idx = 0
    // 1. 开关控灯穿管线（已绑定控灯关系的先自动连好电工穿管）
    for (const binding of switchBindings) {
      if (!binding.targetDeviceId) continue
      const sw = deviceById.get(binding.switchDeviceId)
      const light = deviceById.get(binding.targetDeviceId)
      if (sw && light) {
        addDraftIfNew(sw, light, 'power', 'BV-3x1.5', idx++)
      }
    }

    // 2. 从强电配电箱向插座/开关/空调/窗帘等强电点位穿管（严禁缺配电箱时强行连向弱电箱 NET_BOX！）
    const pwrHub = devices.find((d) => d.symbolCode === 'PWR_BOX')

    if (pwrHub) {
      // 普通 5 孔插座按相邻最近串接（每串最多 4 个）避免全屋画成 60 根放射管
      const normalSockets = devices.filter(
        (d) =>
          d.id !== pwrHub.id &&
          d.snapshot.category === 'socket' &&
          d.symbolCode !== 'SKT_16A' &&
          d.symbolCode !== 'APP_FRIDGE' &&
          d.symbolCode !== 'LEB_BOX' &&
          d.snapshot.ratedPowerW < 2000
      )
      const chainedSocketIds = new Set<string>()
      const remainingSockets = [...normalSockets]
      while (remainingSockets.length > 0) {
        // 挑选距离配电箱最近的插座作为该串第 1 个起端
        remainingSockets.sort(
          (a, b) =>
            Math.hypot(a.positionXMm - pwrHub.positionXMm, a.positionYMm - pwrHub.positionYMm) -
            Math.hypot(b.positionXMm - pwrHub.positionXMm, b.positionYMm - pwrHub.positionYMm)
        )
        let prev = remainingSockets.shift()!
        addDraftIfNew(pwrHub, prev, 'power', 'BV-3x2.5', idx++)
        chainedSocketIds.add(prev.id)

        let hops = 1
        while (hops < 4 && remainingSockets.length > 0) {
          remainingSockets.sort(
            (a, b) =>
              Math.hypot(a.positionXMm - prev.positionXMm, a.positionYMm - prev.positionYMm) -
              Math.hypot(b.positionXMm - prev.positionXMm, b.positionYMm - prev.positionYMm)
          )
          const nearest = remainingSockets[0]
          const dist = Math.hypot(
            nearest.positionXMm - prev.positionXMm,
            nearest.positionYMm - prev.positionYMm
          )
          if (dist > 4500) break
          remainingSockets.shift()
          addDraftIfNew(prev, nearest, 'power', 'BV-3x2.5', idx++)
          chainedSocketIds.add(nearest.id)
          prev = nearest
          hops += 1
        }
      }

      for (const dev of devices) {
        if (dev.id === pwrHub.id || chainedSocketIds.has(dev.id)) continue
        if (dev.symbolCode === 'LEB_BOX') continue
        const cat = dev.snapshot.category
        if (cat === 'socket') {
          const heavy =
            dev.symbolCode === 'SKT_16A' ||
            dev.symbolCode === 'APP_FRIDGE' ||
            dev.snapshot.ratedPowerW >= 2000
          addDraftIfNew(pwrHub, dev, 'power', heavy ? 'BV-3x4' : 'BV-3x2.5', idx++)
        } else if (cat === 'water_hvac') {
          if (
            dev.symbolCode === 'HVAC_INDOOR' ||
            dev.symbolCode === 'APP_DRYER' ||
            dev.symbolCode === 'WATER_HEATER_ELEC' ||
            dev.symbolCode === 'APP_OVEN' ||
            dev.symbolCode === 'APP_YUBA'
          ) {
            addDraftIfNew(pwrHub, dev, 'power', 'BV-3x4', idx++)
          } else if (
            dev.symbolCode === 'APP_SWEEPER' ||
            dev.symbolCode === 'HVAC_FRESH' ||
            dev.symbolCode === 'WATER_HEATER_GAS' ||
            dev.symbolCode === 'APP_RANGE_HOOD' ||
            dev.symbolCode === 'APP_PURIFIER' ||
            dev.symbolCode === 'APP_CLOTHES_RACK'
          ) {
            addDraftIfNew(pwrHub, dev, 'power', 'BV-3x2.5', idx++)
          }
        } else if (cat === 'switch' || cat === 'curtain') {
          // 电池贴墙无线场景开关无需拉强电电源线
          if (
            dev.symbolCode === 'SW_SCENE' &&
            /battery|无线|锂电/i.test(dev.snapshot.powerMode)
          ) {
            continue
          }
          addDraftIfNew(pwrHub, dev, 'power', 'BV-3x2.5', idx++)
        }
      }
    }
  }

  if (mode === 'all' || mode === 'weak') {
    let idx = 0
    const weakHub =
      devices.find((d) => d.symbolCode === 'NET_SWITCH_POE') ??
      devices.find((d) => d.symbolCode === 'NET_BOX') ??
      devices.find((d) => d.symbolCode === 'NET_ROUTER')

    if (weakHub) {
      for (const dev of devices) {
        if (dev.id === weakHub.id) continue
        if (dev.symbolCode === 'GW_IR') continue // 红外遥控器通常为 Wi-Fi/USB，无需拉六类网线
        if (dev.symbolCode === 'AUDIO_SPK') {
          addDraftIfNew(weakHub, dev, 'weak', 'RVH-2x1.5 音箱线', idx++)
          continue
        }
        const isWiredWeakEndpoint =
          dev.snapshot.category === 'network' ||
          dev.snapshot.category === 'gateway' ||
          dev.symbolCode === 'SW_SCREEN' ||
          dev.symbolCode === 'SEC_CAM' ||
          dev.symbolCode === 'APP_TV_WALL'
        if (isWiredWeakEndpoint) {
          addDraftIfNew(weakHub, dev, 'weak', 'Cat6A', idx++)
        }
      }
    }
  }

  // 水路自动走管：仅在“一键全屋走线”模式下为厨卫/水阀/热水器生成冷热水正交给水管
  if (mode === 'all') {
    let wIdx = 0
    const waterHeater =
      devices.find((d) => d.symbolCode === 'WATER_HEATER_GAS') ??
      devices.find((d) => d.symbolCode === 'WATER_HEATER_ELEC')
    const mainValve =
      devices.find((d) => d.symbolCode === 'WATER_VALVE_MAIN') ?? waterHeater

    if (mainValve) {
      for (const dev of devices) {
        if (dev.id === mainValve.id) continue
        if (
          dev.symbolCode === 'WATER_HEATER_GAS' ||
          dev.symbolCode === 'WATER_HEATER_ELEC' ||
          dev.symbolCode === 'WATER_COLD_HOT' ||
          dev.symbolCode === 'WATER_COLD_ONLY' ||
          dev.symbolCode === 'APP_PURIFIER' ||
          dev.symbolCode === 'APP_SWEEPER' ||
          dev.symbolCode === 'APP_DRYER'
        ) {
          addDraftIfNew(mainValve, dev, 'water_cold', 'PPR DN25/20 冷水管', wIdx++)
        }
      }
    }

    if (waterHeater) {
      for (const dev of devices) {
        if (dev.id === waterHeater.id) continue
        if (dev.symbolCode === 'WATER_COLD_HOT') {
          addDraftIfNew(waterHeater, dev, 'water_hot', 'PPR DN20 热水管', wIdx++)
        }
      }
    }
  }

  return drafts
}
