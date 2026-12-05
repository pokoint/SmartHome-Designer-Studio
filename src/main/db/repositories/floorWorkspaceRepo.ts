import { randomUUID } from 'node:crypto'
import { asc, eq } from 'drizzle-orm'
import { DEFAULT_STANDARD_LAYERS } from '../../../shared/cad/defaultLayers'
import { calculatePolygonAreaSqm } from '../../../shared/geometry/coords'
import type {
  CreateFloorInput,
  CreateRoomInput,
  SaveFloorCadSnapshotInput,
  UpdateFloorInput,
  UpdateLayerInput,
  UpdateRoomInput,
  UpdateUnderlayCalibrationInput
} from '../../../shared/ipc/schemas'
import type {
  CadEntityGeometry,
  CadEntityRecord,
  CadEntityStyle,
  CadEntityType,
  DrawingUnderlayRecord,
  FloorSummary,
  FloorWorkspaceData,
  LayerSummary,
  PointMm,
  RoomRecord
} from '../../../shared/types/domain'
import type { ParsedDxfResult } from '../../parsers/dxfConverter'
import type { AppDatabase } from '../client'
import { cadEntities, drawings, floors, layers, mediaAssets, rooms } from '../schema'
import { listFloorDevices } from './deviceRepo'
import { listFloorLightingScenes } from './lightingSceneRepo'
import {
  listFloorCableRuns,
  listFloorCircuits,
  listFloorNetworkLinks,
  listFloorSmartLinkages,
  listFloorSwitchBindings
} from './wiringNetworkRepo'

/**
 * 楼层工作区 SQLite 数据仓库（SSOT 持久化）
 * 涵盖：楼层 CRUD、房间 CRUD、图层状态更新、CAD 矢量图元事务保存、底图与 DXF 导入落库
 */

/** 查询单个楼层的完整工作区数据包 */
export function getFloorWorkspaceRecord(
  db: AppDatabase,
  floorId: string
): FloorWorkspaceData | null {
  const floorRow = db.select().from(floors).where(eq(floors.id, floorId)).get()
  if (!floorRow) {
    return null
  }

  const layerRows = db
    .select()
    .from(layers)
    .where(eq(layers.floorId, floorId))
    .orderBy(asc(layers.sortOrder))
    .all()

  const roomRows = db
    .select()
    .from(rooms)
    .where(eq(rooms.floorId, floorId))
    .orderBy(asc(rooms.createdAt))
    .all()

  const drawingRows = db
    .select({
      id: drawings.id,
      floorId: drawings.floorId,
      mediaAssetId: drawings.mediaAssetId,
      name: drawings.name,
      drawingType: drawings.drawingType,
      scaleMmPerPx: drawings.scaleMmPerPx,
      originOffsetXMm: drawings.originOffsetXMm,
      originOffsetYMm: drawings.originOffsetYMm,
      opacity: drawings.opacity,
      pdfPageNumber: drawings.pdfPageNumber,
      createdAt: drawings.createdAt,
      updatedAt: drawings.updatedAt,
      assetKind: mediaAssets.assetKind,
      mimeType: mediaAssets.mimeType,
      originalName: mediaAssets.originalName
    })
    .from(drawings)
    .leftJoin(mediaAssets, eq(drawings.mediaAssetId, mediaAssets.id))
    .where(eq(drawings.floorId, floorId))
    .orderBy(asc(drawings.createdAt))
    .all()

  const entityRows = db
    .select()
    .from(cadEntities)
    .where(eq(cadEntities.floorId, floorId))
    .orderBy(asc(cadEntities.createdAt))
    .all()

  return {
    floor: {
      id: floorRow.id,
      projectId: floorRow.projectId,
      name: floorRow.name,
      sortOrder: floorRow.sortOrder,
      elevationMm: floorRow.elevationMm,
      ceilingHeightMm: floorRow.ceilingHeightMm
    },
    layers: layerRows.map((l) => ({
      id: l.id,
      floorId: l.floorId,
      code: l.code,
      name: l.name,
      colorHex: l.colorHex,
      lineType: l.lineType,
      visible: l.visible,
      locked: l.locked,
      sortOrder: l.sortOrder
    })),
    rooms: roomRows.map((r) => ({
      id: r.id,
      floorId: r.floorId,
      name: r.name,
      roomType: r.roomType,
      polygon: JSON.parse(r.polygonJson) as PointMm[],
      areaSqm: r.areaSqm,
      ceilingHeightMm: r.ceilingHeightMm,
      fillColorHex: r.fillColorHex,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt
    })),
    drawings: drawingRows,
    cadEntities: entityRows.map((e) => ({
      id: e.id,
      floorId: e.floorId,
      layerId: e.layerId,
      entityType: e.entityType as CadEntityType,
      geometry: JSON.parse(e.geometryJson) as CadEntityGeometry,
      style: JSON.parse(e.styleJson) as CadEntityStyle,
      source: (e.source === 'dxf_import' ? 'dxf_import' : 'manual') as
        | 'manual'
        | 'dxf_import',
      createdAt: e.createdAt,
      updatedAt: e.updatedAt
    })),
    devices: listFloorDevices(db, floorId),
    circuits: listFloorCircuits(db, floorId),
    switchBindings: listFloorSwitchBindings(db, floorId),
    cableRuns: listFloorCableRuns(db, floorId),
    networkLinks: listFloorNetworkLinks(db, floorId),
    smartLinkages: listFloorSmartLinkages(db, floorId),
    lightingScenes: listFloorLightingScenes(db, floorId)
  }
}

