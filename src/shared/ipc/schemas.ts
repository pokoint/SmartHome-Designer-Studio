import { z } from 'zod'

/**
 * IPC 入参 / 出参 Zod 校验契约（唯一校验源）
 * Main 端在执行任何业务逻辑前必须先通过对应 Schema 校验
 */

// ---------------------------------------------------------------------------
// 通用基础字段 Schema
// ---------------------------------------------------------------------------

/** 无入参接口的校验器（允许不传参或传 undefined） */
export const emptyInputSchema = z.undefined().optional()

/** 有限毫米坐标点校验 */
export const pointMmSchema = z.object({
  xMm: z.number().finite('X 坐标必须为有效数字'),
  yMm: z.number().finite('Y 坐标必须为有效数字')
})

/** 十六进制颜色校验 */
const hexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, '颜色格式必须为 6 位十六进制（如 #38BDF8）')

/** 通用项目基础 Schema */
export const projectSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  clientName: z.string().nullable(),
  address: z.string().nullable(),
  description: z.string().nullable(),
  defaultScaleDenominator: z.number().int().positive(),
  floorCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string()
})

/** 楼层信息 Schema */
export const floorSummarySchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  name: z.string().min(1),
  sortOrder: z.number().int(),
  elevationMm: z.number().int().positive(),
  ceilingHeightMm: z.number().int().positive()
})

/** CAD 图层信息 Schema */
export const layerSummarySchema = z.object({
  id: z.string().min(1),
  floorId: z.string().min(1),
  code: z.string().min(1),
  name: z.string().min(1),
  colorHex: z.string().min(1),
  lineType: z.string().min(1),
  visible: z.boolean(),
  locked: z.boolean(),
  sortOrder: z.number().int()
})

/** 项目详情（打开项目返回值）Schema */
export const projectDetailSchema = z.object({
  project: projectSummarySchema,
  floors: z.array(floorSummarySchema),
  activeFloorId: z.string().min(1),
  layers: z.array(layerSummarySchema)
})

// ---------------------------------------------------------------------------
// Slice 0 通道契约
// ---------------------------------------------------------------------------

/** project:create 入参校验 */
export const createProjectInputSchema = z.object({
  name: z
    .string({ required_error: '请输入项目名称' })
    .trim()
    .min(1, '项目名称不能为空')
    .max(100, '项目名称不能超过 100 个字符'),
  clientName: z.string().trim().max(80, '客户名称不能超过 80 个字符').optional(),
  address: z.string().trim().max(200, '项目地址不能超过 200 个字符').optional(),
  description: z.string().trim().max(500, '备注不能超过 500 个字符').optional(),
  defaultScaleDenominator: z.number().int().min(10).max(1000).optional()
})

export type CreateProjectInput = z.infer<typeof createProjectInputSchema>
export const createProjectOutputSchema = projectDetailSchema
export const listProjectsOutputSchema = z.array(projectSummarySchema)

/** project:open 入参校验 */
export const openProjectInputSchema = z.object({
  projectId: z
    .string({ required_error: '缺少项目 ID' })
    .trim()
    .min(1, '项目 ID 不能为空')
})

export type OpenProjectInput = z.infer<typeof openProjectInputSchema>
export const openProjectOutputSchema = projectDetailSchema

/** app:getInfo 出参校验 */
export const appInfoOutputSchema = z.object({
  appName: z.string().min(1),
  version: z.string().min(1),
  platform: z.string().min(1),
  userDataPath: z.string().min(1)
})

// ---------------------------------------------------------------------------
// Slice 1：楼层 / 房间 / 图层 / CAD 矢量 / 底图导入 契约
// ---------------------------------------------------------------------------

/** floor:create 入参 */
export const createFloorInputSchema = z.object({
  projectId: z.string().trim().min(1, '缺少项目 ID'),
  name: z.string().trim().min(1, '楼层名称不能为空').max(40, '楼层名称不能超过 40 个字符'),
  elevationMm: z
    .number()
    .int()
    .min(1800, '层高不能低于 1800mm')
    .max(12000, '层高不能超过 12000mm')
    .default(2800),
  ceilingHeightMm: z
    .number()
    .int()
    .min(1600, '吊顶高度不能低于 1600mm')
    .max(12000, '吊顶高度不能超过 12000mm')
    .default(2600)
})

export type CreateFloorInput = z.infer<typeof createFloorInputSchema>

