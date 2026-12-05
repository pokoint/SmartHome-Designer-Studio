import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import {
  AddEntitiesCommand,
  CommandHistory,
  MoveEntitiesCommand,
  RemoveEntitiesCommand,
  UpdateEntityCommand,
  type EditorCommand
} from '@shared/cad/commandStack'
import { calculateScaleMmPerPx } from '@shared/geometry/coords'
import {
  inferSmartInstallHeightMm,
  recognizeWallsFromCad,
  snapDeviceToNearestWall
} from '@shared/cad/wallRecognizer'
import { findBestRoomForPoint, getRoomTypeLabel } from '@shared/engineering/roomGrouping'
import { projectDistanceAlongDirection } from '@shared/geometry/snap'
import type {
  CreateCableRunInput,
  CreateCircuitInput,
  CreateNetworkLinkInput,
  CreateProjectInput,
  CreateSmartLinkageInput,
  CreateSwitchBindingInput,
  ImportCatalogFileInput,
  ImportUnderlayInput,
  UpdateCableRunInput,
  UpdateDeviceInput,
  UpsertCatalogSkuInput,
  UpsertInstallOverrideInput
} from '@shared/ipc/schemas'
import type {
  AmbientPreset,
  AnnotationDisplayMode,
  AppInfo,
  CableRunRecord,
  CadEntityRecord,
  CadToolId,
  Camera3DMode,
  CanvasTheme,
  CeilingDisplayMode,
  CircuitRecord,
  ConstructionTaskRecord,
  DeviceDeleteImpact,
  DeviceInstanceRecord,
  DrawingPerspective,
  DrawingUnderlayRecord,
  ExportDeliveryResult,
  HandoverRole,
  InputNavigationMode,
  InspectorTab,
  LayerSummary,
  LightingSceneDeviceState,
  LightingSceneRecord,
  NetworkLinkRecord,
  PointMm,
  PointPx,
  ProductCatalogItem,
  ProjectDetail,
  ProjectSummary,
  RoomRecord,
  SmartLinkageRecord,
  SwitchBindingRecord,
  ViewportTransform,
  WorkMode
} from '@shared/types/domain'

/**
 * 工作台全局 SSOT 状态仓库（Zustand + Immer + Command Pattern）
 * - 统一管理楼层、房间、底图、CAD 图元、产品库、设备实例及强弱电回路/弧线/走线/PoE 网络
 */

const cadCommandHistory = new CommandHistory<CadEntityRecord[]>(100)
let autoSaveTimer: ReturnType<typeof setTimeout> | null = null

interface DeviceTransformSnapshot {
  positionXMm: number
  positionYMm: number
  rotationDeg: number
  installHeightMm: number
  roomId: string | null
}

interface DeviceTransformChange {
  deviceId: string
  before: DeviceTransformSnapshot
  after: DeviceTransformSnapshot
}

type UnifiedHistoryEntry =
  | { kind: 'cad' }
  | { kind: 'device'; label: string; changes: DeviceTransformChange[] }

let unifiedUndoStack: UnifiedHistoryEntry[] = []
let unifiedRedoStack: UnifiedHistoryEntry[] = []
let isReplayingHistory = false

const INPUT_MODE_STORAGE_KEY = 'smarthome.inputMode'

function detectInitialInputMode(): InputNavigationMode {
  try {
    const saved =
      typeof window !== 'undefined' ? window.localStorage.getItem(INPUT_MODE_STORAGE_KEY) : null
    if (saved === 'mouse' || saved === 'trackpad') return saved
  } catch {
    // 忽略沙箱或隐私模式下 localStorage 读取异常
  }
  if (typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)) {
    return 'trackpad'
  }
  return 'mouse'
}

function generateClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`
}

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error'

export interface ActiveDrawDraft {
  anchor: PointMm
  cursor: PointMm
  tool:
    | 'line'
    | 'polyline'
    | 'wall'
    | 'rect'
    | 'dim'
    | 'room'
    | 'cable_power'
    | 'cable_weak'
    | 'pipe_cold'
    | 'pipe_hot'
    | 'pipe_drain'
}

export interface CatalogImportSummary {
  totalRows: number
  importedCount: number
  failedRows: Array<{ row: number; skuCode: string; message: string }>
}

export interface DeleteGuardDialogState {
  device: DeviceInstanceRecord
  impact: DeviceDeleteImpact
}

export interface ExportToastState {
  visible: boolean
  status: 'running' | 'success' | 'error'
  title: string
  detail: string
  savedPath?: string
}

export interface WorkbenchState {
  workMode: WorkMode
  drawingPerspective: DrawingPerspective
  inputMode: InputNavigationMode
  theme: CanvasTheme
  leftOpen: boolean
  rightOpen: boolean
  activeInspectorTab: InspectorTab
  activeCadTool: CadToolId
  osnapEnabled: boolean
  orthoEnabled: boolean
  gridVisible: boolean
  beamPreviewVisible: boolean
  viewport: ViewportTransform
  viewportFitRequestVersion: number
  viewportZoomRequest: { factor: number; seq: number } | null
  focusDeviceRequest: { deviceId: string; seq: number } | null

  appInfo: AppInfo | null
  projects: ProjectSummary[]
  activeProject: ProjectDetail | null
  activeFloorId: string

  // --- SSOT 楼层领域状态 ---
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
  catalogItems: ProductCatalogItem[]
  selectedEntityIds: string[]
  selectedDeviceId: string | null
  selectedDeviceIds: string[]
  selectedCableRunId: string | null
  activeLayerId: string
  wallThicknessMm: number
  activePowerCableSpec: string
  activeWeakCableSpec: string
  activeWaterPipeSpec: string
  activeCircuitIdForWiring: string | null
  /** 小白连续点选放置模式：非空时点击画布即可连续放置该设备 */
  placingSkuId: string | null
  /** 最近一次放置的设备 SKU ID，供右键“继续放置上次设备”快捷调用 */
  lastPlacedSkuId: string | null
  /** 画布点击 A->B 连线时的起点设备 ID */
  linkSourceDeviceId: string | null
  /** 工人施工清晰标注显示模式（全显 / 精简编号 / 暂时隐藏） */
  annotationDisplayMode: AnnotationDisplayMode
  /** 兼容旧开关：annotationDisplayMode !== 'hidden' */
  workerAnnotationVisible: boolean
  /** 导入或切换楼层后待居中适配的世界坐标包围盒 */
  pendingFitBoundsMm: { minX: number; minY: number; maxX: number; maxY: number } | null

  // --- Slice 5：3D 白模与灯光情景预览状态（派生自 SSOT，不改写 CAD 坐标） ---
  activeLightingSceneId: string | null
  ambientPreset3D: AmbientPreset
  ceilingMode3D: CeilingDisplayMode
  cameraMode3D: Camera3DMode
  showLightCones3D: boolean
  showPipes3D: boolean
  sceneOverrideDraft: Record<string, LightingSceneDeviceState>

  // --- Undo / Redo 与自动保存状态 ---
  canUndo: boolean
  canRedo: boolean
  saveState: SaveState
  lastSavedAt: string | null

  // --- 交互临时状态 ---
  activeDrawDraft: ActiveDrawDraft | null
  calibrationStepPointsPx: PointPx[]
  calibrationPendingDistanceOpen: boolean
  pendingDeleteGuard: DeleteGuardDialogState | null

  // --- 弹窗控制 ---
  projectModalOpen: boolean
  projectModalMode: 'create' | 'open'
  importModalOpen: boolean
  floorModalOpen: boolean
  productModalOpen: boolean
  exportModalOpen: boolean
  bomModalOpen: boolean
  auditModalOpen: boolean
  commandPaletteOpen: boolean
  quickGuideOpen: boolean
  handoverTasks: ConstructionTaskRecord[]
  odaConverterPath: string | null
  exportToast: ExportToastState | null
  lastCatalogImportReport: CatalogImportSummary | null
  isLoading: boolean
  errorMessage: string | null
  statusMessage: string

  // --- UI / 视口 Actions ---
  setWorkMode: (mode: WorkMode) => void
  setDrawingPerspective: (perspective: DrawingPerspective) => void
  setInputMode: (mode: InputNavigationMode) => void
  toggleInputMode: () => void
  toggleTheme: () => void
  setLeftOpen: (open: boolean) => void
  setRightOpen: (open: boolean) => void
  setActiveInspectorTab: (tab: InspectorTab) => void
  setActiveCadTool: (tool: CadToolId) => void
  setActiveLayerId: (layerId: string) => void
  setWallThicknessMm: (thicknessMm: number) => void
  setActivePowerCableSpec: (spec: string) => void
  setActiveWeakCableSpec: (spec: string) => void
  setActiveWaterPipeSpec: (spec: string) => void
  setActiveCircuitIdForWiring: (circuitId: string | null) => void
  toggleOsnap: () => void
  toggleOrtho: () => void
  toggleGrid: () => void
  toggleBeamPreview: () => void
  setViewport: (viewport: ViewportTransform) => void
  resetViewportFit: (
    canvasWidth: number,
    canvasHeight: number,
    extraBoundsMm?: { minX: number; minY: number; maxX: number; maxY: number } | null
  ) => void
  fitViewportToBounds: (
    boundsMm: { minX: number; minY: number; maxX: number; maxY: number },
    canvasWidth: number,
    canvasHeight: number
  ) => void
  clearPendingFitBounds: () => void
  setPlacingSkuId: (skuId: string | null) => void
  setLinkSourceDeviceId: (deviceId: string | null) => void
  toggleWorkerAnnotation: () => void
  cycleAnnotationDisplayMode: () => void
  setAnnotationDisplayMode: (mode: AnnotationDisplayMode) => void
  setSelectedEntityIds: (ids: string[]) => void
  setSelectedDeviceId: (deviceId: string | null) => void
  setSelectedCableRunId: (cableRunId: string | null) => void
  setMultiSelection: (entityIds: string[], deviceIds: string[], append?: boolean) => void
  clearSelection: () => void
  requestViewportFit: () => void
  requestViewportZoom: (factor: number) => void
  focusDeviceOnCanvas: (deviceId: string) => void
  setActiveDrawDraft: (draft: ActiveDrawDraft | null) => void
  pushCalibrationPointPx: (pt: PointPx) => void
  cancelCalibration: () => void

  openProjectModal: (mode: 'create' | 'open') => void
  closeProjectModal: () => void
  setImportModalOpen: (open: boolean) => void
  setFloorModalOpen: (open: boolean) => void
  setProductModalOpen: (open: boolean) => void
  setExportModalOpen: (open: boolean) => void
  setBomModalOpen: (open: boolean) => void
  setAuditModalOpen: (open: boolean) => void
  setCommandPaletteOpen: (open: boolean) => void
  setQuickGuideOpen: (open: boolean) => void
  dismissExportToast: () => void
  clearError: () => void
  setStatusMessage: (msg: string) => void
  cancelDeleteGuard: () => void

  // --- Command Pattern 矢量编辑与 Undo/Redo ---
  executeCadCommand: (command: EditorCommand<CadEntityRecord[]>) => void
  addCadEntities: (
    items: Array<Omit<CadEntityRecord, 'id' | 'createdAt' | 'updatedAt'>>,
    label?: string
  ) => CadEntityRecord[]
  deleteSelectedEntities: () => void
  moveEntitiesByDelta: (entityIds: string[], dxMm: number, dyMm: number) => void
  updateSingleEntity: (before: CadEntityRecord, after: CadEntityRecord, label?: string) => void
  undo: () => void
  redo: () => void
  scheduleAutoSave: () => void
  saveNow: () => Promise<boolean>

  // --- 命令行交互 ---
  runCommand: (rawCmd: string) => void

  // --- IPC 异步 Actions ---
  initApp: () => Promise<void>
  loadProjects: () => Promise<void>
  createProject: (input: CreateProjectInput) => Promise<boolean>
  createSampleProject: () => Promise<boolean>
  openProject: (projectId: string) => Promise<boolean>
  deleteProject: (projectId: string) => Promise<boolean>
  switchFloor: (floorId: string) => Promise<void>
  createFloor: (input: { name: string; elevationMm: number; ceilingHeightMm: number }) => Promise<boolean>
  updateFloor: (input: { floorId: string; name?: string; elevationMm?: number; ceilingHeightMm?: number }) => Promise<boolean>
  deleteFloor: (floorId: string) => Promise<boolean>
  toggleLayerVisible: (layerId: string) => Promise<void>
  toggleLayerLocked: (layerId: string) => Promise<void>
  unlockAllLayers: () => Promise<void>
  recognizeWallsOnFloor: () => Promise<number>
  createRoom: (input: { name: string; roomType: string; polygon: PointMm[]; fillColorHex?: string }) => Promise<boolean>
  deleteRoom: (roomId: string) => Promise<void>
  importUnderlay: (input: Omit<ImportUnderlayInput, 'projectId' | 'floorId'>) => Promise<boolean>
  unlockUnderlayToEditable: (drawingId: string) => Promise<boolean>
  applyCalibrationDistance: (knownDistanceMm: number) => Promise<boolean>
  updateUnderlayOpacity: (drawingId: string, opacity: number) => Promise<void>
  deleteUnderlay: (drawingId: string) => Promise<void>

  // --- Slice 2：产品库与设备 ---
  loadCatalog: () => Promise<void>
  upsertCatalogSku: (input: UpsertCatalogSkuInput) => Promise<boolean>
  importCatalogFile: (input: ImportCatalogFileInput) => Promise<boolean>
  exportCatalogTemplate: () => Promise<string | null>
  placeDeviceFromSku: (skuId: string, positionXMm: number, positionYMm: number) => Promise<void>
  updateDevice: (input: UpdateDeviceInput) => Promise<void>
  rotateDevice: (deviceId: string, deltaDeg: number) => Promise<void>
  duplicateDevice: (deviceId: string) => Promise<void>
  batchDeleteSelectedDevices: () => Promise<void>
  alignSelectedDevices: (
    mode: 'left' | 'right' | 'top' | 'bottom' | 'centerX' | 'centerY' | 'distributeX' | 'distributeY'
  ) => Promise<void>
  batchSetSelectedDevicesHeight: (heightMm: number) => Promise<void>
  requestDeleteDevice: (deviceId: string) => Promise<void>
  confirmForceDeleteDevice: () => Promise<void>
  upsertDeviceInstallOverride: (input: UpsertInstallOverrideInput) => Promise<void>

  // --- Slice 3：回路、开关控制弧线、四维线缆与 PoE 网络 ---
  createCircuit: (input: Omit<CreateCircuitInput, 'floorId'>) => Promise<boolean>
  deleteCircuit: (circuitId: string) => Promise<void>
  createSwitchBinding: (input: Omit<CreateSwitchBindingInput, 'floorId'>) => Promise<boolean>
  deleteSwitchBinding: (bindingId: string) => Promise<void>
  createCableRun: (input: Omit<CreateCableRunInput, 'floorId'>) => Promise<boolean>
  updateCableRun: (input: UpdateCableRunInput) => Promise<boolean>
  updateCableMeasured: (cableRunId: string, measuredLengthMm: number | null) => Promise<void>
  deleteCableRun: (cableRunId: string) => Promise<void>
  createNetworkLink: (input: Omit<CreateNetworkLinkInput, 'floorId'>) => Promise<boolean>
  deleteNetworkLink: (linkId: string) => Promise<void>
  createSmartLinkage: (input: Omit<CreateSmartLinkageInput, 'floorId'>) => Promise<boolean>
  deleteSmartLinkage: (linkageId: string) => Promise<void>
  autoGenerateFloorWiring: (mode?: 'all' | 'power' | 'weak') => Promise<number>

  // --- Slice 4：6 角色交底、全套离线导出、.shds 归档与 ODA 设置 ---
  loadHandoverTasks: () => Promise<void>
  autoGenerateHandover: () => Promise<void>
  createHandoverTask: (input: { targetRole: HandoverRole; title: string; content: string }) => Promise<boolean>
  updateHandoverStatus: (taskId: string, status: 'pending' | 'confirmed' | 'done') => Promise<void>
  deleteHandoverTask: (taskId: string) => Promise<void>
  setOdaConverterPath: (odaPath: string | null) => Promise<void>
  exportDelivery: (format: 'dxf' | 'dwg' | 'pdf' | 'excel' | 'svg' | 'shds') => Promise<void>
  exportCanvasPng: (pngDataUrl: string) => Promise<void>
  importShdsArchive: () => Promise<boolean>
  showFileInFolder: (targetPath: string) => Promise<void>

  // --- Slice 5：3D 白模视角与智能灯光情景 Actions ---
  setAmbientPreset3D: (preset: AmbientPreset) => void
  setCeilingMode3D: (mode: CeilingDisplayMode) => void
  setCameraMode3D: (mode: Camera3DMode) => void
  toggleLightCones3D: () => void
  togglePipes3D: () => void
  selectLightingScene: (sceneId: string | null) => void
  setSceneFixtureDraft: (deviceId: string, patch: Partial<LightingSceneDeviceState>) => void
  saveActiveSceneDraft: () => Promise<boolean>
  createLightingScene: (name: string) => Promise<boolean>
  deleteLightingScene: (sceneId: string) => Promise<void>
  seedDefaultLightingScenes: () => Promise<void>
}

export const useWorkbenchStore = create<WorkbenchState>()(
  immer((set, get) => ({
    workMode: 'cad',
    drawingPerspective: 'layout',
    inputMode: detectInitialInputMode(),
    theme: 'dark',
    leftOpen: true,
    rightOpen: true,
    activeInspectorTab: 'basic',
    activeCadTool: 'select',
    osnapEnabled: true,
    orthoEnabled: false,
    gridVisible: true,
    beamPreviewVisible: true,
    viewport: { scale: 0.75, offsetX: 120, offsetY: 100 },
    viewportFitRequestVersion: 0,
    viewportZoomRequest: null,
    focusDeviceRequest: null,

    appInfo: null,
    projects: [],
    activeProject: null,
    activeFloorId: '',

    rooms: [],
    drawings: [],
    cadEntities: [],
    devices: [],
    circuits: [],
    switchBindings: [],
    cableRuns: [],
    networkLinks: [],
    smartLinkages: [],
    lightingScenes: [],
    catalogItems: [],
    selectedEntityIds: [],
    selectedDeviceId: null,
    selectedDeviceIds: [],
    selectedCableRunId: null,
    activeLayerId: '',
    wallThicknessMm: 240,
    activePowerCableSpec: 'BV-3x2.5',
    activeWeakCableSpec: 'Cat6A',
    activeWaterPipeSpec: 'PPR DN20 冷水管',
    activeCircuitIdForWiring: null,
    placingSkuId: null,
    lastPlacedSkuId: null,
    linkSourceDeviceId: null,
    annotationDisplayMode: 'full',
    workerAnnotationVisible: true,
    pendingFitBoundsMm: null,

    activeLightingSceneId: null,
    ambientPreset3D: 'dusk',
    ceilingMode3D: 'translucent',
    cameraMode3D: 'orbit',
    showLightCones3D: true,
    showPipes3D: true,
    sceneOverrideDraft: {},

    canUndo: false,
    canRedo: false,
    saveState: 'saved',
    lastSavedAt: null,

    activeDrawDraft: null,
    calibrationStepPointsPx: [],
    calibrationPendingDistanceOpen: false,
    pendingDeleteGuard: null,

    projectModalOpen: false,
    projectModalMode: 'create',
    importModalOpen: false,
    floorModalOpen: false,
    productModalOpen: false,
    exportModalOpen: false,
    bomModalOpen: false,
    auditModalOpen: false,
    commandPaletteOpen: false,
    quickGuideOpen: false,
    handoverTasks: [],
    odaConverterPath: null,
    exportToast: null,
    lastCatalogImportReport: null,
    isLoading: false,
    errorMessage: null,
    statusMessage: '工作台就绪 · 可切换专业图纸视角（点位 / 灯光控制 / 网络弱电）实时联动编辑',

    setWorkMode: (mode) =>
      set((state) => {
        state.workMode = mode
        state.activeDrawDraft = null
        const label =
          mode === 'cad' ? 'CAD 专业制图模式' : mode === 'design' ? '智能设计与展示模式' : '3D 光照预览模式'
        state.statusMessage = `已切换至：${label}（共享同一份毫米坐标 SSOT）`
      }),

    setDrawingPerspective: (perspective) =>
      set((state) => {
        state.drawingPerspective = perspective
        const names: Record<DrawingPerspective, string> = {
          layout: '智能点位总图',
          lighting_ctrl: '灯光回路与开关控制图（显示 E-CTRL 控制弧线与强电走线）',
          network_weak: '网络与弱电图（显示交换机 PoE 端口链路与弱电走线）'
        }
        state.statusMessage = `已切换图纸视角：${names[perspective]}`
      }),

    setInputMode: (mode) => {
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(INPUT_MODE_STORAGE_KEY, mode)
        }
      } catch {
        // 忽略存储异常
      }
      set((state) => {
        state.inputMode = mode
        state.statusMessage =
          mode === 'mouse'
            ? '已切换【鼠标模式】：左键拖拽框选 · 滚轮缩放 · 右键/中键拖动平移（短按右键弹菜单）'
            : '已切换【触控板模式】：单指拖拽框选 · 双指滑动平移 · 双指捏合(Ctrl+滚轮)缩放'
      })
    },

    toggleInputMode: () => {
      const next: InputNavigationMode = get().inputMode === 'mouse' ? 'trackpad' : 'mouse'
      get().setInputMode(next)
    },

    toggleTheme: () =>
      set((state) => {
        state.theme = state.theme === 'dark' ? 'light' : 'dark'
        state.statusMessage =
          state.theme === 'dark' ? '已切换至专业暗色 CAD 主题' : '已切换至浅色打印预览主题'
      }),

    setLeftOpen: (open) =>
      set((state) => {
        state.leftOpen = open
      }),

    setRightOpen: (open) =>
      set((state) => {
        state.rightOpen = open
      }),

    setActiveInspectorTab: (tab) =>
      set((state) => {
        state.activeInspectorTab = tab
      }),

    setActiveCadTool: (tool) =>
      set((state) => {
        state.activeCadTool = tool
        state.activeDrawDraft = null
        if (tool !== 'calibrate') {
          state.calibrationStepPointsPx = []
          state.calibrationPendingDistanceOpen = false
        }
        state.linkSourceDeviceId = null
        if (tool !== 'select') state.placingSkuId = null
        const hints: Record<CadToolId, string> = {
          select:
            '选择与框选 (V)：空白处右拖蓝框窗选(全包含)、左拖绿框交叉选(接触即选)，Shift 追加选择',
          pan: '抓手平移工具 (H)：按住左键自由拖拽平移整张图纸，按 V 或 Esc 返回框选',
          line: '直线工具 (L)：点击起点后移动鼠标，再点终点',
          polyline: '多段线工具 (PL)：连续点击添加顶点，双击或按 Enter/Esc 完成',
          wall: `双线墙体 (W · ${state.wallThicknessMm}mm)：点击起点和终点绘墙`,
          rect: '矩形工具 (REC)：依次点击两个对角点绘制矩形',
          arc: '弧线工具 (ARC)：点击圆心、起点、终点绘制圆弧',
          dim: '尺寸标注 (DIM)：依次点击测量起点与终点自动生成毫米标注',
          measure: '激光测距尺 (M)：依次点击任意两点实时测量直线、水平 ΔX 与垂直 ΔY 毫米距离',
          text: '文字工具 (T)：在画布点击文字落点位置',
          room: '房间分区：连续点击多边形顶点，双击或闭合起点完成面积计算',
          calibrate: '比例校准：请依次在底图上点击已知实际长度的两个端点',
          cable_power: `强电穿管走线 (${state.activePowerCableSpec})：连续点击正交折线顶点，双击或 Enter 自动计算四维长度`,
          cable_weak: `弱电穿管走线 (${state.activeWeakCableSpec})：连续点击正交折线顶点，双击或 Enter 自动计算四维长度`,
          pipe_cold: '冷水给水管：连续点击正交折线绘制蓝色 PPR DN20 冷水管，双击完成',
          pipe_hot: '热水保温管：连续点击正交折线绘制橙色 PPR DN20 热水管，双击完成',
          pipe_drain: '排水立/横管：连续点击正交折线绘制绿色 PVC DN50 排水管，双击完成',
          link_ctrl: '开关控灯模式：先点击画布上的【开关面板】，再点击要控制的【灯具】即可连线',
          link_smart: '智能家居联动模式：先点击【触发设备(传感器/门锁/中控)】，再点击【受控设备】自动建联动规则',
          wire_power_auto: `快速强电布管 (${state.activePowerCableSpec})：先点起点设备，再点终点设备，自动走横平竖直线`,
          wire_weak_auto: `快速弱电网线 (${state.activeWeakCableSpec})：先点起点设备(弱电箱/交换机)，再点终点设备，自动走横平竖直线`
        }
        state.statusMessage = hints[tool]
      }),

    setActiveLayerId: (layerId) =>
      set((state) => {
        state.activeLayerId = layerId
      }),

    setWallThicknessMm: (thicknessMm) =>
      set((state) => {
        state.wallThicknessMm = thicknessMm
      }),

    setActivePowerCableSpec: (spec) =>
      set((state) => {
        state.activePowerCableSpec = spec
      }),

    setActiveWeakCableSpec: (spec) =>
      set((state) => {
        state.activeWeakCableSpec = spec
      }),

    setActiveWaterPipeSpec: (spec) =>
      set((state) => {
        state.activeWaterPipeSpec = spec
      }),

    setActiveCircuitIdForWiring: (circuitId) =>
      set((state) => {
        state.activeCircuitIdForWiring = circuitId
      }),

    toggleOsnap: () =>
      set((state) => {
        state.osnapEnabled = !state.osnapEnabled
        state.statusMessage = `对象捕捉 (F3)：${state.osnapEnabled ? '已开启' : '已关闭'}`
      }),

    toggleOrtho: () =>
      set((state) => {
        state.orthoEnabled = !state.orthoEnabled
        state.statusMessage = `正交锁定 (F8)：${state.orthoEnabled ? '已开启' : '已关闭'}`
      }),

    toggleGrid: () =>
      set((state) => {
        state.gridVisible = !state.gridVisible
      }),

    toggleBeamPreview: () =>
      set((state) => {
        state.beamPreviewVisible = !state.beamPreviewVisible
      }),

    setViewport: (viewport) =>
      set((state) => {
        state.viewport = viewport
      }),

    fitViewportToBounds: (boundsMm, canvasWidth, canvasHeight) => {
      const baseScaleMmPerPx = get().drawings[0]?.scaleMmPerPx ?? 10
      const minX = boundsMm.minX / baseScaleMmPerPx
      const minY = boundsMm.minY / baseScaleMmPerPx
      const maxX = boundsMm.maxX / baseScaleMmPerPx
      const maxY = boundsMm.maxY / baseScaleMmPerPx

      if (!Number.isFinite(minX) || canvasWidth <= 0 || canvasHeight <= 0) return
      const spanW = Math.max(120, maxX - minX)
      const spanH = Math.max(120, maxY - minY)
      const scale = Math.min(
        4,
        Math.max(0.004, Math.min((canvasWidth * 0.82) / spanW, (canvasHeight * 0.82) / spanH))
      )
      const centerX = (minX + maxX) / 2
      const centerY = (minY + maxY) / 2

      set((state) => {
        state.viewport = {
          scale,
          offsetX: canvasWidth / 2 - centerX * scale,
          offsetY: canvasHeight / 2 - centerY * scale
        }
      })
    },

    clearPendingFitBounds: () =>
      set((state) => {
        state.pendingFitBoundsMm = null
      }),

    setPlacingSkuId: (skuId) =>
      set((state) => {
        state.placingSkuId = skuId
        state.linkSourceDeviceId = null
        if (skuId) {
          state.activeCadTool = 'select'
          const item = state.catalogItems.find((c) => c.skuId === skuId)
          state.statusMessage = item
            ? `已开启连续点选放置「${item.modelName}」：直接在图面任意位置点击即可摆位，按 Esc 退出`
            : '点击画布即可放置设备，按 Esc 退出'
        }
      }),

    setLinkSourceDeviceId: (deviceId) =>
      set((state) => {
        state.linkSourceDeviceId = deviceId
      }),

    toggleWorkerAnnotation: () =>
      set((state) => {
        const next: AnnotationDisplayMode =
          state.annotationDisplayMode === 'hidden' ? 'full' : 'hidden'
        state.annotationDisplayMode = next
        state.workerAnnotationVisible = next !== 'hidden'
      }),

    cycleAnnotationDisplayMode: () =>
      set((state) => {
        const order: AnnotationDisplayMode[] = ['full', 'compact', 'hidden']
        const curIdx = order.indexOf(state.annotationDisplayMode)
        const next = order[(curIdx + 1) % order.length]
        state.annotationDisplayMode = next
        state.workerAnnotationVisible = next !== 'hidden'
        const label =
          next === 'full' ? '完整施工标注' : next === 'compact' ? '精简编号标注' : '已暂时隐藏标注'
        state.statusMessage = `图面标注模式：${label}`
      }),

    setAnnotationDisplayMode: (mode) =>
      set((state) => {
        state.annotationDisplayMode = mode
        state.workerAnnotationVisible = mode !== 'hidden'
      }),

    resetViewportFit: (canvasWidth, canvasHeight, extraBoundsMm) => {
      const entities = get().cadEntities
      const devices = get().devices
      const rooms = get().rooms
      let minX = extraBoundsMm ? extraBoundsMm.minX : Infinity
      let minY = extraBoundsMm ? extraBoundsMm.minY : Infinity
      let maxX = extraBoundsMm ? extraBoundsMm.maxX : -Infinity
      let maxY = extraBoundsMm ? extraBoundsMm.maxY : -Infinity

      if (entities.length === 0 && devices.length === 0 && rooms.length === 0 && !extraBoundsMm) {
        set((state) => {
          state.viewport = {
            scale: 0.75,
            offsetX: Math.round(canvasWidth * 0.15),
            offsetY: Math.round(canvasHeight * 0.15)
          }
        })
        return
      }

      const touch = (xMm: number, yMm: number) => {
        if (!Number.isFinite(xMm) || !Number.isFinite(yMm)) return
        minX = Math.min(minX, xMm)
        minY = Math.min(minY, yMm)
        maxX = Math.max(maxX, xMm)
        maxY = Math.max(maxY, yMm)
      }

      for (const d of devices) touch(d.positionXMm, d.positionYMm)
      for (const r of rooms) {
        r.polygon.forEach((p) => touch(p.xMm, p.yMm))
      }
      for (const e of entities) {
        const g = e.geometry
        if (g.type === 'line' || g.type === 'wall' || g.type === 'dim') {
          touch(g.start.xMm, g.start.yMm)
          touch(g.end.xMm, g.end.yMm)
        } else if (g.type === 'polyline') {
          g.points.forEach((p) => touch(p.xMm, p.yMm))
        } else if (g.type === 'rect') {
          touch(g.xMm, g.yMm)
          touch(g.xMm + g.widthMm, g.yMm + g.heightMm)
        } else if (g.type === 'arc') {
          touch(g.center.xMm - g.radiusMm, g.center.yMm - g.radiusMm)
          touch(g.center.xMm + g.radiusMm, g.center.yMm + g.radiusMm)
        } else if (g.type === 'text') {
          touch(g.position.xMm, g.position.yMm)
        }
      }

      if (!Number.isFinite(minX)) return
      get().fitViewportToBounds({ minX, minY, maxX, maxY }, canvasWidth, canvasHeight)
    },

    setSelectedEntityIds: (ids) =>
      set((state) => {
        state.selectedEntityIds = ids
        if (ids.length > 0) {
          state.selectedDeviceId = null
          state.selectedDeviceIds = []
          state.selectedCableRunId = null
        }
      }),

    setSelectedDeviceId: (deviceId) =>
      set((state) => {
        state.selectedDeviceId = deviceId
        state.selectedDeviceIds = deviceId ? [deviceId] : []
        if (deviceId) {
          state.selectedEntityIds = []
          state.selectedCableRunId = null
        }
      }),

    setSelectedCableRunId: (cableRunId) =>
      set((state) => {
        state.selectedCableRunId = cableRunId
        if (cableRunId) {
          state.selectedDeviceId = null
          state.selectedDeviceIds = []
          state.selectedEntityIds = []
        }
      }),

    setMultiSelection: (entityIds, deviceIds, append = false) =>
      set((state) => {
        const nextEntities = append
          ? Array.from(new Set([...state.selectedEntityIds, ...entityIds]))
          : Array.from(new Set(entityIds))
        const nextDevices = append
          ? Array.from(new Set([...state.selectedDeviceIds, ...deviceIds]))
          : Array.from(new Set(deviceIds))

        state.selectedEntityIds = nextEntities
        state.selectedDeviceIds = nextDevices
        state.selectedDeviceId = nextDevices.length === 1 ? nextDevices[0] : null
        if (nextEntities.length > 0 || nextDevices.length > 0) {
          state.selectedCableRunId = null
        }
      }),

    clearSelection: () =>
      set((state) => {
        state.selectedEntityIds = []
        state.selectedDeviceIds = []
        state.selectedDeviceId = null
        state.selectedCableRunId = null
      }),

    requestViewportFit: () =>
      set((state) => {
        state.viewportFitRequestVersion += 1
      }),

    requestViewportZoom: (factor) =>
      set((state) => {
        state.viewportZoomRequest = {
          factor,
          seq: (state.viewportZoomRequest?.seq ?? 0) + 1
        }
      }),

    focusDeviceOnCanvas: (deviceId) =>
      set((state) => {
        state.selectedDeviceId = deviceId
        state.selectedDeviceIds = [deviceId]
        state.selectedEntityIds = []
        state.selectedCableRunId = null
        state.workMode = state.workMode === '3d' ? 'cad' : state.workMode
        state.focusDeviceRequest = {
          deviceId,
          seq: (state.focusDeviceRequest?.seq ?? 0) + 1
        }
      }),

    setActiveDrawDraft: (draft) =>
      set((state) => {
        state.activeDrawDraft = draft
      }),

    pushCalibrationPointPx: (pt) =>
      set((state) => {
        if (state.calibrationStepPointsPx.length === 0) {
          state.calibrationStepPointsPx = [pt]
          state.statusMessage = '比例校准：已选第 1 个点，请点击第 2 个端点'
        } else if (state.calibrationStepPointsPx.length === 1) {
          state.calibrationStepPointsPx = [state.calibrationStepPointsPx[0], pt]
          state.calibrationPendingDistanceOpen = true
          state.statusMessage = '比例校准：请输入这两点之间的真实毫米长度'
        }
      }),

    cancelCalibration: () =>
      set((state) => {
        state.calibrationStepPointsPx = []
        state.calibrationPendingDistanceOpen = false
        state.activeCadTool = 'select'
        state.statusMessage = '已取消比例校准'
      }),

    openProjectModal: (mode) =>
      set((state) => {
        state.projectModalOpen = true
        state.projectModalMode = mode
        state.errorMessage = null
      }),

    closeProjectModal: () =>
      set((state) => {
        state.projectModalOpen = false
        state.errorMessage = null
      }),

    setImportModalOpen: (open) =>
      set((state) => {
        state.importModalOpen = open
        state.errorMessage = null
      }),

    setFloorModalOpen: (open) =>
      set((state) => {
        state.floorModalOpen = open
        state.errorMessage = null
      }),

    setProductModalOpen: (open) =>
      set((state) => {
        state.productModalOpen = open
        state.errorMessage = null
        if (!open) state.lastCatalogImportReport = null
      }),

    setExportModalOpen: (open) =>
      set((state) => {
        state.exportModalOpen = open
        state.errorMessage = null
      }),

    setBomModalOpen: (open) =>
      set((state) => {
        state.bomModalOpen = open
        state.errorMessage = null
      }),

    setAuditModalOpen: (open) =>
      set((state) => {
        state.auditModalOpen = open
        state.errorMessage = null
      }),

    setCommandPaletteOpen: (open) =>
      set((state) => {
        state.commandPaletteOpen = open
      }),

    setQuickGuideOpen: (open) =>
      set((state) => {
        state.quickGuideOpen = open
      }),

    dismissExportToast: () =>
      set((state) => {
        state.exportToast = null
      }),

    clearError: () =>
      set((state) => {
        state.errorMessage = null
      }),

    setStatusMessage: (msg) =>
      set((state) => {
        state.statusMessage = msg
      }),

    cancelDeleteGuard: () =>
      set((state) => {
        state.pendingDeleteGuard = null
      }),

    executeCadCommand: (command) => {
      const prev = get().cadEntities
      const next = cadCommandHistory.execute(command, prev)
      unifiedUndoStack.push({ kind: 'cad' })
      if (unifiedUndoStack.length > 120) unifiedUndoStack.shift()
      unifiedRedoStack = []
      set((state) => {
        state.cadEntities = next
        state.canUndo = unifiedUndoStack.length > 0
        state.canRedo = unifiedRedoStack.length > 0
        state.saveState = 'dirty'
        state.statusMessage = `${command.label}（按 Ctrl+Z 可撤销）`
      })
      get().scheduleAutoSave()
    },

    addCadEntities: (items, label = '绘制图形') => {
      const now = new Date().toISOString()
      const created: CadEntityRecord[] = items.map((item) => ({
        ...item,
        id: generateClientId(),
        createdAt: now,
        updatedAt: now
      }))
      get().executeCadCommand(new AddEntitiesCommand(created, label))
      return created
    },

    deleteSelectedEntities: () => {
      const { selectedCableRunId, selectedDeviceId, selectedDeviceIds, selectedEntityIds } = get()
      if (selectedCableRunId) {
        void get().deleteCableRun(selectedCableRunId)
        return
      }

      if (selectedEntityIds.length > 0) {
        const selected = new Set(selectedEntityIds)
        const lockedLayerIds = new Set(
          (get().activeProject?.layers ?? [])
            .filter((l) => l.locked)
            .map((l) => l.id)
        )

        const removable = get().cadEntities.filter(
          (e) => selected.has(e.id) && !lockedLayerIds.has(e.layerId)
        )
        if (removable.length > 0) {
          get().executeCadCommand(
            new RemoveEntitiesCommand(removable, `删除 ${removable.length} 个图形`)
          )
          set((state) => {
            state.selectedEntityIds = []
          })
          return
        }
        if (selectedDeviceIds.length === 0 && !selectedDeviceId) {
          set((state) => {
            state.statusMessage = '选中图形所在图层已被锁定，无法删除'
          })
          return
        }
      }

      if (selectedDeviceIds.length > 1) {
        void get().batchDeleteSelectedDevices()
        return
      }

      if (selectedDeviceId) {
        void get().requestDeleteDevice(selectedDeviceId)
      }
    },

    moveEntitiesByDelta: (entityIds, dxMm, dyMm) => {
      if (entityIds.length === 0) return
      if (Math.abs(dxMm) < 1e-4 && Math.abs(dyMm) < 1e-4) return
      get().executeCadCommand(new MoveEntitiesCommand(entityIds, dxMm, dyMm, '移动图形'))
    },

    updateSingleEntity: (before, after, label = '编辑图形属性') => {
      get().executeCadCommand(new UpdateEntityCommand(before, after, label))
    },

    undo: () => {
      const top = unifiedUndoStack.pop()
      if (!top) return
      unifiedRedoStack.push(top)

      if (top.kind === 'cad') {
        const { state: prevEntities, command } = cadCommandHistory.undo(get().cadEntities)
        set((state) => {
          state.cadEntities = prevEntities
          state.canUndo = unifiedUndoStack.length > 0
          state.canRedo = unifiedRedoStack.length > 0
          state.selectedEntityIds = []
          state.saveState = 'dirty'
          state.statusMessage = command ? `已撤销：${command.label}` : '已撤销操作'
        })
        get().scheduleAutoSave()
        return
      }

      isReplayingHistory = true
      try {
        set((state) => {
          for (const ch of top.changes) {
            const dev = state.devices.find((d) => d.id === ch.deviceId)
            if (dev) {
              dev.positionXMm = ch.before.positionXMm
              dev.positionYMm = ch.before.positionYMm
              dev.rotationDeg = ch.before.rotationDeg
              dev.installHeightMm = ch.before.installHeightMm
              dev.roomId = ch.before.roomId
            }
          }
          state.canUndo = unifiedUndoStack.length > 0
          state.canRedo = unifiedRedoStack.length > 0
          state.statusMessage = `已撤销：${top.label}`
        })
        if (window.api) {
          void Promise.all(
            top.changes.map((ch) =>
              window.api.device.update({
                deviceId: ch.deviceId,
                positionXMm: ch.before.positionXMm,
                positionYMm: ch.before.positionYMm,
                rotationDeg: ch.before.rotationDeg,
                installHeightMm: ch.before.installHeightMm,
                roomId: ch.before.roomId
              })
            )
          )
        }
      } finally {
        isReplayingHistory = false
      }
    },

    redo: () => {
      const top = unifiedRedoStack.pop()
      if (!top) return
      unifiedUndoStack.push(top)

      if (top.kind === 'cad') {
        const { state: nextEntities, command } = cadCommandHistory.redo(get().cadEntities)
        set((state) => {
          state.cadEntities = nextEntities
          state.canUndo = unifiedUndoStack.length > 0
          state.canRedo = unifiedRedoStack.length > 0
          state.saveState = 'dirty'
          state.statusMessage = command ? `已重做：${command.label}` : '已重做操作'
        })
        get().scheduleAutoSave()
        return
      }

      isReplayingHistory = true
      try {
        set((state) => {
          for (const ch of top.changes) {
            const dev = state.devices.find((d) => d.id === ch.deviceId)
            if (dev) {
              dev.positionXMm = ch.after.positionXMm
              dev.positionYMm = ch.after.positionYMm
              dev.rotationDeg = ch.after.rotationDeg
              dev.installHeightMm = ch.after.installHeightMm
              dev.roomId = ch.after.roomId
            }
          }
          state.canUndo = unifiedUndoStack.length > 0
          state.canRedo = unifiedRedoStack.length > 0
          state.statusMessage = `已重做：${top.label}`
        })
        if (window.api) {
          void Promise.all(
            top.changes.map((ch) =>
              window.api.device.update({
                deviceId: ch.deviceId,
                positionXMm: ch.after.positionXMm,
                positionYMm: ch.after.positionYMm,
                rotationDeg: ch.after.rotationDeg,
                installHeightMm: ch.after.installHeightMm,
                roomId: ch.after.roomId
              })
            )
          )
        }
      } finally {
        isReplayingHistory = false
      }
    },

    scheduleAutoSave: () => {
      if (autoSaveTimer) clearTimeout(autoSaveTimer)
      autoSaveTimer = setTimeout(() => {
        autoSaveTimer = null
        void get().saveNow()
      }, 500)
    },

    saveNow: async () => {
      if (!window.api) return false
      const floorId = get().activeFloorId
      if (!floorId) return false

      if (autoSaveTimer) {
        clearTimeout(autoSaveTimer)
        autoSaveTimer = null
      }

      set((state) => {
        state.saveState = 'saving'
      })

      const res = await window.api.cad.saveFloorSnapshot({
        floorId,
        entities: get().cadEntities
      })

      if (!res.ok) {
        set((state) => {
          state.saveState = 'error'
          state.statusMessage = `保存失败：${res.error.message}`
        })
        return false
      }

      set((state) => {
        state.saveState = 'saved'
        state.lastSavedAt = res.data.updatedAt
        state.statusMessage = `已保存至本地 SQLite（${res.data.savedCount} 个图形）`
      })
      return true
    },

    runCommand: (rawCmd) => {
      const trimmed = rawCmd.trim()
      if (!trimmed) return

      const numericLength = Number(trimmed)
      const draft = get().activeDrawDraft
      if (
        draft &&
        Number.isFinite(numericLength) &&
        numericLength > 0 &&
        (draft.tool === 'line' || draft.tool === 'wall' || draft.tool === 'polyline' || draft.tool === 'dim')
      ) {
        const endPt = projectDistanceAlongDirection(draft.anchor, draft.cursor, numericLength)
        const floorId = get().activeFloorId
        const layerId = get().activeLayerId
        if (!floorId || !layerId) return

        if (draft.tool === 'line' || draft.tool === 'wall' || draft.tool === 'dim' || draft.tool === 'polyline') {
          const entityType = draft.tool === 'polyline' ? 'line' : draft.tool
          get().addCadEntities(
            [
              {
                floorId,
                layerId,
                entityType,
                geometry: { type: entityType, start: draft.anchor, end: endPt },
                style: draft.tool === 'wall' ? { wallThicknessMm: get().wallThicknessMm } : {},
                source: 'manual'
              }
            ],
            `精确绘制 ${Math.round(numericLength)} mm`
          )
          set((state) => {
            state.activeDrawDraft = draft.tool === 'polyline' ? { anchor: endPt, cursor: endPt, tool: 'polyline' } : null
          })
        }
        return
      }

      const cmd = trimmed.toUpperCase()
      const toolMap: Record<string, CadToolId> = {
        ESC: 'select',
        V: 'select',
        SELECT: 'select',
        H: 'pan',
        PAN: 'pan',
        L: 'line',
        LINE: 'line',
        PL: 'polyline',
        PLINE: 'polyline',
        W: 'wall',
        WALL: 'wall',
        REC: 'rect',
        RECT: 'rect',
        ARC: 'arc',
        DIM: 'dim',
        M: 'measure',
        DIST: 'measure',
        T: 'text',
        TEXT: 'text',
        ROOM: 'room'
      }

      if (cmd === 'FIT' || cmd === 'Z') {
        get().requestViewportFit()
        return
      }

      if (toolMap[cmd]) {
        set((state) => {
          state.workMode = 'cad'
        })
        get().setActiveCadTool(toolMap[cmd])
        return
      }

      if (cmd === 'HELP' || cmd === '?') {
        set((state) => {
          state.statusMessage =
            '命令: V 框选 | H 抓手拖图 | M/DIST 测距尺 | FIT 适配全图 | L 直线 | PL 多段线 | W 墙体 | REC 矩形 | ARC 弧线 | DIM 标注 | T 文字 | ROOM 房间 | F3/F7/F8'
        })
        return
      }

      set((state) => {
        state.statusMessage = `未识别命令：${cmd}（输入 HELP 查看支持命令）`
      })
    },

    initApp: async () => {
      if (!window.api) return
      const [infoRes, listRes, catalogRes, odaRes] = await Promise.all([
        window.api.app.getInfo(),
        window.api.project.list(),
        window.api.catalog.list(),
        window.api.settings.getOda()
      ])

      set((state) => {
        if (infoRes.ok) state.appInfo = infoRes.data
        if (listRes.ok) state.projects = listRes.data
        if (catalogRes.ok) state.catalogItems = catalogRes.data
        if (odaRes.ok) state.odaConverterPath = odaRes.data.odaConverterPath
      })

      const currentProjects = get().projects
      if (currentProjects.length > 0 && !get().activeProject) {
        await get().openProject(currentProjects[0].id)
      }
    },

    loadProjects: async () => {
      if (!window.api) return
      set((state) => {
        state.isLoading = true
        state.errorMessage = null
      })

      const res = await window.api.project.list()
      set((state) => {
        state.isLoading = false
        if (res.ok) state.projects = res.data
        else state.errorMessage = res.error.message
      })
    },

    createProject: async (input) => {
      if (!window.api) return false
      set((state) => {
        state.isLoading = true
        state.errorMessage = null
      })

      const res = await window.api.project.create(input)
      if (!res.ok) {
        set((state) => {
          state.isLoading = false
          state.errorMessage = res.error.message
        })
        return false
      }

      cadCommandHistory.clear()
      unifiedUndoStack = []
      unifiedRedoStack = []
      set((state) => {
        state.isLoading = false
        state.activeProject = res.data
        state.activeFloorId = res.data.activeFloorId
        state.projects = [res.data.project, ...state.projects]
        state.rooms = []
        state.drawings = []
        state.cadEntities = []
        state.devices = []
        state.circuits = []
        state.switchBindings = []
        state.cableRuns = []
        state.networkLinks = []
        state.smartLinkages = []
        state.lightingScenes = []
        state.handoverTasks = []
        state.activeLightingSceneId = null
        state.sceneOverrideDraft = {}
        state.activeDrawDraft = null
        state.placingSkuId = null
        state.linkSourceDeviceId = null
        state.selectedEntityIds = []
        state.selectedDeviceId = null
        state.selectedDeviceIds = []
        state.selectedCableRunId = null
        state.activeLayerId =
          res.data.layers.find((l) => l.code === 'A-WALL')?.id ?? res.data.layers[0]?.id ?? ''
        state.canUndo = false
        state.canRedo = false
        state.saveState = 'saved'
        state.projectModalOpen = false
        state.statusMessage = `已创建项目：${res.data.project.name}`
      })
      return true
    },

    createSampleProject: async () => {
      if (!window.api) return false
      set((state) => {
        state.isLoading = true
        state.errorMessage = null
      })

      const res = await window.api.project.createSample()
      if (!res.ok) {
        set((state) => {
          state.isLoading = false
          state.errorMessage = res.error.message
        })
        return false
      }

      set((state) => {
        state.activeProject = res.data
        state.projects = [res.data.project, ...state.projects]
        state.projectModalOpen = false
      })
      await get().switchFloor(res.data.activeFloorId)
      await get().loadHandoverTasks()
      set((state) => {
        state.isLoading = false
        state.statusMessage = `已一键生成「${res.data.project.name}」（4 层住宅全套模型与交底）`
      })
      return true
    },

    openProject: async (projectId) => {
      if (!window.api) return false
      set((state) => {
        state.isLoading = true
        state.errorMessage = null
      })

      const res = await window.api.project.open({ projectId })
      if (!res.ok) {
        set((state) => {
          state.isLoading = false
          state.errorMessage = res.error.message
        })
        return false
      }

      set((state) => {
        state.activeProject = res.data
        state.projects = state.projects.some((p) => p.id === res.data.project.id)
          ? state.projects
          : [res.data.project, ...state.projects]
        state.projectModalOpen = false
      })

      await get().switchFloor(res.data.activeFloorId)
      await get().loadHandoverTasks()

      set((state) => {
        state.isLoading = false
        state.statusMessage = `已打开项目：${res.data.project.name}`
      })
      return true
    },

    deleteProject: async (projectId) => {
      if (!window.api) return false
      const res = await window.api.project.delete({ projectId })
      if (!res.ok) {
        set((state) => {
          state.errorMessage = res.error.message
        })
        return false
      }

      const wasActive = get().activeProject?.project.id === projectId
      set((state) => {
        state.projects = state.projects.filter((p) => p.id !== projectId)
        if (wasActive) {
          cadCommandHistory.clear()
          unifiedUndoStack = []
          unifiedRedoStack = []
          state.activeProject = null
          state.activeFloorId = ''
          state.rooms = []
          state.drawings = []
          state.cadEntities = []
          state.devices = []
          state.circuits = []
          state.switchBindings = []
          state.cableRuns = []
          state.networkLinks = []
          state.smartLinkages = []
          state.lightingScenes = []
          state.handoverTasks = []
          state.activeLightingSceneId = null
          state.sceneOverrideDraft = {}
          state.activeDrawDraft = null
          state.placingSkuId = null
          state.linkSourceDeviceId = null
          state.selectedDeviceId = null
          state.selectedDeviceIds = []
          state.selectedEntityIds = []
          state.selectedCableRunId = null
          state.canUndo = false
          state.canRedo = false
        }
        state.statusMessage = '已永久删除项目及其全部楼层底图与工程数据'
      })
      return true
    },

    switchFloor: async (floorId) => {
      if (!window.api || !floorId) return

      if (get().saveState === 'dirty' && get().activeFloorId && get().activeFloorId !== floorId) {
        await get().saveNow()
      }

      const res = await window.api.floor.getWorkspace({ floorId })
      if (!res.ok) {
        set((state) => {
          state.errorMessage = res.error.message
        })
        return
      }

      cadCommandHistory.clear()
      unifiedUndoStack = []
      unifiedRedoStack = []
      set((state) => {
        state.activeFloorId = floorId
        state.rooms = res.data.rooms
        state.drawings = res.data.drawings
        state.cadEntities = res.data.cadEntities
        state.devices = res.data.devices
        state.circuits = res.data.circuits
        state.switchBindings = res.data.switchBindings
        state.cableRuns = res.data.cableRuns
        state.networkLinks = res.data.networkLinks
        state.smartLinkages = res.data.smartLinkages
        state.lightingScenes = res.data.lightingScenes
        const firstScene = res.data.lightingScenes[0] ?? null
        state.activeLightingSceneId = firstScene?.id ?? null
        state.ambientPreset3D = firstScene?.ambientPreset ?? 'dusk'
        state.sceneOverrideDraft = firstScene ? { ...firstScene.deviceStates } : {}
        state.activeCircuitIdForWiring = res.data.circuits[0]?.id ?? null
        state.placingSkuId = null
        state.linkSourceDeviceId = null
        state.selectedEntityIds = []
        state.selectedDeviceId = null
        state.selectedDeviceIds = []
        state.selectedCableRunId = null
        state.activeDrawDraft = null
        state.canUndo = false
        state.canRedo = false
        state.saveState = 'saved'

        if (state.activeProject) {
          const otherLayers = state.activeProject.layers.filter((l) => l.floorId !== floorId)
          state.activeProject.layers = [...otherLayers, ...res.data.layers]
          state.activeProject.activeFloorId = floorId
        }
        state.activeLayerId =
          res.data.layers.find((l) => l.code === 'A-WALL')?.id ?? res.data.layers[0]?.id ?? ''
        state.statusMessage = `已切换楼层：${res.data.floor.name}（${res.data.devices.length} 台设备 / ${res.data.circuits.length} 条回路）`
      })
    },

    createFloor: async (input) => {
      const project = get().activeProject?.project
      if (!window.api || !project) return false

      const res = await window.api.floor.create({ projectId: project.id, ...input })
      if (!res.ok) {
        set((state) => {
          state.errorMessage = res.error.message
        })
        return false
      }

      set((state) => {
        if (state.activeProject) {
          state.activeProject.floors.push(res.data.floor)
          state.activeProject.layers.push(...res.data.layers)
        }
      })
      await get().switchFloor(res.data.floor.id)
      return true
    },

    updateFloor: async (input) => {
      if (!window.api) return false
      const res = await window.api.floor.update(input)
      if (!res.ok) {
        set((state) => {
          state.errorMessage = res.error.message
        })
        return false
      }
      set((state) => {
        if (state.activeProject) {
          state.activeProject.floors = state.activeProject.floors.map((f) =>
            f.id === res.data.id ? res.data : f
          )
        }
        state.statusMessage = `已更新楼层：${res.data.name}`
      })
      return true
    },

    deleteFloor: async (floorId) => {
      if (!window.api) return false
      const res = await window.api.floor.delete({ floorId })
      if (!res.ok) {
        set((state) => {
          state.errorMessage = res.error.message
        })
        return false
      }
      set((state) => {
        if (state.activeProject) {
          state.activeProject.floors = res.data.remainingFloors
          state.activeProject.layers = state.activeProject.layers.filter(
            (l) => l.floorId !== floorId
          )
        }
      })
      await get().switchFloor(res.data.nextActiveFloorId)
      return true
    },

    toggleLayerVisible: async (layerId) => {
      const target = get().activeProject?.layers.find((l) => l.id === layerId)
      if (!target) return
      const nextVisible = !target.visible
      set((state) => {
        const layer = state.activeProject?.layers.find((l) => l.id === layerId)
        if (layer) layer.visible = nextVisible
      })
      if (window.api) {
        await window.api.layer.update({ layerId, visible: nextVisible })
      }
    },

    toggleLayerLocked: async (layerId) => {
      const target = get().activeProject?.layers.find((l) => l.id === layerId)
      if (!target) return
      const nextLocked = !target.locked
      set((state) => {
        const layer = state.activeProject?.layers.find((l) => l.id === layerId)
        if (layer) layer.locked = nextLocked
      })
      if (window.api) {
        await window.api.layer.update({ layerId, locked: nextLocked })
      }
    },

    unlockAllLayers: async () => {
      const floorId = get().activeFloorId
      const floorLayers =
        get().activeProject?.layers.filter((l) => l.floorId === floorId && l.locked) ?? []
      if (floorLayers.length === 0) {
        set((state) => {
          state.statusMessage = '当前楼层所有图层均已处于可编辑状态'
        })
        return
      }
      set((state) => {
        state.activeProject?.layers.forEach((l) => {
          if (l.floorId === floorId) l.locked = false
        })
      })
      if (window.api) {
        await Promise.all(
          floorLayers.map((l) => window.api!.layer.update({ layerId: l.id, locked: false }))
        )
      }
      set((state) => {
        state.statusMessage = `已一键解锁 ${floorLayers.length} 个锁定图层，可自由编辑`
      })
    },

    recognizeWallsOnFloor: async () => {
      const { activeProject, activeFloorId, cadEntities, drawings } = get()
      if (!activeProject || !activeFloorId) return 0

      const floor = activeProject.floors.find((f) => f.id === activeFloorId)
      const floorLayers = activeProject.layers.filter((l) => l.floorId === activeFloorId)
      const wallLayerId =
        floorLayers.find((l) => l.code === 'A-WALL')?.id ??
        get().activeLayerId ??
        floorLayers[0]?.id
      if (!wallLayerId) return 0

      // 优先直接读取可编辑几何；若仅有锁定参考 DXF 底图，仅在内存中读取其解析矢量做识墙，
      // 绝不把成千上万条底图线解锁灌入 cadEntities，保持画布 60FPS 零卡顿
      let workingEntities = cadEntities.filter((e) => e.entityType !== 'wall')
      let workingLayers: LayerSummary[] = floorLayers

      if (workingEntities.length === 0) {
        const refDxf = drawings.find(
          (d) => d.drawingType === 'dxf_reference' && Boolean(d.mediaAssetId)
        )
        if (refDxf?.mediaAssetId && window.api) {
          const assetRes = await window.api.underlay.readAsset({
            mediaAssetId: refDxf.mediaAssetId
          })
          if (assetRes.ok && assetRes.data.parsedDxf) {
            const parsed = assetRes.data.parsedDxf
            const virtualLayerMap = new Map<string, LayerSummary>()
            floorLayers.forEach((l) => virtualLayerMap.set(l.name.toUpperCase(), l))
            parsed.layers.forEach((dl, idx) => {
              const key = dl.name.toUpperCase()
              if (!virtualLayerMap.has(key)) {
                virtualLayerMap.set(key, {
                  id: `vlayer-${idx}-${dl.name}`,
                  floorId: activeFloorId,
                  code: dl.name,
                  name: dl.name,
                  colorHex: dl.colorHex,
                  lineType: 'CONTINUOUS',
                  visible: dl.visible,
                  locked: false,
                  sortOrder: 100 + idx
                })
              }
            })
            workingLayers = Array.from(virtualLayerMap.values())
            const nowIso = new Date().toISOString()
            workingEntities = parsed.entities.map((ent, idx) => {
              const layerObj = virtualLayerMap.get(ent.layerName.toUpperCase())
              return {
                id: `vent-${idx}`,
                floorId: activeFloorId,
                layerId: layerObj?.id ?? floorLayers[0].id,
                entityType: ent.entityType,
                geometry: ent.geometry,
                style: ent.style,
                source: 'dxf_import' as const,
                createdAt: nowIso,
                updatedAt: nowIso
              }
            })
          }
        }
      }

      if (workingEntities.length === 0) {
        workingEntities = cadEntities
      }

      const recognized = recognizeWallsFromCad(
        workingEntities,
        workingLayers,
        floor?.elevationMm ?? 2800
      )
      if (recognized.length === 0) {
        set((state) => {
          state.statusMessage = '未能从当前图纸线段识别出标准墙体，请先导入 DXF 或手动绘墙'
        })
        return 0
      }

      // 去重过滤：避免重复点击“识别墙体”叠加生成完全重合的重复墙体
      const existingWalls = cadEntities.filter(
        (e): e is CadEntityRecord & { geometry: { type: 'wall'; start: PointMm; end: PointMm } } =>
          e.entityType === 'wall' && e.geometry.type === 'wall'
      )
      const freshWalls = recognized.filter((w) => {
        const midX = (w.start.xMm + w.end.xMm) * 0.5
        const midY = (w.start.yMm + w.end.yMm) * 0.5
        const len = Math.hypot(w.end.xMm - w.start.xMm, w.end.yMm - w.start.yMm)
        let angle = Math.atan2(w.end.yMm - w.start.yMm, w.end.xMm - w.start.xMm)
        if (angle < 0) angle += Math.PI
        return !existingWalls.some((ew) => {
          const eg = ew.geometry
          const eMidX = (eg.start.xMm + eg.end.xMm) * 0.5
          const eMidY = (eg.start.yMm + eg.end.yMm) * 0.5
          if (Math.abs(midX - eMidX) >= 90 || Math.abs(midY - eMidY) >= 90) return false
          const eLen = Math.hypot(eg.end.xMm - eg.start.xMm, eg.end.yMm - eg.start.yMm)
          if (Math.abs(len - eLen) >= 160) return false
          let eAngle = Math.atan2(eg.end.yMm - eg.start.yMm, eg.end.xMm - eg.start.xMm)
          if (eAngle < 0) eAngle += Math.PI
          let dAngle = Math.abs(angle - eAngle)
          if (dAngle > Math.PI / 2) dAngle = Math.PI - dAngle
          return dAngle < (15 * Math.PI) / 180
        })
      })

      if (freshWalls.length === 0) {
        set((state) => {
          state.statusMessage = `当前图纸已识别 ${existingWalls.length} 段墙体，无需重复生成`
        })
        return 0
      }

      const newWallItems = freshWalls.map((w) => ({
        floorId: activeFloorId,
        layerId: wallLayerId,
        entityType: 'wall' as const,
        geometry: {
          type: 'wall' as const,
          start: w.start,
          end: w.end
        },
        style: {
          wallThicknessMm: w.thicknessMm,
          wallHeightMm: w.heightMm,
          colorHex: '#E2E8F0'
        },
        source: 'manual' as const
      }))
      get().addCadEntities(newWallItems, '智能识别图纸墙体')
      set((state) => {
        state.statusMessage = `已智能识别并生成 ${newWallItems.length} 段标准 3D 联动墙体（可 Ctrl+Z 撤销）`
      })
      return newWallItems.length
    },

    createRoom: async (input) => {
      const floorId = get().activeFloorId
      if (!window.api || !floorId) return false
      const res = await window.api.room.create({
        floorId,
        name: input.name,
        roomType: input.roomType,
        polygon: input.polygon,
        fillColorHex: input.fillColorHex ?? '#1E293B'
      })
      if (!res.ok) {
        set((state) => {
          state.errorMessage = res.error.message
        })
        return false
      }
      set((state) => {
        state.rooms.push(res.data)
        state.statusMessage = `已创建房间「${res.data.name}」，面积 ${res.data.areaSqm} m²`
      })
      return true
    },

    deleteRoom: async (roomId) => {
      if (!window.api) return
      const res = await window.api.room.delete({ roomId })
      if (res.ok) {
        set((state) => {
          state.rooms = state.rooms.filter((r) => r.id !== roomId)
          state.statusMessage = '已删除房间分区'
        })
      }
    },

    importUnderlay: async (input) => {
      const projectId = get().activeProject?.project.id
      const floorId = get().activeFloorId
      if (!window.api || !projectId || !floorId) return false

      set((state) => {
        state.isLoading = true
        state.errorMessage = null
      })

      const res = await window.api.underlay.importFile({ projectId, floorId, ...input })
      if (!res.ok) {
        set((state) => {
          state.isLoading = false
          state.errorMessage = res.error.message
        })
        return false
      }

      set((state) => {
        state.isLoading = false
        state.drawings.push(res.data.drawing)
        if (state.activeProject && res.data.addedLayers.length > 0) {
          state.activeProject.layers.push(...res.data.addedLayers)
        }
        if (res.data.addedEntities.length > 0) {
          state.cadEntities = [...state.cadEntities, ...res.data.addedEntities]
        }
        state.pendingFitBoundsMm = res.data.parsedDxfBoundsMm
        state.importModalOpen = false
        state.statusMessage =
          res.data.addedEntities.length > 0
            ? `已导入 DXF 并转为 ${res.data.addedEntities.length} 个可编辑 CAD 图元`
            : `已完整导入参考图纸：${res.data.drawing.name}`
      })
      return true
    },

    unlockUnderlayToEditable: async (drawingId) => {
      if (!window.api) return false
      set((state) => {
        state.isLoading = true
        state.errorMessage = null
      })

      const res = await window.api.underlay.unlockToEditable({ drawingId })
      if (!res.ok) {
        set((state) => {
          state.isLoading = false
          state.errorMessage = res.error.message
        })
        return false
      }

      set((state) => {
        state.isLoading = false
        state.drawings = state.drawings.map((d) =>
          d.id === drawingId ? res.data.drawing : d
        )
        if (state.activeProject && res.data.addedLayers.length > 0) {
          state.activeProject.layers.push(...res.data.addedLayers)
        }
        if (res.data.addedEntities.length > 0) {
          state.cadEntities = [...state.cadEntities, ...res.data.addedEntities]
        }
        state.activeCadTool = 'select'
        state.statusMessage = `已将锁定图纸解锁为 ${res.data.convertedCount} 个可编辑 CAD 矢量线条，可直接点击修改或删除`
      })
      return true
    },

    applyCalibrationDistance: async (knownDistanceMm) => {
      const pts = get().calibrationStepPointsPx
      const allDrawings = get().drawings
      const targetDrawing =
        allDrawings.find((d) => !/\.dxf/i.test(d.name) && d.drawingType !== 'cad_dxf') ??
        allDrawings[0]
      if (!window.api || pts.length < 2 || !targetDrawing) {
        get().cancelCalibration()
        return false
      }

      let newScale: number
      try {
        const oldScale = targetDrawing.scaleMmPerPx
        const rawP1: PointPx = {
          xPx: (pts[0].xPx * oldScale - targetDrawing.originOffsetXMm) / oldScale,
          yPx: (pts[0].yPx * oldScale - targetDrawing.originOffsetYMm) / oldScale
        }
        const rawP2: PointPx = {
          xPx: (pts[1].xPx * oldScale - targetDrawing.originOffsetXMm) / oldScale,
          yPx: (pts[1].yPx * oldScale - targetDrawing.originOffsetYMm) / oldScale
        }
        newScale = calculateScaleMmPerPx(rawP1, rawP2, knownDistanceMm)
      } catch (err) {
        set((state) => {
          state.errorMessage = err instanceof Error ? err.message : '比例校准参数无效'
        })
        return false
      }

      const res = await window.api.underlay.updateCalibration({
        drawingId: targetDrawing.id,
        scaleMmPerPx: newScale
      })
      if (!res.ok) {
        set((state) => {
          state.errorMessage = res.error.message
        })
        return false
      }

      set((state) => {
        state.drawings = state.drawings.map((d) => (d.id === res.data.id ? res.data : d))
        state.calibrationStepPointsPx = []
        state.calibrationPendingDistanceOpen = false
        state.activeCadTool = 'select'
        state.statusMessage = `比例校准完成：1 px = ${newScale.toFixed(3)} mm`
      })
      return true
    },

    updateUnderlayOpacity: async (drawingId, opacity) => {
      if (!window.api) return
      const res = await window.api.underlay.updateCalibration({ drawingId, opacity })
      if (res.ok) {
        set((state) => {
          state.drawings = state.drawings.map((d) => (d.id === res.data.id ? res.data : d))
        })
      }
    },

    deleteUnderlay: async (drawingId) => {
      if (!window.api) return
      const res = await window.api.underlay.delete({ drawingId })
      if (res.ok) {
        set((state) => {
          state.drawings = state.drawings.filter((d) => d.id !== drawingId)
          state.statusMessage = '已移除底图'
        })
      }
    },

    loadCatalog: async () => {
      if (!window.api) return
      const res = await window.api.catalog.list()
      if (res.ok) {
        set((state) => {
          state.catalogItems = res.data
        })
      }
    },

    upsertCatalogSku: async (input) => {
      if (!window.api) return false
      set((state) => {
        state.isLoading = true
        state.errorMessage = null
      })

      const res = await window.api.catalog.upsertSku(input)
      if (!res.ok) {
        set((state) => {
          state.isLoading = false
          state.errorMessage = res.error.message
        })
        return false
      }

      await get().loadCatalog()
      set((state) => {
        state.isLoading = false
        state.statusMessage = `已保存产品 SKU「${res.data.skuCode}」`
      })
      return true
    },

    importCatalogFile: async (input) => {
      if (!window.api) return false
      set((state) => {
        state.isLoading = true
        state.errorMessage = null
      })

      const res = await window.api.catalog.importFile(input)
      if (!res.ok) {
        set((state) => {
          state.isLoading = false
          state.errorMessage = res.error.message
        })
        return false
      }

      await get().loadCatalog()
      set((state) => {
        state.isLoading = false
        state.lastCatalogImportReport = {
          totalRows: res.data.totalRows,
          importedCount: res.data.importedCount,
          failedRows: res.data.failedRows
        }
        state.statusMessage = `产品库导入完成：成功 ${res.data.importedCount} 条，失败 ${res.data.failedRows.length} 条`
      })
      return true
    },

    exportCatalogTemplate: async () => {
      if (!window.api) return null
      const res = await window.api.catalog.exportTemplate()
      if (!res.ok || !res.data) return null
      set((state) => {
        state.statusMessage = `已导出产品库 Excel 模板：${res.data?.savedPath}`
      })
      return res.data.savedPath
    },

    placeDeviceFromSku: async (skuId, positionXMm, positionYMm) => {
      const {
        activeFloorId,
        activeProject,
        catalogItems,
        cadEntities,
        rooms
      } = get()
      if (!window.api || !activeFloorId) return

      const sku = catalogItems.find((c) => c.skuId === skuId)
      const floor = activeProject?.floors.find((f) => f.id === activeFloorId)
      const floorLayers =
        activeProject?.layers.filter((l) => l.floorId === activeFloorId) ?? []

      const installHeightMm = sku
        ? inferSmartInstallHeightMm(
            sku.symbolCode,
            floor?.ceilingHeightMm ?? 2600,
            sku.defaultInstallHeightMm
          )
        : 1300

      // 若是墙装面板/插座/热水器且邻近墙体，自动吸附朝向角度对齐墙面
      let rotationDeg = 0
      const isCeilingUnit =
        installHeightMm >= (floor?.ceilingHeightMm ?? 2600) - 200
      if (!isCeilingUnit && cadEntities.length > 0) {
        const snap = snapDeviceToNearestWall(
          { xMm: positionXMm, yMm: positionYMm },
          cadEntities,
          floorLayers,
          320
        )
        if (snap.snapped) {
          rotationDeg = snap.rotationDeg
        }
      }

      const matchedRoom = findBestRoomForPoint({ xMm: positionXMm, yMm: positionYMm }, rooms, 150)

      const res = await window.api.device.place({
        floorId: activeFloorId,
        roomId: matchedRoom?.id ?? null,
        skuId,
        positionXMm,
        positionYMm,
        rotationDeg,
        installHeightMm
      })

      if (!res.ok) {
        set((state) => {
          state.statusMessage = `放置设备失败：${res.error.message}`
        })
        return
      }

      set((state) => {
        state.devices.push(res.data)
        state.selectedDeviceId = res.data.id
        state.selectedDeviceIds = [res.data.id]
        state.selectedEntityIds = []
        state.selectedCableRunId = null
        state.lastPlacedSkuId = skuId
        const roomTip = matchedRoom
          ? `（已自动分入 ${matchedRoom.name}·${getRoomTypeLabel(matchedRoom.roomType)}）`
          : ''
        state.statusMessage = `已布置 ${res.data.deviceCode}（${res.data.label}）H=${res.data.installHeightMm}mm${roomTip}`
      })
    },

    updateDevice: async (input) => {
      if (!window.api) return
      const existing = get().devices.find((d) => d.id === input.deviceId)
      if (!existing) return

      const previousSnapshot = { ...existing }
      const nextX = input.positionXMm ?? existing.positionXMm
      const nextY = input.positionYMm ?? existing.positionYMm
      const positionChanged =
        input.positionXMm !== undefined || input.positionYMm !== undefined
      const resolvedRoomId =
        input.roomId !== undefined
          ? input.roomId
          : positionChanged
            ? findBestRoomForPoint({ xMm: nextX, yMm: nextY }, get().rooms, 150)?.id ?? null
            : existing.roomId

      const finalInput: UpdateDeviceInput = {
        ...input,
        ...(positionChanged && input.roomId === undefined ? { roomId: resolvedRoomId } : {})
      }

      const transformChanged =
        nextX !== existing.positionXMm ||
        nextY !== existing.positionYMm ||
        (input.rotationDeg !== undefined && input.rotationDeg !== existing.rotationDeg) ||
        (input.installHeightMm !== undefined && input.installHeightMm !== existing.installHeightMm)

      if (transformChanged && !isReplayingHistory) {
        unifiedUndoStack.push({
          kind: 'device',
          label: `调整设备 ${existing.deviceCode}`,
          changes: [
            {
              deviceId: existing.id,
              before: {
                positionXMm: existing.positionXMm,
                positionYMm: existing.positionYMm,
                rotationDeg: existing.rotationDeg,
                installHeightMm: existing.installHeightMm,
                roomId: existing.roomId
              },
              after: {
                positionXMm: nextX,
                positionYMm: nextY,
                rotationDeg: input.rotationDeg ?? existing.rotationDeg,
                installHeightMm: input.installHeightMm ?? existing.installHeightMm,
                roomId: resolvedRoomId
              }
            }
          ]
        })
        if (unifiedUndoStack.length > 120) unifiedUndoStack.shift()
        unifiedRedoStack = []
      }

      set((state) => {
        const dev = state.devices.find((d) => d.id === input.deviceId)
        if (!dev) return
        if (input.label !== undefined) dev.label = input.label
        if (input.positionXMm !== undefined) dev.positionXMm = input.positionXMm
        if (input.positionYMm !== undefined) dev.positionYMm = input.positionYMm
        if (input.rotationDeg !== undefined) dev.rotationDeg = input.rotationDeg
        if (input.installHeightMm !== undefined) dev.installHeightMm = input.installHeightMm
        if (finalInput.roomId !== undefined) dev.roomId = finalInput.roomId
        if (input.lighting !== undefined) dev.lighting = input.lighting
        if (transformChanged && !isReplayingHistory) {
          state.canUndo = unifiedUndoStack.length > 0
          state.canRedo = unifiedRedoStack.length > 0
        }
      })

      const res = await window.api.device.update(finalInput)
      if (res.ok) {
        set((state) => {
          state.devices = state.devices.map((d) => (d.id === res.data.id ? res.data : d))
        })
      } else {
        set((state) => {
          state.devices = state.devices.map((d) => (d.id === previousSnapshot.id ? previousSnapshot : d))
          state.statusMessage = `更新设备失败：${res.error.message}`
        })
      }
    },

    rotateDevice: async (deviceId, deltaDeg) => {
      const target = get().devices.find((d) => d.id === deviceId)
      if (!target) return
      const nextRot = ((target.rotationDeg + deltaDeg) % 360 + 360) % 360
      await get().updateDevice({ deviceId, rotationDeg: nextRot })
      set((state) => {
        state.statusMessage = `已将 ${target.deviceCode} 旋转至 ${nextRot}°`
      })
    },

    duplicateDevice: async (deviceId) => {
      const target = get().devices.find((d) => d.id === deviceId)
      if (!target || !target.skuId) return
      await get().placeDeviceFromSku(target.skuId, target.positionXMm + 450, target.positionYMm + 350)
    },

    batchDeleteSelectedDevices: async () => {
      if (!window.api) return
      const ids =
        get().selectedDeviceIds.length > 0
          ? [...get().selectedDeviceIds]
          : get().selectedDeviceId
            ? [get().selectedDeviceId!]
            : []
      if (ids.length === 0) return

      if (ids.length === 1) {
        await get().requestDeleteDevice(ids[0])
        return
      }

      let removed = 0
      let guarded = 0
      for (const id of ids) {
        const impact = await window.api.device.checkDeleteImpact({ deviceId: id })
        if (!impact.ok) continue
        if (impact.data.hasReferences) {
          guarded += 1
          continue
        }
        const del = await window.api.device.delete({ deviceId: id, force: false })
        if (del.ok) {
          removed += 1
          set((state) => {
            state.devices = state.devices.filter((d) => d.id !== id)
            state.selectedDeviceIds = state.selectedDeviceIds.filter((sid) => sid !== id)
            if (state.selectedDeviceId === id) state.selectedDeviceId = null
          })
        }
      }
      set((state) => {
        state.statusMessage =
          guarded > 0
            ? `已批量删除 ${removed} 台无连线设备；另有 ${guarded} 台有关联线路未删，请单独点击删除确认`
            : `已批量删除 ${removed} 台设备`
      })
    },

    alignSelectedDevices: async (mode) => {
      if (!window.api) return
      const ids = get().selectedDeviceIds
      const selected = get().devices.filter((d) => ids.includes(d.id))
      if (selected.length < 2) return

      const sortedByX = [...selected].sort((a, b) => a.positionXMm - b.positionXMm)
      const sortedByY = [...selected].sort((a, b) => a.positionYMm - b.positionYMm)
      const minX = sortedByX[0].positionXMm
      const maxX = sortedByX[sortedByX.length - 1].positionXMm
      const minY = sortedByY[0].positionYMm
      const maxY = sortedByY[sortedByY.length - 1].positionYMm
      const midX = Math.round((minX + maxX) / 2)
      const midY = Math.round((minY + maxY) / 2)

      const targetPosMap = new Map<string, { x: number; y: number }>()
      if (mode === 'left') {
        selected.forEach((d) => targetPosMap.set(d.id, { x: minX, y: d.positionYMm }))
      } else if (mode === 'right') {
        selected.forEach((d) => targetPosMap.set(d.id, { x: maxX, y: d.positionYMm }))
      } else if (mode === 'centerX') {
        selected.forEach((d) => targetPosMap.set(d.id, { x: midX, y: d.positionYMm }))
      } else if (mode === 'top') {
        selected.forEach((d) => targetPosMap.set(d.id, { x: d.positionXMm, y: minY }))
      } else if (mode === 'bottom') {
        selected.forEach((d) => targetPosMap.set(d.id, { x: d.positionXMm, y: maxY }))
      } else if (mode === 'centerY') {
        selected.forEach((d) => targetPosMap.set(d.id, { x: d.positionXMm, y: midY }))
      } else if (mode === 'distributeX' && sortedByX.length >= 3) {
        const step = (maxX - minX) / (sortedByX.length - 1)
        sortedByX.forEach((d, idx) =>
          targetPosMap.set(d.id, { x: Math.round(minX + step * idx), y: d.positionYMm })
        )
      } else if (mode === 'distributeY' && sortedByY.length >= 3) {
        const step = (maxY - minY) / (sortedByY.length - 1)
        sortedByY.forEach((d, idx) =>
          targetPosMap.set(d.id, { x: d.positionXMm, y: Math.round(minY + step * idx) })
        )
      }

      if (targetPosMap.size === 0) return

      const changes: DeviceTransformChange[] = []
      const rooms = get().rooms
      for (const dev of selected) {
        const np = targetPosMap.get(dev.id)
        if (!np) continue
        if (np.x === dev.positionXMm && np.y === dev.positionYMm) continue
        const nextRoomId =
          findBestRoomForPoint({ xMm: np.x, yMm: np.y }, rooms, 150)?.id ?? dev.roomId
        changes.push({
          deviceId: dev.id,
          before: {
            positionXMm: dev.positionXMm,
            positionYMm: dev.positionYMm,
            rotationDeg: dev.rotationDeg,
            installHeightMm: dev.installHeightMm,
            roomId: dev.roomId
          },
          after: {
            positionXMm: np.x,
            positionYMm: np.y,
            rotationDeg: dev.rotationDeg,
            installHeightMm: dev.installHeightMm,
            roomId: nextRoomId
          }
        })
      }
      if (changes.length === 0) return

      unifiedUndoStack.push({
        kind: 'device',
        label: `批量排布 ${changes.length} 台设备`,
        changes
      })
      if (unifiedUndoStack.length > 120) unifiedUndoStack.shift()
      unifiedRedoStack = []

      set((state) => {
        for (const ch of changes) {
          const dev = state.devices.find((d) => d.id === ch.deviceId)
          if (dev) {
            dev.positionXMm = ch.after.positionXMm
            dev.positionYMm = ch.after.positionYMm
            dev.roomId = ch.after.roomId
          }
        }
        state.canUndo = unifiedUndoStack.length > 0
        state.canRedo = unifiedRedoStack.length > 0
        state.statusMessage = `已整齐排布 ${changes.length} 台设备（按 Ctrl+Z 可撤销）`
      })

      await Promise.all(
        changes.map((ch) =>
          window.api.device.update({
            deviceId: ch.deviceId,
            positionXMm: ch.after.positionXMm,
            positionYMm: ch.after.positionYMm,
            roomId: ch.after.roomId
          })
        )
      )
    },

    batchSetSelectedDevicesHeight: async (heightMm) => {
      if (!window.api) return
      const ids = get().selectedDeviceIds
      const selected = get().devices.filter((d) => ids.includes(d.id))
      if (selected.length === 0) return

      const safeH = Math.max(0, Math.min(10000, Math.round(heightMm)))
      const changes: DeviceTransformChange[] = selected.map((dev) => ({
        deviceId: dev.id,
        before: {
          positionXMm: dev.positionXMm,
          positionYMm: dev.positionYMm,
          rotationDeg: dev.rotationDeg,
          installHeightMm: dev.installHeightMm,
          roomId: dev.roomId
        },
        after: {
          positionXMm: dev.positionXMm,
          positionYMm: dev.positionYMm,
          rotationDeg: dev.rotationDeg,
          installHeightMm: safeH,
          roomId: dev.roomId
        }
      }))

      unifiedUndoStack.push({
        kind: 'device',
        label: `统一 ${changes.length} 台设备安装高度为 ${safeH}mm`,
        changes
      })
      unifiedRedoStack = []

      set((state) => {
        for (const ch of changes) {
          const dev = state.devices.find((d) => d.id === ch.deviceId)
          if (dev) dev.installHeightMm = safeH
        }
        state.canUndo = unifiedUndoStack.length > 0
        state.canRedo = unifiedRedoStack.length > 0
        state.statusMessage = `已将 ${changes.length} 台设备安装高度统一设为 H=${safeH}mm`
      })

      await Promise.all(
        changes.map((ch) =>
          window.api.device.update({ deviceId: ch.deviceId, installHeightMm: safeH })
        )
      )
    },

    requestDeleteDevice: async (deviceId) => {
      if (!window.api) return
      const targetDevice = get().devices.find((d) => d.id === deviceId)
      if (!targetDevice) return

      const impactRes = await window.api.device.checkDeleteImpact({ deviceId })
      if (!impactRes.ok) return

      if (impactRes.data.hasReferences) {
        // 触发删除防呆确认弹窗，让用户明确知晓受影响的回路/走线/网络链路
        set((state) => {
          state.pendingDeleteGuard = {
            device: targetDevice,
            impact: impactRes.data
          }
        })
        return
      }

      const delRes = await window.api.device.delete({ deviceId, force: false })
      if (delRes.ok) {
        set((state) => {
          state.devices = state.devices.filter((d) => d.id !== deviceId)
          if (state.selectedDeviceId === deviceId) state.selectedDeviceId = null
          state.selectedDeviceIds = state.selectedDeviceIds.filter((id) => id !== deviceId)
          state.statusMessage = `已移除未被引用的设备 ${targetDevice.deviceCode}`
        })
      }
    },

    confirmForceDeleteDevice: async () => {
      const guard = get().pendingDeleteGuard
      if (!window.api || !guard) return

      const delRes = await window.api.device.delete({
        deviceId: guard.device.id,
        force: true
      })
      if (!delRes.ok) {
        set((state) => {
          state.errorMessage = delRes.error.message
          state.pendingDeleteGuard = null
        })
        return
      }

      set((state) => {
        state.pendingDeleteGuard = null
      })
      // 级联删除后刷新当前楼层，保证关联的 switchBindings/cableRuns/networkLinks 同步更新
      await get().switchFloor(get().activeFloorId)
      set((state) => {
        state.statusMessage = `已强制删除 ${guard.device.deviceCode} 并同步清理关联绑定与链路`
      })
    },

    upsertDeviceInstallOverride: async (input) => {
      if (!window.api) return
      const res = await window.api.device.upsertInstallOverride(input)
      if (!res.ok) {
        set((state) => {
          state.errorMessage = res.error.message
        })
        return
      }

      set((state) => {
        const dev = state.devices.find((d) => d.id === input.deviceInstanceId)
        if (!dev) return
        const idx = dev.installOverrides.findIndex((o) => o.id === res.data.id)
        if (idx >= 0) dev.installOverrides[idx] = res.data
        else dev.installOverrides.push(res.data)
        state.statusMessage = `已更新「${res.data.ruleName}」预留三值`
      })
    },

    // --- Slice 3 Actions ---
    createCircuit: async (input) => {
      const floorId = get().activeFloorId
      if (!window.api || !floorId) return false
      const res = await window.api.circuit.create({ floorId, ...input })
      if (!res.ok) {
        set((state) => {
          state.statusMessage = res.error.message
        })
        return false
      }
      set((state) => {
        state.circuits.push(res.data)
        state.activeCircuitIdForWiring = res.data.id
        state.statusMessage = `已创建回路 ${res.data.circuitCode} (${res.data.name})`
      })
      return true
    },

    deleteCircuit: async (circuitId) => {
      if (!window.api) return
      const res = await window.api.circuit.delete({ circuitId })
      if (res.ok) {
        set((state) => {
          state.circuits = state.circuits.filter((c) => c.id !== circuitId)
          state.switchBindings = state.switchBindings.filter(
            (b) => b.targetCircuitId !== circuitId
          )
          state.cableRuns = state.cableRuns.map((run) =>
            run.circuitId === circuitId ? { ...run, circuitId: null } : run
          )
          if (state.activeCircuitIdForWiring === circuitId) {
            state.activeCircuitIdForWiring = state.circuits[0]?.id ?? null
          }
          state.statusMessage = '已删除回路'
        })
      }
    },

    createSwitchBinding: async (input) => {
      const floorId = get().activeFloorId
      if (!window.api || !floorId) return false
      const res = await window.api.switchBinding.create({ floorId, ...input })
      if (!res.ok) {
        set((state) => {
          state.statusMessage = res.error.message
        })
        return false
      }
      set((state) => {
        state.switchBindings.push(res.data)
        state.drawingPerspective = 'lighting_ctrl'
        state.statusMessage = `已建立第 ${res.data.gangIndex} 键控制弧线绑定（E-CTRL）`
      })
      return true
    },

    deleteSwitchBinding: async (bindingId) => {
      if (!window.api) return
      const res = await window.api.switchBinding.delete({ bindingId })
      if (res.ok) {
        set((state) => {
          state.switchBindings = state.switchBindings.filter((b) => b.id !== bindingId)
          state.statusMessage = '已解除开关控制绑定'
        })
      }
    },

    createCableRun: async (input) => {
      const floorId = get().activeFloorId
      if (!window.api || !floorId) return false
      const res = await window.api.cableRun.create({ floorId, ...input })
      if (!res.ok) {
        set((state) => {
          state.statusMessage = res.error.message
        })
        return false
      }
      set((state) => {
        state.cableRuns.push(res.data)
        state.statusMessage = `已生成 ${res.data.cableSpec} 穿管走线（估算 ${(
          res.data.estimatedLengthMm / 1000
        ).toFixed(1)}m / 采购 ${(res.data.purchaseLengthMm / 1000).toFixed(0)}m）`
      })
      return true
    },

    updateCableRun: async (input) => {
      if (!window.api) return false
      const res = await window.api.cableRun.update(input)
      if (!res.ok) {
        set((state) => {
          state.statusMessage = res.error.message
        })
        return false
      }
      set((state) => {
        state.cableRuns = state.cableRuns.map((c) =>
          c.id === res.data.id ? res.data : c
        )
        state.statusMessage = `已更新走线参数：${res.data.cableSpec}`
      })
      return true
    },

    updateCableMeasured: async (cableRunId, measuredLengthMm) => {
      if (!window.api) return
      const res = await window.api.cableRun.updateMeasured({
        cableRunId,
        measuredLengthMm
      })
      if (res.ok) {
        set((state) => {
          state.cableRuns = state.cableRuns.map((c) =>
            c.id === res.data.id ? res.data : c
          )
          state.statusMessage = `已更新现场实测长度，采购建议已重算为 ${(
            res.data.purchaseLengthMm / 1000
          ).toFixed(0)}m`
        })
      }
    },

    deleteCableRun: async (cableRunId) => {
      if (!window.api) return
      const res = await window.api.cableRun.delete({ cableRunId })
      if (res.ok) {
        set((state) => {
          state.cableRuns = state.cableRuns.filter((c) => c.id !== cableRunId)
          if (state.selectedCableRunId === cableRunId) {
            state.selectedCableRunId = null
          }
          state.statusMessage = '已删除走线'
        })
      }
    },

    createNetworkLink: async (input) => {
      const floorId = get().activeFloorId
      if (!window.api || !floorId) return false
      const res = await window.api.networkLink.create({ floorId, ...input })
      if (!res.ok) {
        set((state) => {
          state.statusMessage = res.error.message
        })
        return false
      }
      set((state) => {
        state.networkLinks.push(res.data)
        state.drawingPerspective = 'network_weak'
        state.statusMessage = `已连接网络端口 ${res.data.portLabel}（PoE ${res.data.poePowerW}W）`
      })
      return true
    },

    deleteNetworkLink: async (linkId) => {
      if (!window.api) return
      const res = await window.api.networkLink.delete({ linkId })
      if (res.ok) {
        set((state) => {
          state.networkLinks = state.networkLinks.filter((l) => l.id !== linkId)
          state.statusMessage = '已断开网络端口链路'
        })
      }
    },

    createSmartLinkage: async (input) => {
      const floorId = get().activeFloorId
      if (!window.api || !floorId) return false
      const res = await window.api.smartLinkage.create({ floorId, ...input })
      if (!res.ok) {
        set((state) => {
          state.statusMessage = res.error.message
        })
        return false
      }
      set((state) => {
        state.smartLinkages.push(res.data)
        state.statusMessage = `已建立智能联动：${res.data.triggerEvent} → ${res.data.actionDesc}`
      })
      return true
    },

    deleteSmartLinkage: async (linkageId) => {
      if (!window.api) return
      const res = await window.api.smartLinkage.delete({ linkageId })
      if (res.ok) {
        set((state) => {
          state.smartLinkages = state.smartLinkages.filter((s) => s.id !== linkageId)
          state.statusMessage = '已移除智能家居联动规则'
        })
      }
    },

    autoGenerateFloorWiring: async (mode = 'all') => {
      const floorId = get().activeFloorId
      if (!window.api || !floorId) return 0
      const res = await window.api.cableRun.autoGenerate({ floorId, mode })
      if (!res.ok) {
        set((state) => {
          state.statusMessage = res.error.message
        })
        return 0
      }
      set((state) => {
        if (res.data.length > 0) {
          state.cableRuns = [...state.cableRuns, ...res.data]
          state.statusMessage = `已一键自动规划 ${res.data.length} 条横平竖直穿管走线！`
        } else {
          state.statusMessage =
            '暂无可自动新增的走线（提示：请先在图中放置强电配电箱 AL 或弱电箱 TD，或先连接开关控灯关系）'
        }
      })
      return res.data.length
    },

    // --- Slice 4 Actions：6 角色施工交底、全套离线导出与 .shds 归档 ---
    loadHandoverTasks: async () => {
      const projectId = get().activeProject?.project.id
      if (!window.api || !projectId) return
      const res = await window.api.handover.list({ projectId })
      if (res.ok) {
        set((state) => {
          state.handoverTasks = res.data
        })
      }
    },

    autoGenerateHandover: async () => {
      const projectId = get().activeProject?.project.id
      if (!window.api || !projectId) return
      const res = await window.api.handover.autoGenerate({ projectId })
      if (res.ok) {
        set((state) => {
          state.handoverTasks = res.data
          state.statusMessage = `已按 6 大施工角色自动生成 ${res.data.length} 条交底任务`
        })
      }
    },

    createHandoverTask: async (input) => {
      const projectId = get().activeProject?.project.id
      const floorId = get().activeFloorId
      if (!window.api || !projectId) return false
      const res = await window.api.handover.create({
        projectId,
        floorId: floorId || null,
        ...input
      })
      if (res.ok) {
        set((state) => {
          state.handoverTasks.push(res.data)
        })
        return true
      }
      return false
    },

    updateHandoverStatus: async (taskId, status) => {
      if (!window.api) return
      const res = await window.api.handover.updateStatus({ taskId, status })
      if (res.ok) {
        set((state) => {
          state.handoverTasks = state.handoverTasks.map((t) =>
            t.id === res.data.id ? res.data : t
          )
        })
      }
    },

    deleteHandoverTask: async (taskId) => {
      if (!window.api) return
      const res = await window.api.handover.delete({ taskId })
      if (res.ok) {
        set((state) => {
          state.handoverTasks = state.handoverTasks.filter((t) => t.id !== taskId)
        })
      }
    },

    setOdaConverterPath: async (odaPath) => {
      if (!window.api) return
      const res = await window.api.settings.setOda({ odaConverterPath: odaPath })
      if (res.ok) {
        set((state) => {
          state.odaConverterPath = res.data.odaConverterPath
          state.statusMessage = res.data.odaConverterPath
            ? '已保存外置 ODA File Converter 路径'
            : '已清除 ODA 路径配置'
        })
      }
    },

    exportDelivery: async (format) => {
      const projectId = get().activeProject?.project.id
      const floorId = get().activeFloorId
      if (!window.api || !projectId || !floorId) return

      const labelMap: Record<typeof format, string> = {
        dxf: '标准 CAD (.dxf)',
        dwg: 'AutoCAD DWG (.dwg)',
        pdf: '离线中文施工图 (.pdf)',
        excel: '采购/预留/交底清单 (.xlsx)',
        svg: '矢量施工图 (.svg)',
        shds: '项目归档包 (.shds)'
      }

      set((state) => {
        state.exportToast = {
          visible: true,
          status: 'running',
          title: `正在导出 ${labelMap[format]}...`,
          detail: '正在后台生成交付文件，请稍候'
        }
      })

      let res:
        | { ok: true; data: ExportDeliveryResult | null }
        | { ok: false; error: { message: string } }

      if (format === 'dxf') {
        res = await window.api.export.dxf({ projectId, floorId })
      } else if (format === 'dwg') {
        res = await window.api.export.dwgViaOda({ projectId, floorId })
      } else if (format === 'pdf') {
        res = await window.api.export.pdf({ projectId, floorId })
      } else if (format === 'excel') {
        res = await window.api.export.excel({ projectId })
      } else if (format === 'svg') {
        res = await window.api.export.svg({ projectId, floorId })
      } else {
        res = await window.api.export.shds({ projectId })
      }

      if (!res.ok) {
        set((state) => {
          state.exportToast = {
            visible: true,
            status: 'error',
            title: `${labelMap[format]} 导出失败`,
            detail: res.error.message
          }
        })
        return
      }

      if (!res.data) {
        set((state) => {
          state.exportToast = null
        })
        return
      }

      set((state) => {
        state.exportToast = {
          visible: true,
          status: 'success',
          title: `${res.data!.fileName} 导出成功`,
          detail: res.data!.summary,
          savedPath: res.data!.savedPath
        }
        state.statusMessage = res.data!.summary
      })
    },

    exportCanvasPng: async (pngDataUrl) => {
      const projectId = get().activeProject?.project.id
      const floorId = get().activeFloorId
      if (!window.api || !projectId || !floorId) return

      const res = await window.api.export.png({ projectId, floorId, pngDataUrl })
      if (!res.ok) {
        set((state) => {
          state.exportToast = {
            visible: true,
            status: 'error',
            title: 'PNG 导出失败',
            detail: res.error.message
          }
        })
        return
      }
      if (!res.data) return

      set((state) => {
        state.exportToast = {
          visible: true,
          status: 'success',
          title: `${res.data!.fileName} 导出成功`,
          detail: res.data!.summary,
          savedPath: res.data!.savedPath
        }
      })
    },

    importShdsArchive: async () => {
      if (!window.api) return false
      set((state) => {
        state.isLoading = true
        state.errorMessage = null
      })

      const res = await window.api.export.importShds({})
      if (!res.ok) {
        set((state) => {
          state.isLoading = false
          state.errorMessage = res.error.message
        })
        return false
      }
      if (!res.data) {
        set((state) => {
          state.isLoading = false
        })
        return false
      }

      const restored = res.data
      set((state) => {
        state.activeProject = restored.projectDetail
        state.projects = [restored.projectDetail.project, ...state.projects]
        state.exportModalOpen = false
      })
      await get().switchFloor(restored.projectDetail.activeFloorId)
      await get().loadHandoverTasks()
      set((state) => {
        state.isLoading = false
        state.statusMessage = `已无损恢复归档项目（${restored.restoredFloors} 个楼层 / ${restored.restoredDevices} 台设备）`
      })
      return true
    },

    showFileInFolder: async (targetPath) => {
      if (!window.api) return
      await window.api.shell.showInFolder({ targetPath })
    },

    setAmbientPreset3D: (preset) => {
      set((state) => {
        state.ambientPreset3D = preset
      })
    },

    setCeilingMode3D: (mode) => {
      set((state) => {
        state.ceilingMode3D = mode
      })
    },

    setCameraMode3D: (mode) => {
      set((state) => {
        state.cameraMode3D = mode
      })
    },

    toggleLightCones3D: () => {
      set((state) => {
        state.showLightCones3D = !state.showLightCones3D
      })
    },

    togglePipes3D: () => {
      set((state) => {
        state.showPipes3D = !state.showPipes3D
      })
    },

    selectLightingScene: (sceneId) => {
      set((state) => {
        if (!sceneId) {
          state.activeLightingSceneId = null
          state.sceneOverrideDraft = {}
          return
        }
        const matched = state.lightingScenes.find((s) => s.id === sceneId)
        if (!matched) return
        state.activeLightingSceneId = matched.id
        state.ambientPreset3D = matched.ambientPreset
        state.sceneOverrideDraft = { ...matched.deviceStates }
        state.statusMessage = `已切换 3D 灯光情景：${matched.name}`
      })
    },

    setSceneFixtureDraft: (deviceId, patch) => {
      set((state) => {
        const device = state.devices.find((d) => d.id === deviceId)
        const baseOptics = device?.lighting
        const current: LightingSceneDeviceState = state.sceneOverrideDraft[deviceId] ?? {
          on: (baseOptics?.dimmingPercent ?? 80) > 0,
          dimmingPercent: baseOptics?.dimmingPercent ?? 80,
          cctK: baseOptics?.previewCctK ?? 4000
        }
        state.sceneOverrideDraft[deviceId] = {
          on: patch.on ?? current.on,
          dimmingPercent: patch.dimmingPercent ?? current.dimmingPercent,
          cctK: patch.cctK ?? current.cctK
        }
      })
    },

    saveActiveSceneDraft: async () => {
      const { activeLightingSceneId, ambientPreset3D, sceneOverrideDraft } = get()
      if (!window.api || !activeLightingSceneId) return false
      const res = await window.api.lightingScene.update({
        sceneId: activeLightingSceneId,
        ambientPreset: ambientPreset3D,
        deviceStates: sceneOverrideDraft
      })
      if (!res.ok) {
        set((state) => {
          state.errorMessage = res.error.message
        })
        return false
      }
      set((state) => {
        const idx = state.lightingScenes.findIndex((s) => s.id === res.data.id)
        if (idx >= 0) state.lightingScenes[idx] = res.data
        state.statusMessage = `已保存灯光情景参数：${res.data.name}`
      })
      return true
    },

    createLightingScene: async (name) => {
      const floorId = get().activeFloorId
      if (!window.api || !floorId || !name.trim()) return false
      const res = await window.api.lightingScene.create({
        floorId,
        name: name.trim(),
        ambientPreset: get().ambientPreset3D,
        deviceStates: get().sceneOverrideDraft
      })
      if (!res.ok) {
        set((state) => {
          state.errorMessage = res.error.message
        })
        return false
      }
      set((state) => {
        state.lightingScenes.push(res.data)
        state.activeLightingSceneId = res.data.id
        state.statusMessage = `已创建灯光情景：${res.data.name}`
      })
      return true
    },

    deleteLightingScene: async (sceneId) => {
      if (!window.api) return
      const res = await window.api.lightingScene.delete({ sceneId })
      if (!res.ok) return
      set((state) => {
        state.lightingScenes = state.lightingScenes.filter((s) => s.id !== sceneId)
        if (state.activeLightingSceneId === sceneId) {
          const next = state.lightingScenes[0] ?? null
          state.activeLightingSceneId = next?.id ?? null
          state.ambientPreset3D = next?.ambientPreset ?? 'dusk'
          state.sceneOverrideDraft = next ? { ...next.deviceStates } : {}
        }
        state.statusMessage = '已删除灯光情景'
      })
    },

    seedDefaultLightingScenes: async () => {
      const floorId = get().activeFloorId
      if (!window.api || !floorId) return
      const res = await window.api.lightingScene.seedDefaults({ floorId })
      if (!res.ok) {
        set((state) => {
          state.errorMessage = res.error.message
        })
        return
      }
      set((state) => {
        state.lightingScenes = res.data
        const active =
          res.data.find((s) => s.id === state.activeLightingSceneId) ?? res.data[0] ?? null
        state.activeLightingSceneId = active?.id ?? null
        if (active) {
          state.ambientPreset3D = active.ambientPreset
          state.sceneOverrideDraft = { ...active.deviceStates }
        }
        state.statusMessage = `已生成/更新 ${res.data.length} 套标准智能灯光情景`
      })
    }
  }))
)
