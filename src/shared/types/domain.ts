/**
 * 领域共享类型定义（纯 TypeScript，严禁引入 Electron、React 或数据库驱动）
 * 供 Main、Preload 与 Renderer 三端共同引用
 */

/** 顶部双模式 + 3D 光照切换的工作模式枚举 */
export type WorkMode = 'cad' | 'design' | '3d'

/** 专业图纸视角切换（共用同一套 device_instances 坐标 SSOT） */
export type DrawingPerspective = 'layout' | 'lighting_ctrl' | 'network_weak'

/** 画布主题：专业暗色 CAD 主题 / 打印浅色预览主题 */
export type CanvasTheme = 'dark' | 'light'

/** 右侧属性检视器分组标签页 */
export type InspectorTab = 'basic' | 'optics' | 'reserve' | 'circuit'

/** 画布施工标注显示模式（全显 / 精简编号 / 暂时隐藏） */
export type AnnotationDisplayMode = 'full' | 'compact' | 'hidden'

/** 操作输入模式：鼠标模式 vs 触控板模式 */
export type InputNavigationMode = 'mouse' | 'trackpad'

/** CAD 直接绘图与交互工具类型 */
export type CadToolId =
  | 'select'
  | 'pan'
  | 'line'
  | 'polyline'
  | 'wall'
  | 'rect'
  | 'arc'
  | 'dim'
  | 'measure'
  | 'text'
  | 'room'
  | 'calibrate'
  | 'cable_power'
  | 'cable_weak'
  | 'pipe_cold'
  | 'pipe_hot'
  | 'pipe_drain'
  | 'link_ctrl'
  | 'link_smart'
  | 'wire_power_auto'
  | 'wire_weak_auto'

/** 毫米世界坐标点（内部统一 Y 轴向下） */
export interface PointMm {
  xMm: number
  yMm: number
}

/** 画布 / 屏幕像素坐标点 */
export interface PointPx {
  xPx: number
  yPx: number
}

/** 标准 CAD / DXF 坐标点（Y 轴向上） */
export interface DxfPoint {
  x: number
  y: number
}

/** 视口平移与缩放参数 */
export interface ViewportTransform {
  /** 视口缩放倍率（stageScale） */
  scale: number
  /** 画布原点 X 偏移（屏幕 px） */
  offsetX: number
  /** 画布原点 Y 偏移（屏幕 px） */
  offsetY: number
}

/** 对象捕捉命中类型（F3 OSNAP） */
export type SnapKind = 'endpoint' | 'midpoint' | 'intersection' | 'perpendicular' | 'grid'

/** 对象捕捉命中结果 */
export interface SnapResult {
  /** 捕捉到的世界坐标点（mm） */
  point: PointMm
  /** 捕捉类型 */
  kind: SnapKind
  /** 界面浮标中文提示（如“端点”、“中点”、“交点”、“垂足”、“网格”） */
  label: string
}

/** CAD 可编辑矢量图元类型 */
export type CadEntityType = 'line' | 'polyline' | 'wall' | 'rect' | 'arc' | 'dim' | 'text'

/** 直线与双线墙体几何 */
export interface LineLikeGeometry {
  type: 'line' | 'wall' | 'dim'
  start: PointMm
  end: PointMm
  /** 尺寸标注文字偏移距离（mm，仅 dim 使用） */
  offsetMm?: number
}

/** 多段线几何 */
export interface PolylineGeometry {
  type: 'polyline'
  points: PointMm[]
  closed: boolean
}

/** 矩形几何（轴对齐包围盒，以毫米表示） */
export interface RectGeometry {
  type: 'rect'
  xMm: number
  yMm: number
  widthMm: number
  heightMm: number
}

/** 圆弧几何（角度采用内部 Y 轴向下顺时针度数） */
export interface ArcGeometry {
  type: 'arc'
  center: PointMm
  radiusMm: number
  startAngleDeg: number
  endAngleDeg: number
}

/** 工程文字几何 */
export interface TextGeometry {
  type: 'text'
  position: PointMm
  text: string
  rotationDeg: number
}

/** CAD 矢量图元几何联合类型 */
export type CadEntityGeometry =
  | LineLikeGeometry
  | PolylineGeometry
  | RectGeometry
  | ArcGeometry
  | TextGeometry

/** CAD 图元扩展样式 */
export interface CadEntityStyle {
  /** 自定义覆盖颜色（空则继承所属图层颜色） */
  colorHex?: string
  /** 线宽（px） */
  strokeWidth?: number
  /** 双线墙体厚度（mm，仅 wall 使用，常见 120 / 240） */
  wallThicknessMm?: number
  /** 墙体高度（mm，供 Slice 5 3D 挤出备用） */
  wallHeightMm?: number
  /** 文字字号（mm，仅 text 使用） */
  fontSizeMm?: number
}