/** floor:update 入参 */
export const updateFloorInputSchema = z.object({
  floorId: z.string().trim().min(1, '缺少楼层 ID'),
  name: z.string().trim().min(1, '楼层名称不能为空').max(40).optional(),
  elevationMm: z.number().int().min(1800).max(12000).optional(),
  ceilingHeightMm: z.number().int().min(1600).max(12000).optional()
})

export type UpdateFloorInput = z.infer<typeof updateFloorInputSchema>

/** floor:delete / floor:getWorkspace 入参 */
export const floorIdInputSchema = z.object({
  floorId: z.string().trim().min(1, '缺少楼层 ID')
})

export type FloorIdInput = z.infer<typeof floorIdInputSchema>

/** room:create 入参 */
export const createRoomInputSchema = z.object({
  floorId: z.string().trim().min(1, '缺少楼层 ID'),
  name: z.string().trim().min(1, '房间名称不能为空').max(40, '房间名称不能超过 40 个字符'),
  roomType: z.string().trim().min(1).max(32).default('general'),
  polygon: z.array(pointMmSchema).min(3, '房间多边形至少需要 3 个顶点'),
  ceilingHeightMm: z.number().int().min(1600).max(12000).nullable().optional(),
  fillColorHex: hexColorSchema.default('#1E293B')
})

export type CreateRoomInput = z.infer<typeof createRoomInputSchema>

/** room:update 入参 */
export const updateRoomInputSchema = z.object({
  roomId: z.string().trim().min(1, '缺少房间 ID'),
  name: z.string().trim().min(1).max(40).optional(),
  roomType: z.string().trim().min(1).max(32).optional(),
  polygon: z.array(pointMmSchema).min(3).optional(),
  ceilingHeightMm: z.number().int().min(1600).max(12000).nullable().optional(),
  fillColorHex: hexColorSchema.optional()
})

export type UpdateRoomInput = z.infer<typeof updateRoomInputSchema>

/** room:delete 入参 */
export const deleteRoomInputSchema = z.object({
  roomId: z.string().trim().min(1, '缺少房间 ID')
})

export type DeleteRoomInput = z.infer<typeof deleteRoomInputSchema>

/** layer:update 入参 */
export const updateLayerInputSchema = z.object({
  layerId: z.string().trim().min(1, '缺少图层 ID'),
  visible: z.boolean().optional(),
  locked: z.boolean().optional(),
  colorHex: hexColorSchema.optional(),
  name: z.string().trim().min(1).max(40).optional()
})

export type UpdateLayerInput = z.infer<typeof updateLayerInputSchema>

/** CAD 矢量几何体校验 */
export const cadEntityGeometrySchema = z.discriminatedUnion('type', [
  z.object({
    type: z.enum(['line', 'wall', 'dim']),
    start: pointMmSchema,
    end: pointMmSchema,
    offsetMm: z.number().finite().optional()
  }),
  z.object({
    type: z.literal('polyline'),
    points: z.array(pointMmSchema).min(2),
    closed: z.boolean()
  }),
  z.object({
    type: z.literal('rect'),
    xMm: z.number().finite(),
    yMm: z.number().finite(),
    widthMm: z.number().finite(),
    heightMm: z.number().finite()
  }),
  z.object({
    type: z.literal('arc'),
    center: pointMmSchema,
    radiusMm: z.number().finite().positive(),
    startAngleDeg: z.number().finite(),
    endAngleDeg: z.number().finite()
  }),
  z.object({
    type: z.literal('text'),
    position: pointMmSchema,
    text: z.string().max(500),
    rotationDeg: z.number().finite()
  })
])

/** CAD 图元样式校验 */
export const cadEntityStyleSchema = z.object({
  colorHex: hexColorSchema.optional(),
  strokeWidth: z.number().finite().positive().max(20).optional(),
  wallThicknessMm: z.number().finite().min(40).max(1000).optional(),
  wallHeightMm: z.number().finite().min(500).max(12000).optional(),
  fontSizeMm: z.number().finite().min(40).max(2000).optional()
})

/** 单个 CAD 图元快照校验 */
export const cadEntityRecordSchema = z.object({
  id: z.string().trim().min(1),
  floorId: z.string().trim().min(1),
  layerId: z.string().trim().min(1),
  entityType: z.enum(['line', 'polyline', 'wall', 'rect', 'arc', 'dim', 'text']),
  geometry: cadEntityGeometrySchema,
  style: cadEntityStyleSchema,
  source: z.enum(['manual', 'dxf_import']),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1)
})

