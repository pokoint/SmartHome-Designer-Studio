import { randomUUID } from 'node:crypto'
import { asc, eq } from 'drizzle-orm'
import { evaluateInstallReserve } from '../../../shared/engineering/installReserve'
import type {
  PlaceDeviceInput,
  UpdateDeviceInput,
  UpsertInstallOverrideInput
} from '../../../shared/ipc/schemas'
import { generateNextDeviceCode, getGbSymbol } from '../../../shared/symbols/gbCatalog'
import type {
  DeviceInstallOverrideRecord,
  DeviceInstanceRecord,
  DeviceSnapshotData,
  LightingOpticalParams
} from '../../../shared/types/domain'
import type { AppDatabase } from '../client'
import { deviceInstances, layers, projectInstallOverrides } from '../schema'
import { getCatalogItemBySkuId } from './catalogRepo'

/**
 * 项目设备实例（SSOT）与安装预留三值 SQLite 数据仓库
 * 核心不变量：
 * 1. 设备坐标只存在 device_instances，双模式与 3D 共用同一份记录
 * 2. 放置设备时冻结产品信息写入 snapshot_json，不受主产品库后续改动影响
 */

/** 查询指定楼层的全部设备实例及其安装预留三值记录 */
export function listFloorDevices(
  db: AppDatabase,
  floorId: string
): DeviceInstanceRecord[] {
  const rows = db
    .select()
    .from(deviceInstances)
    .where(eq(deviceInstances.floorId, floorId))
    .orderBy(asc(deviceInstances.deviceCode))
    .all()

  if (rows.length === 0) return []

  const allOverrides = db
    .select({
      id: projectInstallOverrides.id,
      deviceInstanceId: projectInstallOverrides.deviceInstanceId,
      ruleName: projectInstallOverrides.ruleName,
      manufacturerMinMm: projectInstallOverrides.manufacturerMinMm,
      designRecommendedMm: projectInstallOverrides.designRecommendedMm,
      projectConfirmedMm: projectInstallOverrides.projectConfirmedMm,
      measurementDatum: projectInstallOverrides.measurementDatum,
      verifyStatus: projectInstallOverrides.verifyStatus,
      updatedAt: projectInstallOverrides.updatedAt
    })
    .from(projectInstallOverrides)
    .innerJoin(
      deviceInstances,
      eq(projectInstallOverrides.deviceInstanceId, deviceInstances.id)
    )
    .where(eq(deviceInstances.floorId, floorId))
    .all()

  const overridesMap = new Map<string, DeviceInstallOverrideRecord[]>()
  for (const ov of allOverrides) {
    const list = overridesMap.get(ov.deviceInstanceId) ?? []
    list.push({
      ...ov,
      verifyStatus: ov.verifyStatus === 'verified' ? 'verified' : 'pending_verify'
    })
    overridesMap.set(ov.deviceInstanceId, list)
  }

  return rows.map((row) => ({
    id: row.id,
    floorId: row.floorId,
    roomId: row.roomId,
    layerId: row.layerId,
    skuId: row.skuId,
    deviceCode: row.deviceCode,
    label: row.label,
    symbolCode: row.symbolCode,
    positionXMm: row.positionXMm,
    positionYMm: row.positionYMm,
    rotationDeg: row.rotationDeg,
    installHeightMm: row.installHeightMm,
    lighting: row.lightingJson
      ? (JSON.parse(row.lightingJson) as LightingOpticalParams)
      : null,
    snapshot: JSON.parse(row.snapshotJson) as DeviceSnapshotData,
    installOverrides: overridesMap.get(row.id) ?? [],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  }))
}

/**
 * 在画布放置一个新设备实例（事务操作）：
 * - 自动生成楼层内唯一编号（如 SW-001 / LT-001 / AP-001）
 * - 自动归属对应国标图层（E-SWITCH / E-LIGHT / E-WEAK）
 * - 写入不可被主产品库覆写的 snapshot_json
 * - 复制产品默认安装预留规则为设备的三值分离记录
 */