/** CAD 可编辑矢量图元持久化记录 */
export interface CadEntityRecord {
  id: string
  floorId: string
  layerId: string
  entityType: CadEntityType
  geometry: CadEntityGeometry
  style: CadEntityStyle
  /** 来源标记（manual 手绘 / dxf_import DXF导入） */
  source: 'manual' | 'dxf_import'
  createdAt: string
  updatedAt: string
}

/** 房间功能分区记录 */
export interface RoomRecord {
  id: string
  floorId: string
  name: string
  roomType: string
  polygon: PointMm[]
  areaSqm: number
  ceilingHeightMm: number | null
  fillColorHex: string
  createdAt: string
  updatedAt: string
}

/** 导入模式：锁定参考底图 或 转为可编辑 CAD 矢量图元 */
export type DxfImportMode = 'reference' | 'editable'

/** 底图与图纸记录（关联 media_assets 文件信息） */
export interface DrawingUnderlayRecord {
  id: string
  floorId: string
  mediaAssetId: string | null
  name: string
  drawingType: string
  /** 比例校准参数：每画布 px 对应多少毫米（默认 10） */
  scaleMmPerPx: number
  originOffsetXMm: number
  originOffsetYMm: number
  opacity: number
  pdfPageNumber: number
  /** 资源文件类型（underlay_image / underlay_pdf / underlay_dxf） */
  assetKind: string | null
  mimeType: string | null
  originalName: string | null
  createdAt: string
  updatedAt: string
}

// ---------------------------------------------------------------------------
// Slice 2：产品库、设备实例（SSOT + 快照隔离）、安装预留三值、光学参数
// ---------------------------------------------------------------------------

/** 产品品类枚举（全屋照明/开关温控/强电插座/智能窗帘/安防传感/弱电网络/网关影音/水电暖通） */
export type ProductCategory =
  | 'switch'
  | 'light'
  | 'socket'
  | 'curtain'
  | 'sensor'
  | 'network'
  | 'gateway'
  | 'water_hvac'

/** 智能灯具光学参数模型（规则 06） */
export interface LightingOpticalParams {
  /** 光束角（度，如 15 / 24 / 36 / 60 / 120） */
  beamAngleDeg: number
  /** 偏转角（度，0 表示垂直向下，15~35 表示洗墙/重点照明） */
  tiltAngleDeg: number
  /** 水平照射方位角（度，0° 为向右 +X，顺时针增加） */
  aimAzimuthDeg: number
  /** 光通量（流明 lm） */
  luminousFluxLm: number
  /** 额定功率（瓦特 W） */
  powerW: number
  /** 最小色温（K） */
  cctMinK: number
  /** 最大色温（K） */
  cctMaxK: number
  /** 当前预览色温（K） */
  previewCctK: number
  /** 工作面高度（mm，默认地面 0mm，书桌 750mm） */
  workPlaneHeightMm: number
  /** 预览调光亮度（0~100%） */
  dimmingPercent: number
}

/** 产品默认安装预留规则摘要 */
export interface ProductInstallRuleSummary {
  id: string
  modelId: string
  ruleName: string
  /** 厂家最小硬性要求（mm，null 表示手册未明确，界面显示“待核实”） */
  manufacturerMinMm: number | null
  /** 设计师推荐预留值（mm） */
  designRecommendedMm: number | null
  /** 测量基准（完成地面 / 完成吊顶 / 原始结构面） */
  measurementDatum: string
  /** 规范与依据备注 */
  basisNote: string | null
}

/** 本地产品库 SKU 完整展示项 */
export interface ProductCatalogItem {
  skuId: string
  skuCode: string
  variantName: string
  unitPriceCny: number
  dimensionsMm: { w?: number; h?: number; d?: number }
  modelId: string
  modelName: string
  brandId: string
  brandName: string
  category: ProductCategory
  symbolCode: string
  protocol: string
  powerMode: string
  ratedPowerW: number
  poeWatts: number
  portCount: number
  defaultInstallHeightMm: number
  defaultLighting: LightingOpticalParams | null
  installRules: ProductInstallRuleSummary[]
}

/** 项目设备放置瞬间的产品快照 JSON 结构（严格与主库隔离） */
export interface DeviceSnapshotData {
  skuId: string
  skuCode: string
  brandName: string
  modelName: string
  variantName: string
  category: ProductCategory
  protocol: string
  powerMode: string
  ratedPowerW: number
  poeWatts: number
  portCount: number
  unitPriceCny: number
  capturedAt: string
}

/** 项目设备安装预留三值记录 */
export interface DeviceInstallOverrideRecord {
  id: string
  deviceInstanceId: string
  ruleName: string
  /** 厂家最小要求（mm，null 显示“待核实”） */
  manufacturerMinMm: number | null
  /** 设计推荐预留（mm） */
  designRecommendedMm: number | null
  /** 现场最终确认值（mm） */
  projectConfirmedMm: number | null
  /** 测量基准 */
  measurementDatum: string
  /** 核实状态 */
  verifyStatus: 'verified' | 'pending_verify'
  updatedAt: string
}

