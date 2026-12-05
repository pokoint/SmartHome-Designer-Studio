/**
 * 国标电气与建筑 CAD 默认标准图层定义（遵循规则 03 与规则 04）
 * 新建楼层时自动写入 SQLite layers 表，并在导出 DXF 时保持同名分层
 */
export interface DefaultLayerSpec {
  /** 图层标准编码 */
  code: string
  /** 图层中文名称 */
  name: string
  /** 十六进制颜色 */
  colorHex: string
  /** 线型（CONTINUOUS 实线 / DASHED 虚线） */
  lineType: 'CONTINUOUS' | 'DASHED'
  /** 排序序号 */
  sortOrder: number
}

/** 14 个默认标准 CAD 图层（建筑、电气控制、强弱电、给排水与暖通分层） */
export const DEFAULT_STANDARD_LAYERS: readonly DefaultLayerSpec[] = [
  { code: 'A-WALL', name: '建筑墙体', colorHex: '#94A3B8', lineType: 'CONTINUOUS', sortOrder: 1 },
  { code: 'A-ROOM', name: '房间边界与名称', colorHex: '#64748B', lineType: 'CONTINUOUS', sortOrder: 2 },
  { code: 'E-LIGHT', name: '照明灯具', colorHex: '#FBBF24', lineType: 'CONTINUOUS', sortOrder: 3 },
  { code: 'E-SWITCH', name: '开关与面板', colorHex: '#38BDF8', lineType: 'CONTINUOUS', sortOrder: 4 },
  { code: 'E-CTRL', name: '开关控制弧线', colorHex: '#A78BFA', lineType: 'DASHED', sortOrder: 5 },
  { code: 'E-POWER', name: '强电穿管走线', colorHex: '#F87171', lineType: 'CONTINUOUS', sortOrder: 6 },
  { code: 'E-WEAK', name: '弱电与网络线路', colorHex: '#34D399', lineType: 'CONTINUOUS', sortOrder: 7 },
  { code: 'E-DIM', name: '尺寸与安装高度标注', colorHex: '#E2E8F0', lineType: 'CONTINUOUS', sortOrder: 8 },
  { code: 'E-TITLE', name: '图框与图例统计表', colorHex: '#CBD5E1', lineType: 'CONTINUOUS', sortOrder: 9 },
  { code: 'W-COLD', name: '冷水给水管路', colorHex: '#0EA5E9', lineType: 'CONTINUOUS', sortOrder: 10 },
  { code: 'W-HOT', name: '热水保温管路', colorHex: '#F97316', lineType: 'CONTINUOUS', sortOrder: 11 },
  { code: 'W-DRAIN', name: '排水立横管路', colorHex: '#84CC16', lineType: 'CONTINUOUS', sortOrder: 12 },
  { code: 'M-HVAC', name: '暖通空调与地暖', colorHex: '#06B6D4', lineType: 'CONTINUOUS', sortOrder: 13 },
  { code: 'E-SMART', name: '智能联动与传感', colorHex: '#E879F9', lineType: 'DASHED', sortOrder: 14 }
] as const
