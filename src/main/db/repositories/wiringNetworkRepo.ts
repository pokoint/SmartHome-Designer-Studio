import { randomUUID } from 'node:crypto'
import { asc, eq, or } from 'drizzle-orm'
import {
  analyzeDeviceDeleteImpact,
  calculateCableLengths4D
} from '../../../shared/engineering/electricalNetwork'
import { planAutoFloorWiring } from '../../../shared/engineering/smartWiring'
import type {
  AutoGenerateWiringInput,
  CreateCableRunInput,
  CreateCircuitInput,
  CreateNetworkLinkInput,
  CreateSmartLinkageInput,
  CreateSwitchBindingInput,
  UpdateCableMeasuredInput,
  UpdateCableRunInput
} from '../../../shared/ipc/schemas'
import type {
  CableKind,
  CableRunRecord,
  CircuitRecord,
  DeviceDeleteImpact,
  NetworkLinkRecord,
  PointMm,
  SmartLinkageRecord,
  SwitchBindingRecord
} from '../../../shared/types/domain'
import type { AppDatabase } from '../client'
import {
  cableRuns,
  circuits,
  networkLinks,
  smartLinkages,
  switchBindings
} from '../schema'
import { listFloorDevices } from './deviceRepo'

/**
 * 强弱电回路、开关控制弧线、四维线缆与网络 PoE 链路 SQLite 数据仓库
 */

export function listFloorCircuits(db: AppDatabase, floorId: string): CircuitRecord[] {
  const rows = db
    .select()
    .from(circuits)
    .where(eq(circuits.floorId, floorId))
    .orderBy(asc(circuits.circuitCode))
    .all()

  return rows.map((r) => ({
    id: r.id,
    floorId: r.floorId,
    circuitCode: r.circuitCode,
    name: r.name,
    circuitType: r.circuitType as CircuitRecord['circuitType'],
    wireSpec: r.wireSpec,
    breakerAmps: r.breakerAmps,
    colorHex: r.colorHex,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt
  }))
}

export function createCircuitRecord(
  db: AppDatabase,
  input: CreateCircuitInput
): CircuitRecord {
  const now = new Date().toISOString()
  const id = randomUUID()
  db.insert(circuits)
    .values({
      id,
      floorId: input.floorId,
      circuitCode: input.circuitCode.trim().toUpperCase(),
      name: input.name.trim(),
      circuitType: input.circuitType,
      wireSpec: input.wireSpec.trim(),
      breakerAmps: input.breakerAmps,
      colorHex: input.colorHex,
      createdAt: now,
      updatedAt: now
    })
    .run()

  return {
    id,
    floorId: input.floorId,
    circuitCode: input.circuitCode.trim().toUpperCase(),
    name: input.name.trim(),
    circuitType: input.circuitType,
    wireSpec: input.wireSpec.trim(),
    breakerAmps: input.breakerAmps,
    colorHex: input.colorHex,
    createdAt: now,
    updatedAt: now
  }
}

export function deleteCircuitRecord(db: AppDatabase, circuitId: string): boolean {
  const res = db.delete(circuits).where(eq(circuits.id, circuitId)).run()
  return res.changes > 0
}

export function listFloorSwitchBindings(
  db: AppDatabase,
  floorId: string
): SwitchBindingRecord[] {
  const rows = db
    .select()
    .from(switchBindings)
    .where(eq(switchBindings.floorId, floorId))
    .orderBy(asc(switchBindings.createdAt))
    .all()

  return rows.map((r) => ({
    id: r.id,
    floorId: r.floorId,
    switchDeviceId: r.switchDeviceId,
    gangIndex: r.gangIndex,
    targetCircuitId: r.targetCircuitId,
    targetDeviceId: r.targetDeviceId,
    controlMode: r.controlMode as SwitchBindingRecord['controlMode'],
    arcOffsetMm: r.arcOffsetMm,
    createdAt: r.createdAt
  }))
}

export function createSwitchBindingRecord(
  db: AppDatabase,
  input: CreateSwitchBindingInput
): SwitchBindingRecord {
  const now = new Date().toISOString()
  const id = randomUUID()

  db.insert(switchBindings)
    .values({
      id,
      floorId: input.floorId,
      switchDeviceId: input.switchDeviceId,
      gangIndex: input.gangIndex,
      targetCircuitId: input.targetCircuitId ?? null,
      targetDeviceId: input.targetDeviceId ?? null,
      controlMode: input.controlMode,
      arcOffsetMm: input.arcOffsetMm,
      createdAt: now
    })
    .run()

  return {
    id,
    floorId: input.floorId,
    switchDeviceId: input.switchDeviceId,
    gangIndex: input.gangIndex,
    targetCircuitId: input.targetCircuitId ?? null,
    targetDeviceId: input.targetDeviceId ?? null,
    controlMode: input.controlMode,
    arcOffsetMm: input.arcOffsetMm,
    createdAt: now
  }
}