/** 项目设备实例记录（SSOT） */
export interface DeviceInstanceRecord {
  id: string
  floorId: string
  roomId: string | null
  layerId: string | null
  skuId: string | null
  /** 工程编号（如 SW-001 / LT-001 / AP-001） */
  deviceCode: string
  label: string
  symbolCode: string
  positionXMm: number
  positionYMm: number
  rotationDeg: number
  installHeightMm: number
  lighting: LightingOpticalParams | null
  snapshot: DeviceSnapshotData
  installOverrides: DeviceInstallOverrideRecord[]
  createdAt: string
  updatedAt: string
}

// ---------------------------------------------------------------------------
// Slice 3：强电回路、开关控制弧线、四维线缆统计与网络 PoE 链路
// ---------------------------------------------------------------------------

/** 强电/照明回路记录 */
export interface CircuitRecord {
  id: string
  floorId: string
  circuitCode: string
  name: string
  circuitType: 'lighting' | 'socket' | 'dedicated_ac'
  wireSpec: string
  breakerAmps: number
  colorHex: string
  createdAt: string
  updatedAt: string
}

/** 开关按键与回路/灯具逻辑绑定（E-CTRL 弧形虚线） */
export interface SwitchBindingRecord {
  id: string
  floorId: string
  switchDeviceId: string
  gangIndex: number
  targetCircuitId: string | null
  targetDeviceId: string | null
  controlMode: 'single_way' | 'two_way' | 'scene'
  arcOffsetMm: number
  createdAt: string
}

/** 强弱电及水路管线分类 */
export type CableKind = 'power' | 'weak' | 'water_cold' | 'water_hot' | 'water_drain'

/** 强弱电穿管走线及给排水管路记录（含四维长度统计） */
export interface CableRunRecord {
  id: string
  floorId: string
  circuitId: string | null
  fromDeviceId: string | null
  toDeviceId: string | null
  /** 管线系统分类（power 强电 / weak 弱电 / water_cold 冷水管 / water_hot 热水管 / water_drain 排水管） */
  cableKind: CableKind
  cableSpec: string
  points: PointMm[]
  /** 四维长度 1：图纸几何估算长度（mm） */
  estimatedLengthMm: number
  /** 四维长度 2：含上下翻与机柜预留设计长度（mm） */
  reserveLengthMm: number
  /** 四维长度 3：现场实测长度（mm，施工前可为 null） */
  measuredLengthMm: number | null
  /** 四维长度 4：采购建议长度（mm） */
  purchaseLengthMm: number
  createdAt: string
  updatedAt: string
}

/** 网络端口连接与 PoE 供电链路记录 */
export interface NetworkLinkRecord {
  id: string
  floorId: string
  uplinkDeviceId: string
  downlinkDeviceId: string
  portLabel: string
  vlanTag: string | null
  poePowerW: number
  linkMedia: string
  createdAt: string
}

/** 智能家居设备之间自动化关联类型 */
export type SmartLinkageType = 'automation' | 'security' | 'scene' | 'voice'

/** 智能家居设备关联规则记录（传感/门锁/中控屏 -> 灯具/窗帘/空调/告警联动） */
export interface SmartLinkageRecord {
  id: string
  floorId: string
  sourceDeviceId: string
  targetDeviceId: string
  linkageType: SmartLinkageType
  triggerEvent: string
  actionDesc: string
  note: string | null
  createdAt: string
}

/** 设备删除影响清单（删除防呆拦截依据） */
export interface DeviceDeleteImpact {
  deviceId: string
  hasReferences: boolean
  switchBindingCount: number
  cableRunCount: number
  networkLinkCount: number
  smartLinkageCount: number
  summaryLines: string[]
}

/** 单个楼层的完整工作区数据包（SSOT） */
export interface FloorWorkspaceData {
  floor: FloorSummary
  layers: LayerSummary[]
  rooms: RoomRecord[]
  drawings: DrawingUnderlayRecord[]
  cadEntities: CadEntityRecord[]
  devices: DeviceInstanceRecord[]
  circuits: CircuitRecord[]
  switchBindings: SwitchBindingRecord[]
  cableRuns: CableRunRecord[]
  networkLinks: NetworkLinkRecord[]
  smartLinkages: SmartLinkageRecord[]
  lightingScenes: LightingSceneRecord[]
}

// ---------------------------------------------------------------------------
// Slice 5：3D 室内白模与智能灯光情景控制
// ---------------------------------------------------------------------------

/** 3D 视口环境光照时段预设 */
export type AmbientPreset = 'day' | 'dusk' | 'night'

