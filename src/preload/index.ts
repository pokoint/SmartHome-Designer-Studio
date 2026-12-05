import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '../shared/ipc/channels'
import type {
  AutoGenerateWiringInput,
  CreateCableRunInput,
  CreateCircuitInput,
  CreateFloorInput,
  CreateHandoverTaskInput,
  CreateLightingSceneInput,
  CreateNetworkLinkInput,
  CreateProjectInput,
  CreateRoomInput,
  CreateSmartLinkageInput,
  CreateSwitchBindingInput,
  DeleteCableRunInput,
  DeleteCircuitInput,
  DeleteDeviceInput,
  DeleteHandoverTaskInput,
  DeleteLightingSceneInput,
  DeleteNetworkLinkInput,
  DeleteRoomInput,
  DeleteSmartLinkageInput,
  DeleteSwitchBindingInput,
  DeleteUnderlayInput,
  ExportFloorDeliveryInput,
  ExportPngInput,
  ExportProjectDeliveryInput,
  FloorIdInput,
  ImportCatalogFileInput,
  ImportShdsInput,
  ImportUnderlayInput,
  ListCatalogInput,
  OpenProjectInput,
  PlaceDeviceInput,
  ProjectIdInput,
  ReadUnderlayAssetInput,
  SaveFloorCadSnapshotInput,
  SeedLightingScenesInput,
  SetOdaSettingsInput,
  ShowInFolderInput,
  UnlockUnderlayToEditableInput,
  UpdateCableMeasuredInput,
  UpdateCableRunInput,
  UpdateDeviceInput,
  UpdateFloorInput,
  UpdateHandoverStatusInput,
  UpdateLayerInput,
  UpdateLightingSceneInput,
  UpdateRoomInput,
  UpdateUnderlayCalibrationInput,
  UpsertCatalogSkuInput,
  UpsertInstallOverrideInput
} from '../shared/ipc/schemas'
import type {
  AppInfo,
  CableRunRecord,
  CadEntityRecord,
  CircuitRecord,
  ConstructionTaskRecord,
  DeviceDeleteImpact,
  DeviceInstallOverrideRecord,
  DeviceInstanceRecord,
  DrawingUnderlayRecord,
  ExportDeliveryResult,
  FloorSummary,
  FloorWorkspaceData,
  LayerSummary,
  LightingSceneRecord,
  NetworkLinkRecord,
  OdaSettings,
  ProductCatalogItem,
  ProjectDetail,
  ProjectSummary,
  RoomRecord,
  ShdsImportResult,
  SmartLinkageRecord,
  SwitchBindingRecord
} from '../shared/types/domain'
import type { IpcResult } from '../shared/types/ipc'

/**
 * 极薄 Preload 白名单桥接层（规则 01）
 * - 运行在 sandbox: true 隔离环境
 * - 严禁直接暴露 ipcRenderer 或任何 Node API
 * - 只向前端渲染层暴露经过类型约束的 window.api
 */
