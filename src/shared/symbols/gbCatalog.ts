import type { LightingOpticalParams, ProductCategory } from '../types/domain'

/**
 * 中国建筑电气制图标准图例库（严格遵循规则 04：GB/T 4728 & GB/T 50786）
 *
 * 所有矢量图元以符号中心 (0, 0) 为原点，单位为局部相对符号像素（基础半径约 10~14 单位），
 * 供前端 Konva 渲染、SVG 预览以及 Slice 4 DXF BLOCK 块定义共同使用。
 */

export type SymbolPrimitive =
  | { kind: 'circle'; cx: number; cy: number; r: number; filled?: boolean }
  | { kind: 'line'; points: number[]; dashed?: boolean }
  | { kind: 'rect'; x: number; y: number; width: number; height: number; cornerRadius?: number }
  | { kind: 'arc'; cx: number; cy: number; r: number; startAngle: number; endAngle: number; dashed?: boolean }
  | { kind: 'text'; x: number; y: number; text: string; fontSize: number }

export type GbSymbolCode =
  | 'SW_1G_1W'
  | 'SW_2G_1W'
  | 'SW_3G_1W'
  | 'SW_4G_1W'
  | 'SW_1G_2W'
  | 'SW_2G_2W'
  | 'SW_MID'
  | 'SW_SCENE'
  | 'SW_SCREEN'
  | 'SW_DIMMER'
  | 'SW_YUBA'
  | 'SW_HVAC'
  | 'SW_FLOOR_HEAT'
  | 'LT_DOWNLIGHT'
  | 'LT_SPOT'
  | 'LT_TRACK'
  | 'LT_STRIP'
  | 'LT_CHANDELIER'
  | 'LT_CEILING'
  | 'LT_GRILLE'
  | 'LT_WALL'
  | 'LT_NIGHT'
  | 'LT_PANEL'
  | 'LT_BALCONY'
  | 'SKT_5PIN'
  | 'SKT_5PIN_SW'
  | 'SKT_16A'
  | 'SKT_SPLASH'
  | 'SKT_FLOOR'
  | 'SKT_CURTAIN'
  | 'SKT_TOILET'
  | 'PWR_BOX'
  | 'CUR_TRACK'
  | 'CUR_ROLLER'
  | 'SEN_PRESENCE'
  | 'SEN_PIR'
  | 'SEN_DOOR'
  | 'SEN_WATER'
  | 'SEN_SMOKE'
  | 'SEN_TEMP'
  | 'SEC_LOCK'
  | 'SEC_CAM'
  | 'NET_AP_CEIL'
  | 'NET_AP_WALL'
  | 'NET_BOX'
  | 'NET_SWITCH_POE'
  | 'NET_ROUTER'
  | 'GW_HUB'
  | 'GW_IR'
  | 'AUDIO_SPK'
  | 'HVAC_INDOOR'
  | 'HVAC_FRESH'
  | 'WATER_COLD_HOT'
  | 'WATER_DRAIN'
  | 'APP_SWEEPER'
  | 'APP_DRYER'
  | 'WATER_HEATER_GAS'
  | 'WATER_HEATER_ELEC'
  | 'APP_RANGE_HOOD'
  | 'APP_FRIDGE'
  | 'APP_OVEN'
  | 'APP_PURIFIER'
  | 'WATER_VALVE_MAIN'
  | 'APP_TV_WALL'
  | 'WATER_COLD_ONLY'
  | 'LEB_BOX'
  | 'GAS_VALVE'
  | 'APP_YUBA'
  | 'APP_CLOTHES_RACK'
  | 'LT_DRIVER'
  | 'SEC_INTERCOM'
  | 'HVAC_MANIFOLD'

export interface GbSymbolSpec {
  code: GbSymbolCode
  name: string
  category: ProductCategory
  /** 默认写入的国标图层编码 */
  defaultLayerCode:
    | 'E-SWITCH'
    | 'E-LIGHT'
    | 'E-WEAK'
    | 'E-POWER'
    | 'W-COLD'
    | 'W-HOT'
    | 'W-DRAIN'
    | 'M-HVAC'
    | 'E-SMART'
  /** 设备工程编号前缀（如 SW / LT / AP / SN / TD） */
  codePrefix: string
  /** 默认安装高度（mm） */
  defaultInstallHeightMm: number
  /** 默认是否附带灯光光学模型 */
  hasOptics: boolean
  defaultLighting?: LightingOpticalParams
  /** 标准矢量图元定义 */
  primitives: readonly SymbolPrimitive[]
}

/** 辅助生成带 N 条短横撇的单控开关矢量 */
function makeSingleWaySwitchPrimitives(gangs: number): SymbolPrimitive[] {
  const primitives: SymbolPrimitive[] = [
    { kind: 'circle', cx: 0, cy: 0, r: 5 },
    // 45° 右上方斜出线
    { kind: 'line', points: [3.5, -3.5, 14, -14] }
  ]
  for (let i = 0; i < gangs; i += 1) {
    const t = 1 - i * 0.22
    const x = 14 * t
    const y = -14 * t
    // 垂直于 45° 斜线的短横撇
    primitives.push({ kind: 'line', points: [x - 3, y - 3, x + 3, y + 3] })
  }
  return primitives
}