export function deleteSwitchBindingRecord(db: AppDatabase, bindingId: string): boolean {
  const res = db.delete(switchBindings).where(eq(switchBindings.id, bindingId)).run()
  return res.changes > 0
}

function normalizeCableKind(raw: string): CableKind {
  if (
    raw === 'weak' ||
    raw === 'water_cold' ||
    raw === 'water_hot' ||
    raw === 'water_drain'
  ) {
    return raw
  }
  return 'power'
}

export function listFloorCableRuns(db: AppDatabase, floorId: string): CableRunRecord[] {
  const rows = db
    .select()
    .from(cableRuns)
    .where(eq(cableRuns.floorId, floorId))
    .orderBy(asc(cableRuns.createdAt))
    .all()

  return rows.map((r) => ({
    id: r.id,
    floorId: r.floorId,
    circuitId: r.circuitId,
    fromDeviceId: r.fromDeviceId,
    toDeviceId: r.toDeviceId,
    cableKind: normalizeCableKind(r.cableKind),
    cableSpec: r.cableSpec,
    points: JSON.parse(r.pointsJson) as PointMm[],
    estimatedLengthMm: r.estimatedLengthMm,
    reserveLengthMm: r.reserveLengthMm,
    measuredLengthMm: r.measuredLengthMm,
    purchaseLengthMm: r.purchaseLengthMm,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt
  }))
}

export function createCableRunRecord(
  db: AppDatabase,
  input: CreateCableRunInput
): CableRunRecord {
  const now = new Date().toISOString()
  const id = randomUUID()
  const lengths = calculateCableLengths4D(input.points, input.cableKind, {
    measuredLengthMm: input.measuredLengthMm ?? null
  })

  db.insert(cableRuns)
    .values({
      id,
      floorId: input.floorId,
      circuitId: input.circuitId ?? null,
      fromDeviceId: input.fromDeviceId ?? null,
      toDeviceId: input.toDeviceId ?? null,
      cableKind: input.cableKind,
      cableSpec: input.cableSpec.trim(),
      pointsJson: JSON.stringify(input.points),
      estimatedLengthMm: lengths.estimatedLengthMm,
      reserveLengthMm: lengths.reserveLengthMm,
      measuredLengthMm: lengths.measuredLengthMm,
      purchaseLengthMm: lengths.purchaseLengthMm,
      createdAt: now,
      updatedAt: now
    })
    .run()

  return {
    id,
    floorId: input.floorId,
    circuitId: input.circuitId ?? null,
    fromDeviceId: input.fromDeviceId ?? null,
    toDeviceId: input.toDeviceId ?? null,
    cableKind: input.cableKind,
    cableSpec: input.cableSpec.trim(),
    points: input.points,
    ...lengths,
    createdAt: now,
    updatedAt: now
  }
}

export function updateCableRunMeasuredRecord(
  db: AppDatabase,
  input: UpdateCableMeasuredInput
): CableRunRecord | null {
  const existing = db
    .select()
    .from(cableRuns)
    .where(eq(cableRuns.id, input.cableRunId))
    .get()
  if (!existing) return null

  const now = new Date().toISOString()
  const points = JSON.parse(existing.pointsJson) as PointMm[]
  const cableKind = normalizeCableKind(existing.cableKind)
  const recalculated = calculateCableLengths4D(points, cableKind, {
    measuredLengthMm: input.measuredLengthMm
  })

  db.update(cableRuns)
    .set({
      measuredLengthMm: recalculated.measuredLengthMm,
      purchaseLengthMm: recalculated.purchaseLengthMm,
      updatedAt: now
    })
    .where(eq(cableRuns.id, input.cableRunId))
    .run()

  return {
    id: existing.id,
    floorId: existing.floorId,
    circuitId: existing.circuitId,
    fromDeviceId: existing.fromDeviceId,
    toDeviceId: existing.toDeviceId,
    cableKind,
    cableSpec: existing.cableSpec,
    points,
    estimatedLengthMm: existing.estimatedLengthMm,
    reserveLengthMm: existing.reserveLengthMm,
    measuredLengthMm: recalculated.measuredLengthMm,
    purchaseLengthMm: recalculated.purchaseLengthMm,
    createdAt: existing.createdAt,
    updatedAt: now
  }
}

