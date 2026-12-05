import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Arc,
  Circle,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Shape,
  Stage,
  Text as KonvaText
} from 'react-konva'
import type Konva from 'konva'
import {
  canvasToWorld,
  computeWallPolygon,
  distanceMm,
  screenToCanvas,
  screenToWorld,
  worldToCanvas
} from '@shared/geometry/coords'
import { computeControlArcCurve } from '@shared/engineering/electricalNetwork'
import { buildDeviceRelationLabels, describeConduitRule } from '@shared/engineering/hydropowerBom'
import { ROOM_TYPE_OPTIONS } from '@shared/engineering/roomGrouping'
import { buildOrthogonalCablePath, suggestSmartLinkagePreset } from '@shared/engineering/smartWiring'
import { applyOrthoConstraint, findBestSnapPoint } from '@shared/geometry/snap'
import { getMarqueeMode, selectItemsInMarquee } from '@shared/cad/selection'
import type {
  CableKind,
  CadEntityGeometry,
  CadEntityRecord,
  CadEntityStyle,
  CadEntityType,
  DeviceInstanceRecord,
  DrawingPerspective,
  LayerSummary,
  PointMm,
  SnapResult
} from '@shared/types/domain'
import { useUnderlayImages } from '@renderer/canvas/useUnderlayImages'
import { registerStagePngCapture } from '@renderer/canvas/canvasExportBridge'
import { DeviceSymbolNode, LightFootprintNode } from '@renderer/canvas/DeviceSymbolNode'
import { WelcomeDashboard } from '@renderer/components/WelcomeDashboard'
import { useCursorStore } from '@renderer/store/useCursorStore'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/** 仅在切换到 3D 模式时按需加载 Three.js 引擎，避免拖慢 2D CAD 首屏启动 */
const LazyScene3DViewport = lazy(() => import('@renderer/canvas/Scene3DViewport'))
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignLeft,
  AlignStartVertical,
  Cable,
  Check,
  ClipboardList,
  Copy,
  Droplet,
  FileUp,
  Hand,
  HardHat,
  Layers,
  Lightbulb,
  Maximize2,
  MousePointer,
  Network,
  Plus,
  RotateCcw,
  RotateCw,
  Ruler,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  Wand2,
  X
} from 'lucide-react'

/**
 * 双模式（CAD 专业制图 / 智能展示）核心 Konva 画布（规则 02 & 规则 03）
 * - 共享同一份毫米（mm）世界坐标 SSOT
 * - 支持图片/PDF/DXF 底图叠加与两点比例校准
 * - 支持 L/PL/W/REC/ARC/DIM/T/ROOM 绘制、F3 对象捕捉、F8 正交、框选/移动/删除与缩放平移
 */