/** 新建楼层（事务内自动生成 9 个国标 CAD 标准图层） */
export function createFloorRecord(
  db: AppDatabase,
  input: CreateFloorInput
): { floor: FloorSummary; layers: LayerSummary[] } {
  const now = new Date().toISOString()
  const floorId = randomUUID()

  return db.transaction((tx) => {
    const existing = tx
      .select({ id: floors.id, sortOrder: floors.sortOrder })
      .from(floors)
      .where(eq(floors.projectId, input.projectId))
      .all()

    const maxSort = existing.reduce((max, item) => Math.max(max, item.sortOrder), 0)

    tx.insert(floors)
      .values({
        id: floorId,
        projectId: input.projectId,
        name: input.name.trim(),
        sortOrder: maxSort + 1,
        elevationMm: input.elevationMm,
        ceilingHeightMm: input.ceilingHeightMm,
        createdAt: now,
        updatedAt: now
      })
      .run()

    const layerRows = DEFAULT_STANDARD_LAYERS.map((spec) => ({
      id: randomUUID(),
      floorId,
      code: spec.code,
      name: spec.name,
      colorHex: spec.colorHex,
      lineType: spec.lineType,
      visible: true,
      locked: false,
      sortOrder: spec.sortOrder
    }))

    tx.insert(layers).values(layerRows).run()

    return {
      floor: {
        id: floorId,
        projectId: input.projectId,
        name: input.name.trim(),
        sortOrder: maxSort + 1,
        elevationMm: input.elevationMm,
        ceilingHeightMm: input.ceilingHeightMm
      },
      layers: layerRows
    }
  })
}

/** 更新楼层名称或层高 */
export function updateFloorRecord(
  db: AppDatabase,
  input: UpdateFloorInput
): FloorSummary | null {
  const existing = db.select().from(floors).where(eq(floors.id, input.floorId)).get()
  if (!existing) return null

  const now = new Date().toISOString()
  const nextName = input.name?.trim() ?? existing.name
  const nextElevation = input.elevationMm ?? existing.elevationMm
  const nextCeiling = input.ceilingHeightMm ?? existing.ceilingHeightMm

  db.update(floors)
    .set({
      name: nextName,
      elevationMm: nextElevation,
      ceilingHeightMm: nextCeiling,
      updatedAt: now
    })
    .where(eq(floors.id, input.floorId))
    .run()

  return {
    id: existing.id,
    projectId: existing.projectId,
    name: nextName,
    sortOrder: existing.sortOrder,
    elevationMm: nextElevation,
    ceilingHeightMm: nextCeiling
  }
}