/** 更新单段强弱电走线或给排水管路参数（分类、规格、回路、实测长） */
export function updateCableRunRecord(
  db: AppDatabase,
  input: UpdateCableRunInput
): CableRunRecord | null {
  const existing = db
    .select()
    .from(cableRuns)
    .where(eq(cableRuns.id, input.cableRunId))
    .get()
  if (!existing) return null

  const now = new Date().toISOString()
  const points = JSON.parse(existing.pointsJson) as PointMm[]
  const nextKind = input.cableKind ?? normalizeCableKind(existing.cableKind)
  const nextSpec = input.cableSpec?.trim() || existing.cableSpec
  const nextCircuitId =
    input.circuitId !== undefined ? input.circuitId : existing.circuitId
  const nextMeasured =
    input.measuredLengthMm !== undefined
      ? input.measuredLengthMm
      : existing.measuredLengthMm

  const recalculated = calculateCableLengths4D(points, nextKind, {
    measuredLengthMm: nextMeasured
  })

  db.update(cableRuns)
    .set({
      cableKind: nextKind,
      cableSpec: nextSpec,
      circuitId: nextCircuitId,
      estimatedLengthMm: recalculated.estimatedLengthMm,
      reserveLengthMm: recalculated.reserveLengthMm,
      measuredLengthMm: recalculated.measuredLengthMm,
      purchaseLengthMm: recalculated.purchaseLengthMm,
      updatedAt: now
    })
    .where(eq(cableRuns.id, input.cableRunId))
    .run()

  return {
    id: existing.id,
    floorId: existing.floorId,
    circuitId: nextCircuitId,
    fromDeviceId: existing.fromDeviceId,
    toDeviceId: existing.toDeviceId,
    cableKind: nextKind,
    cableSpec: nextSpec,
    points,
    ...recalculated,
    createdAt: existing.createdAt,
    updatedAt: now
  }
}

export function deleteCableRunRecord(db: AppDatabase, cableRunId: string): boolean {
  const res = db.delete(cableRuns).where(eq(cableRuns.id, cableRunId)).run()
  return res.changes > 0
}

export function listFloorNetworkLinks(
  db: AppDatabase,
  floorId: string
): NetworkLinkRecord[] {
  const rows = db
    .select()
    .from(networkLinks)
    .where(eq(networkLinks.floorId, floorId))
    .orderBy(asc(networkLinks.portLabel))
    .all()

  return rows.map((r) => ({
    id: r.id,
    floorId: r.floorId,
    uplinkDeviceId: r.uplinkDeviceId,
    downlinkDeviceId: r.downlinkDeviceId,
    portLabel: r.portLabel,
    vlanTag: r.vlanTag,
    poePowerW: r.poePowerW,
    linkMedia: r.linkMedia,
    createdAt: r.createdAt
  }))
}

export function createNetworkLinkRecord(
  db: AppDatabase,
  input: CreateNetworkLinkInput
): NetworkLinkRecord {
  const now = new Date().toISOString()
  const id = randomUUID()

  db.insert(networkLinks)
    .values({
      id,
      floorId: input.floorId,
      uplinkDeviceId: input.uplinkDeviceId,
      downlinkDeviceId: input.downlinkDeviceId,
      portLabel: input.portLabel.trim(),
      vlanTag: input.vlanTag?.trim() || null,
      poePowerW: input.poePowerW,
      linkMedia: input.linkMedia.trim(),
      createdAt: now
    })
    .run()

  return {
    id,
    floorId: input.floorId,
    uplinkDeviceId: input.uplinkDeviceId,
    downlinkDeviceId: input.downlinkDeviceId,
    portLabel: input.portLabel.trim(),
    vlanTag: input.vlanTag?.trim() || null,
    poePowerW: input.poePowerW,
    linkMedia: input.linkMedia.trim(),
    createdAt: now
  }
}

export function deleteNetworkLinkRecord(db: AppDatabase, linkId: string): boolean {
  const res = db.delete(networkLinks).where(eq(networkLinks.id, linkId)).run()
  return res.changes > 0
}

/**
 * 检查删除设备前的全部引用影响（开关控制绑定 / 强弱电走线 / 网络 PoE 链路）
 */