/** cad:saveFloorSnapshot 入参 */
export const saveFloorCadSnapshotInputSchema = z.object({
  floorId: z.string().trim().min(1, '缺少楼层 ID'),
  entities: z.array(cadEntityRecordSchema).max(20000, '单楼层图元数量超出上限')
})

export type SaveFloorCadSnapshotInput = z.infer<typeof saveFloorCadSnapshotInputSchema>

/** underlay:importFile 入参（支持文件路径导入或直接传入 Base64 内容用于无弹窗测试） */
export const importUnderlayInputSchema = z.object({
  projectId: z.string().trim().min(1, '缺少项目 ID'),
  floorId: z.string().trim().min(1, '缺少楼层 ID'),
  /** 优先使用本地文件绝对路径（对话框选文件所得），或搭配 contentBase64 使用 */
  filePath: z.string().trim().min(1).optional(),
  fileName: z.string().trim().min(1).max(255).optional(),
  contentBase64: z.string().min(1).optional(),
  /** PDF 多页底图选中的页码（默认第 1 页） */
  pdfPageNumber: z.number().int().min(1).max(999).default(1),
  /** DXF 导入模式：reference 锁定参考底图 / editable 转为可编辑图元 */
  dxfImportMode: z.enum(['reference', 'editable']).default('editable'),
  /** 可选自定义底图显示名称 */
  name: z.string().trim().min(1).max(120).optional()
})

export type ImportUnderlayInput = z.infer<typeof importUnderlayInputSchema>

/** underlay:updateCalibration 入参 */
export const updateUnderlayCalibrationInputSchema = z.object({
  drawingId: z.string().trim().min(1, '缺少底图 ID'),
  scaleMmPerPx: z.number().finite().positive('比例尺必须大于 0').max(1000).optional(),
  originOffsetXMm: z.number().finite().optional(),
  originOffsetYMm: z.number().finite().optional(),
  opacity: z.number().finite().min(0.05).max(1).optional(),
  pdfPageNumber: z.number().int().min(1).max(999).optional()
})

export type UpdateUnderlayCalibrationInput = z.infer<
  typeof updateUnderlayCalibrationInputSchema
>

/** underlay:unlockToEditable 入参（将锁定参考 DXF 底图解锁为可编辑矢量图层） */
export const unlockUnderlayToEditableInputSchema = z.object({
  drawingId: z.string().trim().min(1, '缺少底图 ID')
})

export type UnlockUnderlayToEditableInput = z.infer<
  typeof unlockUnderlayToEditableInputSchema
>

/** underlay:delete 入参 */
export const deleteUnderlayInputSchema = z.object({
  drawingId: z.string().trim().min(1, '缺少底图 ID')
})

export type DeleteUnderlayInput = z.infer<typeof deleteUnderlayInputSchema>

/** underlay:readAsset 入参 */
export const readUnderlayAssetInputSchema = z.object({
  mediaAssetId: z.string().trim().min(1, '缺少资源 ID')
})

export type ReadUnderlayAssetInput = z.infer<typeof readUnderlayAssetInputSchema>

// ---------------------------------------------------------------------------
// Slice 2：产品库、Excel/CSV 导入、设备实例化与预留三值 契约
// ---------------------------------------------------------------------------

/** 灯光光学参数 Zod 校验 */
export const lightingOpticalParamsSchema = z.object({
  beamAngleDeg: z.number().finite().min(5).max(160),
  tiltAngleDeg: z.number().finite().min(0).max(70),
  aimAzimuthDeg: z.number().finite().min(0).max(360),
  luminousFluxLm: z.number().finite().min(0).max(50000),
  powerW: z.number().finite().min(0).max(2000),
  cctMinK: z.number().int().min(1800).max(10000),
  cctMaxK: z.number().int().min(1800).max(10000),
  previewCctK: z.number().int().min(1800).max(10000),
  workPlaneHeightMm: z.number().finite().min(0).max(3000),
  dimmingPercent: z.number().finite().min(0).max(100)
})

/** catalog:list 入参 */
export const listCatalogInputSchema = z
  .object({
    category: z
      .enum(['all', 'switch', 'light', 'socket', 'curtain', 'sensor', 'network', 'gateway', 'water_hvac'])
      .optional(),
    keyword: z.string().trim().max(80).optional()
  })
  .optional()