/** 删除楼层（至少保留 1 个楼层；返回剩余楼层列表或状态码） */
export function deleteFloorRecord(
  db: AppDatabase,
  floorId: string
): { ok: true; nextActiveFloorId: string; remainingFloors: FloorSummary[] } | { ok: false; reason: 'NOT_FOUND' | 'LAST_FLOOR' } {
  const target = db.select().from(floors).where(eq(floors.id, floorId)).get()
  if (!target) {
    return { ok: false, reason: 'NOT_FOUND' }
  }

  const siblings = db
    .select()
    .from(floors)
    .where(eq(floors.projectId, target.projectId))
    .orderBy(asc(floors.sortOrder))
    .all()

  if (siblings.length <= 1) {
    return { ok: false, reason: 'LAST_FLOOR' }
  }

  db.delete(floors).where(eq(floors.id, floorId)).run()

  const remaining = siblings
    .filter((f) => f.id !== floorId)
    .map((f) => ({
      id: f.id,
      projectId: f.projectId,
      name: f.name,
      sortOrder: f.sortOrder,
      elevationMm: f.elevationMm,
      ceilingHeightMm: f.ceilingHeightMm
    }))

  return {
    ok: true,
    nextActiveFloorId: remaining[0].id,
    remainingFloors: remaining
  }
}

/** 新建房间并计算平方米面积 */
export function createRoomRecord(db: AppDatabase, input: CreateRoomInput): RoomRecord {
  const now = new Date().toISOString()
  const id = randomUUID()
  const areaSqm = calculatePolygonAreaSqm(input.polygon)

  db.insert(rooms)
    .values({
      id,
      floorId: input.floorId,
      name: input.name.trim(),
      roomType: input.roomType,
      polygonJson: JSON.stringify(input.polygon),
      areaSqm,
      ceilingHeightMm: input.ceilingHeightMm ?? null,
      fillColorHex: input.fillColorHex,
      createdAt: now,
      updatedAt: now
    })
    .run()

  return {
    id,
    floorId: input.floorId,
    name: input.name.trim(),
    roomType: input.roomType,
    polygon: input.polygon,
    areaSqm,
    ceilingHeightMm: input.ceilingHeightMm ?? null,
    fillColorHex: input.fillColorHex,
    createdAt: now,
    updatedAt: now
  }
}

/** 更新房间信息 */
export function updateRoomRecord(
  db: AppDatabase,
  input: UpdateRoomInput
): RoomRecord | null {
  const existing = db.select().from(rooms).where(eq(rooms.id, input.roomId)).get()
  if (!existing) return null

  const now = new Date().toISOString()
  const nextPolygon = input.polygon ?? (JSON.parse(existing.polygonJson) as PointMm[])
  const nextArea = calculatePolygonAreaSqm(nextPolygon)
  const nextName = input.name?.trim() ?? existing.name
  const nextType = input.roomType ?? existing.roomType
  const nextCeiling =
    input.ceilingHeightMm !== undefined ? input.ceilingHeightMm : existing.ceilingHeightMm
  const nextColor = input.fillColorHex ?? existing.fillColorHex

  db.update(rooms)
    .set({
      name: nextName,
      roomType: nextType,
      polygonJson: JSON.stringify(nextPolygon),
      areaSqm: nextArea,
      ceilingHeightMm: nextCeiling,
      fillColorHex: nextColor,
      updatedAt: now
    })
    .where(eq(rooms.id, input.roomId))
    .run()

  return {
    id: existing.id,
    floorId: existing.floorId,
    name: nextName,
    roomType: nextType,
    polygon: nextPolygon,
    areaSqm: nextArea,
    ceilingHeightMm: nextCeiling,
    fillColorHex: nextColor,
    createdAt: existing.createdAt,
    updatedAt: now
  }
}