/** 3D 天花板显示模式 */
export type CeilingDisplayMode = 'hidden' | 'translucent' | 'solid'

/** 3D 相机导航模式 */
export type Camera3DMode = 'orbit' | 'walkthrough'

/** 灯光场景中单个灯具的状态覆盖值 */
export interface LightingSceneDeviceState {
  /** 是否开启 */
  on: boolean
  /** 调光亮度（0~100%） */
  dimmingPercent: number
  /** 预览色温（K） */
  cctK: number
}

/** 灯光情景模式持久化记录（对应 lighting_scenes 表） */
export interface LightingSceneRecord {
  id: string
  floorId: string
  name: string
  ambientPreset: AmbientPreset
  deviceStates: Record<string, LightingSceneDeviceState>
  createdAt: string
  updatedAt: string
}

// ---------------------------------------------------------------------------
// Slice 4：6 角色施工交底、全套离线导出与 .shds 归档
// ---------------------------------------------------------------------------

/** 6 类施工交底目标角色 */
export type HandoverRole =
  | 'interior_designer'
  | 'electrician'
  | 'weak_current'
  | 'carpenter'
  | 'commissioning'
  | 'owner'

/** 施工交底任务单记录 */
export interface ConstructionTaskRecord {
  id: string
  projectId: string
  floorId: string | null
  targetRole: HandoverRole
  title: string
  content: string
  deviceInstanceId: string | null
  status: 'pending' | 'confirmed' | 'done'
  createdAt: string
  updatedAt: string
}

/** 外置 ODA File Converter 路径配置（可选 DWG 转换器） */
export interface OdaSettings {
  odaConverterPath: string | null
}

/** 文件导出成功响应 */
export interface ExportDeliveryResult {
  savedPath: string
  fileName: string
  format: 'dxf' | 'dwg' | 'pdf' | 'xlsx' | 'svg' | 'png' | 'shds'
  byteSize: number
  summary: string
}

/** .shds 归档导入无损恢复结果 */
export interface ShdsImportResult {
  projectDetail: ProjectDetail
  restoredFloors: number
  restoredDevices: number
  restoredEntities: number
}

/** 项目摘要信息（用于项目列表弹窗展示） */
export interface ProjectSummary {
  /** 项目唯一 ID */
  id: string
  /** 项目名称（如：汤臣一品 A 座 2801 智能照明项目） */
  name: string
  /** 业主/客户名称 */
  clientName: string | null
  /** 项目地址 */
  address: string | null
  /** 项目备注说明 */
  description: string | null
  /** 默认绘图比例尺分母（如 100 表示 1:100） */
  defaultScaleDenominator: number
  /** 该项目包含的楼层数量 */
  floorCount: number
  /** 创建时间（ISO 8601 字符串） */
  createdAt: string
  /** 最后更新时间（ISO 8601 字符串） */
  updatedAt: string
}

/** 楼层信息（高度单位统一为毫米 mm） */
export interface FloorSummary {
  /** 楼层唯一 ID */
  id: string
  /** 所属项目 ID */
  projectId: string
  /** 楼层名称（如：1F 一层） */
  name: string
  /** 排序序号 */
  sortOrder: number
  /** 结构层高（单位：毫米 mm，默认 2800mm） */
  elevationMm: number
  /** 默认完成吊顶高度（单位：毫米 mm，默认 2600mm） */
  ceilingHeightMm: number
}

/** CAD 标准图层信息 */
export interface LayerSummary {
  /** 图层唯一 ID */
  id: string
  /** 所属楼层 ID */
  floorId: string
  /** 标准图层编码（如 A-WALL、E-LIGHT、E-SWITCH） */
  code: string
  /** 图层中文名称 */
  name: string
  /** 十六进制显示颜色 */
  colorHex: string
  /** 线型（CONTINUOUS 实线 / DASHED 虚线） */
  lineType: string
  /** 是否可见 */
  visible: boolean
  /** 是否锁定（锁定后不可编辑） */
  locked: boolean
  /** 图层排序 */
  sortOrder: number
}

/** 打开项目后返回给工作台的完整上下文数据 */
export interface ProjectDetail {
  /** 项目基本信息 */
  project: ProjectSummary
  /** 项目下所有楼层列表 */
  floors: FloorSummary[]
  /** 当前默认激活的楼层 ID */
  activeFloorId: string
  /** 当前项目所有楼层的图层列表 */
  layers: LayerSummary[]
}

/** 应用运行环境信息（供状态栏与设置面板展示） */
export interface AppInfo {
  /** 应用名称 */
  appName: string
  /** 应用版本号 */
  version: string
  /** 运行平台（win32 / darwin / linux） */
  platform: string
  /** 本地数据存储目录（用户无需手动修改） */
  userDataPath: string
}