/** 辅助生成双控开关矢量（双向 45° 斜出线 + 短横撇） */
function makeTwoWaySwitchPrimitives(gangs: number): SymbolPrimitive[] {
  const primitives: SymbolPrimitive[] = [
    { kind: 'circle', cx: 0, cy: 0, r: 5 },
    { kind: 'line', points: [3.5, -3.5, 14, -14] },
    { kind: 'line', points: [-3.5, 3.5, -14, 14] }
  ]
  for (let i = 0; i < gangs; i += 1) {
    const t = 1 - i * 0.25
    primitives.push({ kind: 'line', points: [14 * t - 3, -14 * t - 3, 14 * t + 3, -14 * t + 3] })
    primitives.push({ kind: 'line', points: [-14 * t - 3, 14 * t - 3, -14 * t + 3, 14 * t + 3] })
  }
  return primitives
}

/** 全套 16 种核心国标建筑电气符号目录 */
export const GB_SYMBOL_CATALOG: Record<GbSymbolCode, GbSymbolSpec> = {
  SW_1G_1W: {
    code: 'SW_1G_1W',
    name: '单联单控开关',
    category: 'switch',
    defaultLayerCode: 'E-SWITCH',
    codePrefix: 'SW',
    defaultInstallHeightMm: 1300,
    hasOptics: false,
    primitives: makeSingleWaySwitchPrimitives(1)
  },
  SW_2G_1W: {
    code: 'SW_2G_1W',
    name: '双联单控开关',
    category: 'switch',
    defaultLayerCode: 'E-SWITCH',
    codePrefix: 'SW',
    defaultInstallHeightMm: 1300,
    hasOptics: false,
    primitives: makeSingleWaySwitchPrimitives(2)
  },
  SW_3G_1W: {
    code: 'SW_3G_1W',
    name: '三联单控开关',
    category: 'switch',
    defaultLayerCode: 'E-SWITCH',
    codePrefix: 'SW',
    defaultInstallHeightMm: 1300,
    hasOptics: false,
    primitives: makeSingleWaySwitchPrimitives(3)
  },
  SW_4G_1W: {
    code: 'SW_4G_1W',
    name: '四联单控开关',
    category: 'switch',
    defaultLayerCode: 'E-SWITCH',
    codePrefix: 'SW',
    defaultInstallHeightMm: 1300,
    hasOptics: false,
    primitives: makeSingleWaySwitchPrimitives(4)
  },
  SW_1G_2W: {
    code: 'SW_1G_2W',
    name: '单联双控开关',
    category: 'switch',
    defaultLayerCode: 'E-SWITCH',
    codePrefix: 'SW',
    defaultInstallHeightMm: 1300,
    hasOptics: false,
    primitives: makeTwoWaySwitchPrimitives(1)
  },
  SW_2G_2W: {
    code: 'SW_2G_2W',
    name: '双联双控开关',
    category: 'switch',
    defaultLayerCode: 'E-SWITCH',
    codePrefix: 'SW',
    defaultInstallHeightMm: 1300,
    hasOptics: false,
    primitives: makeTwoWaySwitchPrimitives(2)
  },
  SW_MID: {
    code: 'SW_MID',
    name: '中途（多控）开关',
    category: 'switch',
    defaultLayerCode: 'E-SWITCH',
    codePrefix: 'SW',
    defaultInstallHeightMm: 1300,
    hasOptics: false,
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 5, filled: true },
      { kind: 'circle', cx: 0, cy: 0, r: 8 },
      { kind: 'line', points: [-12, -12, 12, 12] },
      { kind: 'line', points: [-12, 12, 12, -12] }
    ]
  },
  SW_SCENE: {
    code: 'SW_SCENE',
    name: '智能场景/无线面板',
    category: 'switch',
    defaultLayerCode: 'E-SWITCH',
    codePrefix: 'SW',
    defaultInstallHeightMm: 1300,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -9, y: -9, width: 18, height: 18, cornerRadius: 3 },
      { kind: 'text', x: -4, y: -5, text: 'S', fontSize: 10 }
    ]
  },
  SW_SCREEN: {
    code: 'SW_SCREEN',
    name: '智能中控屏',
    category: 'switch',
    defaultLayerCode: 'E-SWITCH',
    codePrefix: 'SW',
    defaultInstallHeightMm: 1350,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -12, y: -9, width: 24, height: 18 },
      { kind: 'rect', x: -9, y: -6, width: 18, height: 12 },
      { kind: 'line', points: [-9, 6, 9, -6] },
      { kind: 'text', x: -3, y: -5, text: 'P', fontSize: 9 }
    ]
  },
  LT_DOWNLIGHT: {
    code: 'LT_DOWNLIGHT',
    name: '嵌入式筒灯',
    category: 'light',
    defaultLayerCode: 'E-LIGHT',
    codePrefix: 'LT',
    defaultInstallHeightMm: 2600,
    hasOptics: true,
    defaultLighting: {
      beamAngleDeg: 60,
      tiltAngleDeg: 0,
      aimAzimuthDeg: 0,
      luminousFluxLm: 800,
      powerW: 10,
      cctMinK: 2700,
      cctMaxK: 6500,
      previewCctK: 3500,
      workPlaneHeightMm: 0,
      dimmingPercent: 100
    },
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 9 },
      { kind: 'circle', cx: 0, cy: 0, r: 4.5 }
    ]
  },
  LT_SPOT: {
    code: 'LT_SPOT',
    name: '方向防眩射灯',
    category: 'light',
    defaultLayerCode: 'E-LIGHT',
    codePrefix: 'LT',
    defaultInstallHeightMm: 2600,
    hasOptics: true,
    defaultLighting: {
      beamAngleDeg: 24,
      tiltAngleDeg: 18,
      aimAzimuthDeg: 0,
      luminousFluxLm: 950,
      powerW: 12,
      cctMinK: 2700,
      cctMaxK: 6000,
      previewCctK: 3000,
      workPlaneHeightMm: 0,
      dimmingPercent: 100
    },
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 9 },
      // 内部指向 +X 方向（0°）的照射方向箭头
      { kind: 'line', points: [-5, 0, 12, 0] },
      { kind: 'line', points: [7, -4, 12, 0, 7, 4] }
    ]
  },
  LT_TRACK: {
    code: 'LT_TRACK',
    name: '磁吸轨道灯',
    category: 'light',
    defaultLayerCode: 'E-LIGHT',
    codePrefix: 'LT',
    defaultInstallHeightMm: 2600,
    hasOptics: true,
    defaultLighting: {
      beamAngleDeg: 36,
      tiltAngleDeg: 15,
      aimAzimuthDeg: 90,
      luminousFluxLm: 1400,
      powerW: 18,
      cctMinK: 2700,
      cctMaxK: 6500,
      previewCctK: 3500,
      workPlaneHeightMm: 0,
      dimmingPercent: 100
    },
    primitives: [
      { kind: 'line', points: [-18, -3, 18, -3] },
      { kind: 'line', points: [-18, 3, 18, 3] },
      { kind: 'line', points: [-18, -3, -18, 3] },
      { kind: 'line', points: [18, -3, 18, 3] },
      { kind: 'circle', cx: -8, cy: 0, r: 2, filled: true },
      { kind: 'circle', cx: 8, cy: 0, r: 2, filled: true }
    ]
  },
  LT_STRIP: {
    code: 'LT_STRIP',
    name: '线性灯带',
    category: 'light',
    defaultLayerCode: 'E-LIGHT',
    codePrefix: 'LT',
    defaultInstallHeightMm: 2650,
    hasOptics: true,
    defaultLighting: {
      beamAngleDeg: 120,
      tiltAngleDeg: 0,
      aimAzimuthDeg: 0,
      luminousFluxLm: 1200,
      powerW: 14,
      cctMinK: 2700,
      cctMaxK: 6000,
      previewCctK: 3000,
      workPlaneHeightMm: 0,
      dimmingPercent: 85
    },
    primitives: [
      { kind: 'line', points: [-18, 0, 18, 0], dashed: true },
      { kind: 'line', points: [-14, -3, -10, 3] },
      { kind: 'line', points: [-4, -3, 0, 3] },
      { kind: 'line', points: [6, -3, 10, 3] }
    ]
  },
  SEN_PRESENCE: {
    code: 'SEN_PRESENCE',
    name: '人体存在传感器',
    category: 'sensor',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'SN',
    defaultInstallHeightMm: 2600,
    hasOptics: false,
    primitives: [
      { kind: 'line', points: [0, -7, 7, 5, -7, 5, 0, -7] },
      { kind: 'arc', cx: 0, cy: 0, r: 12, startAngle: 35, endAngle: 145, dashed: true }
    ]
  },
  NET_AP_CEIL: {
    code: 'NET_AP_CEIL',
    name: '吸顶无线 AP',
    category: 'network',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'AP',
    defaultInstallHeightMm: 2600,
    hasOptics: false,
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 10 },
      { kind: 'text', x: -7, y: -4, text: 'AP', fontSize: 9 }
    ]
  },
  NET_BOX: {
    code: 'NET_BOX',
    name: '弱电信息箱',
    category: 'network',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'TD',
    defaultInstallHeightMm: 500,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -12, y: -8, width: 24, height: 16 },
      { kind: 'line', points: [-12, 8, 12, -8] },
      { kind: 'text', x: -10, y: -6, text: 'TD', fontSize: 8 }
    ]
  },

  // === 扩充：智能温控与调光开关 ===
  SW_DIMMER: {
    code: 'SW_DIMMER',
    name: '智能调光旋钮开关',
    category: 'switch',
    defaultLayerCode: 'E-SWITCH',
    codePrefix: 'SW',
    defaultInstallHeightMm: 1300,
    hasOptics: false,
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 7 },
      { kind: 'line', points: [-4, 4, 5, -5] },
      { kind: 'text', x: -3, y: -4, text: 'D', fontSize: 8 }
    ]
  },
  SW_YUBA: {
    code: 'SW_YUBA',
    name: '智能浴霸开关面板',
    category: 'switch',
    defaultLayerCode: 'E-SWITCH',
    codePrefix: 'SW',
    defaultInstallHeightMm: 1300,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -10, y: -8, width: 20, height: 16, cornerRadius: 2 },
      { kind: 'text', x: -8, y: -4, text: '浴霸', fontSize: 7 }
    ]
  },
  SW_HVAC: {
    code: 'SW_HVAC',
    name: '空调智能温控面板',
    category: 'switch',
    defaultLayerCode: 'E-SWITCH',
    codePrefix: 'AC',
    defaultInstallHeightMm: 1350,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -10, y: -8, width: 20, height: 16, cornerRadius: 2 },
      { kind: 'text', x: -7, y: -4, text: 'AC', fontSize: 8 }
    ]
  },
  SW_FLOOR_HEAT: {
    code: 'SW_FLOOR_HEAT',
    name: '地暖智能温控器',
    category: 'switch',
    defaultLayerCode: 'E-SWITCH',
    codePrefix: 'FH',
    defaultInstallHeightMm: 1350,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -10, y: -8, width: 20, height: 16, cornerRadius: 2 },
      { kind: 'text', x: -7, y: -4, text: '地暖', fontSize: 7 }
    ]
  },

  // === 扩充：基础家居照明灯具 ===
  LT_CHANDELIER: {
    code: 'LT_CHANDELIER',
    name: '主灯 / 吊灯',
    category: 'light',
    defaultLayerCode: 'E-LIGHT',
    codePrefix: 'LT',
    defaultInstallHeightMm: 2500,
    hasOptics: true,
    defaultLighting: {
      beamAngleDeg: 120,
      tiltAngleDeg: 0,
      aimAzimuthDeg: 0,
      luminousFluxLm: 2600,
      powerW: 36,
      cctMinK: 2700,
      cctMaxK: 6500,
      previewCctK: 3500,
      workPlaneHeightMm: 0,
      dimmingPercent: 100
    },
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 10 },
      { kind: 'line', points: [-10, 0, 10, 0] },
      { kind: 'line', points: [0, -10, 0, 10] },
      { kind: 'circle', cx: 0, cy: 0, r: 4 }
    ]
  },
  LT_CEILING: {
    code: 'LT_CEILING',
    name: '卧室 / 客厅吸顶灯',
    category: 'light',
    defaultLayerCode: 'E-LIGHT',
    codePrefix: 'LT',
    defaultInstallHeightMm: 2700,
    hasOptics: true,
    defaultLighting: {
      beamAngleDeg: 120,
      tiltAngleDeg: 0,
      aimAzimuthDeg: 0,
      luminousFluxLm: 2200,
      powerW: 28,
      cctMinK: 2700,
      cctMaxK: 6500,
      previewCctK: 4000,
      workPlaneHeightMm: 0,
      dimmingPercent: 100
    },
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 10 },
      { kind: 'circle', cx: 0, cy: 0, r: 6 },
      { kind: 'line', points: [-6, -6, 6, 6] }
    ]
  },
  LT_GRILLE: {
    code: 'LT_GRILLE',
    name: '格栅射灯 / 泛光条',
    category: 'light',
    defaultLayerCode: 'E-LIGHT',
    codePrefix: 'LT',
    defaultInstallHeightMm: 2600,
    hasOptics: true,
    defaultLighting: {
      beamAngleDeg: 36,
      tiltAngleDeg: 0,
      aimAzimuthDeg: 0,
      luminousFluxLm: 1100,
      powerW: 15,
      cctMinK: 2700,
      cctMaxK: 6000,
      previewCctK: 3500,
      workPlaneHeightMm: 0,
      dimmingPercent: 100
    },
    primitives: [
      { kind: 'rect', x: -14, y: -5, width: 28, height: 10 },
      { kind: 'line', points: [-7, -5, -7, 5] },
      { kind: 'line', points: [0, -5, 0, 5] },
      { kind: 'line', points: [7, -5, 7, 5] }
    ]
  },
  LT_WALL: {
    code: 'LT_WALL',
    name: '床头 / 走廊壁灯',
    category: 'light',
    defaultLayerCode: 'E-LIGHT',
    codePrefix: 'LT',
    defaultInstallHeightMm: 1650,
    hasOptics: true,
    defaultLighting: {
      beamAngleDeg: 75,
      tiltAngleDeg: 25,
      aimAzimuthDeg: 90,
      luminousFluxLm: 450,
      powerW: 6,
      cctMinK: 2700,
      cctMaxK: 4000,
      previewCctK: 3000,
      workPlaneHeightMm: 0,
      dimmingPercent: 80
    },
    primitives: [
      { kind: 'line', points: [-10, -8, -10, 8] },
      { kind: 'line', points: [-10, 0, -2, 0] },
      { kind: 'circle', cx: 3, cy: 0, r: 5 }
    ]
  },
  LT_NIGHT: {
    code: 'LT_NIGHT',
    name: '感应起夜地脚灯',
    category: 'light',
    defaultLayerCode: 'E-LIGHT',
    codePrefix: 'LT',
    defaultInstallHeightMm: 300,
    hasOptics: true,
    defaultLighting: {
      beamAngleDeg: 90,
      tiltAngleDeg: 35,
      aimAzimuthDeg: 90,
      luminousFluxLm: 120,
      powerW: 2,
      cctMinK: 2400,
      cctMaxK: 3000,
      previewCctK: 2700,
      workPlaneHeightMm: 0,
      dimmingPercent: 40
    },
    primitives: [
      { kind: 'rect', x: -8, y: -5, width: 16, height: 10, cornerRadius: 2 },
      { kind: 'line', points: [-5, 2, 5, 2] }
    ]
  },
  LT_PANEL: {
    code: 'LT_PANEL',
    name: '厨卫集成平板灯',
    category: 'light',
    defaultLayerCode: 'E-LIGHT',
    codePrefix: 'LT',
    defaultInstallHeightMm: 2400,
    hasOptics: true,
    defaultLighting: {
      beamAngleDeg: 120,
      tiltAngleDeg: 0,
      aimAzimuthDeg: 0,
      luminousFluxLm: 1600,
      powerW: 18,
      cctMinK: 4000,
      cctMaxK: 6000,
      previewCctK: 4500,
      workPlaneHeightMm: 0,
      dimmingPercent: 100
    },
    primitives: [
      { kind: 'rect', x: -11, y: -11, width: 22, height: 22 },
      { kind: 'line', points: [-11, -11, 11, 11] },
      { kind: 'line', points: [-11, 11, 11, -11] }
    ]
  },
  LT_BALCONY: {
    code: 'LT_BALCONY',
    name: '阳台 / 门厅防潮灯',
    category: 'light',
    defaultLayerCode: 'E-LIGHT',
    codePrefix: 'LT',
    defaultInstallHeightMm: 2600,
    hasOptics: true,
    defaultLighting: {
      beamAngleDeg: 110,
      tiltAngleDeg: 0,
      aimAzimuthDeg: 0,
      luminousFluxLm: 1100,
      powerW: 14,
      cctMinK: 3000,
      cctMaxK: 5000,
      previewCctK: 4000,
      workPlaneHeightMm: 0,
      dimmingPercent: 100
    },
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 8 },
      { kind: 'text', x: -4, y: -4, text: '阳', fontSize: 8 }
    ]
  },

  // === 扩充：强电插座与配电箱（施工必看） ===
  SKT_5PIN: {
    code: 'SKT_5PIN',
    name: '五孔普通插座 (10A)',
    category: 'socket',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'CZ',
    defaultInstallHeightMm: 300,
    hasOptics: false,
    primitives: [
      { kind: 'arc', cx: 0, cy: 4, r: 8, startAngle: 180, endAngle: 360 },
      { kind: 'line', points: [-8, 4, 8, 4] },
      { kind: 'line', points: [0, -4, 0, -9] }
    ]
  },
  SKT_5PIN_SW: {
    code: 'SKT_5PIN_SW',
    name: '带开关五孔插座',
    category: 'socket',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'CZ',
    defaultInstallHeightMm: 1100,
    hasOptics: false,
    primitives: [
      { kind: 'arc', cx: 0, cy: 4, r: 8, startAngle: 180, endAngle: 360 },
      { kind: 'line', points: [-8, 4, 8, 4] },
      { kind: 'line', points: [0, -4, 0, -10] },
      { kind: 'line', points: [-4, -8, 4, -8] }
    ]
  },
  SKT_16A: {
    code: 'SKT_16A',
    name: '大功率空调插座 (16A)',
    category: 'socket',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'CZ',
    defaultInstallHeightMm: 2200,
    hasOptics: false,
    primitives: [
      { kind: 'arc', cx: 0, cy: 4, r: 9, startAngle: 180, endAngle: 360 },
      { kind: 'line', points: [-9, 4, 9, 4] },
      { kind: 'text', x: -7, y: -2, text: '16A', fontSize: 7 }
    ]
  },
  SKT_SPLASH: {
    code: 'SKT_SPLASH',
    name: '厨卫防溅水插座',
    category: 'socket',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'CZ',
    defaultInstallHeightMm: 1300,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -9, y: -7, width: 18, height: 14 },
      { kind: 'arc', cx: 0, cy: 3, r: 6, startAngle: 180, endAngle: 360 },
      { kind: 'line', points: [-6, 3, 6, 3] }
    ]
  },
  SKT_FLOOR: {
    code: 'SKT_FLOOR',
    name: '桌面/地面弹起插座',
    category: 'socket',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'DC',
    defaultInstallHeightMm: 0,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -10, y: -10, width: 20, height: 20 },
      { kind: 'circle', cx: 0, cy: 0, r: 5 }
    ]
  },
  SKT_CURTAIN: {
    code: 'SKT_CURTAIN',
    name: '窗帘盒电源预留点',
    category: 'socket',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'CZ',
    defaultInstallHeightMm: 2600,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -8, y: -6, width: 16, height: 12 },
      { kind: 'text', x: -5, y: -4, text: '帘', fontSize: 8 }
    ]
  },
  SKT_TOILET: {
    code: 'SKT_TOILET',
    name: '智能马桶防溅插座',
    category: 'socket',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'CZ',
    defaultInstallHeightMm: 350,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -9, y: -7, width: 18, height: 14 },
      { kind: 'text', x: -5, y: -4, text: '马', fontSize: 8 }
    ]
  },
  PWR_BOX: {
    code: 'PWR_BOX',
    name: '强电总配电箱 (AL)',
    category: 'socket',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'AL',
    defaultInstallHeightMm: 1600,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -14, y: -8, width: 28, height: 16 },
      { kind: 'line', points: [-14, 8, 14, -8] },
      { kind: 'text', x: -7, y: -5, text: 'AL', fontSize: 9 }
    ]
  },

  // === 扩充：智能电动窗帘 ===
  CUR_TRACK: {
    code: 'CUR_TRACK',
    name: '智能电动开合帘电机',
    category: 'curtain',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'CL',
    defaultInstallHeightMm: 2650,
    hasOptics: false,
    primitives: [
      { kind: 'line', points: [-18, 0, 18, 0] },
      { kind: 'rect', x: -6, y: -6, width: 12, height: 12 },
      { kind: 'line', points: [-14, -4, -14, 4] },
      { kind: 'line', points: [14, -4, 14, 4] }
    ]
  },
  CUR_ROLLER: {
    code: 'CUR_ROLLER',
    name: '电动卷帘 / 梦幻帘电机',
    category: 'curtain',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'CL',
    defaultInstallHeightMm: 2650,
    hasOptics: false,
    primitives: [
      { kind: 'line', points: [-16, -2, 16, -2], dashed: true },
      { kind: 'circle', cx: 0, cy: 0, r: 5 },
      { kind: 'text', x: -4, y: -4, text: 'R', fontSize: 8 }
    ]
  },

  // === 扩充：全屋传感器与安防 ===
  SEN_PIR: {
    code: 'SEN_PIR',
    name: '人体移动传感器 (PIR)',
    category: 'sensor',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'SN',
    defaultInstallHeightMm: 2200,
    hasOptics: false,
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 7 },
      { kind: 'arc', cx: 0, cy: 0, r: 12, startAngle: 30, endAngle: 150, dashed: true }
    ]
  },
  SEN_DOOR: {
    code: 'SEN_DOOR',
    name: '门窗磁开关传感器',
    category: 'sensor',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'SN',
    defaultInstallHeightMm: 2100,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -9, y: -4, width: 8, height: 8 },
      { kind: 'rect', x: 2, y: -4, width: 7, height: 8 }
    ]
  },
  SEN_WATER: {
    code: 'SEN_WATER',
    name: '厨卫水浸漏水传感器',
    category: 'sensor',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'SN',
    defaultInstallHeightMm: 50,
    hasOptics: false,
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 8 },
      { kind: 'text', x: -4, y: -4, text: '水', fontSize: 8 }
    ]
  },
  SEN_SMOKE: {
    code: 'SEN_SMOKE',
    name: '烟雾 / 燃气报警器',
    category: 'sensor',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'SN',
    defaultInstallHeightMm: 2600,
    hasOptics: false,
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 8 },
      { kind: 'text', x: -4, y: -4, text: '烟', fontSize: 8 }
    ]
  },
  SEN_TEMP: {
    code: 'SEN_TEMP',
    name: '温湿度 / 空气质量传感器',
    category: 'sensor',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'SN',
    defaultInstallHeightMm: 1400,
    hasOptics: false,
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 8 },
      { kind: 'text', x: -5, y: -4, text: 'T%', fontSize: 8 }
    ]
  },
  SEC_LOCK: {
    code: 'SEC_LOCK',
    name: '智能指纹人脸门锁',
    category: 'sensor',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'LK',
    defaultInstallHeightMm: 1100,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -7, y: -10, width: 14, height: 20, cornerRadius: 3 },
      { kind: 'circle', cx: 0, cy: -3, r: 2.5 },
      { kind: 'line', points: [0, 0, 0, 6] }
    ]
  },
  SEC_CAM: {
    code: 'SEC_CAM',
    name: '安防 / 猫眼摄像头',
    category: 'sensor',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'CAM',
    defaultInstallHeightMm: 2400,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -10, y: -6, width: 14, height: 12 },
      { kind: 'line', points: [4, -4, 12, -8, 12, 8, 4, 4] }
    ]
  },

  // === 扩充：网络、全屋网关与影音中枢 ===
  NET_AP_WALL: {
    code: 'NET_AP_WALL',
    name: '86型面板无线 AP',
    category: 'network',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'AP',
    defaultInstallHeightMm: 300,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -9, y: -9, width: 18, height: 18 },
      { kind: 'text', x: -7, y: -4, text: 'AP', fontSize: 8 }
    ]
  },
  NET_SWITCH_POE: {
    code: 'NET_SWITCH_POE',
    name: 'PoE 核心交换机',
    category: 'network',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'NET',
    defaultInstallHeightMm: 500,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -13, y: -7, width: 26, height: 14 },
      { kind: 'text', x: -9, y: -4, text: 'POE', fontSize: 8 }
    ]
  },
  NET_ROUTER: {
    code: 'NET_ROUTER',
    name: '光猫 / 主路由器',
    category: 'network',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'RT',
    defaultInstallHeightMm: 500,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -11, y: -6, width: 22, height: 12 },
      { kind: 'line', points: [-6, -6, -8, -14] },
      { kind: 'line', points: [6, -6, 8, -14] }
    ]
  },
  GW_HUB: {
    code: 'GW_HUB',
    name: '全屋智能中枢网关',
    category: 'gateway',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'GW',
    defaultInstallHeightMm: 1800,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -10, y: -10, width: 20, height: 20, cornerRadius: 4 },
      { kind: 'text', x: -8, y: -4, text: 'GW', fontSize: 8 }
    ]
  },
  GW_IR: {
    code: 'GW_IR',
    name: '万能红外转发控制器',
    category: 'gateway',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'IR',
    defaultInstallHeightMm: 2500,
    hasOptics: false,
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 8 },
      { kind: 'text', x: -5, y: -4, text: 'IR', fontSize: 8 }
    ]
  },
  AUDIO_SPK: {
    code: 'AUDIO_SPK',
    name: '背景音乐吸顶喇叭',
    category: 'gateway',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'SPK',
    defaultInstallHeightMm: 2600,
    hasOptics: false,
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 9 },
      { kind: 'text', x: -5, y: -4, text: '♪', fontSize: 10 }
    ]
  },

  // === 扩充：水电暖通与大电预留点 ===
  HVAC_INDOOR: {
    code: 'HVAC_INDOOR',
    name: '中央空调室内机 / 风口',
    category: 'water_hvac',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'KT',
    defaultInstallHeightMm: 2650,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -16, y: -7, width: 32, height: 14 },
      { kind: 'line', points: [-16, -7, 16, 7] },
      { kind: 'line', points: [-16, 7, 16, -7] }
    ]
  },
  HVAC_FRESH: {
    code: 'HVAC_FRESH',
    name: '全屋新风风口点位',
    category: 'water_hvac',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'XF',
    defaultInstallHeightMm: 2650,
    hasOptics: false,
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 9 },
      { kind: 'text', x: -6, y: -4, text: 'XF', fontSize: 8 }
    ]
  },
  WATER_COLD_HOT: {
    code: 'WATER_COLD_HOT',
    name: '冷热水给水口 / 角阀',
    category: 'water_hvac',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'WS',
    defaultInstallHeightMm: 450,
    hasOptics: false,
    primitives: [
      { kind: 'circle', cx: -5, cy: 0, r: 4 },
      { kind: 'circle', cx: 5, cy: 0, r: 4 },
      { kind: 'line', points: [-9, -6, 9, -6] }
    ]
  },
  WATER_DRAIN: {
    code: 'WATER_DRAIN',
    name: '地漏 / 下水排水预留口',
    category: 'water_hvac',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'PS',
    defaultInstallHeightMm: 0,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -8, y: -8, width: 16, height: 16 },
      { kind: 'circle', cx: 0, cy: 0, r: 4, filled: true }
    ]
  },
  APP_SWEEPER: {
    code: 'APP_SWEEPER',
    name: '扫地机器人上下水基站',
    category: 'water_hvac',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'JD',
    defaultInstallHeightMm: 350,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -11, y: -9, width: 22, height: 18, cornerRadius: 3 },
      { kind: 'text', x: -6, y: -4, text: '扫', fontSize: 9 }
    ]
  },
  APP_DRYER: {
    code: 'APP_DRYER',
    name: '洗衣机 / 烘干机预留点',
    category: 'water_hvac',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'JD',
    defaultInstallHeightMm: 1000,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -10, y: -10, width: 20, height: 20 },
      { kind: 'circle', cx: 0, cy: 0, r: 6 }
    ]
  },

  // === 扩充：热水器与厨卫全屋水电刚需点位（总计 64 种） ===
  WATER_HEATER_GAS: {
    code: 'WATER_HEATER_GAS',
    name: '燃气热水器（冷热水+电源+烟道）',
    category: 'water_hvac',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'RS',
    defaultInstallHeightMm: 1400,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -10, y: -13, width: 20, height: 26, cornerRadius: 3 },
      { kind: 'text', x: -8, y: -4, text: '燃热', fontSize: 7.5 }
    ]
  },
  WATER_HEATER_ELEC: {
    code: 'WATER_HEATER_ELEC',
    name: '电热水器（16A防溅+冷热水）',
    category: 'water_hvac',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'RS',
    defaultInstallHeightMm: 1800,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -13, y: -9, width: 26, height: 18, cornerRadius: 5 },
      { kind: 'text', x: -8, y: -4, text: '电热', fontSize: 7.5 }
    ]
  },
  APP_RANGE_HOOD: {
    code: 'APP_RANGE_HOOD',
    name: '抽油烟机 / 燃气灶电源',
    category: 'water_hvac',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'JD',
    defaultInstallHeightMm: 2200,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -12, y: -7, width: 24, height: 14 },
      { kind: 'text', x: -8, y: -4, text: '烟机', fontSize: 7.5 }
    ]
  },
  APP_FRIDGE: {
    code: 'APP_FRIDGE',
    name: '冰箱独立常电插座',
    category: 'socket',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'CZ',
    defaultInstallHeightMm: 350,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -9, y: -11, width: 18, height: 22 },
      { kind: 'line', points: [-9, -3, 9, -3] },
      { kind: 'text', x: -7, y: 0, text: '冰箱', fontSize: 7 }
    ]
  },
  APP_OVEN: {
    code: 'APP_OVEN',
    name: '蒸烤箱 / 洗碗机 (16A专线)',
    category: 'water_hvac',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'JD',
    defaultInstallHeightMm: 450,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -10, y: -9, width: 20, height: 18 },
      { kind: 'text', x: -8, y: -4, text: '蒸烤', fontSize: 7.5 }
    ]
  },
  APP_PURIFIER: {
    code: 'APP_PURIFIER',
    name: '橱下净水器 / 厨余防溅插座',
    category: 'water_hvac',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'JD',
    defaultInstallHeightMm: 400,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -9, y: -8, width: 18, height: 16 },
      { kind: 'text', x: -6, y: -4, text: '净水', fontSize: 7.5 }
    ]
  },
  WATER_VALVE_MAIN: {
    code: 'WATER_VALVE_MAIN',
    name: '前置过滤器 / 智能总水阀',
    category: 'water_hvac',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'WS',
    defaultInstallHeightMm: 500,
    hasOptics: false,
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 9 },
      { kind: 'line', points: [-9, 0, 9, 0] },
      { kind: 'text', x: -7, y: -5, text: '总阀', fontSize: 7 }
    ]
  },
  APP_TV_WALL: {
    code: 'APP_TV_WALL',
    name: '电视背景墙强弱电综合位',
    category: 'socket',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'TV',
    defaultInstallHeightMm: 1100,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -15, y: -6, width: 30, height: 12 },
      { kind: 'text', x: -11, y: -4, text: 'TV槽', fontSize: 7.5 }
    ]
  },
  WATER_COLD_ONLY: {
    code: 'WATER_COLD_ONLY',
    name: '单冷水角阀 (马桶/洗衣机/洗碗机)',
    category: 'water_hvac',
    defaultLayerCode: 'W-COLD',
    codePrefix: 'PLM',
    defaultInstallHeightMm: 400,
    hasOptics: false,
    primitives: [
      { kind: 'circle', cx: 0, cy: 0, r: 8 },
      { kind: 'text', x: -5, y: -4, text: '冷', fontSize: 8 }
    ]
  },
  LEB_BOX: {
    code: 'LEB_BOX',
    name: '局部等电位端子箱 (卫生间安全接地)',
    category: 'socket',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'LEB',
    defaultInstallHeightMm: 300,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -10, y: -7, width: 20, height: 14 },
      { kind: 'text', x: -8, y: -4, text: 'LEB', fontSize: 7.5 }
    ]
  },
  GAS_VALVE: {
    code: 'GAS_VALVE',
    name: '燃气表 / 智能燃气紧急切断阀',
    category: 'water_hvac',
    defaultLayerCode: 'M-HVAC',
    codePrefix: 'GAS',
    defaultInstallHeightMm: 1500,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -11, y: -8, width: 22, height: 16 },
      { kind: 'text', x: -8, y: -4, text: '燃气', fontSize: 7.5 }
    ]
  },
  APP_YUBA: {
    code: 'APP_YUBA',
    name: '风暖浴霸吊顶主机',
    category: 'water_hvac',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'YB',
    defaultInstallHeightMm: 2400,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -13, y: -8, width: 26, height: 16 },
      { kind: 'line', points: [-13, -8, 13, 8] },
      { kind: 'text', x: -8, y: -4, text: '浴霸', fontSize: 7.5 }
    ]
  },
  APP_CLOTHES_RACK: {
    code: 'APP_CLOTHES_RACK',
    name: '智能电动晾衣机',
    category: 'water_hvac',
    defaultLayerCode: 'E-POWER',
    codePrefix: 'LYJ',
    defaultInstallHeightMm: 2600,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -15, y: -6, width: 30, height: 12 },
      { kind: 'line', points: [-11, 0, 11, 0] },
      { kind: 'text', x: -10, y: -4, text: '晾衣', fontSize: 7.5 }
    ]
  },
  LT_DRIVER: {
    code: 'LT_DRIVER',
    name: '24V/48V 恒压LED电源 / 检修口',
    category: 'light',
    defaultLayerCode: 'E-LIGHT',
    codePrefix: 'DRV',
    defaultInstallHeightMm: 2600,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -10, y: -7, width: 20, height: 14 },
      { kind: 'text', x: -8, y: -4, text: '电源', fontSize: 7.5 }
    ]
  },
  SEC_INTERCOM: {
    code: 'SEC_INTERCOM',
    name: '可视对讲室内分机',
    category: 'network',
    defaultLayerCode: 'E-WEAK',
    codePrefix: 'IC',
    defaultInstallHeightMm: 1400,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -9, y: -7, width: 18, height: 14, cornerRadius: 2 },
      { kind: 'text', x: -7, y: -4, text: '对讲', fontSize: 7 }
    ]
  },
  HVAC_MANIFOLD: {
    code: 'HVAC_MANIFOLD',
    name: '地暖分集水器箱',
    category: 'water_hvac',
    defaultLayerCode: 'M-HVAC',
    codePrefix: 'MF',
    defaultInstallHeightMm: 450,
    hasOptics: false,
    primitives: [
      { kind: 'rect', x: -13, y: -7, width: 26, height: 14 },
      { kind: 'line', points: [-10, -2, 10, -2] },
      { kind: 'line', points: [-10, 2, 10, 2] },
      { kind: 'text', x: -8, y: -4, text: '分水', fontSize: 7.5 }
    ]
  }
}

export function isValidGbSymbolCode(code: string): code is GbSymbolCode {
  return Object.prototype.hasOwnProperty.call(GB_SYMBOL_CATALOG, code)
}

export function getGbSymbol(code: string): GbSymbolSpec {
  if (isValidGbSymbolCode(code)) {
    return GB_SYMBOL_CATALOG[code]
  }
  return GB_SYMBOL_CATALOG.SW_1G_1W
}

export function listGbSymbols(): GbSymbolSpec[] {
  return Object.values(GB_SYMBOL_CATALOG)
}

/**
 * 为新放置设备生成连续工程编号（如 SW-001, LT-001, AP-001）
 */
export function generateNextDeviceCode(
  existingCodes: readonly string[],
  symbolCode: string
): string {
  const prefix = getGbSymbol(symbolCode).codePrefix
  const pattern = new RegExp(`^${prefix}-(\\d+)$`, 'i')
  let maxNum = 0

  for (const code of existingCodes) {
    const match = code.trim().match(pattern)
    if (match) {
      const n = Number.parseInt(match[1], 10)
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n
      }
    }
  }

  return `${prefix}-${String(maxNum + 1).padStart(3, '0')}`
}