/** 删除房间 */
export function deleteRoomRecord(db: AppDatabase, roomId: string): boolean {
  const result = db.delete(rooms).where(eq(rooms.id, roomId)).run()
  return result.changes > 0
}

/** 更新图层可见性、锁定或名称颜色 */
export function updateLayerRecord(
  db: AppDatabase,
  input: UpdateLayerInput
): LayerSummary | null {
  const existing = db.select().from(layers).where(eq(layers.id, input.layerId)).get()
  if (!existing) return null

  const nextVisible = input.visible ?? existing.visible
  const nextLocked = input.locked ?? existing.locked
  const nextColor = input.colorHex ?? existing.colorHex
  const nextName = input.name?.trim() ?? existing.name

  db.update(layers)
    .set({
      visible: nextVisible,
      locked: nextLocked,
      colorHex: nextColor,
      name: nextName
    })
    .where(eq(layers.id, input.layerId))
    .run()

  return {
    id: existing.id,
    floorId: existing.floorId,
    code: existing.code,
    name: nextName,
    colorHex: nextColor,
    lineType: existing.lineType,
    visible: nextVisible,
    locked: nextLocked,
    sortOrder: existing.sortOrder
  }
}

/**
 * 原子事务保存当前楼层的全量 CAD 矢量图元快照（供 500ms 防抖与 Ctrl+S 使用）
 */
export function saveFloorCadSnapshotRecord(
  db: AppDatabase,
  input: SaveFloorCadSnapshotInput
): { savedCount: number; updatedAt: string } {
  const now = new Date().toISOString()

  db.transaction((tx) => {
    tx.delete(cadEntities).where(eq(cadEntities.floorId, input.floorId)).run()

    if (input.entities.length > 0) {
      // 分片插入（每次 250 条），避免大型 DXF/多墙体保存触发 SQLite SQLITE_MAX_VARIABLE_NUMBER (32766) 崩溃
      const CHUNK_SIZE = 250
      for (let i = 0; i < input.entities.length; i += CHUNK_SIZE) {
        const slice = input.entities.slice(i, i + CHUNK_SIZE)
        tx.insert(cadEntities)
          .values(
            slice.map((ent) => ({
              id: ent.id,
              floorId: input.floorId,
              layerId: ent.layerId,
              entityType: ent.entityType,
              geometryJson: JSON.stringify(ent.geometry),
              styleJson: JSON.stringify(ent.style),
              source: ent.source,
              createdAt: ent.createdAt,
              updatedAt: ent.updatedAt
            }))
          )
          .run()
      }
    }

    tx.update(floors).set({ updatedAt: now }).where(eq(floors.id, input.floorId)).run()
  })

  return {
    savedCount: input.entities.length,
    updatedAt: now
  }
}