export type ListCatalogInput = z.infer<typeof listCatalogInputSchema>

/** catalog:upsertSku 入参 */
export const upsertCatalogSkuInputSchema = z.object({
  skuId: z.string().trim().min(1).optional(),
  brandName: z.string().trim().min(1, '品牌名称不能为空').max(60),
  category: z.enum(['switch', 'light', 'socket', 'curtain', 'sensor', 'network', 'gateway', 'water_hvac']),
  modelName: z.string().trim().min(1, '产品型号不能为空').max(80),
  symbolCode: z.string().trim().min(1, '必须绑定国标符号编码'),
  skuCode: z.string().trim().min(1, 'SKU 编码不能为空').max(64),
  variantName: z.string().trim().min(1, '规格/颜色不能为空').max(80),
  unitPriceCny: z.number().finite().min(0, '单价不能为负数').max(1000000),
  protocol: z.string().trim().min(1).max(32).default('Zigbee'),
  powerMode: z.string().trim().min(1).max(32).default('L+N'),
  ratedPowerW: z.number().finite().min(0).max(10000).default(0),
  poeWatts: z.number().finite().min(0).max(500).default(0),
  portCount: z.number().int().min(0).max(128).default(0),
  defaultInstallHeightMm: z.number().int().min(0).max(10000).default(1300),
  defaultLighting: lightingOpticalParamsSchema.nullable().optional(),
  installRule: z
    .object({
      ruleName: z.string().trim().min(1).max(60),
      manufacturerMinMm: z.number().int().min(1).max(5000).nullable(),
      designRecommendedMm: z.number().int().min(1).max(5000).nullable(),
      measurementDatum: z.string().trim().min(1).max(40).default('完成地面'),
      basisNote: z.string().trim().max(200).optional()
    })
    .optional()
})

export type UpsertCatalogSkuInput = z.infer<typeof upsertCatalogSkuInputSchema>

/** catalog:importFile 入参 */
export const importCatalogFileInputSchema = z.object({
  filePath: z.string().trim().min(1).optional(),
  fileName: z.string().trim().min(1).max(255).optional(),
  contentBase64: z.string().min(1).optional()
})

export type ImportCatalogFileInput = z.infer<typeof importCatalogFileInputSchema>

/** device:place 入参 */
export const placeDeviceInputSchema = z.object({
  floorId: z.string().trim().min(1, '缺少楼层 ID'),
  skuId: z.string().trim().min(1, '缺少产品 SKU ID'),
  positionXMm: z.number().finite('X 坐标无效'),
  positionYMm: z.number().finite('Y 坐标无效'),
  rotationDeg: z.number().finite().min(-360).max(360).default(0),
  installHeightMm: z.number().int().min(0).max(12000).optional(),
  roomId: z.string().trim().min(1).nullable().optional(),
  label: z.string().trim().min(1).max(60).optional()
})

export type PlaceDeviceInput = z.infer<typeof placeDeviceInputSchema>

/** device:update 入参 */
export const updateDeviceInputSchema = z.object({
  deviceId: z.string().trim().min(1, '缺少设备 ID'),
  label: z.string().trim().min(1).max(60).optional(),
  positionXMm: z.number().finite().optional(),
  positionYMm: z.number().finite().optional(),
  rotationDeg: z.number().finite().min(-360).max(360).optional(),
  installHeightMm: z.number().int().min(0).max(10000).optional(),
  roomId: z.string().trim().min(1).nullable().optional(),
  lighting: lightingOpticalParamsSchema.nullable().optional()
})

export type UpdateDeviceInput = z.infer<typeof updateDeviceInputSchema>

/** device:delete 入参（force=true 时跳过防呆拦截并级联清理关联线缆与绑定） */
export const deleteDeviceInputSchema = z.object({
  deviceId: z.string().trim().min(1, '缺少设备 ID'),
  force: z.boolean().optional()
})

export type DeleteDeviceInput = z.infer<typeof deleteDeviceInputSchema>

/** device:upsertInstallOverride 入参 */
export const upsertInstallOverrideInputSchema = z.object({
  deviceInstanceId: z.string().trim().min(1, '缺少设备实例 ID'),
  overrideId: z.string().trim().min(1).optional(),
  ruleName: z.string().trim().min(1, '预留项名称不能为空').max(60),
  manufacturerMinMm: z.number().int().min(1).max(5000).nullable(),
  designRecommendedMm: z.number().int().min(1).max(5000).nullable(),
  projectConfirmedMm: z.number().int().min(1).max(5000).nullable(),
  measurementDatum: z.string().trim().min(1, '请注明测量基准').max(40)
})