export function placeDeviceRecord(
  db: AppDatabase,
  input: PlaceDeviceInput
): DeviceInstanceRecord {
  const catalogItem = getCatalogItemBySkuId(db, input.skuId)
  if (!catalogItem) {
    throw new Error('选中的产品 SKU 不存在')
  }

  const now = new Date().toISOString()
  const deviceId = randomUUID()
  const symbolSpec = getGbSymbol(catalogItem.symbolCode)

  return db.transaction((tx) => {
    const existingDevices = tx
      .select({ deviceCode: deviceInstances.deviceCode })
      .from(deviceInstances)
      .where(eq(deviceInstances.floorId, input.floorId))
      .all()

    const deviceCode = generateNextDeviceCode(
      existingDevices.map((d) => d.deviceCode),
      catalogItem.symbolCode
    )

    const floorLayers = tx
      .select()
      .from(layers)
      .where(eq(layers.floorId, input.floorId))
      .all()
    const matchedLayer =
      floorLayers.find((l) => l.code === symbolSpec.defaultLayerCode) ?? floorLayers[0]

    const snapshot: DeviceSnapshotData = {
      skuId: catalogItem.skuId,
      skuCode: catalogItem.skuCode,
      brandName: catalogItem.brandName,
      modelName: catalogItem.modelName,
      variantName: catalogItem.variantName,
      category: catalogItem.category,
      protocol: catalogItem.protocol,
      powerMode: catalogItem.powerMode,
      ratedPowerW: catalogItem.ratedPowerW,
      poeWatts: catalogItem.poeWatts,
      portCount: catalogItem.portCount,
      unitPriceCny: catalogItem.unitPriceCny,
      capturedAt: now
    }

    const initialLighting: LightingOpticalParams | null =
      catalogItem.defaultLighting ?? symbolSpec.defaultLighting ?? null

    const label = input.label?.trim() || catalogItem.modelName
    const installHeightMm = input.installHeightMm ?? catalogItem.defaultInstallHeightMm

    tx.insert(deviceInstances)
      .values({
        id: deviceId,
        floorId: input.floorId,
        roomId: input.roomId ?? null,
        layerId: matchedLayer?.id ?? null,
        skuId: catalogItem.skuId,
        deviceCode,
        label,
        symbolCode: catalogItem.symbolCode,
        positionXMm: input.positionXMm,
        positionYMm: input.positionYMm,
        rotationDeg: input.rotationDeg,
        installHeightMm,
        lightingJson: initialLighting ? JSON.stringify(initialLighting) : null,
        snapshotJson: JSON.stringify(snapshot),
        createdAt: now,
        updatedAt: now
      })
      .run()

    // 若型号有预留规则，则生成一条；若无则生成一条“待核实”默认预留记录
    const ruleSources =
      catalogItem.installRules.length > 0
        ? catalogItem.installRules
        : [
            {
              ruleName: '常规安装预留',
              manufacturerMinMm: null,
              designRecommendedMm: installHeightMm,
              measurementDatum: '完成地面'
            }
          ]

    const installOverrides: DeviceInstallOverrideRecord[] = ruleSources.map((rule) => {
      const ovId = randomUUID()
      const evaluation = evaluateInstallReserve({
        manufacturerMinMm: rule.manufacturerMinMm,
        designRecommendedMm: rule.designRecommendedMm,
        projectConfirmedMm: null,
        measurementDatum: rule.measurementDatum
      })

      tx.insert(projectInstallOverrides)
        .values({
          id: ovId,
          deviceInstanceId: deviceId,
          ruleName: rule.ruleName,
          manufacturerMinMm: rule.manufacturerMinMm,
          designRecommendedMm: rule.designRecommendedMm,
          projectConfirmedMm: null,
          measurementDatum: rule.measurementDatum,
          verifyStatus: evaluation.verifyStatus,
          updatedAt: now
        })
        .run()

      return {
        id: ovId,
        deviceInstanceId: deviceId,
        ruleName: rule.ruleName,
        manufacturerMinMm: rule.manufacturerMinMm,
        designRecommendedMm: rule.designRecommendedMm,
        projectConfirmedMm: null,
        measurementDatum: rule.measurementDatum,
        verifyStatus: evaluation.verifyStatus,
        updatedAt: now
      }
    })

    return {
      id: deviceId,
      floorId: input.floorId,
      roomId: input.roomId ?? null,
      layerId: matchedLayer?.id ?? null,
      skuId: catalogItem.skuId,
      deviceCode,
      label,
      symbolCode: catalogItem.symbolCode,
      positionXMm: input.positionXMm,
      positionYMm: input.positionYMm,
      rotationDeg: input.rotationDeg,
      installHeightMm,
      lighting: initialLighting,
      snapshot,
      installOverrides,
      createdAt: now,
      updatedAt: now
    }
  })
}