/** 写入已归档的底图媒体与图纸记录（支持 DXF 自动创建图层与矢量图元） */
export function createImportedUnderlayRecord(
  db: AppDatabase,
  params: {
    projectId: string
    floorId: string
    name: string
    assetKind: 'underlay_image' | 'underlay_pdf' | 'underlay_dxf'
    originalName: string
    mimeType: string
    sha256: string
    relativePath: string
    byteSize: number
    pdfPageNumber: number
    dxfImportMode: 'reference' | 'editable'
    parsedDxf?: ParsedDxfResult
  }
): {
  drawing: DrawingUnderlayRecord
  addedLayers: LayerSummary[]
  addedEntities: CadEntityRecord[]
} {
  const now = new Date().toISOString()
  const mediaAssetId = randomUUID()
  const drawingId = randomUUID()

  return db.transaction((tx) => {
    tx.insert(mediaAssets)
      .values({
        id: mediaAssetId,
        projectId: params.projectId,
        assetKind: params.assetKind,
        originalName: params.originalName,
        mimeType: params.mimeType,
        sha256: params.sha256,
        relativePath: params.relativePath,
        byteSize: params.byteSize,
        createdAt: now
      })
      .run()

    const drawingType =
      params.assetKind === 'underlay_dxf' && params.dxfImportMode === 'reference'
        ? 'dxf_reference'
        : 'floorplan'

    tx.insert(drawings)
      .values({
        id: drawingId,
        floorId: params.floorId,
        mediaAssetId,
        name: params.name,
        drawingType,
        scaleMmPerPx: 10,
        originOffsetXMm: 0,
        originOffsetYMm: 0,
        opacity: 0.85,
        pdfPageNumber: params.pdfPageNumber,
        createdAt: now,
        updatedAt: now
      })
      .run()

    const addedLayers: LayerSummary[] = []
    const addedEntities: CadEntityRecord[] = []

    // 若为可编辑 DXF 导入，将其图层与矢量实体直接写入 layers 和 cad_entities
    if (
      params.assetKind === 'underlay_dxf' &&
      params.dxfImportMode === 'editable' &&
      params.parsedDxf
    ) {
      const existingLayers = tx
        .select()
        .from(layers)
        .where(eq(layers.floorId, params.floorId))
        .all()

      const codeToLayerId = new Map<string, string>(
        existingLayers.map((l) => [l.code, l.id])
      )
      let maxSort = existingLayers.reduce((m, l) => Math.max(m, l.sortOrder), 0)

      const ensureLayer = (rawName: string, colorHex = '#94A3B8', visible = true, locked = false) => {
        const cleanCode = `DXF-${rawName.trim() || '0'}`
        const existingId = codeToLayerId.get(cleanCode)
        if (existingId) return existingId

        maxSort += 1
        const newLayer: LayerSummary = {
          id: randomUUID(),
          floorId: params.floorId,
          code: cleanCode,
          name: `导入:${rawName.trim() || '0'}`,
          colorHex,
          lineType: 'CONTINUOUS',
          visible,
          locked,
          sortOrder: maxSort
        }
        tx.insert(layers).values(newLayer).run()
        codeToLayerId.set(cleanCode, newLayer.id)
        addedLayers.push(newLayer)
        return newLayer.id
      }

      for (const dxfLayer of params.parsedDxf.layers) {
        ensureLayer(dxfLayer.name, dxfLayer.colorHex, dxfLayer.visible, dxfLayer.frozen)
      }

      for (const ent of params.parsedDxf.entities) {
        const targetLayerId = ensureLayer(ent.layerName)
        const rec: CadEntityRecord = {
          id: randomUUID(),
          floorId: params.floorId,
          layerId: targetLayerId,
          entityType: ent.entityType,
          geometry: ent.geometry,
          style: ent.style,
          source: 'dxf_import',
          createdAt: now,
          updatedAt: now
        }
        addedEntities.push(rec)
      }

      // 分片插入（每次 250 条），避免超大 DXF 图元数触发 SQLite SQLITE_MAX_VARIABLE_NUMBER 限制
      if (addedEntities.length > 0) {
        const CHUNK_SIZE = 250
        for (let i = 0; i < addedEntities.length; i += CHUNK_SIZE) {
          const slice = addedEntities.slice(i, i + CHUNK_SIZE)
          tx.insert(cadEntities)
            .values(
              slice.map((ent) => ({
                id: ent.id,
                floorId: ent.floorId,
                layerId: ent.layerId,
                entityType: ent.entityType,
                geometryJson: JSON.stringify(ent.geometry),
                styleJson: JSON.stringify(ent.style),
                source: ent.source,
                createdAt: ent.createdAt,
                updatedAt: ent.updatedAt
              }))
            )
            .run()
        }
      }
    }

    return {
      drawing: {
        id: drawingId,
        floorId: params.floorId,
        mediaAssetId,
        name: params.name,
        drawingType,
        scaleMmPerPx: 10,
        originOffsetXMm: 0,
        originOffsetYMm: 0,
        opacity: 0.85,
        pdfPageNumber: params.pdfPageNumber,
        assetKind: params.assetKind,
        mimeType: params.mimeType,
        originalName: params.originalName,
        createdAt: now,
        updatedAt: now
      },
      addedLayers,
      addedEntities
    }
  })
}

