import {
  sqliteTable,
  text,
  integer,
  real,
  uniqueIndex,
  index
} from 'drizzle-orm/sqlite-core'

/**
 * Smart Home Designer Studio V3.1 本地 SQLite 核心数据模型
 *
 * 注：PRD 第 3 节标题写为“18 张表”，实际第 3 节 1~7 项共列出 19 个表名：
 * 1. 项目空间：projects, floors, rooms
 * 2. 图纸与矢量：drawings, layers, cad_entities, media_assets
 * 3. 产品主数据：brands, product_models, product_skus
 * 4. 项目设备 SSOT：device_instances
 * 5. 安装预留：installation_rules, project_install_overrides
 * 6. 灯光与线路：circuits, switch_bindings, cable_runs, lighting_scenes
 * 7. 网络与交底：network_links, construction_tasks
 *
 * 本文件一次性建齐全部 19 张核心表与外键约束，避免后续切片频繁破坏性改表。
 */

// ===========================================================================
// 1. 项目空间（projects, floors, rooms）
// ===========================================================================

/** 项目主表 */
export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  /** 项目名称 */
  name: text('name').notNull(),
  /** 业主/客户名称 */
  clientName: text('client_name'),
  /** 项目地址 */
  address: text('address'),
  /** 备注说明 */
  description: text('description'),
  /** 默认比例尺分母（如 100 表示 1:100） */
  defaultScaleDenominator: integer('default_scale_denominator').notNull().default(100),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
})

/** 楼层表（所属项目级联删除） */
export const floors = sqliteTable(
  'floors',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** 楼层名称，如 1F 一层 */
    name: text('name').notNull(),
    /** 排序序号 */
    sortOrder: integer('sort_order').notNull().default(1),
    /** 结构层高（单位：毫米 mm，默认 2800mm） */
    elevationMm: integer('elevation_mm').notNull().default(2800),
    /** 默认完成吊顶高度（单位：毫米 mm，默认 2600mm） */
    ceilingHeightMm: integer('ceiling_height_mm').notNull().default(2600),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [index('idx_floors_project_id').on(table.projectId)]
)