export type UpsertInstallOverrideInput = z.infer<typeof upsertInstallOverrideInputSchema>

// ---------------------------------------------------------------------------
// Slice 3：回路、开关控制弧线、四维线缆、网络 PoE 与删除防呆 契约
// ---------------------------------------------------------------------------

/** circuit:create 入参 */
export const createCircuitInputSchema = z.object({
  floorId: z.string().trim().min(1, '缺少楼层 ID'),
  circuitCode: z.string().trim().min(1, '回路编号不能为空').max(20),
  name: z.string().trim().min(1, '回路名称不能为空').max(60),
  circuitType: z.enum(['lighting', 'socket', 'dedicated_ac']).default('lighting'),
  wireSpec: z.string().trim().min(1).max(32).default('BV-3x2.5'),
  breakerAmps: z.number().int().min(6).max(125).default(16),
  colorHex: hexColorSchema.default('#F59E0B')
})

export type CreateCircuitInput = z.infer<typeof createCircuitInputSchema>

/** circuit:delete 入参 */
export const deleteCircuitInputSchema = z.object({
  circuitId: z.string().trim().min(1, '缺少回路 ID')
})

export type DeleteCircuitInput = z.infer<typeof deleteCircuitInputSchema>

/** switchBinding:create 入参 */
export const createSwitchBindingInputSchema = z.object({
  floorId: z.string().trim().min(1, '缺少楼层 ID'),
  switchDeviceId: z.string().trim().min(1, '请选择源开关设备'),
  gangIndex: z.number().int().min(1).max(8).default(1),
  targetCircuitId: z.string().trim().min(1).nullable().optional(),
  targetDeviceId: z.string().trim().min(1).nullable().optional(),
  controlMode: z.enum(['single_way', 'two_way', 'scene']).default('single_way'),
  arcOffsetMm: z.number().finite().min(-2000).max(2000).default(320)
})

export type CreateSwitchBindingInput = z.infer<typeof createSwitchBindingInputSchema>

/** switchBinding:delete 入参 */
export const deleteSwitchBindingInputSchema = z.object({
  bindingId: z.string().trim().min(1, '缺少绑定 ID')
})

export type DeleteSwitchBindingInput = z.infer<typeof deleteSwitchBindingInputSchema>

/** 强弱电及水路管线分类校验 */
export const cableKindSchema = z.enum([
  'power',
  'weak',
  'water_cold',
  'water_hot',
  'water_drain'
])

/** cableRun:create 入参 */
export const createCableRunInputSchema = z.object({
  floorId: z.string().trim().min(1, '缺少楼层 ID'),
  circuitId: z.string().trim().min(1).nullable().optional(),
  fromDeviceId: z.string().trim().min(1).nullable().optional(),
  toDeviceId: z.string().trim().min(1).nullable().optional(),
  cableKind: cableKindSchema,
  cableSpec: z.string().trim().min(1, '线缆/管路规格不能为空').max(40),
  points: z.array(pointMmSchema).min(2, '走线折线至少需要 2 个顶点'),
  measuredLengthMm: z.number().int().min(0).max(500000).nullable().optional()
})

export type CreateCableRunInput = z.infer<typeof createCableRunInputSchema>

/** cableRun:update 入参（更新单段线缆/管路的分类、规格、回路与实测长度） */
export const updateCableRunInputSchema = z.object({
  cableRunId: z.string().trim().min(1, '缺少走线 ID'),
  cableKind: cableKindSchema.optional(),
  cableSpec: z.string().trim().min(1, '线缆/管路规格不能为空').max(40).optional(),
  circuitId: z.string().trim().min(1).nullable().optional(),
  measuredLengthMm: z.number().int().min(0).max(500000).nullable().optional()
})

export type UpdateCableRunInput = z.infer<typeof updateCableRunInputSchema>

/** cableRun:updateMeasured 入参 */
export const updateCableMeasuredInputSchema = z.object({
  cableRunId: z.string().trim().min(1, '缺少走线 ID'),
  measuredLengthMm: z.number().int().min(0).max(500000).nullable()
})