/** 更新底图比例校准与透明度 */
export function updateUnderlayCalibrationRecord(
  db: AppDatabase,
  input: UpdateUnderlayCalibrationInput
): DrawingUnderlayRecord | null {
  const existing = db
    .select()
    .from(drawings)
    .where(eq(drawings.id, input.drawingId))
    .get()
  if (!existing) return null

  const now = new Date().toISOString()
  const nextScale = input.scaleMmPerPx ?? existing.scaleMmPerPx
  const nextOffsetX = input.originOffsetXMm ?? existing.originOffsetXMm
  const nextOffsetY = input.originOffsetYMm ?? existing.originOffsetYMm
  const nextOpacity = input.opacity ?? existing.opacity
  const nextPdfPage = input.pdfPageNumber ?? existing.pdfPageNumber

  db.update(drawings)
    .set({
      scaleMmPerPx: nextScale,
      originOffsetXMm: nextOffsetX,
      originOffsetYMm: nextOffsetY,
      opacity: nextOpacity,
      pdfPageNumber: nextPdfPage,
      updatedAt: now
    })
    .where(eq(drawings.id, input.drawingId))
    .run()

  const asset = existing.mediaAssetId
    ? db.select().from(mediaAssets).where(eq(mediaAssets.id, existing.mediaAssetId)).get()
    : undefined

  return {
    id: existing.id,
    floorId: existing.floorId,
    mediaAssetId: existing.mediaAssetId,
    name: existing.name,
    drawingType: existing.drawingType,
    scaleMmPerPx: nextScale,
    originOffsetXMm: nextOffsetX,
    originOffsetYMm: nextOffsetY,
    opacity: nextOpacity,
    pdfPageNumber: nextPdfPage,
    assetKind: asset?.assetKind ?? null,
    mimeType: asset?.mimeType ?? null,
    originalName: asset?.originalName ?? null,
    createdAt: existing.createdAt,
    updatedAt: now
  }
}

/** 删除底图 */
export function deleteUnderlayRecord(db: AppDatabase, drawingId: string): boolean {
  const res = db.delete(drawings).where(eq(drawings.id, drawingId)).run()
  return res.changes > 0
}

/** 按资源 ID 查询归档媒体信息 */
export function getMediaAssetRecord(db: AppDatabase, mediaAssetId: string) {
  return db.select().from(mediaAssets).where(eq(mediaAssets.id, mediaAssetId)).get()
}

/** 按底图记录 ID 查询底图及其媒体信息 */
export function getDrawingUnderlayById(db: AppDatabase, drawingId: string) {
  return db.select().from(drawings).where(eq(drawings.id, drawingId)).get()
}

/**
 * 将已以“锁定参考底图 (dxf_reference)”模式导入的 DXF 解锁并转换为可二次编辑的 CAD 图层与矢量图元
 */