/** 根据深/浅画布主题自动矫正极端高亮或极黑线色，确保暗底不黑、浅底不白 */
function normalizeStrokeForTheme(hex: string | undefined, theme: 'dark' | 'light'): string {
  const fallback = theme === 'dark' ? '#CBD5E1' : '#334155'
  if (!hex || !hex.startsWith('#') || (hex.length !== 7 && hex.length !== 4)) {
    return fallback
  }
  const clean =
    hex.length === 4
      ? `${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
      : hex.slice(1)
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return fallback
  const luma = (r * 299 + g * 587 + b * 114) / 1000
  if (theme === 'dark' && luma < 55) {
    return '#94A3B8'
  }
  if (theme === 'light' && luma > 205) {
    return '#1E293B'
  }
  return hex
}

interface BatchVectorItem {
  entityType?: CadEntityType
  geometry: CadEntityGeometry
  style: CadEntityStyle
  layerColorHex?: string
}

/** 高速 Canvas2D 批量矢量渲染（确保 20,000+ 图元完整渲染弧线/门窗/文字且保持 60FPS） */
function drawBatchCadVectors(
  ctx: CanvasRenderingContext2D,
  items: readonly BatchVectorItem[],
  baseScaleMmPerPx: number,
  viewportScale: number,
  theme: 'dark' | 'light',
  workMode: 'cad' | 'design' | '3d' = 'cad'
): void {
  const strokeW = Math.max(0.5, 1.1 / Math.max(0.004, viewportScale))
  ctx.lineWidth = strokeW
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  for (const item of items) {
    const g = item.geometry
    const stroke = normalizeStrokeForTheme(item.style.colorHex ?? item.layerColorHex, theme)
    ctx.strokeStyle = stroke

    if (g.type === 'line' || g.type === 'dim') {
      ctx.beginPath()
      ctx.moveTo(g.start.xMm / baseScaleMmPerPx, g.start.yMm / baseScaleMmPerPx)
      ctx.lineTo(g.end.xMm / baseScaleMmPerPx, g.end.yMm / baseScaleMmPerPx)
      ctx.stroke()
    } else if (g.type === 'wall') {
      const poly = computeWallPolygon(g.start, g.end, item.style.wallThicknessMm ?? 240)
      if (poly.length >= 4) {
        ctx.beginPath()
        poly.forEach((pt, idx) => {
          const px = pt.xMm / baseScaleMmPerPx
          const py = pt.yMm / baseScaleMmPerPx
          if (idx === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        })
        ctx.closePath()
        ctx.fillStyle =
          workMode === 'design'
            ? theme === 'dark'
              ? '#475569'
              : '#334155'
            : 'rgba(148, 163, 184, 0.14)'
        ctx.fill()
        ctx.stroke()
      }
    } else if (g.type === 'polyline') {
      if (g.points.length < 2) continue
      ctx.beginPath()
      g.points.forEach((pt, idx) => {
        const px = pt.xMm / baseScaleMmPerPx
        const py = pt.yMm / baseScaleMmPerPx
        if (idx === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      })
      if (g.closed) ctx.closePath()
      ctx.stroke()
    } else if (g.type === 'rect') {
      ctx.strokeRect(
        g.xMm / baseScaleMmPerPx,
        g.yMm / baseScaleMmPerPx,
        g.widthMm / baseScaleMmPerPx,
        g.heightMm / baseScaleMmPerPx
      )
    } else if (g.type === 'arc') {
      const cx = g.center.xMm / baseScaleMmPerPx
      const cy = g.center.yMm / baseScaleMmPerPx
      const r = g.radiusMm / baseScaleMmPerPx
      if (r <= 0.1) continue
      const sweepDeg = g.endAngleDeg - g.startAngleDeg
      const fullCircle = Math.abs(sweepDeg) >= 359.5
      ctx.beginPath()
      if (fullCircle) {
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
      } else {
        ctx.arc(
          cx,
          cy,
          r,
          (g.startAngleDeg * Math.PI) / 180,
          (g.endAngleDeg * Math.PI) / 180
        )
      }
      ctx.stroke()
    } else if (g.type === 'text') {
      const tx = g.position.xMm / baseScaleMmPerPx
      const ty = g.position.yMm / baseScaleMmPerPx
      const fontSizePx = (item.style.fontSizeMm ?? 200) / baseScaleMmPerPx
      // 过小的文字只在放大查看时才绘制像素字体，进一步提升缩略缩放流畅度
      if (fontSizePx * viewportScale < 3.5) continue
      ctx.save()
      ctx.translate(tx, ty)
      if (g.rotationDeg) {
        ctx.rotate((g.rotationDeg * Math.PI) / 180)
      }
      ctx.font = `${Math.max(4, fontSizePx)}px "Microsoft YaHei", "PingFang SC", sans-serif`
      ctx.fillStyle = stroke
      const lines = g.text.split('\n')
      lines.forEach((lineStr, idx) => {
        ctx.fillText(lineStr, 0, idx * fontSizePx * 1.15)
      })
      ctx.restore()
    }
  }
}

export const CadWorkspaceCanvas: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const stageRef = useRef<Konva.Stage | null>(null)
  const [stageSize, setStageSize] = useState({ width: 900, height: 640 })

  const {
    workMode,
    drawingPerspective,
    inputMode,
    theme,
    gridVisible,
    beamPreviewVisible,
    annotationDisplayMode,
    workerAnnotationVisible,
    osnapEnabled,
    orthoEnabled,
    viewport,
    viewportFitRequestVersion,
    viewportZoomRequest,
    focusDeviceRequest,
    activeDrawDraft,
    activeProject,
    activeFloorId,
    activeCadTool,
    activeLayerId,
    wallThicknessMm,
    activePowerCableSpec,
    activeWeakCableSpec,
    activeCircuitIdForWiring,
    placingSkuId,
    lastPlacedSkuId,
    linkSourceDeviceId,
    pendingFitBoundsMm,
    canUndo,
    canRedo,
    catalogItems,
    rooms,
    drawings,
    cadEntities,
    devices,
    circuits,
    switchBindings,
    cableRuns,
    networkLinks,
    smartLinkages,
    selectedEntityIds,
    selectedDeviceId,
    selectedDeviceIds,
    selectedCableRunId,
    calibrationStepPointsPx,
    calibrationPendingDistanceOpen,
    setDrawingPerspective,
    setViewport,
    resetViewportFit,
    fitViewportToBounds,
    clearPendingFitBounds,
    setPlacingSkuId,
    setLinkSourceDeviceId,
    cycleAnnotationDisplayMode,
    recognizeWallsOnFloor,
    setSelectedEntityIds,
    setSelectedDeviceId,
    setSelectedCableRunId,
    setMultiSelection,
    clearSelection,
    setActiveDrawDraft,
    setActiveCadTool,
    pushCalibrationPointPx,
    cancelCalibration,
    applyCalibrationDistance,
    addCadEntities,
    updateSingleEntity,
    deleteSelectedEntities,
    moveEntitiesByDelta,
    placeDeviceFromSku,
    updateDevice,
    rotateDevice,
    duplicateDevice,
    batchDeleteSelectedDevices,
    alignSelectedDevices,
    batchSetSelectedDevicesHeight,
    requestDeleteDevice,
    createRoom,
    createCableRun,
    deleteCableRun,
    createSwitchBinding,
    createNetworkLink,
    createSmartLinkage,
    autoGenerateFloorWiring,
    setImportModalOpen,
    setBomModalOpen,
    setStatusMessage,
    undo,
    redo,
    saveNow
  } = useWorkbenchStore()

  // 鼠标右键菜单浮层位置与目标设备
  const [contextMenu, setContextMenu] = useState<{
    x: number
    y: number
    deviceId: string | null
  } | null>(null)

  // 当前图纸逻辑像素比例（mm/px），优先取第一张底图校准值，默认 10mm/px
  const baseScaleMmPerPx = drawings[0]?.scaleMmPerPx ?? 10

  // 加载底图图片/PDF/DXF参考
  const underlayItems = useUnderlayImages(drawings)

  // --- 交互本地状态 ---
  const [spacePressed, setSpacePressed] = useState(false)
  const [isPanning, setIsPanning] = useState(false)
  const panLastRef = useRef<{ x: number; y: number } | null>(null)
  const rightPanRef = useRef<{
    startX: number
    startY: number
    lastX: number
    lastY: number
    moved: boolean
  } | null>(null)
  const rightPanMovedRef = useRef(false)

  const [drawPoints, setDrawPoints] = useState<PointMm[]>([])
  const [measurePoints, setMeasurePoints] = useState<PointMm[]>([])
  const [hoverPointMm, setHoverPointMm] = useState<PointMm | null>(null)
  const [activeSnap, setActiveSnap] = useState<SnapResult | null>(null)

  // 框选状态（使用逻辑像素，记录起点客户端坐标与 Shift 追加标记）
  const [marqueeBoxPx, setMarqueeBoxPx] = useState<{
    startX: number
    startY: number
    endX: number
    endY: number
    shiftKey: boolean
  } | null>(null)

  // 文字输入与双击改字浮层
  const [pendingTextPoint, setPendingTextPoint] = useState<PointMm | null>(null)
  const [pendingTextValue, setPendingTextValue] = useState('')
  const [pendingTextSizeMm, setPendingTextSizeMm] = useState(220)
  const [pendingTextColor, setPendingTextColor] = useState('#F8FAFC')
  const [editingTextEntity, setEditingTextEntity] = useState<CadEntityRecord | null>(null)

  // 房间命名与功能类型弹窗
  const [pendingRoomPolygon, setPendingRoomPolygon] = useState<PointMm[] | null>(null)
  const [pendingRoomName, setPendingRoomName] = useState('客厅')
  const [pendingRoomType, setPendingRoomType] = useState('living')

  // 比例校准已知距离弹窗
  const [knownDistanceInput, setKnownDistanceInput] = useState('3000')

  // 图层快速查询映射
  const layerMap = useMemo(() => {
    const map = new Map<string, LayerSummary>()
    for (const layer of activeProject?.layers ?? []) {
      if (layer.floorId === activeFloorId) {
        map.set(layer.id, layer)
      }
    }
    return map
  }, [activeProject?.layers, activeFloorId])

  // 汇总当前楼层中只读参考 DXF 图纸的联合包围盒（供“适配视图”一键居中）
  const referenceDxfBoundsMm = useMemo(() => {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const item of underlayItems) {
      if (item.boundsMm) {
        minX = Math.min(minX, item.boundsMm.minX)
        minY = Math.min(minY, item.boundsMm.minY)
        maxX = Math.max(maxX, item.boundsMm.maxX)
        maxY = Math.max(maxY, item.boundsMm.maxY)
      }
    }
    return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null
  }, [underlayItems])

  // 当导完 DXF 图纸或触发自动适配时，自动缩放到整张图纸满屏居中
  useEffect(() => {
    if (pendingFitBoundsMm && stageSize.width > 100 && stageSize.height > 100) {
      fitViewportToBounds(pendingFitBoundsMm, stageSize.width, stageSize.height)
      clearPendingFitBounds()
    }
  }, [pendingFitBoundsMm, stageSize.width, stageSize.height, fitViewportToBounds, clearPendingFitBounds])

  // 响应底部状态栏/命令行的“适配全图”触发
  useEffect(() => {
    if (viewportFitRequestVersion > 0 && stageSize.width > 100 && stageSize.height > 100) {
      resetViewportFit(stageSize.width, stageSize.height, referenceDxfBoundsMm)
    }
  }, [viewportFitRequestVersion, stageSize.width, stageSize.height, referenceDxfBoundsMm, resetViewportFit])

  // 响应底部状态栏触发的以画布中心为锚点的 +/- 缩放
  useEffect(() => {
    if (!viewportZoomRequest || stageSize.width <= 0 || stageSize.height <= 0) return
    const centerScreen = { xPx: stageSize.width / 2, yPx: stageSize.height / 2 }
    const curViewport = useWorkbenchStore.getState().viewport
    const nextScale = Math.min(8, Math.max(0.004, curViewport.scale * viewportZoomRequest.factor))
    const canvasPt = screenToCanvas(centerScreen, curViewport)
    setViewport({
      scale: nextScale,
      offsetX: centerScreen.xPx - canvasPt.xPx * nextScale,
      offsetY: centerScreen.yPx - canvasPt.yPx * nextScale
    })
  }, [viewportZoomRequest, stageSize.width, stageSize.height, setViewport])

  // 响应侧栏/体检报告点击“定位设备”请求，平滑居中聚焦目标设备
  useEffect(() => {
    if (!focusDeviceRequest || stageSize.width <= 0 || stageSize.height <= 0) return
    const dev = devices.find((d) => d.id === focusDeviceRequest.deviceId)
    if (!dev) return
    const devCanvasPt = worldToCanvas(
      { xMm: dev.positionXMm, yMm: dev.positionYMm },
      baseScaleMmPerPx
    )
    const curScale = useWorkbenchStore.getState().viewport.scale
    const nextScale = Math.min(4, Math.max(0.85, curScale))
    setViewport({
      scale: nextScale,
      offsetX: stageSize.width / 2 - devCanvasPt.xPx * nextScale,
      offsetY: stageSize.height / 2 - devCanvasPt.yPx * nextScale
    })
  }, [focusDeviceRequest, devices, baseScaleMmPerPx, stageSize.width, stageSize.height, setViewport])

  // 当底部命令行数值提交清空 activeDrawDraft 后，同步清空画布局部预览点
  useEffect(() => {
    if (
      activeDrawDraft === null &&
      (activeCadTool === 'line' ||
        activeCadTool === 'wall' ||
        activeCadTool === 'dim' ||
        activeCadTool === 'rect')
    ) {
      setDrawPoints([])
    } else if (activeDrawDraft && activeCadTool === 'polyline' && drawPoints.length > 0) {
      const last = drawPoints[drawPoints.length - 1]
      if (
        Math.hypot(last.xMm - activeDrawDraft.anchor.xMm, last.yMm - activeDrawDraft.anchor.yMm) > 1
      ) {
        setDrawPoints((prev) => [...prev, activeDrawDraft.anchor])
      }
    }
  }, [activeDrawDraft, activeCadTool, drawPoints])

  const cursorRafRef = useRef<number | null>(null)
  const pendingCursorRef = useRef<{ x: number; y: number } | null>(null)
  const scheduleCursorCoords = useCallback((x: number, y: number) => {
    pendingCursorRef.current = { x, y }
    if (cursorRafRef.current !== null) return
    cursorRafRef.current = requestAnimationFrame(() => {
      cursorRafRef.current = null
      const next = pendingCursorRef.current
      if (next) {
        useCursorStore.getState().setCursorMm(next.x, next.y)
      }
    })
  }, [])
  useEffect(() => {
    return () => {
      if (cursorRafRef.current !== null) {
        cancelAnimationFrame(cursorRafRef.current)
      }
    }
  }, [])

  // 若图元总数较大（导入图元或批量识别的大量墙体），未选中的部分统一走高速批量 Canvas2D 绘制保持 60FPS
  const { batchEditableEntities, interactiveEntities } = useMemo(() => {
    const batchCandidates: CadEntityRecord[] = []
    const interactive: CadEntityRecord[] = []
    const selectedSet = new Set(selectedEntityIds)
    const wallCount = cadEntities.reduce((acc, e) => (e.entityType === 'wall' ? acc + 1 : acc), 0)

    for (const ent of cadEntities) {
      if (
        !selectedSet.has(ent.id) &&
        (ent.source === 'dxf_import' || (ent.entityType === 'wall' && wallCount > 120))
      ) {
        batchCandidates.push(ent)
      } else {
        interactive.push(ent)
      }
    }

    if (batchCandidates.length > 150) {
      return { batchEditableEntities: batchCandidates, interactiveEntities: interactive }
    }
    return { batchEditableEntities: [] as CadEntityRecord[], interactiveEntities: cadEntities }
  }, [cadEntities, selectedEntityIds])

  // 每台设备的“控谁/被谁控/联动谁”短签映射（同步渲染在图纸设备旁）
  const deviceRelationMap = useMemo(
    () => buildDeviceRelationLabels(devices, switchBindings, smartLinkages),
    [devices, switchBindings, smartLinkages]
  )

  // 计算当前选中设备/开关/配电箱的拓扑高亮集合（连到哪些线、指向哪些对端设备）
  const selectedDeviceConnections = useMemo(() => {
    const cableIds = new Set<string>()
    const bindingIds = new Set<string>()
    const linkageIds = new Set<string>()
    const netLinkIds = new Set<string>()
    const peerDeviceIds = new Set<string>()

    if (selectedDeviceId) {
      for (const run of cableRuns) {
        if (run.fromDeviceId === selectedDeviceId || run.toDeviceId === selectedDeviceId) {
          cableIds.add(run.id)
          if (run.fromDeviceId && run.fromDeviceId !== selectedDeviceId) {
            peerDeviceIds.add(run.fromDeviceId)
          }
          if (run.toDeviceId && run.toDeviceId !== selectedDeviceId) {
            peerDeviceIds.add(run.toDeviceId)
          }
        }
      }
      for (const b of switchBindings) {
        if (b.switchDeviceId === selectedDeviceId || b.targetDeviceId === selectedDeviceId) {
          bindingIds.add(b.id)
          if (b.switchDeviceId !== selectedDeviceId) peerDeviceIds.add(b.switchDeviceId)
          if (b.targetDeviceId && b.targetDeviceId !== selectedDeviceId) {
            peerDeviceIds.add(b.targetDeviceId)
          }
        }
      }
      for (const l of smartLinkages) {
        if (l.sourceDeviceId === selectedDeviceId || l.targetDeviceId === selectedDeviceId) {
          linkageIds.add(l.id)
          if (l.sourceDeviceId !== selectedDeviceId) peerDeviceIds.add(l.sourceDeviceId)
          if (l.targetDeviceId !== selectedDeviceId) peerDeviceIds.add(l.targetDeviceId)
        }
      }
      for (const nl of networkLinks) {
        if (nl.uplinkDeviceId === selectedDeviceId || nl.downlinkDeviceId === selectedDeviceId) {
          netLinkIds.add(nl.id)
          if (nl.uplinkDeviceId !== selectedDeviceId) peerDeviceIds.add(nl.uplinkDeviceId)
          if (nl.downlinkDeviceId !== selectedDeviceId) peerDeviceIds.add(nl.downlinkDeviceId)
        }
      }
    } else if (selectedCableRunId) {
      const selRun = cableRuns.find((c) => c.id === selectedCableRunId)
      if (selRun) {
        cableIds.add(selRun.id)
        if (selRun.fromDeviceId) peerDeviceIds.add(selRun.fromDeviceId)
        if (selRun.toDeviceId) peerDeviceIds.add(selRun.toDeviceId)
      }
    }

    return {
      hasActiveHighlight: Boolean(selectedDeviceId || selectedCableRunId),
      cableIds,
      bindingIds,
      linkageIds,
      netLinkIds,
      peerDeviceIds
    }
  }, [
    selectedDeviceId,
    selectedCableRunId,
    cableRuns,
    switchBindings,
    smartLinkages,
    networkLinks
  ])

  // 注册高清 PNG 导出回调
  useEffect(() => {
    registerStagePngCapture(() => {
      if (!stageRef.current) return null
      return stageRef.current.toDataURL({ pixelRatio: 2 })
    })
    return () => registerStagePngCapture(null)
  }, [])

  // 监听中央画布容器尺寸变化
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (rect && rect.width > 50 && rect.height > 50) {
        setStageSize({ width: Math.round(rect.width), height: Math.round(rect.height) })
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // 工具切换时重置绘制中草稿
  useEffect(() => {
    setDrawPoints([])
    setMeasurePoints([])
    setPendingTextPoint(null)
    setPendingRoomPolygon(null)
    setMarqueeBoxPx(null)
  }, [activeCadTool, activeFloorId])

  // 完成多段线或房间绘制
  const finishMultiPointDraw = useCallback(
    (pointsToCommit: PointMm[]) => {
      if (activeCadTool === 'polyline' && pointsToCommit.length >= 2) {
        if (activeFloorId && activeLayerId) {
          addCadEntities(
            [
              {
                floorId: activeFloorId,
                layerId: activeLayerId,
                entityType: 'polyline',
                geometry: { type: 'polyline', points: pointsToCommit, closed: false },
                style: {},
                source: 'manual'
              }
            ],
            '绘制多段线'
          )
        }
        setDrawPoints([])
        setActiveDrawDraft(null)
      } else if (activeCadTool === 'room' && pointsToCommit.length >= 3) {
        setPendingRoomPolygon(pointsToCommit)
        setPendingRoomName(`房间 ${rooms.length + 1}`)
        setDrawPoints([])
        setActiveDrawDraft(null)
      } else if (
        (activeCadTool === 'cable_power' ||
          activeCadTool === 'cable_weak' ||
          activeCadTool === 'pipe_cold' ||
          activeCadTool === 'pipe_hot' ||
          activeCadTool === 'pipe_drain') &&
        pointsToCommit.length >= 2
      ) {
        let cableKind: CableKind = 'power'
        let cableSpec = activePowerCableSpec
        if (activeCadTool === 'cable_weak') {
          cableKind = 'weak'
          cableSpec = activeWeakCableSpec
        } else if (activeCadTool === 'pipe_cold') {
          cableKind = 'water_cold'
          cableSpec = 'PPR DN20 冷水管'
        } else if (activeCadTool === 'pipe_hot') {
          cableKind = 'water_hot'
          cableSpec = 'PPR DN20 热水管'
        } else if (activeCadTool === 'pipe_drain') {
          cableKind = 'water_drain'
          cableSpec = 'PVC DN50 排水管'
        }
        void createCableRun({
          circuitId: cableKind === 'power' ? activeCircuitIdForWiring : null,
          cableKind,
          cableSpec,
          points: pointsToCommit
        })
        setDrawPoints([])
        setActiveDrawDraft(null)
      }
    },
    [
      activeCadTool,
      activeCircuitIdForWiring,
      activeFloorId,
      activeLayerId,
      activePowerCableSpec,
      activeWeakCableSpec,
      addCadEntities,
      createCableRun,
      rooms.length,
      setActiveDrawDraft
    ]
  )

  // 全局快捷键监听：Ctrl+Z / Ctrl+Shift+Z / Ctrl+S / Delete / Esc / Space
  useEffect(() => {
    const isTypingInInput = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false
      const tag = target.tagName
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      // 任何全屏弹窗开启时禁止画布全局快捷键抢占事件
      const st = useWorkbenchStore.getState()
      const anyGlobalModalOpen =
        st.projectModalOpen ||
        st.importModalOpen ||
        st.floorModalOpen ||
        st.productModalOpen ||
        st.exportModalOpen ||
        st.bomModalOpen ||
        st.auditModalOpen ||
        st.commandPaletteOpen ||
        st.quickGuideOpen ||
        Boolean(st.pendingDeleteGuard)
      if (anyGlobalModalOpen) return

      // 画布内嵌浮层输入开启时，仅允许 Esc 退出并阻止 V/H/M/Delete 误触发
      const hasLocalDialog = Boolean(
        pendingTextPoint || pendingRoomPolygon || calibrationPendingDistanceOpen
      )
      if (hasLocalDialog) {
        if (event.key === 'Escape') {
          event.preventDefault()
          setPendingTextPoint(null)
          setEditingTextEntity(null)
          setPendingRoomPolygon(null)
          if (calibrationPendingDistanceOpen) cancelCalibration()
        }
        return
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void saveNow()
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        if (isTypingInInput(event.target)) return
        event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
        return
      }
      if (event.code === 'Space' && !isTypingInInput(event.target)) {
        event.preventDefault()
        setSpacePressed(true)
        return
      }
      if (
        !isTypingInInput(event.target) &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        const lowerKey = event.key.toLowerCase()
        if (lowerKey === 'h') {
          event.preventDefault()
          setPlacingSkuId(null)
          setActiveCadTool('pan')
          return
        }
        if (lowerKey === 'v') {
          event.preventDefault()
          setPlacingSkuId(null)
          setActiveCadTool('select')
          return
        }
        if (lowerKey === 'm') {
          event.preventDefault()
          setPlacingSkuId(null)
          setActiveCadTool('measure')
          return
        }
      }
      if (event.key === 'Escape') {
        setDrawPoints([])
        setMeasurePoints([])
        setActiveDrawDraft(null)
        setPendingTextPoint(null)
        setEditingTextEntity(null)
        setPendingRoomPolygon(null)
        setMarqueeBoxPx(null)
        setPlacingSkuId(null)
        setLinkSourceDeviceId(null)
        if (activeCadTool === 'calibrate') {
          cancelCalibration()
        } else {
          setActiveCadTool('select')
          clearSelection()
        }
        return
      }
      if (event.key === 'Enter' && !isTypingInInput(event.target) && drawPoints.length >= 2) {
        event.preventDefault()
        finishMultiPointDraw(drawPoints)
        return
      }
      if (
        (event.key === 'Delete' || event.key === 'Backspace') &&
        !isTypingInInput(event.target)
      ) {
        event.preventDefault()
        deleteSelectedEntities()
      }
    }

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        setSpacePressed(false)
        setIsPanning(false)
        panLastRef.current = null
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
    }
  }, [
    activeCadTool,
    calibrationPendingDistanceOpen,
    cancelCalibration,
    clearSelection,
    deleteSelectedEntities,
    drawPoints,
    finishMultiPointDraw,
    pendingRoomPolygon,
    pendingTextPoint,
    redo,
    saveNow,
    setActiveCadTool,
    setActiveDrawDraft,
    setLinkSourceDeviceId,
    setPlacingSkuId,
    undo
  ])

  // 计算经过 F3 对象捕捉 + F8 正交约束后的有效世界坐标点（mm）
  const resolveSnappedPoint = useCallback(
    (rawWorld: PointMm): { point: PointMm; snap: SnapResult | null } => {
      const visibleEntities = cadEntities.filter((e) => {
        const layer = layerMap.get(e.layerId)
        return layer ? layer.visible : true
      })

      const anchor = drawPoints.length > 0 ? drawPoints[drawPoints.length - 1] : null
      let workingPt = rawWorld
      if (orthoEnabled && anchor) {
        workingPt = applyOrthoConstraint(anchor, workingPt)
      }

      // 容差折算为屏幕约 12px 对应的毫米距离
      const toleranceMm = (12 / Math.max(0.05, viewport.scale)) * baseScaleMmPerPx
      const snap = findBestSnapPoint(workingPt, visibleEntities, {
        osnapEnabled,
        toleranceMm,
        anchorPoint: anchor,
        gridStepMm: 100
      })

      if (snap) {
        return { point: snap.point, snap }
      }
      return { point: workingPt, snap: null }
    },
    [baseScaleMmPerPx, cadEntities, drawPoints, layerMap, orthoEnabled, osnapEnabled, viewport.scale]
  )

  const getPointerScreenPx = (): { xPx: number; yPx: number } | null => {
    const pos = stageRef.current?.getPointerPosition()
    if (!pos) return null
    return { xPx: pos.x, yPx: pos.y }
  }

  // 滚轮 / 触控板双模式手势：鼠标模式滚轮缩放；触控板模式双指平移 + 双指捏合(Ctrl/⌘+滚轮)缩放
  const handleWheel = (event: Konva.KonvaEventObject<WheelEvent>) => {
    event.evt.preventDefault()
    const pointer = stageRef.current?.getPointerPosition()
    if (!pointer) return

    if (inputMode === 'trackpad') {
      if (event.evt.ctrlKey || event.evt.metaKey) {
        const factor = Math.min(1.35, Math.max(0.72, Math.exp(-event.evt.deltaY * 0.01)))
        const nextScale = Math.min(8, Math.max(0.004, viewport.scale * factor))
        const canvasPt = screenToCanvas({ xPx: pointer.x, yPx: pointer.y }, viewport)
        setViewport({
          scale: nextScale,
          offsetX: pointer.x - canvasPt.xPx * nextScale,
          offsetY: pointer.y - canvasPt.yPx * nextScale
        })
      } else {
        setViewport({
          ...viewport,
          offsetX: viewport.offsetX - event.evt.deltaX,
          offsetY: viewport.offsetY - event.evt.deltaY
        })
      }
      return
    }

    if (Math.abs(event.evt.deltaY) < 0.01) return
    const scaleBy = 1.14
    const oldScale = viewport.scale
    const direction = event.evt.deltaY > 0 ? -1 : 1
    const nextScale = Math.min(
      8,
      Math.max(0.004, direction > 0 ? oldScale * scaleBy : oldScale / scaleBy)
    )

    const canvasPt = screenToCanvas({ xPx: pointer.x, yPx: pointer.y }, viewport)
    setViewport({
      scale: nextScale,
      offsetX: pointer.x - canvasPt.xPx * nextScale,
      offsetY: pointer.y - canvasPt.yPx * nextScale
    })
  }

  // 画布内点击设备的统一逻辑：支持 Shift 追加多选、单选检查，或“点 A 连 B”控灯/智能联动/自动走线
  const handleDeviceClickInCanvas = useCallback(
    (clickedDevice: DeviceInstanceRecord, shiftKey = false) => {
      if (
        activeCadTool !== 'link_ctrl' &&
        activeCadTool !== 'link_smart' &&
        activeCadTool !== 'wire_power_auto' &&
        activeCadTool !== 'wire_weak_auto'
      ) {
        if (shiftKey && activeCadTool === 'select') {
          const exists = selectedDeviceIds.includes(clickedDevice.id)
          const nextDeviceIds = exists
            ? selectedDeviceIds.filter((id) => id !== clickedDevice.id)
            : [...selectedDeviceIds, clickedDevice.id]
          setMultiSelection(selectedEntityIds, nextDeviceIds, false)
        } else {
          setSelectedDeviceId(clickedDevice.id)
        }
        return
      }

      if (!linkSourceDeviceId) {
        setLinkSourceDeviceId(clickedDevice.id)
        setSelectedDeviceId(clickedDevice.id)
        setStatusMessage(
          `已选起点「${clickedDevice.deviceCode} ${clickedDevice.label}」，请继续点击目标设备完成连线`
        )
        return
      }

      if (linkSourceDeviceId === clickedDevice.id) {
        setLinkSourceDeviceId(null)
        setStatusMessage('已取消起点选择，请重新选择第一台设备')
        return
      }

      const sourceDevice = devices.find((d) => d.id === linkSourceDeviceId)
      if (!sourceDevice) {
        setLinkSourceDeviceId(null)
        return
      }

      if (activeCadTool === 'link_ctrl') {
        void createSwitchBinding({
          switchDeviceId: sourceDevice.id,
          targetDeviceId: clickedDevice.id,
          targetCircuitId: activeCircuitIdForWiring ?? undefined,
          gangIndex: 1,
          controlMode: 'single_way',
          arcOffsetMm: 350
        })
      } else if (activeCadTool === 'link_smart') {
        const preset = suggestSmartLinkagePreset(sourceDevice, clickedDevice)
        void createSmartLinkage({
          sourceDeviceId: sourceDevice.id,
          targetDeviceId: clickedDevice.id,
          linkageType: preset.linkageType,
          triggerEvent: preset.triggerEvent,
          actionDesc: preset.actionDesc
        })
      } else if (activeCadTool === 'wire_power_auto') {
        const pathPts = buildOrthogonalCablePath(
          { xMm: sourceDevice.positionXMm, yMm: sourceDevice.positionYMm },
          { xMm: clickedDevice.positionXMm, yMm: clickedDevice.positionYMm }
        )
        void createCableRun({
          circuitId: activeCircuitIdForWiring ?? undefined,
          fromDeviceId: sourceDevice.id,
          toDeviceId: clickedDevice.id,
          cableKind: 'power',
          cableSpec: activePowerCableSpec,
          points: pathPts
        })
      } else if (activeCadTool === 'wire_weak_auto') {
        const pathPts = buildOrthogonalCablePath(
          { xMm: sourceDevice.positionXMm, yMm: sourceDevice.positionYMm },
          { xMm: clickedDevice.positionXMm, yMm: clickedDevice.positionYMm }
        )
        void createCableRun({
          fromDeviceId: sourceDevice.id,
          toDeviceId: clickedDevice.id,
          cableKind: 'weak',
          cableSpec: activeWeakCableSpec,
          points: pathPts
        })
        if (
          sourceDevice.snapshot.category === 'network' ||
          sourceDevice.snapshot.category === 'gateway'
        ) {
          const usedPorts = networkLinks.filter((l) => l.uplinkDeviceId === sourceDevice.id).length
          void createNetworkLink({
            uplinkDeviceId: sourceDevice.id,
            downlinkDeviceId: clickedDevice.id,
            portLabel: `Port-${String(usedPorts + 1).padStart(2, '0')}`,
            poePowerW: clickedDevice.snapshot.poeWatts || 0,
            linkMedia: activeWeakCableSpec
          })
        }
      }

      setLinkSourceDeviceId(null)
    },
    [
      activeCadTool,
      activeCircuitIdForWiring,
      activePowerCableSpec,
      activeWeakCableSpec,
      createCableRun,
      createNetworkLink,
      createSmartLinkage,
      createSwitchBinding,
      devices,
      linkSourceDeviceId,
      networkLinks,
      setLinkSourceDeviceId,
      selectedDeviceIds,
      selectedEntityIds,
      setMultiSelection,
      setSelectedDeviceId,
      setStatusMessage
    ]
  )

  // 鼠标按下：处理抓手/右键/中键平移、直接左拖 CAD 框选、摆位或绘图点击
  const handleMouseDown = (event: Konva.KonvaEventObject<MouseEvent>) => {
    const screenPt = getPointerScreenPx()
    if (!screenPt) return
    setContextMenu(null)

    // 中键 或 Space+左键 或 抓手工具(H)+左键 进入画布平移
    if (
      event.evt.button === 1 ||
      (spacePressed && event.evt.button === 0) ||
      (activeCadTool === 'pan' && event.evt.button === 0)
    ) {
      setIsPanning(true)
      panLastRef.current = { x: event.evt.clientX, y: event.evt.clientY }
      return
    }

    // 右键按下：记录起点；若拖拽 >5px 则平稳平移画布（鼠标模式经典 CAD 拖图），原地短按则正常弹右键菜单
    if (event.evt.button === 2) {
      rightPanMovedRef.current = false
      rightPanRef.current = {
        startX: event.evt.clientX,
        startY: event.evt.clientY,
        lastX: event.evt.clientX,
        lastY: event.evt.clientY,
        moved: false
      }
      return
    }

    if (event.evt.button !== 0 || !activeProject) return

    const canvasPt = screenToCanvas(screenPt, viewport)
    const rawWorld = canvasToWorld(canvasPt, baseScaleMmPerPx)

    // 小白连续点选放置设备模式：点击任意画布位置直接落点放置
    if (placingSkuId) {
      const { point } = resolveSnappedPoint(rawWorld)
      void placeDeviceFromSku(placingSkuId, Math.round(point.xMm), Math.round(point.yMm))
      return
    }

    // 比例校准模式：直接记录逻辑像素点
    if (activeCadTool === 'calibrate') {
      pushCalibrationPointPx(canvasPt)
      return
    }

    // 实时激光测距尺 (M)：两次点击测直线/ΔX/ΔY，第三次点击开启新测量
    if (activeCadTool === 'measure') {
      const { point: snapped } = resolveSnappedPoint(rawWorld)
      if (measurePoints.length === 0 || measurePoints.length >= 2) {
        setMeasurePoints([snapped])
        setStatusMessage('测距起点已定，移动光标或点击第二点查看距离 (Esc 退出)')
      } else {
        const nextPair = [measurePoints[0], snapped]
        setMeasurePoints(nextPair)
        const dist = Math.round(distanceMm(measurePoints[0], snapped))
        const dx = Math.round(Math.abs(snapped.xMm - measurePoints[0].xMm))
        const dy = Math.round(Math.abs(snapped.yMm - measurePoints[0].yMm))
        setStatusMessage(`测距结果：斜距 ${dist} mm · ΔX ${dx} mm · ΔY ${dy} mm`)
      }
      return
    }

    // 选择工具：点击空白舞台后直接左键拖拽拉框多选（向右拖蓝框窗选，向左拖绿框交叉选，Shift 追加）
    if (activeCadTool === 'select') {
      if (event.target === event.target.getStage()) {
        setMarqueeBoxPx({
          startX: canvasPt.xPx,
          startY: canvasPt.yPx,
          endX: canvasPt.xPx,
          endY: canvasPt.yPx,
          shiftKey: Boolean(event.evt.shiftKey)
        })
      }
      return
    }

    // 校验当前目标图层是否被锁定
    const targetLayer = layerMap.get(activeLayerId)
    if (
      activeCadTool !== 'room' &&
      activeCadTool !== 'cable_power' &&
      activeCadTool !== 'cable_weak' &&
      activeCadTool !== 'pipe_cold' &&
      activeCadTool !== 'pipe_hot' &&
      activeCadTool !== 'pipe_drain' &&
      targetLayer?.locked
    ) {
      setStatusMessage(`当前绘图图层 ${targetLayer.code} 已锁定，请在左侧点击「全解锁」或解锁底图`)
      return
    }

    const { point } = resolveSnappedPoint(rawWorld)

    // 文字落点
    if (activeCadTool === 'text') {
      setEditingTextEntity(null)
      setPendingTextPoint(point)
      setPendingTextValue('')
      return
    }

    // 两点一次成图工具：直线 / 双线墙 / 矩形 / 尺寸标注
    if (
      activeCadTool === 'line' ||
      activeCadTool === 'wall' ||
      activeCadTool === 'rect' ||
      activeCadTool === 'dim'
    ) {
      if (drawPoints.length === 0) {
        setDrawPoints([point])
        setActiveDrawDraft({ anchor: point, cursor: point, tool: activeCadTool })
      } else {
        const start = drawPoints[0]
        if (distanceMm(start, point) < 1) return

        let geometry: CadEntityGeometry
        if (activeCadTool === 'rect') {
          geometry = {
            type: 'rect',
            xMm: Math.min(start.xMm, point.xMm),
            yMm: Math.min(start.yMm, point.yMm),
            widthMm: Math.abs(point.xMm - start.xMm),
            heightMm: Math.abs(point.yMm - start.yMm)
          }
        } else {
          geometry = {
            type: activeCadTool,
            start,
            end: point
          }
        }

        addCadEntities(
          [
            {
              floorId: activeFloorId,
              layerId: activeLayerId,
              entityType: activeCadTool,
              geometry,
              style: activeCadTool === 'wall' ? { wallThicknessMm } : {},
              source: 'manual'
            }
          ],
          activeCadTool === 'wall' ? '绘制双线墙体' : '绘制 CAD 图形'
        )
        setDrawPoints([])
        setActiveDrawDraft(null)
      }
      return
    }

    // 三点成弧（圆心 -> 起点 -> 终点）
    if (activeCadTool === 'arc') {
      if (drawPoints.length < 2) {
        setDrawPoints([...drawPoints, point])
      } else {
        const center = drawPoints[0]
        const pStart = drawPoints[1]
        const radiusMm = distanceMm(center, pStart)
        if (radiusMm >= 5) {
          const startAngleDeg =
            (Math.atan2(pStart.yMm - center.yMm, pStart.xMm - center.xMm) * 180) / Math.PI
          const endAngleDeg =
            (Math.atan2(point.yMm - center.yMm, point.xMm - center.xMm) * 180) / Math.PI
          addCadEntities(
            [
              {
                floorId: activeFloorId,
                layerId: activeLayerId,
                entityType: 'arc',
                geometry: {
                  type: 'arc',
                  center,
                  radiusMm,
                  startAngleDeg,
                  endAngleDeg
                },
                style: {},
                source: 'manual'
              }
            ],
            '绘制圆弧'
          )
        }
        setDrawPoints([])
      }
      return
    }

    // 多段线、房间多边形与强弱电及水管折线：连续追加顶点
    if (
      activeCadTool === 'polyline' ||
      activeCadTool === 'room' ||
      activeCadTool === 'cable_power' ||
      activeCadTool === 'cable_weak' ||
      activeCadTool === 'pipe_cold' ||
      activeCadTool === 'pipe_hot' ||
      activeCadTool === 'pipe_drain'
    ) {
      const isPipeOrCable =
        activeCadTool === 'cable_power' ||
        activeCadTool === 'cable_weak' ||
        activeCadTool === 'pipe_cold' ||
        activeCadTool === 'pipe_hot' ||
        activeCadTool === 'pipe_drain'
      // 穿管走线与给排水管默认按正交折线步进
      let nextPt = point
      if (isPipeOrCable && drawPoints.length > 0 && !osnapEnabled) {
        nextPt = applyOrthoConstraint(drawPoints[drawPoints.length - 1], point)
      }

      if (
        activeCadTool === 'room' &&
        drawPoints.length >= 3 &&
        distanceMm(drawPoints[0], nextPt) < 120
      ) {
        finishMultiPointDraw(drawPoints)
        return
      }

      const nextPts = [...drawPoints, nextPt]
      setDrawPoints(nextPts)
      setActiveDrawDraft({
        anchor: nextPt,
        cursor: nextPt,
        tool: activeCadTool
      })
    }
  }

  const handleMouseMove = (event: Konva.KonvaEventObject<MouseEvent>) => {
    if (rightPanRef.current) {
      const totalDist = Math.hypot(
        event.evt.clientX - rightPanRef.current.startX,
        event.evt.clientY - rightPanRef.current.startY
      )
      if (totalDist > 5) {
        rightPanRef.current.moved = true
        rightPanMovedRef.current = true
        if (!isPanning) setIsPanning(true)
      }
      if (rightPanRef.current.moved) {
        const dx = event.evt.clientX - rightPanRef.current.lastX
        const dy = event.evt.clientY - rightPanRef.current.lastY
        rightPanRef.current.lastX = event.evt.clientX
        rightPanRef.current.lastY = event.evt.clientY
        setViewport({
          ...viewport,
          offsetX: viewport.offsetX + dx,
          offsetY: viewport.offsetY + dy
        })
        return
      }
    }

    if (isPanning && panLastRef.current) {
      const dx = event.evt.clientX - panLastRef.current.x
      const dy = event.evt.clientY - panLastRef.current.y
      panLastRef.current = { x: event.evt.clientX, y: event.evt.clientY }
      setViewport({
        ...viewport,
        offsetX: viewport.offsetX + dx,
        offsetY: viewport.offsetY + dy
      })
      return
    }

    const screenPt = getPointerScreenPx()
    if (!screenPt) return
    const canvasPt = screenToCanvas(screenPt, viewport)
    const rawWorld = canvasToWorld(canvasPt, baseScaleMmPerPx)

    if (marqueeBoxPx) {
      setMarqueeBoxPx({
        ...marqueeBoxPx,
        endX: canvasPt.xPx,
        endY: canvasPt.yPx
      })
      scheduleCursorCoords(Math.round(rawWorld.xMm), Math.round(rawWorld.yMm))
      return
    }

    // 选择/抓手工具且非放点状态：仅同步底部光标读数，跳过全图捕捉点计算，彻底消除 mousemove 卡顿
    if (!placingSkuId && (activeCadTool === 'select' || activeCadTool === 'pan')) {
      if (activeSnap !== null) setActiveSnap(null)
      if (hoverPointMm !== null) setHoverPointMm(null)
      scheduleCursorCoords(Math.round(rawWorld.xMm), Math.round(rawWorld.yMm))
      return
    }

    const { point, snap } = resolveSnappedPoint(rawWorld)
    setHoverPointMm(point)
    setActiveSnap(snap)
    scheduleCursorCoords(Math.round(point.xMm), Math.round(point.yMm))

    if (
      drawPoints.length > 0 &&
      (activeCadTool === 'line' ||
        activeCadTool === 'wall' ||
        activeCadTool === 'dim' ||
        activeCadTool === 'polyline' ||
        activeCadTool === 'cable_power' ||
        activeCadTool === 'cable_weak' ||
        activeCadTool === 'pipe_cold' ||
        activeCadTool === 'pipe_hot' ||
        activeCadTool === 'pipe_drain')
    ) {
      setActiveDrawDraft({
        anchor: drawPoints[drawPoints.length - 1],
        cursor: point,
        tool: activeCadTool
      })
    }
  }

  const handleMouseUp = useCallback(() => {
    if (rightPanRef.current) {
      const didRightPan = rightPanRef.current.moved
      rightPanRef.current = null
      setIsPanning(false)
      if (didRightPan) {
        setTimeout(() => {
          rightPanMovedRef.current = false
        }, 80)
      }
    }

    if (isPanning) {
      setIsPanning(false)
      panLastRef.current = null
    }

    if (marqueeBoxPx) {
      const dragPx = Math.hypot(
        (marqueeBoxPx.endX - marqueeBoxPx.startX) * viewport.scale,
        (marqueeBoxPx.endY - marqueeBoxPx.startY) * viewport.scale
      )

      if (dragPx <= 4) {
        if (!marqueeBoxPx.shiftKey) {
          clearSelection()
        }
      } else {
        const mode = getMarqueeMode(marqueeBoxPx.startX, marqueeBoxPx.endX)
        const rectMm = {
          minX: Math.min(marqueeBoxPx.startX, marqueeBoxPx.endX) * baseScaleMmPerPx,
          maxX: Math.max(marqueeBoxPx.startX, marqueeBoxPx.endX) * baseScaleMmPerPx,
          minY: Math.min(marqueeBoxPx.startY, marqueeBoxPx.endY) * baseScaleMmPerPx,
          maxY: Math.max(marqueeBoxPx.startY, marqueeBoxPx.endY) * baseScaleMmPerPx
        }
        const lockedOrHiddenLayerIds = new Set<string>()
        for (const [layerId, layer] of layerMap.entries()) {
          if (!layer.visible || layer.locked) {
            lockedOrHiddenLayerIds.add(layerId)
          }
        }
        const { entityIds, deviceIds } = selectItemsInMarquee({
          entities: cadEntities,
          devices,
          lockedOrHiddenLayerIds,
          rect: rectMm,
          mode
        })
        setMultiSelection(entityIds, deviceIds, marqueeBoxPx.shiftKey)
        const modeLabel = mode === 'window' ? '窗选(全包含)' : '交叉选(接触即选)'
        setStatusMessage(
          `${modeLabel}：选中 ${deviceIds.length} 台设备 · ${entityIds.length} 个 CAD 图元`
        )
      }
      setMarqueeBoxPx(null)
    }
  }, [
    baseScaleMmPerPx,
    cadEntities,
    clearSelection,
    devices,
    isPanning,
    layerMap,
    marqueeBoxPx,
    setMultiSelection,
    setStatusMessage,
    viewport.scale
  ])

  // 防止指针拖出画布外部释放时卡在平移或框选状态
  useEffect(() => {
    window.addEventListener('mouseup', handleMouseUp)
    return () => window.removeEventListener('mouseup', handleMouseUp)
  }, [handleMouseUp])

  const handleDoubleClick = () => {
    if (
      (activeCadTool === 'polyline' ||
        activeCadTool === 'room' ||
        activeCadTool === 'cable_power' ||
        activeCadTool === 'cable_weak' ||
        activeCadTool === 'pipe_cold' ||
        activeCadTool === 'pipe_hot' ||
        activeCadTool === 'pipe_drain') &&
      drawPoints.length >= 2
    ) {
      // 双击前会触发两次 mousedown，若末尾顶点与前一顶点重合（<20mm）则去重
      const cleaned = [...drawPoints]
      while (
        cleaned.length >= 3 &&
        distanceMm(cleaned[cleaned.length - 1], cleaned[cleaned.length - 2]) < 20
      ) {
        cleaned.pop()
      }
      finishMultiPointDraw(cleaned)
    }
  }

  const handleEntityClick = (
    entity: CadEntityRecord,
    event: Konva.KonvaEventObject<MouseEvent>
  ) => {
    if (activeCadTool !== 'select') return
    event.cancelBubble = true
    const layer = layerMap.get(entity.layerId)
    if (layer?.locked) {
      setStatusMessage(`图层 ${layer.code} 已锁定`)
      return
    }
    if (event.evt.shiftKey) {
      const exists = selectedEntityIds.includes(entity.id)
      const nextEntities = exists
        ? selectedEntityIds.filter((id) => id !== entity.id)
        : [...selectedEntityIds, entity.id]
      setMultiSelection(nextEntities, selectedDeviceIds, false)
    } else {
      setSelectedEntityIds([entity.id])
    }
  }

  const handleCommitText = (event: React.FormEvent) => {
    event.preventDefault()
    if (!pendingTextValue.trim()) {
      setPendingTextPoint(null)
      setEditingTextEntity(null)
      return
    }
    if (editingTextEntity && editingTextEntity.geometry.type === 'text') {
      updateSingleEntity(
        editingTextEntity,
        {
          ...editingTextEntity,
          geometry: {
            ...editingTextEntity.geometry,
            text: pendingTextValue.trim()
          },
          style: {
            ...editingTextEntity.style,
            fontSizeMm: pendingTextSizeMm,
            colorHex: pendingTextColor
          },
          updatedAt: new Date().toISOString()
        },
        '修改工程文字标注'
      )
      setEditingTextEntity(null)
      setPendingTextPoint(null)
      setPendingTextValue('')
      return
    }
    if (!pendingTextPoint || !activeFloorId || !activeLayerId) {
      setPendingTextPoint(null)
      return
    }
    addCadEntities(
      [
        {
          floorId: activeFloorId,
          layerId: activeLayerId,
          entityType: 'text',
          geometry: {
            type: 'text',
            position: pendingTextPoint,
            text: pendingTextValue.trim(),
            rotationDeg: 0
          },
          style: { fontSizeMm: pendingTextSizeMm, colorHex: pendingTextColor },
          source: 'manual'
        }
      ],
      '添加工程文字标注'
    )
    setPendingTextPoint(null)
    setPendingTextValue('')
  }

  const handleCommitRoom = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!pendingRoomPolygon || !pendingRoomName.trim()) return
    await createRoom({
      name: pendingRoomName.trim(),
      roomType: pendingRoomType || 'general',
      polygon: pendingRoomPolygon,
      fillColorHex: '#0EA5E9'
    })
    setPendingRoomPolygon(null)
    setActiveCadTool('select')
  }

  const handleCommitCalibration = async (event: React.FormEvent) => {
    event.preventDefault()
    const mm = Number(knownDistanceInput)
    if (!Number.isFinite(mm) || mm <= 0) return
    await applyCalibrationDistance(mm)
  }

  // 将 mm 坐标转为 Konva 逻辑像素坐标（仅除以 baseScaleMmPerPx）
  const toPx = useCallback(
    (pt: PointMm) => {
      const c = worldToCanvas(pt, baseScaleMmPerPx)
      return [c.xPx, c.yPx]
    },
    [baseScaleMmPerPx]
  )

  // 从左侧产品库拖入画布放置设备
  const handleDropSku = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (!activeProject || workMode === '3d') return
    const skuId = event.dataTransfer.getData('application/x-smarthome-sku')
    if (!skuId || !containerRef.current) return

    const rect = containerRef.current.getBoundingClientRect()
    const screenPt = {
      xPx: event.clientX - rect.left,
      yPx: event.clientY - rect.top
    }
    const worldPt = screenToWorld(screenPt, baseScaleMmPerPx, viewport)
    void placeDeviceFromSku(skuId, Math.round(worldPt.xMm), Math.round(worldPt.yMm))
  }

  return (
    <main
      ref={containerRef}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDropSku}
      onContextMenu={(e) => e.preventDefault()}
      className={`relative flex-1 overflow-hidden ${
        gridVisible ? 'cad-grid-surface' : 'bg-cad-bg'
      } ${
        spacePressed || isPanning || activeCadTool === 'pan'
          ? isPanning
            ? 'cursor-grabbing'
            : 'cursor-grab'
          : placingSkuId || activeCadTool !== 'select'
            ? 'cursor-crosshair'
            : 'cursor-default'
      }`}
    >
      {/* Figma / tldraw 风格分离式玻璃拟态画布 HUD（告别顶部单排拥挤换行） */}
      {activeProject && workMode !== '3d' && (
        <>
          {/* 左上悬浮胶囊：视角切换 + 标注显隐 + 导入底图 */}
          <div className="glass-hud pointer-events-auto absolute left-3 top-3 z-20 flex items-center gap-1 rounded-full p-1">
            {(
              [
                { id: 'layout', label: '总点位图' },
                { id: 'lighting_ctrl', label: '灯光控制' },
                { id: 'network_weak', label: '网络弱电' }
              ] as Array<{ id: DrawingPerspective; label: string }>
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setDrawingPerspective(p.id)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                  drawingPerspective === p.id
                    ? 'bg-cad-accent text-slate-950 font-semibold shadow-sm'
                    : 'text-cad-muted hover:text-cad-text'
                }`}
              >
                {p.label}
              </button>
            ))}

            <div className="mx-0.5 h-3.5 w-px bg-cad-border" />

            <button
              type="button"
              onClick={cycleAnnotationDisplayMode}
              className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] transition ${
                annotationDisplayMode === 'full'
                  ? 'bg-sky-500/20 text-sky-300'
                  : annotationDisplayMode === 'compact'
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'text-cad-muted hover:text-cad-text'
              }`}
              title="循环切换：完整施工标注 / 仅显示编号 / 暂时隐藏"
            >
              <HardHat className="h-3 w-3" />
              <span>
                {annotationDisplayMode === 'full'
                  ? '标注:全显'
                  : annotationDisplayMode === 'compact'
                    ? '标注:精简'
                    : '标注:隐藏'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-cad-text transition hover:bg-cad-panelAlt hover:text-cad-accent"
              title="导入 PNG / JPG / SVG / 多页 PDF / DXF 底图"
            >
              <FileUp className="h-3 w-3 text-cad-accent" />
              <span>导入底图</span>
            </button>
          </div>

          {/* 左侧边缘极简竖向工具坞（框选 / 抓手拖图 / 连线 / 水管 / 文字 / 一键布线 / 识墙 / 校准） */}
          <div className="glass-hud pointer-events-auto absolute left-3 top-1/2 z-20 flex -translate-y-1/2 flex-col items-center gap-1 rounded-2xl p-1.5">
            <HudDockBtn
              active={activeCadTool === 'select' && !placingSkuId}
              icon={<MousePointer className="h-4 w-4" />}
              label="选择与 CAD 框选 (V / Esc)：右拖蓝框窗选，左拖绿框交叉选"
              onClick={() => {
                setPlacingSkuId(null)
                setActiveCadTool('select')
              }}
            />
            <HudDockBtn
              active={activeCadTool === 'pan' && !placingSkuId}
              icon={<Hand className="h-4 w-4" />}
              label="抓手自由拖图 (H)：按住左键平移动画布（也可直接右键按住拖动）"
              onClick={() => {
                setPlacingSkuId(null)
                setActiveCadTool('pan')
              }}
            />
            <HudDockBtn
              active={activeCadTool === 'link_ctrl'}
              accent="amber"
              icon={<Lightbulb className="h-4 w-4" />}
              label="控灯连线（点开关→点灯）"
              onClick={() => setActiveCadTool('link_ctrl')}
            />
            <HudDockBtn
              active={activeCadTool === 'link_smart'}
              accent="fuchsia"
              icon={<Sparkles className="h-4 w-4" />}
              label="智能联动（点传感/门锁→目标）"
              onClick={() => setActiveCadTool('link_smart')}
            />
            <HudDockBtn
              active={activeCadTool === 'wire_power_auto'}
              accent="rose"
              icon={<Cable className="h-4 w-4" />}
              label="强电走线（点起点→终点）"
              onClick={() => setActiveCadTool('wire_power_auto')}
            />
            <HudDockBtn
              active={activeCadTool === 'wire_weak_auto'}
              accent="emerald"
              icon={<Network className="h-4 w-4" />}
              label="弱电走线（点弱电箱→终端）"
              onClick={() => setActiveCadTool('wire_weak_auto')}
            />
            <HudDockBtn
              active={
                activeCadTool === 'pipe_cold' ||
                activeCadTool === 'pipe_hot' ||
                activeCadTool === 'pipe_drain'
              }
              accent="cyan"
              icon={<Droplet className="h-4 w-4" />}
              label="布置冷/热/排水管"
              onClick={() => setActiveCadTool('pipe_cold')}
            />
            <HudDockBtn
              active={activeCadTool === 'text'}
              accent="cyan"
              icon={<Type className="h-4 w-4" />}
              label="点击图纸添加文字标注 (T)"
              onClick={() => setActiveCadTool('text')}
            />

            <div className="my-0.5 h-px w-5 bg-cad-border" />

            <HudDockBtn
              accent="cyan"
              icon={<Wand2 className="h-4 w-4" />}
              label="一键全屋强弱电与冷热水管自动走线"
              onClick={() => void autoGenerateFloorWiring('all')}
            />
            <HudDockBtn
              accent="emerald"
              icon={<Layers className="h-4 w-4" />}
              label="智能识别 CAD 图纸墙体转 3D 白模"
              onClick={() => void recognizeWallsOnFloor()}
            />
            <HudDockBtn
              active={activeCadTool === 'measure'}
              accent="cyan"
              icon={<Ruler className="h-4 w-4" />}
              label="实时激光测距尺 (M)"
              onClick={() => setActiveCadTool('measure')}
            />
            <HudDockBtn
              active={activeCadTool === 'calibrate'}
              accent="amber"
              disabled={drawings.length === 0}
              icon={<SlidersHorizontal className="h-4 w-4" />}
              label="两点比例校准"
              onClick={() => setActiveCadTool('calibrate')}
            />
          </div>

          {/* 若当前选了水管工具，展开冷/热/排水三态快捷切换胶囊 */}
          {(activeCadTool === 'pipe_cold' ||
            activeCadTool === 'pipe_hot' ||
            activeCadTool === 'pipe_drain') && (
            <div className="glass-hud animate-float-up pointer-events-auto absolute left-14 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-1 rounded-xl p-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setActiveCadTool('pipe_cold')}
                className={`rounded-lg px-2.5 py-1 text-left transition ${
                  activeCadTool === 'pipe_cold'
                    ? 'bg-sky-500/25 text-sky-300 font-semibold'
                    : 'text-cad-muted hover:text-cad-text'
                }`}
              >
                💧 冷水给水管 (PPR DN20)
              </button>
              <button
                type="button"
                onClick={() => setActiveCadTool('pipe_hot')}
                className={`rounded-lg px-2.5 py-1 text-left transition ${
                  activeCadTool === 'pipe_hot'
                    ? 'bg-orange-500/25 text-orange-300 font-semibold'
                    : 'text-cad-muted hover:text-cad-text'
                }`}
              >
                🔥 热水保温管 (PPR DN20)
              </button>
              <button
                type="button"
                onClick={() => setActiveCadTool('pipe_drain')}
                className={`rounded-lg px-2.5 py-1 text-left transition ${
                  activeCadTool === 'pipe_drain'
                    ? 'bg-lime-500/25 text-lime-300 font-semibold'
                    : 'text-cad-muted hover:text-cad-text'
                }`}
              >
                🌊 排水管 (PVC DN50)
              </button>
            </div>
          )}
        </>
      )}

      {/* 连续点选放置设备的醒目提示条 */}
      {activeProject && workMode !== '3d' && placingSkuId && (() => {
        const placingItem = catalogItems.find((c) => c.skuId === placingSkuId)
        return (
          <div className="glass-hud animate-float-up pointer-events-auto absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border-cad-accent/50 px-4 py-1.5 text-xs text-cad-text">
            <span className="h-2 w-2 animate-pulse rounded-full bg-cad-accent" />
            <span>
              正在连续摆位：<strong>{placingItem?.modelName ?? '智能设备'}</strong>（直接点击图纸放置，右键或 Esc 结束）
            </span>
            <button
              type="button"
              onClick={() => setPlacingSkuId(null)}
              className="rounded-full bg-cad-panelAlt px-2.5 py-0.5 text-[11px] text-cad-muted transition hover:text-cad-text"
            >
              完成摆位
            </button>
          </div>
        )
      })()}

      {/* 未打开项目时的现代工作台首页 Dashboard */}
      {!activeProject && <WelcomeDashboard />}

      {/* 3D 实时白模光照视口（按需懒加载 Three.js / React Three Fiber，SSOT 零偏移） */}
      {activeProject && workMode === '3d' && (
        <div className="relative z-10 h-full w-full">
          <Suspense
            fallback={
              <div className="flex h-full w-full items-center justify-center bg-cad-bg text-xs text-cad-muted">
                正在按需加载 Three.js 3D 实时白模与光影引擎（首次切换仅加载一次）...
              </div>
            }
          >
            <LazyScene3DViewport />
          </Suspense>
        </div>
      )}

      {/* 2D 双模式（CAD 制图 / 智能展示）核心 Konva Stage */}
      {activeProject && workMode !== '3d' && (
        <Stage
          ref={stageRef}
          width={stageSize.width}
          height={stageSize.height}
          scaleX={viewport.scale}
          scaleY={viewport.scale}
          x={viewport.offsetX}
          y={viewport.offsetY}
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onDblClick={handleDoubleClick}
          onContextMenu={(e) => {
            e.evt.preventDefault()
            if (rightPanMovedRef.current) {
              rightPanMovedRef.current = false
              return
            }
            if (!containerRef.current) return
            const rect = containerRef.current.getBoundingClientRect()
            setContextMenu({
              x: Math.min(rect.width - 210, Math.max(8, e.evt.clientX - rect.left)),
              y: Math.min(rect.height - 320, Math.max(8, e.evt.clientY - rect.top)),
              deviceId: null
            })
          }}
        >
          {/* 第 1 层：底图渲染层（PNG / JPG / SVG / PDF / 只读参考 DXF） */}
          <Layer listening={false}>
            {underlayItems.map((item) => {
              const offsetX = item.drawing.originOffsetXMm / baseScaleMmPerPx
              const offsetY = item.drawing.originOffsetYMm / baseScaleMmPerPx
              const ratio = item.drawing.scaleMmPerPx / baseScaleMmPerPx

              if (item.imageElement) {
                return (
                  <KonvaImage
                    key={item.drawing.id}
                    image={item.imageElement}
                    x={offsetX}
                    y={offsetY}
                    scaleX={ratio}
                    scaleY={ratio}
                    opacity={workMode === 'cad' ? item.drawing.opacity * 0.65 : item.drawing.opacity}
                  />
                )
              }

              if (item.referenceDxfEntities && item.referenceDxfEntities.length > 0) {
                const refEntities = item.referenceDxfEntities
                return (
                  <Shape
                    key={item.drawing.id}
                    opacity={item.drawing.opacity * 0.88}
                    perfectDrawEnabled={false}
                    sceneFunc={(ctx) => {
                      drawBatchCadVectors(
                        ctx._context,
                        refEntities,
                        baseScaleMmPerPx,
                        viewport.scale,
                        theme
                      )
                    }}
                  />
                )
              }

              return null
            })}
          </Layer>

          {/* 第 2 层：房间功能分区层（智能展示模式下彩色填充，CAD 模式下淡线轮廓） */}
          <Layer listening={false}>
            {rooms.map((room) => {
              const flatPts = room.polygon.flatMap(toPx)
              const centerX =
                room.polygon.reduce((sum, p) => sum + p.xMm, 0) /
                Math.max(1, room.polygon.length) /
                baseScaleMmPerPx
              const centerY =
                room.polygon.reduce((sum, p) => sum + p.yMm, 0) /
                Math.max(1, room.polygon.length) /
                baseScaleMmPerPx

              return (
                <Group key={room.id}>
                  <Line
                    points={flatPts}
                    closed
                    fill={workMode === 'design' ? `${room.fillColorHex}33` : undefined}
                    stroke={workMode === 'design' ? room.fillColorHex : '#475569'}
                    strokeWidth={1.2 / viewport.scale}
                    dash={workMode === 'cad' ? [8 / viewport.scale, 6 / viewport.scale] : undefined}
                  />
                  <KonvaText
                    x={centerX - 60 / viewport.scale}
                    y={centerY - 12 / viewport.scale}
                    text={`${room.name}\n${room.areaSqm.toFixed(1)} m²`}
                    fontSize={12 / viewport.scale}
                    fill={theme === 'dark' ? '#CBD5E1' : '#0F172A'}
                    align="center"
                    width={120 / viewport.scale}
                  />
                </Group>
              )
            })}
          </Layer>

          {/* 第 3 层：SSOT CAD 可编辑矢量图元层（大批量导入图元自动走高速批量绘制，保持 60FPS） */}
          <Layer>
            {batchEditableEntities.length > 0 && (
              <Shape
                listening={false}
                perfectDrawEnabled={false}
                sceneFunc={(ctx) => {
                  const visibleItems = batchEditableEntities
                    .filter((ent) => {
                      const layer = layerMap.get(ent.layerId)
                      return layer ? layer.visible : true
                    })
                    .map((ent) => ({
                      entityType: ent.entityType,
                      geometry: ent.geometry,
                      style: ent.style,
                      layerColorHex: layerMap.get(ent.layerId)?.colorHex
                    }))
                  drawBatchCadVectors(
                    ctx._context,
                    visibleItems,
                    baseScaleMmPerPx,
                    viewport.scale,
                    theme,
                    workMode
                  )
                }}
              />
            )}
            {interactiveEntities.map((entity) => {
              const layer = layerMap.get(entity.layerId)
              if (layer && !layer.visible) return null

              const isSelected = selectedEntityIds.includes(entity.id)
              const baseColor = normalizeStrokeForTheme(
                entity.style.colorHex ??
                  layer?.colorHex ??
                  (theme === 'dark' ? '#E2E8F0' : '#0F172A'),
                theme
              )
              const strokeColor = isSelected ? '#38BDF8' : baseColor
              const dash =
                layer?.lineType === 'DASHED'
                  ? [8 / viewport.scale, 6 / viewport.scale]
                  : undefined
              const isDraggable = activeCadTool === 'select' && !layer?.locked
              const g = entity.geometry

              const makeDragProps = (baseX = 0, baseY = 0) => ({
                draggable: isDraggable,
                onClick: (e: Konva.KonvaEventObject<MouseEvent>) => handleEntityClick(entity, e),
                onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => {
                  const dxPx = e.target.x() - baseX
                  const dyPx = e.target.y() - baseY
                  e.target.position({ x: baseX, y: baseY })
                  const dxMm = dxPx * baseScaleMmPerPx
                  const dyMm = dyPx * baseScaleMmPerPx
                  if (Math.abs(dxMm) > 0.5 || Math.abs(dyMm) > 0.5) {
                    const moveIds = isSelected ? selectedEntityIds : [entity.id]
                    moveEntitiesByDelta(moveIds, dxMm, dyMm)
                  }
                }
              })
              const commonDragProps = makeDragProps()

              if (g.type === 'line') {
                return (
                  <Line
                    key={entity.id}
                    {...commonDragProps}
                    points={[...toPx(g.start), ...toPx(g.end)]}
                    stroke={strokeColor}
                    strokeWidth={(isSelected ? 2.4 : 1.5) / viewport.scale}
                    hitStrokeWidth={12 / viewport.scale}
                    dash={dash}
                  />
                )
              }

              if (g.type === 'wall') {
                const thickness = entity.style.wallThicknessMm ?? 240
                const poly = computeWallPolygon(g.start, g.end, thickness)
                if (poly.length < 4) return null
                return (
                  <Line
                    key={entity.id}
                    {...commonDragProps}
                    points={poly.flatMap(toPx)}
                    closed
                    fill={
                      workMode === 'design'
                        ? theme === 'dark'
                          ? '#475569'
                          : '#334155'
                        : isSelected
                          ? 'rgba(56, 189, 248, 0.2)'
                          : 'rgba(148, 163, 184, 0.14)'
                    }
                    stroke={strokeColor}
                    strokeWidth={(isSelected ? 2.2 : 1.5) / viewport.scale}
                  />
                )
              }

              if (g.type === 'polyline') {
                return (
                  <Line
                    key={entity.id}
                    {...commonDragProps}
                    points={g.points.flatMap(toPx)}
                    closed={g.closed}
                    stroke={strokeColor}
                    strokeWidth={(isSelected ? 2.4 : 1.5) / viewport.scale}
                    hitStrokeWidth={12 / viewport.scale}
                    dash={dash}
                  />
                )
              }

              if (g.type === 'rect') {
                const topLeft = worldToCanvas({ xMm: g.xMm, yMm: g.yMm }, baseScaleMmPerPx)
                return (
                  <Rect
                    key={entity.id}
                    {...makeDragProps(topLeft.xPx, topLeft.yPx)}
                    x={topLeft.xPx}
                    y={topLeft.yPx}
                    width={g.widthMm / baseScaleMmPerPx}
                    height={g.heightMm / baseScaleMmPerPx}
                    stroke={strokeColor}
                    strokeWidth={(isSelected ? 2.4 : 1.5) / viewport.scale}
                  />
                )
              }

              if (g.type === 'arc') {
                const centerPx = worldToCanvas(g.center, baseScaleMmPerPx)
                const rawSweep = g.endAngleDeg - g.startAngleDeg
                const angle = rawSweep <= 0 ? rawSweep + 360 : rawSweep
                return (
                  <Arc
                    key={entity.id}
                    {...makeDragProps(centerPx.xPx, centerPx.yPx)}
                    x={centerPx.xPx}
                    y={centerPx.yPx}
                    innerRadius={g.radiusMm / baseScaleMmPerPx}
                    outerRadius={g.radiusMm / baseScaleMmPerPx}
                    angle={angle >= 360 ? 359.9 : angle}
                    rotation={g.startAngleDeg}
                    stroke={strokeColor}
                    strokeWidth={(isSelected ? 2.4 : 1.5) / viewport.scale}
                    hitStrokeWidth={12 / viewport.scale}
                  />
                )
              }

              if (g.type === 'dim') {
                const [x1, y1] = toPx(g.start)
                const [x2, y2] = toPx(g.end)
                const lenMm = Math.round(distanceMm(g.start, g.end))
                const midX = (x1 + x2) / 2
                const midY = (y1 + y2) / 2
                return (
                  <Group key={entity.id} {...commonDragProps}>
                    <Line
                      points={[x1, y1, x2, y2]}
                      stroke={strokeColor}
                      strokeWidth={1.3 / viewport.scale}
                    />
                    <Circle
                      x={x1}
                      y={y1}
                      radius={3 / viewport.scale}
                      fill={strokeColor}
                    />
                    <Circle
                      x={x2}
                      y={y2}
                      radius={3 / viewport.scale}
                      fill={strokeColor}
                    />
                    <KonvaText
                      x={midX - 45 / viewport.scale}
                      y={midY - 16 / viewport.scale}
                      text={`${lenMm} mm`}
                      fontSize={12 / viewport.scale}
                      fontFamily="monospace"
                      fill={isSelected ? '#38BDF8' : theme === 'dark' ? '#FBBF24' : '#B45309'}
                      width={90 / viewport.scale}
                      align="center"
                    />
                  </Group>
                )
              }

              if (g.type === 'text') {
                const [tx, ty] = toPx(g.position)
                const fontSizePx = (entity.style.fontSizeMm ?? 220) / baseScaleMmPerPx
                return (
                  <KonvaText
                    key={entity.id}
                    {...makeDragProps(tx, ty)}
                    x={tx}
                    y={ty}
                    text={g.text}
                    rotation={g.rotationDeg}
                    fontSize={Math.max(10 / viewport.scale, fontSizePx)}
                    fill={strokeColor}
                    onDblClick={(e) => {
                      e.cancelBubble = true
                      setEditingTextEntity(entity)
                      setPendingTextPoint(g.position)
                      setPendingTextValue(g.text)
                      setPendingTextSizeMm(entity.style.fontSizeMm ?? 220)
                      setPendingTextColor(
                        entity.style.colorHex ?? (theme === 'dark' ? '#F8FAFC' : '#0F172A')
                      )
                    }}
                  />
                )
              }

              return null
            })}
          </Layer>

          {/* 第 3.5 层：智能展示模式下的 2D 灯光光束角光斑投影层 */}
          {workMode === 'design' && beamPreviewVisible && (
            <Layer listening={false}>
              {devices.map((device) => (
                <LightFootprintNode
                  key={`light-${device.id}`}
                  device={device}
                  scaleMmPerPx={baseScaleMmPerPx}
                />
              ))}
            </Layer>
          )}

          {/* 第 3.6 层：强弱电及水路管线 (E-POWER / E-WEAK / P-WATER)、控制弧线 (E-CTRL) 与联动（支持单点击选中与高亮关联） */}
          <Layer>
            {/* 1. 强电 / 弱电 / 冷水 / 热水 / 排水 正交实线（支持单击直接选中查看/改规格） */}
            {cableRuns.map((run) => {
              const isWater = run.cableKind.startsWith('water_')
              const showCable =
                drawingPerspective === 'layout' ||
                (drawingPerspective === 'lighting_ctrl' && run.cableKind === 'power') ||
                (drawingPerspective === 'network_weak' && run.cableKind === 'weak') ||
                isWater
              if (!showCable || run.points.length < 2) return null

              const strokeColor =
                run.cableKind === 'weak'
                  ? '#34D399'
                  : run.cableKind === 'water_cold'
                    ? '#38BDF8'
                    : run.cableKind === 'water_hot'
                      ? '#F97316'
                      : run.cableKind === 'water_drain'
                        ? '#A3E635'
                        : '#F87171'
              const midPt = run.points[Math.floor(run.points.length / 2)]
              const [mx, my] = toPx(midPt)
              const conduitRule = describeConduitRule(run.cableSpec, run.cableKind)
              const isDirectSelected = selectedCableRunId === run.id
              const isTopologyLinked = selectedDeviceConnections.cableIds.has(run.id)
              const isActive = isDirectSelected || isTopologyLinked
              const dimOthers =
                selectedDeviceConnections.hasActiveHighlight && !isActive
              const showLabel =
                isActive || annotationDisplayMode === 'full'

              const labelStr = isWater
                ? `${run.cableSpec} (${conduitRule.conduitSpec}) · ${(run.purchaseLengthMm / 1000).toFixed(0)}m`
                : `${run.cableSpec} · ${conduitRule.conduitSpec}(1管${conduitRule.wiresPerConduit}线) · ${(run.purchaseLengthMm / 1000).toFixed(0)}m`

              return (
                <Group
                  key={`cable-${run.id}`}
                  opacity={dimOthers ? 0.2 : 1}
                  onClick={(e) => {
                    e.cancelBubble = true
                    setSelectedCableRunId(run.id)
                  }}
                >
                  {isActive && (
                    <Line
                      points={run.points.flatMap(toPx)}
                      stroke={theme === 'dark' ? '#FFFFFF' : '#0F172A'}
                      opacity={0.45}
                      strokeWidth={6 / viewport.scale}
                    />
                  )}
                  <Line
                    points={run.points.flatMap(toPx)}
                    stroke={strokeColor}
                    strokeWidth={(isActive ? 3.2 : 1.8) / viewport.scale}
                    hitStrokeWidth={14 / viewport.scale}
                    dash={run.cableKind === 'water_drain' ? [8 / viewport.scale, 4 / viewport.scale] : undefined}
                  />
                  {showLabel && (
                    <KonvaText
                      listening={false}
                      x={mx + 6 / viewport.scale}
                      y={my - 14 / viewport.scale}
                      text={labelStr}
                      fontSize={(isActive ? 11 : 9.5) / viewport.scale}
                      fontStyle={isActive ? 'bold' : 'normal'}
                      fontFamily="monospace"
                      fill={isActive ? (theme === 'dark' ? '#FFFFFF' : '#0F172A') : strokeColor}
                    />
                  )}
                </Group>
              )
            })}

            {/* 2. 开关逻辑控制弧形细虚线 (E-CTRL) */}
            {(drawingPerspective === 'layout' || drawingPerspective === 'lighting_ctrl') &&
              switchBindings.map((binding) => {
                const swDev = devices.find((d) => d.id === binding.switchDeviceId)
                if (!swDev) return null

                const targetDevices = binding.targetDeviceId
                  ? devices.filter((d) => d.id === binding.targetDeviceId)
                  : []
                if (targetDevices.length === 0) return null

                const circuit = circuits.find((c) => c.id === binding.targetCircuitId)
                const arcColor = circuit?.colorHex ?? '#A78BFA'
                const isActive = selectedDeviceConnections.bindingIds.has(binding.id)
                const dimOthers =
                  selectedDeviceConnections.hasActiveHighlight && !isActive
                const showLabel = isActive || annotationDisplayMode === 'full'

                return targetDevices.map((tgt) => {
                  const curve = computeControlArcCurve(
                    { xMm: swDev.positionXMm, yMm: swDev.positionYMm },
                    { xMm: tgt.positionXMm, yMm: tgt.positionYMm },
                    binding.arcOffsetMm
                  )
                  const midSample =
                    curve.sampledPoints[Math.floor(curve.sampledPoints.length / 2)]
                  const [lx, ly] = toPx(midSample)

                  return (
                    <Group
                      key={`ctrl-${binding.id}-${tgt.id}`}
                      opacity={dimOthers ? 0.18 : 1}
                    >
                      <Line
                        listening={false}
                        points={curve.sampledPoints.flatMap(toPx)}
                        stroke={isActive ? (theme === 'dark' ? '#FDE047' : '#7C3AED') : arcColor}
                        strokeWidth={(isActive ? 2.8 : 1.5) / viewport.scale}
                        dash={[6 / viewport.scale, 5 / viewport.scale]}
                      />
                      {showLabel && (
                        <KonvaText
                          listening={false}
                          x={lx - 24 / viewport.scale}
                          y={ly - 12 / viewport.scale}
                          text={`K${binding.gangIndex}${circuit ? `·${circuit.circuitCode}` : ''}→${tgt.deviceCode}`}
                          fontSize={(isActive ? 11 : 9.5) / viewport.scale}
                          fontStyle={isActive ? 'bold' : 'normal'}
                          fontFamily="monospace"
                          fill={isActive ? (theme === 'dark' ? '#FDE047' : '#7C3AED') : arcColor}
                        />
                      )}
                    </Group>
                  )
                })
              })}

            {/* 3. 网络端口与 PoE 供电链路 */}
            {(drawingPerspective === 'layout' || drawingPerspective === 'network_weak') &&
              networkLinks.map((link) => {
                const uplink = devices.find((d) => d.id === link.uplinkDeviceId)
                const downlink = devices.find((d) => d.id === link.downlinkDeviceId)
                if (!uplink || !downlink) return null

                const p1 = { xMm: uplink.positionXMm, yMm: uplink.positionYMm }
                const p2 = { xMm: downlink.positionXMm, yMm: downlink.positionYMm }
                const corner = { xMm: p2.xMm, yMm: p1.yMm }
                const [cx, cy] = toPx(corner)
                const isActive = selectedDeviceConnections.netLinkIds.has(link.id)
                const dimOthers =
                  selectedDeviceConnections.hasActiveHighlight && !isActive
                const showLabel = isActive || annotationDisplayMode === 'full'

                return (
                  <Group key={`net-${link.id}`} opacity={dimOthers ? 0.18 : 1}>
                    <Line
                      listening={false}
                      points={[...toPx(p1), cx, cy, ...toPx(p2)]}
                      stroke={isActive ? '#6EE7B7' : '#34D399'}
                      strokeWidth={(isActive ? 2.8 : 1.6) / viewport.scale}
                    />
                    {showLabel && (
                      <KonvaText
                        listening={false}
                        x={cx + 6 / viewport.scale}
                        y={cy - 12 / viewport.scale}
                        text={`${link.portLabel}${link.poePowerW > 0 ? ` · ${link.poePowerW}W` : ''}`}
                        fontSize={(isActive ? 11 : 9.5) / viewport.scale}
                        fontFamily="monospace"
                        fill="#34D399"
                      />
                    )}
                  </Group>
                )
              })}

            {/* 4. 智能家居联动关联弧线 */}
            {(drawingPerspective === 'layout' || drawingPerspective === 'lighting_ctrl') &&
              smartLinkages.map((linkage, index) => {
                const src = devices.find((d) => d.id === linkage.sourceDeviceId)
                const tgt = devices.find((d) => d.id === linkage.targetDeviceId)
                if (!src || !tgt) return null

                const offset = (index % 2 === 0 ? 1 : -1) * (420 + (index % 3) * 140)
                const curve = computeControlArcCurve(
                  { xMm: src.positionXMm, yMm: src.positionYMm },
                  { xMm: tgt.positionXMm, yMm: tgt.positionYMm },
                  offset
                )
                const midSample = curve.sampledPoints[Math.floor(curve.sampledPoints.length / 2)]
                const [mx, my] = toPx(midSample)
                const isActive = selectedDeviceConnections.linkageIds.has(linkage.id)
                const dimOthers =
                  selectedDeviceConnections.hasActiveHighlight && !isActive
                const showLabel = isActive || annotationDisplayMode === 'full'

                return (
                  <Group key={`smart-${linkage.id}`} opacity={dimOthers ? 0.18 : 1}>
                    <Line
                      listening={false}
                      points={curve.sampledPoints.flatMap(toPx)}
                      stroke={
                        isActive
                          ? theme === 'dark'
                            ? '#F5D0FE'
                            : '#9333EA'
                          : theme === 'dark'
                            ? '#E879F9'
                            : '#A21CAF'
                      }
                      strokeWidth={(isActive ? 2.8 : 1.6) / viewport.scale}
                      dash={[4 / viewport.scale, 4 / viewport.scale]}
                    />
                    {showLabel && (
                      <KonvaText
                        listening={false}
                        x={mx - 48 / viewport.scale}
                        y={my - 12 / viewport.scale}
                        text={`✨ ${linkage.actionDesc}`}
                        fontSize={(isActive ? 11 : 9.5) / viewport.scale}
                        fill={theme === 'dark' ? '#F0ABFC' : '#9333EA'}
                      />
                    )}
                  </Group>
                )
              })}
          </Layer>

          {/* 第 3.8 层：双模式共享 SSOT 智能设备符号层 */}
          <Layer>
            {devices.map((device) => {
              const devLayer = device.layerId ? layerMap.get(device.layerId) : undefined
              if (devLayer && !devLayer.visible) return null
              return (
                <DeviceSymbolNode
                  key={device.id}
                  device={device}
                  workMode={workMode}
                  theme={theme}
                  scaleMmPerPx={baseScaleMmPerPx}
                  viewportScale={viewport.scale}
                  selected={
                    selectedDeviceId === device.id || selectedDeviceIds.includes(device.id)
                  }
                  isRelatedToSelected={selectedDeviceConnections.peerDeviceIds.has(device.id)}
                  isLinkSource={linkSourceDeviceId === device.id}
                  annotationDisplayMode={annotationDisplayMode}
                  workerAnnotationVisible={workerAnnotationVisible}
                  relationLines={deviceRelationMap.get(device.id)}
                  draggable={activeCadTool === 'select' && !placingSkuId && !devLayer?.locked}
                  onSelect={(shiftKey) => {
                    if (placingSkuId) return
                    handleDeviceClickInCanvas(device, shiftKey)
                  }}
                  onContextMenu={(e) => {
                    if (rightPanMovedRef.current) {
                      rightPanMovedRef.current = false
                      return
                    }
                    setSelectedDeviceId(device.id)
                    if (!containerRef.current) return
                    const rect = containerRef.current.getBoundingClientRect()
                    setContextMenu({
                      x: Math.min(rect.width - 210, Math.max(8, e.evt.clientX - rect.left)),
                      y: Math.min(rect.height - 340, Math.max(8, e.evt.clientY - rect.top)),
                      deviceId: device.id
                    })
                  }}
                  onDragEndMm={(nextXMm, nextYMm) => {
                    void updateDevice({
                      deviceId: device.id,
                      positionXMm: nextXMm,
                      positionYMm: nextYMm
                    })
                  }}
                />
              )
            })}
          </Layer>

          {/* 第 4 层：动态绘制预览、捕捉标记（F3）、比例校准点与框选框 */}
          <Layer listening={false}>
            {/* 绘制中草稿图形 */}
            {drawPoints.length > 0 && hoverPointMm && (
              <Group>
                {(activeCadTool === 'line' || activeCadTool === 'dim') && (
                  <Line
                    points={[...toPx(drawPoints[0]), ...toPx(hoverPointMm)]}
                    stroke="#38BDF8"
                    strokeWidth={1.6 / viewport.scale}
                    dash={[6 / viewport.scale, 4 / viewport.scale]}
                  />
                )}

                {activeCadTool === 'wall' && (() => {
                  const poly = computeWallPolygon(drawPoints[0], hoverPointMm, wallThicknessMm)
                  if (poly.length < 4) return null
                  return (
                    <Line
                      points={poly.flatMap(toPx)}
                      closed
                      fill="rgba(56, 189, 248, 0.2)"
                      stroke="#38BDF8"
                      strokeWidth={1.5 / viewport.scale}
                    />
                  )
                })()}

                {activeCadTool === 'rect' && (
                  <Rect
                    x={Math.min(drawPoints[0].xMm, hoverPointMm.xMm) / baseScaleMmPerPx}
                    y={Math.min(drawPoints[0].yMm, hoverPointMm.yMm) / baseScaleMmPerPx}
                    width={Math.abs(hoverPointMm.xMm - drawPoints[0].xMm) / baseScaleMmPerPx}
                    height={Math.abs(hoverPointMm.yMm - drawPoints[0].yMm) / baseScaleMmPerPx}
                    stroke="#38BDF8"
                    strokeWidth={1.5 / viewport.scale}
                    dash={[6 / viewport.scale, 4 / viewport.scale]}
                  />
                )}

                {(activeCadTool === 'polyline' ||
                  activeCadTool === 'room' ||
                  activeCadTool === 'cable_power' ||
                  activeCadTool === 'cable_weak' ||
                  activeCadTool === 'pipe_cold' ||
                  activeCadTool === 'pipe_hot' ||
                  activeCadTool === 'pipe_drain') && (
                  <Line
                    points={[...drawPoints, hoverPointMm].flatMap(toPx)}
                    stroke={
                      activeCadTool === 'room'
                        ? '#22C55E'
                        : activeCadTool === 'cable_power'
                          ? '#F87171'
                          : activeCadTool === 'cable_weak'
                            ? '#34D399'
                            : activeCadTool === 'pipe_cold'
                              ? '#38BDF8'
                              : activeCadTool === 'pipe_hot'
                                ? '#F97316'
                                : activeCadTool === 'pipe_drain'
                                  ? '#A3E635'
                                  : '#38BDF8'
                    }
                    strokeWidth={1.6 / viewport.scale}
                    dash={[6 / viewport.scale, 4 / viewport.scale]}
                  />
                )}

                {activeCadTool === 'arc' && drawPoints.length === 1 && (
                  <Line
                    points={[...toPx(drawPoints[0]), ...toPx(hoverPointMm)]}
                    stroke="#38BDF8"
                    strokeWidth={1.2 / viewport.scale}
                    dash={[4 / viewport.scale, 4 / viewport.scale]}
                  />
                )}

                {activeCadTool === 'arc' && drawPoints.length === 2 && (() => {
                  const center = drawPoints[0]
                  const r = distanceMm(center, drawPoints[1])
                  const startDeg =
                    (Math.atan2(drawPoints[1].yMm - center.yMm, drawPoints[1].xMm - center.xMm) *
                      180) /
                    Math.PI
                  const endDeg =
                    (Math.atan2(hoverPointMm.yMm - center.yMm, hoverPointMm.xMm - center.xMm) *
                      180) /
                    Math.PI
                  const sweep = endDeg - startDeg <= 0 ? endDeg - startDeg + 360 : endDeg - startDeg
                  const cPx = worldToCanvas(center, baseScaleMmPerPx)
                  return (
                    <Arc
                      x={cPx.xPx}
                      y={cPx.yPx}
                      innerRadius={r / baseScaleMmPerPx}
                      outerRadius={r / baseScaleMmPerPx}
                      angle={sweep}
                      rotation={startDeg}
                      stroke="#38BDF8"
                      strokeWidth={1.6 / viewport.scale}
                    />
                  )
                })()}

                {/* 实时长度提示浮标 */}
                {(() => {
                  const anchor = drawPoints[drawPoints.length - 1]
                  const len = Math.round(distanceMm(anchor, hoverPointMm))
                  const [hx, hy] = toPx(hoverPointMm)
                  return (
                    <KonvaText
                      x={hx + 12 / viewport.scale}
                      y={hy - 20 / viewport.scale}
                      text={`${len} mm`}
                      fontSize={12 / viewport.scale}
                      fontFamily="monospace"
                      fill="#38BDF8"
                    />
                  )
                })()}
              </Group>
            )}

            {/* F3 对象捕捉高亮靶标 */}
            {activeSnap && (() => {
              const [sx, sy] = toPx(activeSnap.point)
              const boxSize = 10 / viewport.scale
              return (
                <Group>
                  <Rect
                    x={sx - boxSize / 2}
                    y={sy - boxSize / 2}
                    width={boxSize}
                    height={boxSize}
                    stroke="#F59E0B"
                    strokeWidth={1.8 / viewport.scale}
                  />
                  <KonvaText
                    x={sx + 8 / viewport.scale}
                    y={sy + 8 / viewport.scale}
                    text={activeSnap.label}
                    fontSize={11 / viewport.scale}
                    fill="#F59E0B"
                  />
                </Group>
              )
            })()}

            {/* 两点比例校准辅助线与端点标记 */}
            {calibrationStepPointsPx.map((pt, idx) => (
              <Circle
                key={idx}
                x={pt.xPx}
                y={pt.yPx}
                radius={6 / viewport.scale}
                fill="#F59E0B"
                stroke="#0F1115"
                strokeWidth={1.5 / viewport.scale}
              />
            ))}
            {calibrationStepPointsPx.length === 2 && (
              <Line
                points={[
                  calibrationStepPointsPx[0].xPx,
                  calibrationStepPointsPx[0].yPx,
                  calibrationStepPointsPx[1].xPx,
                  calibrationStepPointsPx[1].yPx
                ]}
                stroke="#F59E0B"
                strokeWidth={2 / viewport.scale}
                dash={[6 / viewport.scale, 4 / viewport.scale]}
              />
            )}

            {/* 实时激光测距尺 (M) 动态虚线与斜距/ΔX/ΔY 读数 */}
            {activeCadTool === 'measure' &&
              measurePoints.length >= 1 &&
              (() => {
                const startPt = measurePoints[0]
                const endPt = measurePoints[1] ?? hoverPointMm
                if (!endPt) return null
                const [x1, y1] = toPx(startPt)
                const [x2, y2] = toPx(endPt)
                const dist = Math.round(distanceMm(startPt, endPt))
                const dx = Math.round(Math.abs(endPt.xMm - startPt.xMm))
                const dy = Math.round(Math.abs(endPt.yMm - startPt.yMm))
                const midX = (x1 + x2) / 2
                const midY = (y1 + y2) / 2
                return (
                  <Group>
                    <Line
                      points={[x1, y1, x2, y2]}
                      stroke="#38BDF8"
                      strokeWidth={2 / viewport.scale}
                      dash={[6 / viewport.scale, 4 / viewport.scale]}
                    />
                    <Circle x={x1} y={y1} radius={4 / viewport.scale} fill="#38BDF8" />
                    <Circle x={x2} y={y2} radius={4 / viewport.scale} fill="#38BDF8" />
                    <KonvaText
                      x={midX + 8 / viewport.scale}
                      y={midY - 18 / viewport.scale}
                      text={`斜距 ${dist}mm (ΔX:${dx} ΔY:${dy})`}
                      fontSize={12 / viewport.scale}
                      fontStyle="bold"
                      fontFamily="monospace"
                      fill={theme === 'dark' ? '#38BDF8' : '#0284C7'}
                    />
                  </Group>
                )
              })()}

            {/* CAD 经典双色框选矩形（左→右蓝色窗选全包含；右→左绿色交叉选接触即选） */}
            {marqueeBoxPx &&
              (Math.abs(marqueeBoxPx.endX - marqueeBoxPx.startX) * viewport.scale > 4 ||
                Math.abs(marqueeBoxPx.endY - marqueeBoxPx.startY) * viewport.scale > 4) && (() => {
                const mode = getMarqueeMode(marqueeBoxPx.startX, marqueeBoxPx.endX)
                const isWindow = mode === 'window'
                const rx = Math.min(marqueeBoxPx.startX, marqueeBoxPx.endX)
                const ry = Math.min(marqueeBoxPx.startY, marqueeBoxPx.endY)
                const rw = Math.abs(marqueeBoxPx.endX - marqueeBoxPx.startX)
                const rh = Math.abs(marqueeBoxPx.endY - marqueeBoxPx.startY)
                const strokeColor = isWindow ? '#38BDF8' : '#10B981'
                const fillColor = isWindow
                  ? 'rgba(56, 189, 248, 0.14)'
                  : 'rgba(16, 185, 129, 0.14)'
                return (
                  <Group>
                    <Rect
                      x={rx}
                      y={ry}
                      width={rw}
                      height={rh}
                      fill={fillColor}
                      stroke={strokeColor}
                      strokeWidth={1.2 / viewport.scale}
                      dash={isWindow ? undefined : [6 / viewport.scale, 4 / viewport.scale]}
                    />
                    <KonvaText
                      x={rx + 4 / viewport.scale}
                      y={ry - 16 / viewport.scale}
                      text={isWindow ? '窗选 · 全包含' : '交叉选 · 接触即选'}
                      fontSize={11 / viewport.scale}
                      fontFamily="sans-serif"
                      fill={strokeColor}
                    />
                  </Group>
                )
              })()}
          </Layer>
        </Stage>
      )}

      {/* 工程文字输入 / 修改小浮窗（支持字号/颜色选择与一键常用施工备注） */}
      {pendingTextPoint && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 backdrop-blur-sm">
          <form
            onSubmit={handleCommitText}
            className="glass-modal animate-modal-in w-96 rounded-xl p-4 text-xs"
          >
            <div className="mb-2 font-semibold text-cad-text">
              {editingTextEntity ? '修改工程文字标注' : '输入工程文字标注'}
            </div>
            <input
              type="text"
              autoFocus
              required
              value={pendingTextValue}
              onChange={(e) => setPendingTextValue(e.target.value)}
              placeholder="例如：主卧双控开关预留位 / 冷水左热右冷"
              className="mb-2.5 w-full rounded border border-cad-border bg-cad-bg px-3 py-1.5 text-xs text-cad-text focus:border-cad-accent focus:outline-none"
            />
            <div className="mb-2.5 flex flex-wrap gap-1">
              {['左热右冷150mm', '强弱电间距≥300mm', '预留零线86深盒', '吊顶检修口'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setPendingTextValue(preset)}
                  className="rounded border border-cad-border bg-cad-panelAlt px-1.5 py-0.5 text-[10px] text-cad-muted hover:text-cad-text"
                >
                  {preset}
                </button>
              ))}
            </div>
            <div className="mb-3 grid grid-cols-2 gap-2">
              <label className="block text-[10px] text-cad-muted">
                字号高度 (mm)
                <select
                  value={pendingTextSizeMm}
                  onChange={(e) => setPendingTextSizeMm(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-cad-border bg-cad-bg px-2 py-1 text-xs text-cad-text"
                >
                  <option value={140}>小号 140mm</option>
                  <option value={220}>标准 220mm</option>
                  <option value={350}>大号 350mm</option>
                  <option value={500}>标题 500mm</option>
                </select>
              </label>
              <label className="block text-[10px] text-cad-muted">
                文字颜色
                <select
                  value={pendingTextColor}
                  onChange={(e) => setPendingTextColor(e.target.value)}
                  className="mt-1 w-full rounded border border-cad-border bg-cad-bg px-2 py-1 text-xs text-cad-text"
                >
                  <option value="#F8FAFC">亮白 (通用)</option>
                  <option value="#38BDF8">天蓝 (水路/说明)</option>
                  <option value="#FBBF24">琥珀黄 (重点提醒)</option>
                  <option value="#F87171">警示红 (强电禁止)</option>
                  <option value="#34D399">翠绿 (弱电/智能)</option>
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPendingTextPoint(null)
                  setEditingTextEntity(null)
                }}
                className="rounded border border-cad-border px-3 py-1 text-cad-muted"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded bg-cad-accent px-3 py-1 font-semibold text-slate-950"
              >
                {editingTextEntity ? '保存修改' : '确定放置'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 房间命名与功能类型确认小浮窗 */}
      {pendingRoomPolygon && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 backdrop-blur-sm">
          <form
            onSubmit={handleCommitRoom}
            className="glass-modal animate-modal-in w-80 rounded-xl p-4 text-xs"
          >
            <div className="mb-2 font-semibold text-cad-text">保存房间分区与功能类型</div>
            <input
              type="text"
              autoFocus
              required
              value={pendingRoomName}
              onChange={(e) => setPendingRoomName(e.target.value)}
              placeholder="如：主客厅 / 主卧 / 厨房"
              className="mb-2.5 w-full rounded border border-cad-border bg-cad-bg px-3 py-1.5 text-xs text-cad-text focus:border-cad-accent focus:outline-none"
            />
            <select
              value={pendingRoomType}
              onChange={(e) => setPendingRoomType(e.target.value)}
              className="mb-3 w-full rounded border border-cad-border bg-cad-bg px-2 py-1.5 text-xs text-cad-text"
            >
              {ROOM_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingRoomPolygon(null)}
                className="rounded border border-cad-border px-3 py-1 text-cad-muted"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded bg-cad-accent px-3 py-1 font-semibold text-slate-950"
              >
                创建房间
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 比例校准实际毫米输入弹窗 */}
      {calibrationPendingDistanceOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 backdrop-blur-sm">
          <form
            onSubmit={handleCommitCalibration}
            className="glass-modal animate-modal-in w-80 rounded-xl p-4 text-xs"
          >
            <div className="mb-1 font-semibold text-cad-text">两点比例校准</div>
            <p className="mb-3 text-[11px] text-cad-muted">
              请输入刚才在底图上选取的两点之间的真实建筑尺寸（单位：毫米 mm，如门洞 900、墙长 4200）。
            </p>
            <div className="mb-3 flex items-center gap-2">
              <input
                type="number"
                autoFocus
                required
                min={1}
                step={1}
                value={knownDistanceInput}
                onChange={(e) => setKnownDistanceInput(e.target.value)}
                className="flex-1 rounded border border-cad-border bg-cad-bg px-3 py-1.5 font-mono text-xs text-cad-text focus:border-cad-accent focus:outline-none"
              />
              <span className="font-mono text-cad-muted">mm</span>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={cancelCalibration}
                className="flex items-center gap-1 rounded border border-cad-border px-3 py-1 text-cad-muted"
              >
                <X className="h-3.5 w-3.5" />
                <span>取消</span>
              </button>
              <button
                type="submit"
                className="flex items-center gap-1 rounded bg-cad-accent px-3 py-1 font-semibold text-slate-950"
              >
                <Check className="h-3.5 w-3.5" />
                <span>应用校准</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 框选多设备 / 多 CAD 图元时的底部批量操作胶囊 */}
      {activeProject &&
        workMode !== '3d' &&
        !selectedDeviceId &&
        !selectedCableRunId &&
        (selectedDeviceIds.length > 1 || selectedEntityIds.length > 0) && (
          <div className="glass-hud animate-float-up pointer-events-auto absolute bottom-3 left-1/2 z-20 flex flex-wrap items-center gap-1.5 rounded-full border-cad-accent/50 px-3.5 py-1.5 text-[11px]">
            <span className="font-mono font-semibold text-cad-accent">
              已框选 {selectedDeviceIds.length} 设备 · {selectedEntityIds.length} 图元
            </span>
            {selectedDeviceIds.length >= 2 && (
              <>
                <span className="h-3.5 w-[1px] bg-cad-border/80" />
                <button
                  type="button"
                  onClick={() => void alignSelectedDevices('centerY')}
                  className="rounded-full p-1 text-cad-text hover:bg-cad-panelAlt"
                  title="水平对齐居中 (统一 Y 坐标，如墙面一排开关)"
                >
                  <AlignCenterHorizontal className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void alignSelectedDevices('centerX')}
                  className="rounded-full p-1 text-cad-text hover:bg-cad-panelAlt"
                  title="垂直对齐居中 (统一 X 坐标)"
                >
                  <AlignCenterVertical className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void alignSelectedDevices('left')}
                  className="rounded-full p-1 text-cad-text hover:bg-cad-panelAlt"
                  title="左对齐"
                >
                  <AlignLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void alignSelectedDevices('top')}
                  className="rounded-full p-1 text-cad-text hover:bg-cad-panelAlt"
                  title="上对齐"
                >
                  <AlignStartVertical className="h-3.5 w-3.5" />
                </button>
                {selectedDeviceIds.length >= 3 && (
                  <>
                    <button
                      type="button"
                      onClick={() => void alignSelectedDevices('distributeX')}
                      className="rounded-full px-1.5 py-0.5 text-[10px] text-cad-text hover:bg-cad-panelAlt"
                      title="水平等距分布 (筒灯阵列/排插均匀间隔)"
                    >
                      水平均分
                    </button>
                    <button
                      type="button"
                      onClick={() => void alignSelectedDevices('distributeY')}
                      className="rounded-full px-1.5 py-0.5 text-[10px] text-cad-text hover:bg-cad-panelAlt"
                      title="垂直等距分布"
                    >
                      垂直均分
                    </button>
                  </>
                )}
              </>
            )}
            {selectedDeviceIds.length > 0 && (
              <>
                <span className="h-3.5 w-[1px] bg-cad-border/80" />
                <button
                  type="button"
                  onClick={() => {
                    selectedDeviceIds.forEach((id) => {
                      void rotateDevice(id, 90)
                    })
                  }}
                  className="flex items-center gap-1 rounded-full px-2 py-0.5 text-cad-text hover:bg-cad-panelAlt"
                  title="将框选中的全部设备顺时针旋转 90°"
                >
                  <RotateCw className="h-3 w-3" />
                  <span>批量+90°</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const input = window.prompt('统一设置框选设备安装高度 (mm)：', '1300')
                    if (input === null) return
                    const val = Number(input)
                    if (!Number.isNaN(val) && val >= 0) {
                      void batchSetSelectedDevicesHeight(Math.round(val))
                    }
                  }}
                  className="rounded-full px-2 py-0.5 text-cad-text hover:bg-cad-panelAlt"
                  title="统一修改框选设备的安装高度 (mm)"
                >
                  统一高度
                </button>
                <button
                  type="button"
                  onClick={() => void batchDeleteSelectedDevices()}
                  className="flex items-center gap-1 rounded-full px-2 py-0.5 text-cad-danger hover:bg-cad-danger/15"
                  title="批量删除框选的设备及关联图元"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>批量删除</span>
                </button>
              </>
            )}
            {selectedEntityIds.length > 0 && selectedDeviceIds.length === 0 && (
              <button
                type="button"
                onClick={() => deleteSelectedEntities()}
                className="flex items-center gap-1 rounded-full px-2 py-0.5 text-cad-danger hover:bg-cad-danger/15"
              >
                <Trash2 className="h-3 w-3" />
                <span>删除图元</span>
              </button>
            )}
            <button
              type="button"
              onClick={clearSelection}
              className="rounded-full px-2 py-0.5 text-cad-muted hover:bg-cad-panelAlt hover:text-cad-text"
            >
              清空选区
            </button>
          </div>
        )}

      {/* 选中单段走线/水管的底部快捷胶囊 */}
      {activeProject && workMode !== '3d' && !selectedDeviceId && selectedCableRunId && (() => {
        const selRun = cableRuns.find((c) => c.id === selectedCableRunId)
        if (!selRun) return null
        return (
          <div className="glass-hud animate-float-up pointer-events-auto absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border-cyan-500/50 px-3.5 py-1.5 text-[11px]">
            <span className="font-mono font-semibold text-cyan-300">
              {selRun.cableSpec} · 约{(selRun.purchaseLengthMm / 1000).toFixed(1)}m
            </span>
            <span className="text-cad-muted">（可在右侧面板修改规格/回路与实测长）</span>
            <button
              type="button"
              onClick={() => void deleteCableRun(selRun.id)}
              className="flex items-center gap-1 rounded-full px-2 py-0.5 text-cad-danger hover:bg-cad-danger/15"
            >
              <Trash2 className="h-3 w-3" />
              <span>删除</span>
            </button>
          </div>
        )
      })()}

      {/* 选中设备时的桌面底部浮动快捷操作条（无需背快捷键，旋转/复制/连线/删除一键操作） */}
      {activeProject && workMode !== '3d' && selectedDeviceId && (() => {
        const sel = devices.find((d) => d.id === selectedDeviceId)
        if (!sel) return null
        return (
          <div className="glass-hud animate-float-up pointer-events-auto absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full border-cad-accent/50 px-3 py-1.5 text-[11px]">
            <span className="mr-1 font-mono font-semibold text-cad-accent">
              {sel.deviceCode} ({sel.rotationDeg}°)
            </span>
            <button
              type="button"
              onClick={() => void rotateDevice(sel.id, -45)}
              className="flex items-center gap-1 rounded-full px-2 py-0.5 text-cad-text hover:bg-cad-panelAlt"
              title="逆时针旋转 45°"
            >
              <RotateCcw className="h-3 w-3" />
              <span>-45°</span>
            </button>
            <button
              type="button"
              onClick={() => void rotateDevice(sel.id, 90)}
              className="flex items-center gap-1 rounded-full px-2 py-0.5 text-cad-text hover:bg-cad-panelAlt"
              title="顺时针旋转 90°"
            >
              <RotateCw className="h-3 w-3" />
              <span>+90°</span>
            </button>
            <button
              type="button"
              onClick={() => void rotateDevice(sel.id, 180)}
              className="rounded-full px-2 py-0.5 text-cad-text hover:bg-cad-panelAlt"
              title="掉头 180°"
            >
              180°
            </button>
            <div className="h-3 w-px bg-cad-border" />
            <button
              type="button"
              onClick={() => void duplicateDevice(sel.id)}
              className="flex items-center gap-1 rounded-full px-2 py-0.5 text-cad-text hover:bg-cad-panelAlt"
              title="在旁边再复制放置 1 个相同设备"
            >
              <Copy className="h-3 w-3" />
              <span>复制</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveCadTool('link_ctrl')
                setLinkSourceDeviceId(sel.id)
                setStatusMessage(`已选控灯起点 ${sel.deviceCode}，请点选要控制的灯具`)
              }}
              className="flex items-center gap-1 rounded-full px-2 py-0.5 text-amber-300 hover:bg-amber-500/15"
            >
              <Lightbulb className="h-3 w-3" />
              <span>控灯</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveCadTool('link_smart')
                setLinkSourceDeviceId(sel.id)
                setStatusMessage(`已选智能联动起点 ${sel.deviceCode}，请点选目标设备`)
              }}
              className="flex items-center gap-1 rounded-full px-2 py-0.5 text-fuchsia-300 hover:bg-fuchsia-500/15"
            >
              <Sparkles className="h-3 w-3" />
              <span>联动</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveCadTool('wire_power_auto')
                setLinkSourceDeviceId(sel.id)
                setStatusMessage(`已选强电走线起点 ${sel.deviceCode}，请点选下一台设备`)
              }}
              className="flex items-center gap-1 rounded-full px-2 py-0.5 text-red-300 hover:bg-red-500/15"
            >
              <Cable className="h-3 w-3" />
              <span>强电线</span>
            </button>
            <button
              type="button"
              onClick={() => void requestDeleteDevice(sel.id)}
              className="flex items-center gap-1 rounded-full px-2 py-0.5 text-cad-danger hover:bg-cad-danger/15"
            >
              <Trash2 className="h-3 w-3" />
              <span>删除</span>
            </button>
          </div>
        )
      })()}

      {/* 桌面右键功能菜单（支持设备专属菜单与空白画布快捷菜单） */}
      {contextMenu && (
        <div
          className="fixed inset-0 z-50"
          onClick={() => setContextMenu(null)}
          onContextMenu={(e) => {
            e.preventDefault()
            setContextMenu(null)
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              left: (containerRef.current?.getBoundingClientRect().left ?? 0) + contextMenu.x,
              top: (containerRef.current?.getBoundingClientRect().top ?? 0) + contextMenu.y
            }}
            className="glass-modal animate-modal-in fixed w-52 rounded-xl p-1.5 text-xs"
          >
            {contextMenu.deviceId ? (() => {
              const target = devices.find((d) => d.id === contextMenu.deviceId)
              if (!target) return null
              return (
                <>
                  <div className="mb-1 border-b border-cad-border px-2 py-1 font-mono text-[11px] font-semibold text-cad-accent">
                    {target.deviceCode} · {target.label}
                  </div>
                  <MenuBtn
                    icon={<RotateCw className="h-3.5 w-3.5" />}
                    label="顺时针旋转 90°"
                    onClick={() => {
                      void rotateDevice(target.id, 90)
                      setContextMenu(null)
                    }}
                  />
                  <MenuBtn
                    icon={<RotateCw className="h-3.5 w-3.5" />}
                    label="顺时针微调 45°"
                    onClick={() => {
                      void rotateDevice(target.id, 45)
                      setContextMenu(null)
                    }}
                  />
                  <MenuBtn
                    icon={<RotateCcw className="h-3.5 w-3.5" />}
                    label="逆时针旋转 90°"
                    onClick={() => {
                      void rotateDevice(target.id, -90)
                      setContextMenu(null)
                    }}
                  />
                  <MenuBtn
                    icon={<Copy className="h-3.5 w-3.5" />}
                    label="复制摆放 1 个同类设备"
                    onClick={() => {
                      void duplicateDevice(target.id)
                      setContextMenu(null)
                    }}
                  />
                  <div className="my-1 border-t border-cad-border" />
                  <MenuBtn
                    icon={<Lightbulb className="h-3.5 w-3.5 text-amber-400" />}
                    label="从它开始：控灯连线"
                    onClick={() => {
                      setActiveCadTool('link_ctrl')
                      setLinkSourceDeviceId(target.id)
                      setContextMenu(null)
                    }}
                  />
                  <MenuBtn
                    icon={<Sparkles className="h-3.5 w-3.5 text-fuchsia-400" />}
                    label="从它开始：智能联动"
                    onClick={() => {
                      setActiveCadTool('link_smart')
                      setLinkSourceDeviceId(target.id)
                      setContextMenu(null)
                    }}
                  />
                  <MenuBtn
                    icon={<Cable className="h-3.5 w-3.5 text-red-400" />}
                    label="从它开始：拉强电穿管线"
                    onClick={() => {
                      setActiveCadTool('wire_power_auto')
                      setLinkSourceDeviceId(target.id)
                      setContextMenu(null)
                    }}
                  />
                  <MenuBtn
                    icon={<Network className="h-3.5 w-3.5 text-emerald-400" />}
                    label="从它开始：拉弱电网线"
                    onClick={() => {
                      setActiveCadTool('wire_weak_auto')
                      setLinkSourceDeviceId(target.id)
                      setContextMenu(null)
                    }}
                  />
                  <div className="my-1 border-t border-cad-border" />
                  <MenuBtn
                    icon={<Trash2 className="h-3.5 w-3.5 text-cad-danger" />}
                    label="删除此设备"
                    danger
                    onClick={() => {
                      void requestDeleteDevice(target.id)
                      setContextMenu(null)
                    }}
                  />
                </>
              )
            })() : (
              <>
                <div className="mb-1 border-b border-cad-border px-2 py-1 text-[11px] font-semibold text-cad-muted">
                  画布快捷操作菜单
                </div>
                {(placingSkuId || linkSourceDeviceId || activeCadTool !== 'select') && (
                  <MenuBtn
                    icon={<MousePointer className="h-3.5 w-3.5 text-cad-accent" />}
                    label="退出当前操作（回选择）"
                    onClick={() => {
                      setPlacingSkuId(null)
                      setLinkSourceDeviceId(null)
                      setActiveCadTool('select')
                      setDrawPoints([])
                      setActiveDrawDraft(null)
                      setContextMenu(null)
                    }}
                  />
                )}
                {lastPlacedSkuId && (
                  <MenuBtn
                    icon={<Plus className="h-3.5 w-3.5 text-cad-accent" />}
                    label="继续放置上次选择的设备"
                    onClick={() => {
                      setPlacingSkuId(lastPlacedSkuId)
                      setContextMenu(null)
                    }}
                  />
                )}
                <MenuBtn
                  icon={<FileUp className="h-3.5 w-3.5 text-cad-accent" />}
                  label="导入户型图 / CAD 图纸"
                  onClick={() => {
                    setImportModalOpen(true)
                    setContextMenu(null)
                  }}
                />
                <MenuBtn
                  icon={<Maximize2 className="h-3.5 w-3.5" />}
                  label="缩放居中适配全图"
                  onClick={() => {
                    resetViewportFit(stageSize.width, stageSize.height, referenceDxfBoundsMm)
                    setContextMenu(null)
                  }}
                />
                <MenuBtn
                  icon={<Wand2 className="h-3.5 w-3.5 text-cad-accent" />}
                  label="一键全屋强弱电自动走线"
                  onClick={() => {
                    void autoGenerateFloorWiring('all')
                    setContextMenu(null)
                  }}
                />
                <MenuBtn
                  icon={<Type className="h-3.5 w-3.5 text-sky-400" />}
                  label="点击图纸添加文字标注"
                  onClick={() => {
                    setActiveCadTool('text')
                    setContextMenu(null)
                  }}
                />
                <MenuBtn
                  icon={<Droplet className="h-3.5 w-3.5 text-cyan-400" />}
                  label="绘制冷水/热水/排水管"
                  onClick={() => {
                    setActiveCadTool('pipe_cold')
                    setContextMenu(null)
                  }}
                />
                <MenuBtn
                  icon={<Layers className="h-3.5 w-3.5 text-sky-300" />}
                  label="智能识别 CAD 墙体转 3D"
                  onClick={() => {
                    void recognizeWallsOnFloor()
                    setContextMenu(null)
                  }}
                />
                <MenuBtn
                  icon={<ClipboardList className="h-3.5 w-3.5 text-emerald-400" />}
                  label="查看材料与开槽算量清单"
                  onClick={() => {
                    setBomModalOpen(true)
                    setContextMenu(null)
                  }}
                />
                <MenuBtn
                  icon={<HardHat className="h-3.5 w-3.5 text-sky-400" />}
                  label={`切换标注显示（当前:${
                    annotationDisplayMode === 'full'
                      ? '全显'
                      : annotationDisplayMode === 'compact'
                        ? '精简'
                        : '已隐藏'
                  }）`}
                  onClick={() => {
                    cycleAnnotationDisplayMode()
                    setContextMenu(null)
                  }}
                />
                <div className="my-1 border-t border-cad-border" />
                {canUndo && (
                  <MenuBtn
                    icon={<Undo2 className="h-3.5 w-3.5" />}
                    label="撤销上一步绘图"
                    onClick={() => {
                      undo()
                      setContextMenu(null)
                    }}
                  />
                )}
                {canRedo && (
                  <MenuBtn
                    icon={<RotateCw className="h-3.5 w-3.5" />}
                    label="重做上一步绘图"
                    onClick={() => {
                      redo()
                      setContextMenu(null)
                    }}
                  />
                )}
              </>
            )}
          </div>
        </div>
      )}
    </main>
  )
}

const MenuBtn: React.FC<{
  icon: React.ReactNode
  label: string
  danger?: boolean
  onClick: () => void
}> = ({ icon, label, danger = false, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition ${
      danger ? 'text-cad-danger hover:bg-cad-danger/15' : 'text-cad-text hover:bg-cad-panelAlt'
    }`}
  >
    {icon}
    <span>{label}</span>
  </button>
)

const HudDockBtn: React.FC<{
  icon: React.ReactNode
  label: string
  active?: boolean
  disabled?: boolean
  accent?: 'cyan' | 'amber' | 'fuchsia' | 'rose' | 'emerald'
  onClick: () => void
}> = ({ icon, label, active = false, disabled = false, accent = 'cyan', onClick }) => {
  const activeStyle =
    accent === 'amber'
      ? 'bg-amber-500/25 text-amber-300 ring-1 ring-amber-400/50'
      : accent === 'fuchsia'
        ? 'bg-fuchsia-500/25 text-fuchsia-300 ring-1 ring-fuchsia-400/50'
        : accent === 'rose'
          ? 'bg-rose-500/25 text-rose-300 ring-1 ring-rose-400/50'
          : accent === 'emerald'
            ? 'bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-400/50'
            : 'bg-sky-500/25 text-sky-300 ring-1 ring-sky-400/50'

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={label}
      className={`flex h-8 w-8 items-center justify-center rounded-xl transition disabled:opacity-35 ${
        active ? activeStyle : 'text-cad-muted hover:bg-cad-panelAlt hover:text-cad-text'
      }`}
    >
      {icon}
    </button>
  )
}