export type UpdateCableMeasuredInput = z.infer<typeof updateCableMeasuredInputSchema>

/** cableRun:delete 入参 */
export const deleteCableRunInputSchema = z.object({
  cableRunId: z.string().trim().min(1, '缺少走线 ID')
})

export type DeleteCableRunInput = z.infer<typeof deleteCableRunInputSchema>

/** networkLink:create 入参 */
export const createNetworkLinkInputSchema = z.object({
  floorId: z.string().trim().min(1, '缺少楼层 ID'),
  uplinkDeviceId: z.string().trim().min(1, '请选择上联交换机/弱电箱'),
  downlinkDeviceId: z.string().trim().min(1, '请选择终端弱电设备'),
  portLabel: z.string().trim().min(1, '端口号不能为空').max(24),
  vlanTag: z.string().trim().max(24).nullable().optional(),
  poePowerW: z.number().finite().min(0).max(120).default(0),
  linkMedia: z.string().trim().min(1).max(24).default('Cat6A')
})

export type CreateNetworkLinkInput = z.infer<typeof createNetworkLinkInputSchema>

/** networkLink:delete 入参 */
export const deleteNetworkLinkInputSchema = z.object({
  linkId: z.string().trim().min(1, '缺少网络链路 ID')
})

export type DeleteNetworkLinkInput = z.infer<typeof deleteNetworkLinkInputSchema>

// ---------------------------------------------------------------------------
// Slice 4：6 角色施工交底、全套离线导出、.shds 归档与 ODA 适配器契约
// ---------------------------------------------------------------------------

export const handoverRoleSchema = z.enum([
  'interior_designer',
  'electrician',
  'weak_current',
  'carpenter',
  'commissioning',
  'owner'
])

/** handover:list / handover:autoGenerate / export:shds 入参 */
export const projectIdInputSchema = z.object({
  projectId: z.string().trim().min(1, '缺少项目 ID')
})

export type ProjectIdInput = z.infer<typeof projectIdInputSchema>

/** handover:create 入参 */
export const createHandoverTaskInputSchema = z.object({
  projectId: z.string().trim().min(1, '缺少项目 ID'),
  floorId: z.string().trim().min(1).nullable().optional(),
  targetRole: handoverRoleSchema,
  title: z.string().trim().min(1, '交底标题不能为空').max(120),
  content: z.string().trim().min(1, '交底内容不能为空').max(2000),
  deviceInstanceId: z.string().trim().min(1).nullable().optional()
})

export type CreateHandoverTaskInput = z.infer<typeof createHandoverTaskInputSchema>

/** handover:updateStatus 入参 */
export const updateHandoverStatusInputSchema = z.object({
  taskId: z.string().trim().min(1, '缺少任务 ID'),
  status: z.enum(['pending', 'confirmed', 'done'])
})

export type UpdateHandoverStatusInput = z.infer<typeof updateHandoverStatusInputSchema>

/** handover:delete 入参 */
export const deleteHandoverTaskInputSchema = z.object({
  taskId: z.string().trim().min(1, '缺少任务 ID')
})

export type DeleteHandoverTaskInput = z.infer<typeof deleteHandoverTaskInputSchema>

/** export:dxf / export:dwgViaOda / export:pdf / export:svg 入参（按楼层导出，可指定输出路径） */
export const exportFloorDeliveryInputSchema = z.object({
  projectId: z.string().trim().min(1, '缺少项目 ID'),
  floorId: z.string().trim().min(1, '缺少楼层 ID'),
  outputPath: z.string().trim().min(1).optional()
})

export type ExportFloorDeliveryInput = z.infer<typeof exportFloorDeliveryInputSchema>

/** export:excel / export:shds 入参（按整个项目导出，可指定输出路径） */
export const exportProjectDeliveryInputSchema = z.object({
  projectId: z.string().trim().min(1, '缺少项目 ID'),
  outputPath: z.string().trim().min(1).optional()
})

export type ExportProjectDeliveryInput = z.infer<typeof exportProjectDeliveryInputSchema>

/** export:png 入参（接收前端 Konva 高分图 Base64 DataURL） */
export const exportPngInputSchema = z.object({
  projectId: z.string().trim().min(1, '缺少项目 ID'),
  floorId: z.string().trim().min(1, '缺少楼层 ID'),
  pngDataUrl: z.string().min(20, 'PNG 图像数据无效'),
  outputPath: z.string().trim().min(1).optional()
})