export function unlockDxfUnderlayToEditableRecord(
  db: AppDatabase,
  params: {
    drawingId: string
    parsedDxf: ParsedDxfResult
  }
): {
  drawing: DrawingUnderlayRecord
  addedLayers: LayerSummary[]
  addedEntities: CadEntityRecord[]
  convertedCount: number
} | null {
  const existing = db
    .select()
    .from(drawings)
    .where(eq(drawings.id, params.drawingId))
    .get()
  if (!existing) return null

  const now = new Date().toISOString()

  return db.transaction((tx) => {
    const existingLayers = tx
      .select()
      .from(layers)
      .where(eq(layers.floorId, existing.floorId))
      .all()

    const codeToLayerId = new Map<string, string>(
      existingLayers.map((l) => [l.code, l.id])
    )
    let maxSort = existingLayers.reduce((m, l) => Math.max(m, l.sortOrder), 0)
    const addedLayers: LayerSummary[] = []
    const addedEntities: CadEntityRecord[] = []

    const ensureLayer = (
      rawName: string,
      colorHex = '#94A3B8',
      visible = true,
      locked = false
    ) => {
      const cleanCode = `DXF-${rawName.trim() || '0'}`
      const existingId = codeToLayerId.get(cleanCode)
      if (existingId) return existingId

      maxSort += 1
      const newLayer: LayerSummary = {
        id: randomUUID(),
        floorId: existing.floorId,
        code: cleanCode,
        name: `解锁:${rawName.trim() || '0'}`,
        colorHex,
        lineType: 'CONTINUOUS',
        visible,
        locked,
        sortOrder: maxSort
      }
      tx.insert(layers).values(newLayer).run()
      codeToLayerId.set(cleanCode, newLayer.id)
      addedLayers.push(newLayer)
      return newLayer.id
    }

    for (const dxfLayer of params.parsedDxf.layers) {
      // 解锁模式默认将原本冻结图层也保持可编辑，方便用户直接改图
      ensureLayer(dxfLayer.name, dxfLayer.colorHex, dxfLayer.visible, false)
    }

    for (const ent of params.parsedDxf.entities) {
      const targetLayerId = ensureLayer(ent.layerName)
      const rec: CadEntityRecord = {
        id: randomUUID(),
        floorId: existing.floorId,
        layerId: targetLayerId,
        entityType: ent.entityType,
        geometry: ent.geometry,
        style: ent.style,
        source: 'dxf_import',
        createdAt: now,
        updatedAt: now
      }
      addedEntities.push(rec)
    }

    if (addedEntities.length > 0) {
      const CHUNK_SIZE = 250
      for (let i = 0; i < addedEntities.length; i += CHUNK_SIZE) {
        const slice = addedEntities.slice(i, i + CHUNK_SIZE)
        tx.insert(cadEntities)
          .values(
            slice.map((ent) => ({
              id: ent.id,
              floorId: ent.floorId,
              layerId: ent.layerId,
              entityType: ent.entityType,
              geometryJson: JSON.stringify(ent.geometry),
              styleJson: JSON.stringify(ent.style),
              source: ent.source,
              createdAt: ent.createdAt,
              updatedAt: ent.updatedAt
            }))
          )
          .run()
      }
    }

    // 将底图类型标记为 dxf_unlocked（已解锁为独立图元，避免在底图叠层重复渲染）
    tx.update(drawings)
      .set({
        drawingType: 'dxf_unlocked',
        updatedAt: now
      })
      .where(eq(drawings.id, existing.id))
      .run()

    const asset = existing.mediaAssetId
      ? tx
          .select()
          .from(mediaAssets)
          .where(eq(mediaAssets.id, existing.mediaAssetId))
          .get()
      : undefined

    return {
      drawing: {
        id: existing.id,
        floorId: existing.floorId,
        mediaAssetId: existing.mediaAssetId,
        name: existing.name,
        drawingType: 'dxf_unlocked',
        scaleMmPerPx: existing.scaleMmPerPx,
        originOffsetXMm: existing.originOffsetXMm,
        originOffsetYMm: existing.originOffsetYMm,
        opacity: existing.opacity,
        pdfPageNumber: existing.pdfPageNumber,
        assetKind: asset?.assetKind ?? null,
        mimeType: asset?.mimeType ?? null,
        originalName: asset?.originalName ?? null,
        createdAt: existing.createdAt,
        updatedAt: now
      },
      addedLayers,
      addedEntities,
      convertedCount: addedEntities.length
    }
  })
}