export function inspectDeviceDeleteImpactRecord(
  db: AppDatabase,
  deviceId: string
): DeviceDeleteImpact {
  const relatedBindings = db
    .select()
    .from(switchBindings)
    .where(
      or(
        eq(switchBindings.switchDeviceId, deviceId),
        eq(switchBindings.targetDeviceId, deviceId)
      )
    )
    .all()

  const relatedCables = db
    .select()
    .from(cableRuns)
    .where(
      or(eq(cableRuns.fromDeviceId, deviceId), eq(cableRuns.toDeviceId, deviceId))
    )
    .all()

  const relatedLinks = db
    .select()
    .from(networkLinks)
    .where(
      or(
        eq(networkLinks.uplinkDeviceId, deviceId),
        eq(networkLinks.downlinkDeviceId, deviceId)
      )
    )
    .all()

  const relatedSmart = listFloorSmartLinkagesByDevice(db, deviceId)

  return analyzeDeviceDeleteImpact(
    deviceId,
    relatedBindings.map((b) => ({
      id: b.id,
      floorId: b.floorId,
      switchDeviceId: b.switchDeviceId,
      gangIndex: b.gangIndex,
      targetCircuitId: b.targetCircuitId,
      targetDeviceId: b.targetDeviceId,
      controlMode: b.controlMode as SwitchBindingRecord['controlMode'],
      arcOffsetMm: b.arcOffsetMm,
      createdAt: b.createdAt
    })),
    relatedCables.map((c) => ({
      id: c.id,
      floorId: c.floorId,
      circuitId: c.circuitId,
      fromDeviceId: c.fromDeviceId,
      toDeviceId: c.toDeviceId,
      cableKind: c.cableKind === 'weak' ? 'weak' : 'power',
      cableSpec: c.cableSpec,
      points: JSON.parse(c.pointsJson) as PointMm[],
      estimatedLengthMm: c.estimatedLengthMm,
      reserveLengthMm: c.reserveLengthMm,
      measuredLengthMm: c.measuredLengthMm,
      purchaseLengthMm: c.purchaseLengthMm,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt
    })),
    relatedLinks,
    relatedSmart
  )
}

function mapSmartLinkageRow(r: typeof smartLinkages.$inferSelect): SmartLinkageRecord {
  const lType =
    r.linkageType === 'security' || r.linkageType === 'scene' || r.linkageType === 'voice'
      ? r.linkageType
      : 'automation'
  return {
    id: r.id,
    floorId: r.floorId,
    sourceDeviceId: r.sourceDeviceId,
    targetDeviceId: r.targetDeviceId,
    linkageType: lType,
    triggerEvent: r.triggerEvent,
    actionDesc: r.actionDesc,
    note: r.note,
    createdAt: r.createdAt
  }
}

export function listFloorSmartLinkages(
  db: AppDatabase,
  floorId: string
): SmartLinkageRecord[] {
  const rows = db
    .select()
    .from(smartLinkages)
    .where(eq(smartLinkages.floorId, floorId))
    .orderBy(asc(smartLinkages.createdAt))
    .all()
  return rows.map(mapSmartLinkageRow)
}

function listFloorSmartLinkagesByDevice(
  db: AppDatabase,
  deviceId: string
): SmartLinkageRecord[] {
  const rows = db
    .select()
    .from(smartLinkages)
    .where(
      or(
        eq(smartLinkages.sourceDeviceId, deviceId),
        eq(smartLinkages.targetDeviceId, deviceId)
      )
    )
    .all()
  return rows.map(mapSmartLinkageRow)
}

export function createSmartLinkageRecord(
  db: AppDatabase,
  input: CreateSmartLinkageInput
): SmartLinkageRecord {
  const now = new Date().toISOString()
  const id = randomUUID()
  db.insert(smartLinkages)
    .values({
      id,
      floorId: input.floorId,
      sourceDeviceId: input.sourceDeviceId,
      targetDeviceId: input.targetDeviceId,
      linkageType: input.linkageType,
      triggerEvent: input.triggerEvent.trim(),
      actionDesc: input.actionDesc.trim(),
      note: input.note?.trim() || null,
      createdAt: now
    })
    .run()

  return {
    id,
    floorId: input.floorId,
    sourceDeviceId: input.sourceDeviceId,
    targetDeviceId: input.targetDeviceId,
    linkageType: input.linkageType,
    triggerEvent: input.triggerEvent.trim(),
    actionDesc: input.actionDesc.trim(),
    note: input.note?.trim() || null,
    createdAt: now
  }
}

export function deleteSmartLinkageRecord(db: AppDatabase, linkageId: string): boolean {
  const res = db.delete(smartLinkages).where(eq(smartLinkages.id, linkageId)).run()
  return res.changes > 0
}

/**
 * 一键自动规划并落库楼层强弱电穿管走线（保留已有手画走线，不重复生成）
 */
export function autoGenerateFloorWiringRecord(
  db: AppDatabase,
  input: AutoGenerateWiringInput
): CableRunRecord[] {
  const devices = listFloorDevices(db, input.floorId)
  const bindings = listFloorSwitchBindings(db, input.floorId)
  const existingCables = listFloorCableRuns(db, input.floorId)
  const drafts = planAutoFloorWiring(devices, bindings, existingCables, input.mode)
  const created: CableRunRecord[] = []

  for (const draft of drafts) {
    created.push(
      createCableRunRecord(db, {
        floorId: input.floorId,
        fromDeviceId: draft.fromDeviceId,
        toDeviceId: draft.toDeviceId,
        cableKind: draft.cableKind,
        cableSpec: draft.cableSpec,
        points: draft.points
      })
    )
  }

  return created
}