export type ExportPngInput = z.infer<typeof exportPngInputSchema>

/** import:shds 入参 */
export const importShdsInputSchema = z.object({
  filePath: z.string().trim().min(1).optional(),
  contentBase64: z.string().min(1).optional()
})

export type ImportShdsInput = z.infer<typeof importShdsInputSchema>

/** settings:setOda 入参 */
export const setOdaSettingsInputSchema = z.object({
  odaConverterPath: z.string().trim().max(500).nullable()
})

export type SetOdaSettingsInput = z.infer<typeof setOdaSettingsInputSchema>

/** shell:showInFolder 入参 */
export const showInFolderInputSchema = z.object({
  targetPath: z.string().trim().min(1, '缺少文件路径')
})

export type ShowInFolderInput = z.infer<typeof showInFolderInputSchema>

// ---------------------------------------------------------------------------
// Slice 5：智能灯光情景模式 Zod 校验契约
// ---------------------------------------------------------------------------

export const ambientPresetSchema = z.enum(['day', 'dusk', 'night'])

export const lightingSceneDeviceStateSchema = z.object({
  on: z.boolean(),
  dimmingPercent: z.number().min(0).max(100),
  cctK: z.number().min(1800).max(6500)
})

/** lightingScene:create 入参 */
export const createLightingSceneInputSchema = z.object({
  floorId: z.string().trim().min(1, '缺少楼层 ID'),
  name: z.string().trim().min(1, '请输入场景名称').max(40, '场景名称最多 40 字'),
  ambientPreset: ambientPresetSchema.default('night'),
  deviceStates: z.record(z.string(), lightingSceneDeviceStateSchema).default({})
})

export type CreateLightingSceneInput = z.infer<typeof createLightingSceneInputSchema>

/** lightingScene:update 入参 */
export const updateLightingSceneInputSchema = z.object({
  sceneId: z.string().trim().min(1, '缺少场景 ID'),
  name: z.string().trim().min(1).max(40).optional(),
  ambientPreset: ambientPresetSchema.optional(),
  deviceStates: z.record(z.string(), lightingSceneDeviceStateSchema).optional()
})

export type UpdateLightingSceneInput = z.infer<typeof updateLightingSceneInputSchema>

/** lightingScene:delete 入参 */
export const deleteLightingSceneInputSchema = z.object({
  sceneId: z.string().trim().min(1, '缺少场景 ID')
})

export type DeleteLightingSceneInput = z.infer<typeof deleteLightingSceneInputSchema>

/** lightingScene:seedDefaults 入参 */
export const seedLightingScenesInputSchema = z.object({
  floorId: z.string().trim().min(1, '缺少楼层 ID')
})

export type SeedLightingScenesInput = z.infer<typeof seedLightingScenesInputSchema>

// ---------------------------------------------------------------------------
// 智能家居联动关联与一键自动走线 Zod 校验契约
// ---------------------------------------------------------------------------

export const smartLinkageTypeSchema = z.enum(['automation', 'security', 'scene', 'voice'])

/** smartLinkage:create 入参 */
export const createSmartLinkageInputSchema = z.object({
  floorId: z.string().trim().min(1, '缺少楼层 ID'),
  sourceDeviceId: z.string().trim().min(1, '请选择触发源设备'),
  targetDeviceId: z.string().trim().min(1, '请选择执行目标设备'),
  linkageType: smartLinkageTypeSchema.default('automation'),
  triggerEvent: z.string().trim().min(1, '请填写触发条件').max(120),
  actionDesc: z.string().trim().min(1, '请填写联动动作').max(120),
  note: z.string().trim().max(200).optional()
})

export type CreateSmartLinkageInput = z.infer<typeof createSmartLinkageInputSchema>

/** smartLinkage:delete 入参 */
export const deleteSmartLinkageInputSchema = z.object({
  linkageId: z.string().trim().min(1, '缺少联动规则 ID')
})

export type DeleteSmartLinkageInput = z.infer<typeof deleteSmartLinkageInputSchema>

/** cableRun:autoGenerate 入参 */
export const autoGenerateWiringInputSchema = z.object({
  floorId: z.string().trim().min(1, '缺少楼层 ID'),
  mode: z.enum(['all', 'power', 'weak']).default('all')
})

export type AutoGenerateWiringInput = z.infer<typeof autoGenerateWiringInputSchema>