/** 房间分区表（保存毫米世界坐标多边形顶点，供 2D 分区与 Slice 5 3D 挤出共用） */
export const rooms = sqliteTable(
  'rooms',
  {
    id: text('id').primaryKey(),
    floorId: text('floor_id')
      .notNull()
      .references(() => floors.id, { onDelete: 'cascade' }),
    /** 房间名称，如客厅、主卧 */
    name: text('name').notNull(),
    /** 房间类型标识（living / bedroom / kitchen / bath / hallway 等） */
    roomType: text('room_type').notNull().default('general'),
    /** 闭合多边形顶点 JSON（[{xMm, yMm}, ...]） */
    polygonJson: text('polygon_json').notNull(),
    /** 房间面积（平方米 m²，冗余展示缓存） */
    areaSqm: real('area_sqm').notNull().default(0),
    /** 房间吊顶净高（毫米 mm，空则继承楼层 ceilingHeightMm） */
    ceilingHeightMm: integer('ceiling_height_mm'),
    /** 展示模式下分区填充色 */
    fillColorHex: text('fill_color_hex').notNull().default('#1E293B'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [index('idx_rooms_floor_id').on(table.floorId)]
)

// ===========================================================================
// 2. 图纸与 CAD 矢量（drawings, layers, cad_entities, media_assets）
// ===========================================================================

/** 本地媒体资源表（按 SHA-256 去重归档底图 PNG/JPG/SVG/PDF/DXF 与产品缩略图） */
export const mediaAssets = sqliteTable(
  'media_assets',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    /** 资源分类（underlay_image / underlay_pdf / underlay_dxf / product_icon） */
    assetKind: text('asset_kind').notNull(),
    /** 原始文件名 */
    originalName: text('original_name').notNull(),
    /** MIME 类型 */
    mimeType: text('mime_type').notNull(),
    /** SHA-256 哈希，用于文件完整性与去重 */
    sha256: text('sha256').notNull(),
    /** 归档后的相对路径（相对于项目资源根目录，避免硬编码盘符） */
    relativePath: text('relative_path').notNull(),
    /** 文件字节数 */
    byteSize: integer('byte_size').notNull(),
    createdAt: text('created_at').notNull()
  },
  (table) => [index('idx_media_assets_project_id').on(table.projectId)]
)

/** 图纸与底图配置表（记录底图比例校准与视图模式参数） */
export const drawings = sqliteTable(
  'drawings',
  {
    id: text('id').primaryKey(),
    floorId: text('floor_id')
      .notNull()
      .references(() => floors.id, { onDelete: 'cascade' }),
    /** 关联的底图文件资源 ID */
    mediaAssetId: text('media_asset_id').references(() => mediaAssets.id, {
      onDelete: 'set null'
    }),
    /** 图纸名称 */
    name: text('name').notNull(),
    /** 图纸类型（floorplan / lighting_ctrl / network_weak） */
    drawingType: text('drawing_type').notNull().default('floorplan'),
    /** 每像素对应的毫米数（比例校准核心参数） */
    scaleMmPerPx: real('scale_mm_per_px').notNull().default(10),
    /** 底图原图偏移 X（毫米） */
    originOffsetXMm: real('origin_offset_x_mm').notNull().default(0),
    /** 底图原图偏移 Y（毫米） */
    originOffsetYMm: real('origin_offset_y_mm').notNull().default(0),
    /** 底图透明度（0~1） */
    opacity: real('opacity').notNull().default(0.85),
    /** PDF 多页底图选中的页码（从 1 开始） */
    pdfPageNumber: integer('pdf_page_number').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [index('idx_drawings_floor_id').on(table.floorId)]
)

/** CAD 图层表（每个楼层拥有独立图层显隐与锁定状态） */
export const layers = sqliteTable(
  'layers',
  {
    id: text('id').primaryKey(),
    floorId: text('floor_id')
      .notNull()
      .references(() => floors.id, { onDelete: 'cascade' }),
    /** 标准图层编码（如 A-WALL、E-LIGHT） */
    code: text('code').notNull(),
    /** 图层名称 */
    name: text('name').notNull(),
    /** 图层颜色 */
    colorHex: text('color_hex').notNull().default('#E2E8F0'),
    /** 线型（CONTINUOUS / DASHED） */
    lineType: text('line_type').notNull().default('CONTINUOUS'),
    /** 是否可见（1 可见 / 0 隐藏） */
    visible: integer('visible', { mode: 'boolean' }).notNull().default(true),
    /** 是否锁定（1 锁定 / 0 解锁） */
    locked: integer('locked', { mode: 'boolean' }).notNull().default(false),
    /** 排序序号 */
    sortOrder: integer('sort_order').notNull().default(1)
  },
  (table) => [
    index('idx_layers_floor_id').on(table.floorId),
    uniqueIndex('uq_layers_floor_code').on(table.floorId, table.code)
  ]
)

/** CAD 可编辑矢量图元表（直线、多段线、双线墙体、矩形、弧线、标注、文字、导入的 DXF 矢量） */
export const cadEntities = sqliteTable(
  'cad_entities',
  {
    id: text('id').primaryKey(),
    floorId: text('floor_id')
      .notNull()
      .references(() => floors.id, { onDelete: 'cascade' }),
    layerId: text('layer_id')
      .notNull()
      .references(() => layers.id, { onDelete: 'cascade' }),
    /** 图元类型（line / polyline / wall / rect / arc / dim / text） */
    entityType: text('entity_type').notNull(),
    /** 几何坐标数据 JSON（全部使用毫米世界坐标） */
    geometryJson: text('geometry_json').notNull(),
    /** 扩展样式与文本内容 JSON（如墙厚 wallThicknessMm、字号、文字内容） */
    styleJson: text('style_json').notNull().default('{}'),
    /** 来源标记（manual 手绘 / dxf_import DXF导入） */
    source: text('source').notNull().default('manual'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [
    index('idx_cad_entities_floor_id').on(table.floorId),
    index('idx_cad_entities_layer_id').on(table.layerId)
  ]
)

// ===========================================================================
// 3. 产品主数据（brands, product_models, product_skus）
// ===========================================================================

/** 品牌主表 */
export const brands = sqliteTable(
  'brands',
  {
    id: text('id').primaryKey(),
    /** 品牌名称（如 Aqara、Yeelight、易来、TP-LINK） */
    name: text('name').notNull(),
    /** 官网或技术文档说明 */
    website: text('website'),
    createdAt: text('created_at').notNull()
  },
  (table) => [uniqueIndex('uq_brands_name').on(table.name)]
)

/** 产品型号系列表 */
export const productModels = sqliteTable(
  'product_models',
  {
    id: text('id').primaryKey(),
    brandId: text('brand_id')
      .notNull()
      .references(() => brands.id, { onDelete: 'cascade' }),
    /** 品类（switch / light / sensor / gateway / network / curtain 等） */
    category: text('category').notNull(),
    /** 型号名称 */
    modelName: text('model_name').notNull(),
    /** 绑定的国标电气符号编码（对应 src/shared/symbols/gbCatalog.ts） */
    symbolCode: text('symbol_code').notNull(),
    /** 通信协议（Zigbee / Thread / Wi-Fi / PoE / KNX / RS485 / 强电直控） */
    protocol: text('protocol').notNull().default('Zigbee'),
    /** 供电方式（L+N 零火 / L 单火 / 220V_AC / PoE / 24V_DC / 电池） */
    powerMode: text('power_mode').notNull().default('L+N'),
    /** 额定功率（瓦特 W） */
    ratedPowerW: real('rated_power_w').notNull().default(0),
    /** PoE 消耗功率（瓦特 W，非 PoE 设备为 0） */
    poeWatts: real('poe_watts').notNull().default(0),
    /** 网口数量 */
    portCount: integer('port_count').notNull().default(0),
    /** 默认安装高度（毫米 mm） */
    defaultInstallHeightMm: integer('default_install_height_mm').notNull().default(1300),
    /** 默认光学参数 JSON（仅灯具使用） */
    defaultLightingJson: text('default_lighting_json'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [index('idx_product_models_brand_id').on(table.brandId)]
)

/** 具体采购 SKU 表（含价格、外观颜色与渠道编码） */
export const productSkus = sqliteTable(
  'product_skus',
  {
    id: text('id').primaryKey(),
    modelId: text('model_id')
      .notNull()
      .references(() => productModels.id, { onDelete: 'cascade' }),
    /** 唯一 SKU 编码 */
    skuCode: text('sku_code').notNull(),
    /** 规格/颜色描述（如：AG 肤感灰 / 3000K 24°） */
    variantName: text('variant_name').notNull(),
    /** 参考零售/采购单价（元 RMB） */
    unitPriceCny: real('unit_price_cny').notNull().default(0),
    /** 本体外形尺寸 JSON（毫米 mm，仅作参考，不可替代预留三值） */
    dimensionsMmJson: text('dimensions_mm_json').notNull().default('{}'),
    /** 可选实物图标资源 ID */
    iconAssetId: text('icon_asset_id').references(() => mediaAssets.id, {
      onDelete: 'set null'
    }),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [
    uniqueIndex('uq_product_skus_code').on(table.skuCode),
    index('idx_product_skus_model_id').on(table.modelId)
  ]
)

// ===========================================================================
// 4. 项目设备 SSOT（device_instances）
// ===========================================================================

/**
 * 项目设备实例表（坐标与设备配置唯一真相源 SSOT）
 * - 严禁在其他表重复存储坐标
 * - 必须保存 snapshotJson 实现“主产品库修改不影响已布置项目”
 */
export const deviceInstances = sqliteTable(
  'device_instances',
  {
    id: text('id').primaryKey(),
    floorId: text('floor_id')
      .notNull()
      .references(() => floors.id, { onDelete: 'cascade' }),
    roomId: text('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    layerId: text('layer_id').references(() => layers.id, { onDelete: 'set null' }),
    /** 来源 SKU ID（主库删除时不级联删项目设备，保留 snapshotJson） */
    skuId: text('sku_id').references(() => productSkus.id, { onDelete: 'set null' }),
    /** 工程设备唯一编号（如 SW-001 / LT-001 / AP-001） */
    deviceCode: text('device_code').notNull(),
    /** 显示名称 */
    label: text('label').notNull(),
    /** 绑定的国标电气符号编码 */
    symbolCode: text('symbol_code').notNull(),
    /** 世界坐标 X（单位：毫米 mm） */
    positionXMm: real('position_x_mm').notNull(),
    /** 世界坐标 Y（单位：毫米 mm，内部 Y 轴向下） */
    positionYMm: real('position_y_mm').notNull(),
    /** 旋转角度（度 deg） */
    rotationDeg: real('rotation_deg').notNull().default(0),
    /** 安装离地高度（单位：毫米 mm） */
    installHeightMm: integer('install_height_mm').notNull().default(1300),
    /** 灯光光学参数 JSON（光束角/偏转角/方位角/光通量/色温范围/预览色温） */
    lightingJson: text('lighting_json'),
    /** 下单/布置瞬间的产品快照 JSON（严禁被主产品库后续改动覆盖） */
    snapshotJson: text('snapshot_json').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [
    index('idx_device_instances_floor_id').on(table.floorId),
    uniqueIndex('uq_device_instances_floor_code').on(table.floorId, table.deviceCode)
  ]
)

// ===========================================================================
// 5. 安装预留三值分离（installation_rules, project_install_overrides）
// ===========================================================================

/** 产品默认安装预留规则表（严格区分厂家最小 / 设计推荐） */
export const installationRules = sqliteTable(
  'installation_rules',
  {
    id: text('id').primaryKey(),
    modelId: text('model_id')
      .notNull()
      .references(() => productModels.id, { onDelete: 'cascade' }),
    /** 预留项名称（如：底盒开孔深度 / 射灯吊顶开孔直径 / 窗帘盒宽度） */
    ruleName: text('rule_name').notNull(),
    /** 厂家最小硬性要求（mm，未知为 null 即显示“待核实”） */
    manufacturerMinMm: integer('manufacturer_min_mm'),
    /** 设计师推荐安全预留值（mm） */
    designRecommendedMm: integer('design_recommended_mm'),
    /** 测量基准（如：完成地面 / 完成吊顶 / 原始结构面） */
    measurementDatum: text('measurement_datum').notNull().default('完成地面'),
    /** 施工注意事项与依据说明 */
    basisNote: text('basis_note'),
    createdAt: text('created_at').notNull()
  },
  (table) => [index('idx_installation_rules_model_id').on(table.modelId)]
)

/** 项目设备安装预留现场覆写表（记录现场最终确认值，三值分离闭环） */
export const projectInstallOverrides = sqliteTable(
  'project_install_overrides',
  {
    id: text('id').primaryKey(),
    deviceInstanceId: text('device_instance_id')
      .notNull()
      .references(() => deviceInstances.id, { onDelete: 'cascade' }),
    /** 预留项名称 */
    ruleName: text('rule_name').notNull(),
    /** 厂家最小要求（mm，可空表示待核实） */
    manufacturerMinMm: integer('manufacturer_min_mm'),
    /** 设计推荐预留（mm，可空） */
    designRecommendedMm: integer('design_recommended_mm'),
    /** 现场最终确认值（mm，由项目现场复尺确认） */
    projectConfirmedMm: integer('project_confirmed_mm'),
    /** 测量基准（完成地面 / 完成吊顶等） */
    measurementDatum: text('measurement_datum').notNull().default('完成地面'),
    /** 核实状态（verified 已核实 / pending_verify 待核实） */
    verifyStatus: text('verify_status').notNull().default('pending_verify'),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [index('idx_install_overrides_device_id').on(table.deviceInstanceId)]
)

// ===========================================================================
// 6. 灯光与线路（circuits, switch_bindings, cable_runs, lighting_scenes）
// ===========================================================================

/** 强电/灯光回路表 */
export const circuits = sqliteTable(
  'circuits',
  {
    id: text('id').primaryKey(),
    floorId: text('floor_id')
      .notNull()
      .references(() => floors.id, { onDelete: 'cascade' }),
    /** 回路编号（如 WL-1、ZM-1） */
    circuitCode: text('circuit_code').notNull(),
    /** 回路名称（如 客厅无主灯主回路） */
    name: text('name').notNull(),
    /** 回路类型（lighting 照明 / socket 插座 / dedicated_ac 专线） */
    circuitType: text('circuit_type').notNull().default('lighting'),
    /** 推荐线径规格（如 BV-3x2.5） */
    wireSpec: text('wire_spec').notNull().default('BV-3x2.5'),
    /** 断路器参考额定电流（安培 A，如 16） */
    breakerAmps: integer('breaker_amps').notNull().default(16),
    /** 回路显示色标 */
    colorHex: text('color_hex').notNull().default('#F59E0B'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [
    index('idx_circuits_floor_id').on(table.floorId),
    uniqueIndex('uq_circuits_floor_code').on(table.floorId, table.circuitCode)
  ]
)

/** 开关按键与回路/灯具逻辑绑定表（对应 CAD 模式 E-CTRL 控制弧线） */
export const switchBindings = sqliteTable(
  'switch_bindings',
  {
    id: text('id').primaryKey(),
    floorId: text('floor_id')
      .notNull()
      .references(() => floors.id, { onDelete: 'cascade' }),
    /** 源开关设备实例 ID */
    switchDeviceId: text('switch_device_id')
      .notNull()
      .references(() => deviceInstances.id, { onDelete: 'cascade' }),
    /** 按键索引（1=左键/第1键，2=第2键...） */
    gangIndex: integer('gang_index').notNull().default(1),
    /** 目标受控回路 ID（与 targetDeviceId 二选一或同时关联） */
    targetCircuitId: text('target_circuit_id').references(() => circuits.id, {
      onDelete: 'cascade'
    }),
    /** 目标受控设备 ID */
    targetDeviceId: text('target_device_id').references(() => deviceInstances.id, {
      onDelete: 'cascade'
    }),
    /** 控制模式（single_way 单控 / two_way 双控 / scene 无线场景） */
    controlMode: text('control_mode').notNull().default('single_way'),
    /** 弧线隆起偏移系数（毫米，用于控制弧线避免重叠） */
    arcOffsetMm: real('arc_offset_mm').notNull().default(300),
    createdAt: text('created_at').notNull()
  },
  (table) => [
    index('idx_switch_bindings_floor_id').on(table.floorId),
    index('idx_switch_bindings_switch_id').on(table.switchDeviceId)
  ]
)

/** 强弱电实际穿管走线表（含四维长度统计） */
export const cableRuns = sqliteTable(
  'cable_runs',
  {
    id: text('id').primaryKey(),
    floorId: text('floor_id')
      .notNull()
      .references(() => floors.id, { onDelete: 'cascade' }),
    /** 所属回路 ID（弱电线缆可为空） */
    circuitId: text('circuit_id').references(() => circuits.id, { onDelete: 'set null' }),
    /** 起点设备 ID */
    fromDeviceId: text('from_device_id').references(() => deviceInstances.id, {
      onDelete: 'set null'
    }),
    /** 终点设备 ID */
    toDeviceId: text('to_device_id').references(() => deviceInstances.id, {
      onDelete: 'set null'
    }),
    /** 线缆系统分类（power 强电 / weak 弱电） */
    cableKind: text('cable_kind').notNull().default('power'),
    /** 线缆规格（BV-3x2.5 / Cat6 / Cat6A / Fiber / RS485） */
    cableSpec: text('cable_spec').notNull().default('BV-3x2.5'),
    /** 正交折线路径顶点 JSON（[{xMm, yMm}, ...]） */
    pointsJson: text('points_json').notNull(),
    /** 四维长度 1：图纸几何估算长度（mm） */
    estimatedLengthMm: integer('estimated_length_mm').notNull().default(0),
    /** 四维长度 2：含上下翻与机柜预留设计长度（mm） */
    reserveLengthMm: integer('reserve_length_mm').notNull().default(0),
    /** 四维长度 3：现场实测长度（mm，施工前可为空） */
    measuredLengthMm: integer('measured_length_mm'),
    /** 四维长度 4：采购建议长度（mm） */
    purchaseLengthMm: integer('purchase_length_mm').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [index('idx_cable_runs_floor_id').on(table.floorId)]
)

/** 智能灯光场景预设表（供 Slice 2 2D 预览与 Slice 5 3D 实时切换） */
export const lightingScenes = sqliteTable(
  'lighting_scenes',
  {
    id: text('id').primaryKey(),
    floorId: text('floor_id')
      .notNull()
      .references(() => floors.id, { onDelete: 'cascade' }),
    /** 场景名称（如：全开 / 观影 / 会客 / 起夜） */
    name: text('name').notNull(),
    /** 环境底光档位（day / dusk / night） */
    ambientPreset: text('ambient_preset').notNull().default('night'),
    /** 各灯具开关/亮度/色温映射 JSON */
    deviceStatesJson: text('device_states_json').notNull().default('{}'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [index('idx_lighting_scenes_floor_id').on(table.floorId)]
)

// ===========================================================================
// 7. 网络与施工交底（network_links, construction_tasks）
// ===========================================================================

/** 网络端口连接与 PoE 供电链路表 */
export const networkLinks = sqliteTable(
  'network_links',
  {
    id: text('id').primaryKey(),
    floorId: text('floor_id')
      .notNull()
      .references(() => floors.id, { onDelete: 'cascade' }),
    /** 上联设备 ID（如 PoE 交换机 / 主路由） */
    uplinkDeviceId: text('uplink_device_id')
      .notNull()
      .references(() => deviceInstances.id, { onDelete: 'cascade' }),
    /** 终端设备 ID（如吸顶 AP / 中控屏 / NVR） */
    downlinkDeviceId: text('downlink_device_id')
      .notNull()
      .references(() => deviceInstances.id, { onDelete: 'cascade' }),
    /** 交换机端口号（如 Port-01） */
    portLabel: text('port_label').notNull(),
    /** VLAN 标签（如 VLAN 10） */
    vlanTag: text('vlan_tag'),
    /** 该链路分配的 PoE 功率（瓦特 W） */
    poePowerW: real('poe_power_w').notNull().default(0),
    /** 线缆标准（Cat6 / Cat6A / OM3） */
    linkMedia: text('link_media').notNull().default('Cat6A'),
    createdAt: text('created_at').notNull()
  },
  (table) => [
    index('idx_network_links_floor_id').on(table.floorId),
    index('idx_network_links_uplink_id').on(table.uplinkDeviceId)
  ]
)

/** 6 角色施工交底任务单表 */
export const constructionTasks = sqliteTable(
  'construction_tasks',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    floorId: text('floor_id').references(() => floors.id, { onDelete: 'cascade' }),
    /** 目标角色（interior_designer / electrician / weak_current / carpenter / commissioning / owner） */
    targetRole: text('target_role').notNull(),
    /** 交底事项标题 */
    title: text('title').notNull(),
    /** 详细交底内容与施工标准 */
    content: text('content').notNull(),
    /** 关联设备 ID（可选） */
    deviceInstanceId: text('device_instance_id').references(() => deviceInstances.id, {
      onDelete: 'set null'
    }),
    /** 确认状态（pending 待交底 / confirmed 已交底 / done 已施工验收） */
    status: text('status').notNull().default('pending'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [index('idx_construction_tasks_project_id').on(table.projectId)]
)

/** 智能家居设备之间自动化关联表（第 20 张核心表） */
export const smartLinkages = sqliteTable(
  'smart_linkages',
  {
    id: text('id').primaryKey(),
    floorId: text('floor_id')
      .notNull()
      .references(() => floors.id, { onDelete: 'cascade' }),
    /** 触发源设备 ID（如人体传感器、智能门锁、中控屏） */
    sourceDeviceId: text('source_device_id')
      .notNull()
      .references(() => deviceInstances.id, { onDelete: 'cascade' }),
    /** 执行动作目标设备 ID（如灯具、窗帘、空调、声光告警） */
    targetDeviceId: text('target_device_id')
      .notNull()
      .references(() => deviceInstances.id, { onDelete: 'cascade' }),
    /** 关联类型（automation 传感联动 / security 安防联动 / scene 情景联动 / voice 语音中控） */
    linkageType: text('linkage_type').notNull().default('automation'),
    /** 通俗触发条件描述（如“检测到有人进入”） */
    triggerEvent: text('trigger_event').notNull(),
    /** 通俗执行动作描述（如“自动开灯至柔和亮度”） */
    actionDesc: text('action_desc').notNull(),
    /** 施工/调试备注（可选） */
    note: text('note'),
    createdAt: text('created_at').notNull()
  },
  (table) => [
    index('idx_smart_linkages_floor_id').on(table.floorId),
    index('idx_smart_linkages_source_id').on(table.sourceDeviceId),
    index('idx_smart_linkages_target_id').on(table.targetDeviceId)
  ]
)