/** 更新设备实例坐标、朝向、安装高度或光学参数 */
export function updateDeviceRecord(
  db: AppDatabase,
  input: UpdateDeviceInput
): DeviceInstanceRecord | null {
  const existing = db
    .select()
    .from(deviceInstances)
    .where(eq(deviceInstances.id, input.deviceId))
    .get()
  if (!existing) return null

  const now = new Date().toISOString()
  const nextLabel = input.label?.trim() ?? existing.label
  const nextX = input.positionXMm ?? existing.positionXMm
  const nextY = input.positionYMm ?? existing.positionYMm
  const nextRot = input.rotationDeg ?? existing.rotationDeg
  const nextHeight = input.installHeightMm ?? existing.installHeightMm
  const nextRoom = input.roomId !== undefined ? input.roomId : existing.roomId
  const nextLightingJson =
    input.lighting !== undefined
      ? input.lighting
        ? JSON.stringify(input.lighting)
        : null
      : existing.lightingJson

  db.update(deviceInstances)
    .set({
      label: nextLabel,
      positionXMm: nextX,
      positionYMm: nextY,
      rotationDeg: nextRot,
      installHeightMm: nextHeight,
      roomId: nextRoom,
      lightingJson: nextLightingJson,
      updatedAt: now
    })
    .where(eq(deviceInstances.id, input.deviceId))
    .run()

  const devices = listFloorDevices(db, existing.floorId)
  return devices.find((d) => d.id === existing.id) ?? null
}

/** 删除设备实例 */
export function deleteDeviceRecord(db: AppDatabase, deviceId: string): boolean {
  const res = db.delete(deviceInstances).where(eq(deviceInstances.id, deviceId)).run()
  return res.changes > 0
}

/** 更新或新增设备安装预留三值记录，并重新校核 verifyStatus */
export function upsertDeviceInstallOverrideRecord(
  db: AppDatabase,
  input: UpsertInstallOverrideInput
): DeviceInstallOverrideRecord {
  const now = new Date().toISOString()
  const evaluation = evaluateInstallReserve({
    manufacturerMinMm: input.manufacturerMinMm,
    designRecommendedMm: input.designRecommendedMm,
    projectConfirmedMm: input.projectConfirmedMm,
    measurementDatum: input.measurementDatum
  })

  if (input.overrideId) {
    const existing = db
      .select()
      .from(projectInstallOverrides)
      .where(eq(projectInstallOverrides.id, input.overrideId))
      .get()
    if (existing) {
      db.update(projectInstallOverrides)
        .set({
          ruleName: input.ruleName.trim(),
          manufacturerMinMm: input.manufacturerMinMm,
          designRecommendedMm: input.designRecommendedMm,
          projectConfirmedMm: input.projectConfirmedMm,
          measurementDatum: input.measurementDatum.trim(),
          verifyStatus: evaluation.verifyStatus,
          updatedAt: now
        })
        .where(eq(projectInstallOverrides.id, input.overrideId))
        .run()

      return {
        id: input.overrideId,
        deviceInstanceId: existing.deviceInstanceId,
        ruleName: input.ruleName.trim(),
        manufacturerMinMm: input.manufacturerMinMm,
        designRecommendedMm: input.designRecommendedMm,
        projectConfirmedMm: input.projectConfirmedMm,
        measurementDatum: input.measurementDatum.trim(),
        verifyStatus: evaluation.verifyStatus,
        updatedAt: now
      }
    }
  }

  const newId = randomUUID()
  db.insert(projectInstallOverrides)
    .values({
      id: newId,
      deviceInstanceId: input.deviceInstanceId,
      ruleName: input.ruleName.trim(),
      manufacturerMinMm: input.manufacturerMinMm,
      designRecommendedMm: input.designRecommendedMm,
      projectConfirmedMm: input.projectConfirmedMm,
      measurementDatum: input.measurementDatum.trim(),
      verifyStatus: evaluation.verifyStatus,
      updatedAt: now
    })
    .run()

  return {
    id: newId,
    deviceInstanceId: input.deviceInstanceId,
    ruleName: input.ruleName.trim(),
    manufacturerMinMm: input.manufacturerMinMm,
    designRecommendedMm: input.designRecommendedMm,
    projectConfirmedMm: input.projectConfirmedMm,
    measurementDatum: input.measurementDatum.trim(),
    verifyStatus: evaluation.verifyStatus,
    updatedAt: now
  }
}