const api = {
  project: {
    create: (input: CreateProjectInput): Promise<IpcResult<ProjectDetail>> =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECT_CREATE, input),
    list: (): Promise<IpcResult<ProjectSummary[]>> =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECT_LIST),
    open: (input: OpenProjectInput): Promise<IpcResult<ProjectDetail>> =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECT_OPEN, input),
    delete: (input: OpenProjectInput): Promise<IpcResult<{ deleted: true }>> =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECT_DELETE, input),
    createSample: (): Promise<IpcResult<ProjectDetail>> =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECT_CREATE_SAMPLE)
  },
  floor: {
    getWorkspace: (input: FloorIdInput): Promise<IpcResult<FloorWorkspaceData>> =>
      ipcRenderer.invoke(IPC_CHANNELS.FLOOR_GET_WORKSPACE, input),
    create: (
      input: CreateFloorInput
    ): Promise<IpcResult<{ floor: FloorSummary; layers: LayerSummary[] }>> =>
      ipcRenderer.invoke(IPC_CHANNELS.FLOOR_CREATE, input),
    update: (input: UpdateFloorInput): Promise<IpcResult<FloorSummary>> =>
      ipcRenderer.invoke(IPC_CHANNELS.FLOOR_UPDATE, input),
    delete: (
      input: FloorIdInput
    ): Promise<IpcResult<{ nextActiveFloorId: string; remainingFloors: FloorSummary[] }>> =>
      ipcRenderer.invoke(IPC_CHANNELS.FLOOR_DELETE, input)
  },
  room: {
    create: (input: CreateRoomInput): Promise<IpcResult<RoomRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.ROOM_CREATE, input),
    update: (input: UpdateRoomInput): Promise<IpcResult<RoomRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.ROOM_UPDATE, input),
    delete: (input: DeleteRoomInput): Promise<IpcResult<{ deleted: true }>> =>
      ipcRenderer.invoke(IPC_CHANNELS.ROOM_DELETE, input)
  },
  layer: {
    update: (input: UpdateLayerInput): Promise<IpcResult<LayerSummary>> =>
      ipcRenderer.invoke(IPC_CHANNELS.LAYER_UPDATE, input)
  },
  cad: {
    saveFloorSnapshot: (
      input: SaveFloorCadSnapshotInput
    ): Promise<IpcResult<{ savedCount: number; updatedAt: string }>> =>
      ipcRenderer.invoke(IPC_CHANNELS.CAD_SAVE_FLOOR_SNAPSHOT, input)
  },
  underlay: {
    pickFile: (): Promise<
      IpcResult<{
        filePath: string
        fileName: string
        ext: string
        byteSize: number
        previewBase64?: string
      } | null>
    > => ipcRenderer.invoke(IPC_CHANNELS.UNDERLAY_PICK_FILE),
    importFile: (
      input: ImportUnderlayInput
    ): Promise<
      IpcResult<{
        drawing: DrawingUnderlayRecord
        addedLayers: LayerSummary[]
        addedEntities: CadEntityRecord[]
        parsedDxfBoundsMm: {
          minX: number
          minY: number
          maxX: number
          maxY: number
        } | null
      }>
    > => ipcRenderer.invoke(IPC_CHANNELS.UNDERLAY_IMPORT_FILE, input),
    updateCalibration: (
      input: UpdateUnderlayCalibrationInput
    ): Promise<IpcResult<DrawingUnderlayRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.UNDERLAY_UPDATE_CALIBRATION, input),
    unlockToEditable: (
      input: UnlockUnderlayToEditableInput
    ): Promise<
      IpcResult<{
        drawing: DrawingUnderlayRecord
        addedLayers: LayerSummary[]
        addedEntities: CadEntityRecord[]
        convertedCount: number
      }>
    > => ipcRenderer.invoke(IPC_CHANNELS.UNDERLAY_UNLOCK_TO_EDITABLE, input),
    delete: (input: DeleteUnderlayInput): Promise<IpcResult<{ deleted: true }>> =>
      ipcRenderer.invoke(IPC_CHANNELS.UNDERLAY_DELETE, input),
    readAsset: (
      input: ReadUnderlayAssetInput
    ): Promise<
      IpcResult<{
        assetKind: string
        mimeType: string
        originalName: string
        contentBase64: string
        parsedDxf?: {
          layers: Array<{ name: string; colorHex: string; visible: boolean; frozen: boolean }>
          entities: Array<{
            layerName: string
            entityType: CadEntityRecord['entityType']
            geometry: CadEntityRecord['geometry']
            style: CadEntityRecord['style']
          }>
          boundsMm: { minX: number; minY: number; maxX: number; maxY: number } | null
        }
      }>
    > => ipcRenderer.invoke(IPC_CHANNELS.UNDERLAY_READ_ASSET, input)
  },
  catalog: {
    list: (input?: ListCatalogInput): Promise<IpcResult<ProductCatalogItem[]>> =>
      ipcRenderer.invoke(IPC_CHANNELS.CATALOG_LIST, input),
    upsertSku: (input: UpsertCatalogSkuInput): Promise<IpcResult<ProductCatalogItem>> =>
      ipcRenderer.invoke(IPC_CHANNELS.CATALOG_UPSERT_SKU, input),
    pickImportFile: (): Promise<
      IpcResult<{ filePath: string; fileName: string } | null>
    > => ipcRenderer.invoke(IPC_CHANNELS.CATALOG_PICK_IMPORT_FILE),
    importFile: (
      input: ImportCatalogFileInput
    ): Promise<
      IpcResult<{
        totalRows: number
        importedCount: number
        failedRows: Array<{ row: number; skuCode: string; message: string }>
        importedItems: ProductCatalogItem[]
      }>
    > => ipcRenderer.invoke(IPC_CHANNELS.CATALOG_IMPORT_FILE, input),
    exportTemplate: (): Promise<IpcResult<{ savedPath: string } | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.CATALOG_EXPORT_TEMPLATE)
  },
  device: {
    place: (input: PlaceDeviceInput): Promise<IpcResult<DeviceInstanceRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.DEVICE_PLACE, input),
    update: (input: UpdateDeviceInput): Promise<IpcResult<DeviceInstanceRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.DEVICE_UPDATE, input),
    checkDeleteImpact: (input: { deviceId: string }): Promise<IpcResult<DeviceDeleteImpact>> =>
      ipcRenderer.invoke(IPC_CHANNELS.DEVICE_CHECK_DELETE_IMPACT, input),
    delete: (input: DeleteDeviceInput): Promise<IpcResult<{ deleted: true }>> =>
      ipcRenderer.invoke(IPC_CHANNELS.DEVICE_DELETE, input),
    upsertInstallOverride: (
      input: UpsertInstallOverrideInput
    ): Promise<IpcResult<DeviceInstallOverrideRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.DEVICE_UPSERT_INSTALL_OVERRIDE, input)
  },
  circuit: {
    create: (input: CreateCircuitInput): Promise<IpcResult<CircuitRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.CIRCUIT_CREATE, input),
    delete: (input: DeleteCircuitInput): Promise<IpcResult<{ deleted: true }>> =>
      ipcRenderer.invoke(IPC_CHANNELS.CIRCUIT_DELETE, input)
  },
  switchBinding: {
    create: (input: CreateSwitchBindingInput): Promise<IpcResult<SwitchBindingRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.SWITCH_BINDING_CREATE, input),
    delete: (input: DeleteSwitchBindingInput): Promise<IpcResult<{ deleted: true }>> =>
      ipcRenderer.invoke(IPC_CHANNELS.SWITCH_BINDING_DELETE, input)
  },
  cableRun: {
    create: (input: CreateCableRunInput): Promise<IpcResult<CableRunRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.CABLE_RUN_CREATE, input),
    autoGenerate: (input: AutoGenerateWiringInput): Promise<IpcResult<CableRunRecord[]>> =>
      ipcRenderer.invoke(IPC_CHANNELS.CABLE_RUN_AUTO_GENERATE, input),
    update: (input: UpdateCableRunInput): Promise<IpcResult<CableRunRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.CABLE_RUN_UPDATE, input),
    updateMeasured: (input: UpdateCableMeasuredInput): Promise<IpcResult<CableRunRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.CABLE_RUN_UPDATE_MEASURED, input),
    delete: (input: DeleteCableRunInput): Promise<IpcResult<{ deleted: true }>> =>
      ipcRenderer.invoke(IPC_CHANNELS.CABLE_RUN_DELETE, input)
  },
  smartLinkage: {
    create: (input: CreateSmartLinkageInput): Promise<IpcResult<SmartLinkageRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.SMART_LINKAGE_CREATE, input),
    delete: (input: DeleteSmartLinkageInput): Promise<IpcResult<{ deleted: true }>> =>
      ipcRenderer.invoke(IPC_CHANNELS.SMART_LINKAGE_DELETE, input)
  },
  networkLink: {
    create: (input: CreateNetworkLinkInput): Promise<IpcResult<NetworkLinkRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.NETWORK_LINK_CREATE, input),
    delete: (input: DeleteNetworkLinkInput): Promise<IpcResult<{ deleted: true }>> =>
      ipcRenderer.invoke(IPC_CHANNELS.NETWORK_LINK_DELETE, input)
  },
  handover: {
    list: (input: ProjectIdInput): Promise<IpcResult<ConstructionTaskRecord[]>> =>
      ipcRenderer.invoke(IPC_CHANNELS.HANDOVER_LIST, input),
    autoGenerate: (input: ProjectIdInput): Promise<IpcResult<ConstructionTaskRecord[]>> =>
      ipcRenderer.invoke(IPC_CHANNELS.HANDOVER_AUTO_GENERATE, input),
    create: (input: CreateHandoverTaskInput): Promise<IpcResult<ConstructionTaskRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.HANDOVER_CREATE, input),
    updateStatus: (
      input: UpdateHandoverStatusInput
    ): Promise<IpcResult<ConstructionTaskRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.HANDOVER_UPDATE_STATUS, input),
    delete: (input: DeleteHandoverTaskInput): Promise<IpcResult<{ deleted: true }>> =>
      ipcRenderer.invoke(IPC_CHANNELS.HANDOVER_DELETE, input)
  },
  export: {
    dxf: (input: ExportFloorDeliveryInput): Promise<IpcResult<ExportDeliveryResult | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.EXPORT_DXF, input),
    dwgViaOda: (
      input: ExportFloorDeliveryInput
    ): Promise<IpcResult<ExportDeliveryResult | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.EXPORT_DWG_VIA_ODA, input),
    pdf: (input: ExportFloorDeliveryInput): Promise<IpcResult<ExportDeliveryResult | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.EXPORT_PDF, input),
    excel: (
      input: ExportProjectDeliveryInput
    ): Promise<IpcResult<ExportDeliveryResult | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.EXPORT_EXCEL, input),
    svg: (input: ExportFloorDeliveryInput): Promise<IpcResult<ExportDeliveryResult | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.EXPORT_SVG, input),
    png: (input: ExportPngInput): Promise<IpcResult<ExportDeliveryResult | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.EXPORT_PNG, input),
    shds: (
      input: ExportProjectDeliveryInput
    ): Promise<IpcResult<ExportDeliveryResult | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.EXPORT_SHDS, input),
    importShds: (input: ImportShdsInput): Promise<IpcResult<ShdsImportResult | null>> =>
      ipcRenderer.invoke(IPC_CHANNELS.IMPORT_SHDS, input)
  },
  settings: {
    getOda: (): Promise<IpcResult<OdaSettings>> =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET_ODA),
    setOda: (input: SetOdaSettingsInput): Promise<IpcResult<OdaSettings>> =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_SET_ODA, input)
  },
  lightingScene: {
    create: (input: CreateLightingSceneInput): Promise<IpcResult<LightingSceneRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.LIGHTING_SCENE_CREATE, input),
    update: (input: UpdateLightingSceneInput): Promise<IpcResult<LightingSceneRecord>> =>
      ipcRenderer.invoke(IPC_CHANNELS.LIGHTING_SCENE_UPDATE, input),
    delete: (input: DeleteLightingSceneInput): Promise<IpcResult<{ deleted: true }>> =>
      ipcRenderer.invoke(IPC_CHANNELS.LIGHTING_SCENE_DELETE, input),
    seedDefaults: (input: SeedLightingScenesInput): Promise<IpcResult<LightingSceneRecord[]>> =>
      ipcRenderer.invoke(IPC_CHANNELS.LIGHTING_SCENE_SEED_DEFAULTS, input)
  },
  shell: {
    showInFolder: (input: ShowInFolderInput): Promise<IpcResult<{ shown: boolean }>> =>
      ipcRenderer.invoke(IPC_CHANNELS.SHELL_SHOW_IN_FOLDER, input)
  },
  app: {
    getInfo: (): Promise<IpcResult<AppInfo>> =>
      ipcRenderer.invoke(IPC_CHANNELS.APP_GET_INFO)
  }
} as const

export type DesktopApi = typeof api

contextBridge.exposeInMainWorld('api', api)
