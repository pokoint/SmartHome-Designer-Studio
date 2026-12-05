/**
 * IPC 白名单通道常量表（规则 01：严禁透传 ipcRenderer，所有通道必须在此注册）
 */
export const IPC_CHANNELS = {
  /** 新建项目（自动初始化默认楼层与 9 个国标 CAD 图层） */
  PROJECT_CREATE: 'project:create',
  /** 查询本地已有项目列表 */
  PROJECT_LIST: 'project:list',
  /** 按项目 ID 打开项目并加载楼层与图层 */
  PROJECT_OPEN: 'project:open',
  /** 删除本地项目 */
  PROJECT_DELETE: 'project:delete',
  /** 一键生成内置“四层住宅验收样本项目” */
  PROJECT_CREATE_SAMPLE: 'project:createSample',
  /** 获取桌面端运行环境与存储路径信息 */
  APP_GET_INFO: 'app:getInfo',

  // --- Slice 1：楼层 / 房间 / 图层 / CAD 矢量 / 底图导入 ---
  FLOOR_CREATE: 'floor:create',
  FLOOR_UPDATE: 'floor:update',
  FLOOR_DELETE: 'floor:delete',
  FLOOR_GET_WORKSPACE: 'floor:getWorkspace',
  ROOM_CREATE: 'room:create',
  ROOM_UPDATE: 'room:update',
  ROOM_DELETE: 'room:delete',
  LAYER_UPDATE: 'layer:update',
  CAD_SAVE_FLOOR_SNAPSHOT: 'cad:saveFloorSnapshot',
  UNDERLAY_PICK_FILE: 'underlay:pickFile',
  UNDERLAY_IMPORT_FILE: 'underlay:importFile',
  UNDERLAY_UPDATE_CALIBRATION: 'underlay:updateCalibration',
  UNDERLAY_UNLOCK_TO_EDITABLE: 'underlay:unlockToEditable',
  UNDERLAY_DELETE: 'underlay:delete',
  UNDERLAY_READ_ASSET: 'underlay:readAsset',

  // --- Slice 2：本地产品库、Excel/CSV 导入、设备放置（快照隔离）与预留三值 ---
  CATALOG_LIST: 'catalog:list',
  CATALOG_UPSERT_SKU: 'catalog:upsertSku',
  CATALOG_PICK_IMPORT_FILE: 'catalog:pickImportFile',
  CATALOG_IMPORT_FILE: 'catalog:importFile',
  CATALOG_EXPORT_TEMPLATE: 'catalog:exportTemplate',
  DEVICE_PLACE: 'device:place',
  DEVICE_UPDATE: 'device:update',
  DEVICE_DELETE: 'device:delete',
  DEVICE_UPSERT_INSTALL_OVERRIDE: 'device:upsertInstallOverride',

  // --- Slice 3：灯光回路、开关控制弧线、四维线缆、网络 PoE 与删除防呆 ---
  CIRCUIT_CREATE: 'circuit:create',
  CIRCUIT_DELETE: 'circuit:delete',
  SWITCH_BINDING_CREATE: 'switchBinding:create',
  SWITCH_BINDING_DELETE: 'switchBinding:delete',
  CABLE_RUN_CREATE: 'cableRun:create',
  CABLE_RUN_UPDATE: 'cableRun:update',
  CABLE_RUN_UPDATE_MEASURED: 'cableRun:updateMeasured',
  CABLE_RUN_DELETE: 'cableRun:delete',
  NETWORK_LINK_CREATE: 'networkLink:create',
  NETWORK_LINK_DELETE: 'networkLink:delete',
  DEVICE_CHECK_DELETE_IMPACT: 'device:checkDeleteImpact',

  // --- Slice 4：模型一键转 DXF、6 角色交底、PDF/Excel/SVG/PNG/SHDS 交付与系统定位 ---
  HANDOVER_LIST: 'handover:list',
  HANDOVER_AUTO_GENERATE: 'handover:autoGenerate',
  HANDOVER_CREATE: 'handover:create',
  HANDOVER_UPDATE_STATUS: 'handover:updateStatus',
  HANDOVER_DELETE: 'handover:delete',
  EXPORT_DXF: 'export:dxf',
  EXPORT_DWG_VIA_ODA: 'export:dwgViaOda',
  EXPORT_PDF: 'export:pdf',
  EXPORT_EXCEL: 'export:excel',
  EXPORT_SVG: 'export:svg',
  EXPORT_PNG: 'export:png',
  EXPORT_SHDS: 'export:shds',
  IMPORT_SHDS: 'import:shds',
  SETTINGS_GET_ODA: 'settings:getOda',
  SETTINGS_SET_ODA: 'settings:setOda',
  SHELL_SHOW_IN_FOLDER: 'shell:showInFolder',

  // --- Slice 5：3D 室内白模与智能灯光情景控制 ---
  LIGHTING_SCENE_CREATE: 'lightingScene:create',
  LIGHTING_SCENE_UPDATE: 'lightingScene:update',
  LIGHTING_SCENE_DELETE: 'lightingScene:delete',
  LIGHTING_SCENE_SEED_DEFAULTS: 'lightingScene:seedDefaults',

  // --- 智能家居关联与一键全屋自动水电走线 ---
  SMART_LINKAGE_CREATE: 'smartLinkage:create',
  SMART_LINKAGE_DELETE: 'smartLinkage:delete',
  CABLE_RUN_AUTO_GENERATE: 'cableRun:autoGenerate'
} as const

/** 允许调用的 IPC 通道名称联合类型 */
export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]
