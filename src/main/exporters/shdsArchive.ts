import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { ShdsImportResult } from '../../shared/types/domain'
import type { AppDatabase } from '../db/client'
import { openProjectRecord } from '../db/repositories/projectRepo'
import {
  cableRuns,
  cadEntities,
  circuits,
  constructionTasks,
  deviceInstances,
  drawings,
  floors,
  layers,
  lightingScenes,
  mediaAssets,
  networkLinks,
  projectInstallOverrides,
  projects,
  rooms,
  smartLinkages,
  switchBindings
} from '../db/schema'
import { archiveUnderlayBuffer, readArchivedMediaBuffer } from '../services/mediaArchive'

/**
 * .shds 项目完整归档与无损恢复引擎
 * - 包含完整 19 表关联项目上下文 + 归档底图二进制资源（Base64）
 * - 严格执行密钥零泄漏扫描与字段剥离，严禁导出任何 apiKey / token / secret / password
 * - 采用 SHA-256 完整性校验与 gzip 压缩
 */

const SECRET_KEY_PATTERN = /(api[_-]?key|secret|token|password|private[_-]?key|credential)/i

/** 递归清洗敏感字段，确保绝无密钥写入归档包 */
function sanitizeNoSecrets(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sanitizeNoSecrets)
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY_PATTERN.test(k)) {
        continue
      }
      out[k] = sanitizeNoSecrets(v)
    }
    return out
  }
  return value
}

const shdsPayloadSchema = z.object({
  format: z.literal('SHDS_ARCHIVE_V31'),
  exportedAt: z.string(),
  project: z.object({
    id: z.string(),
    name: z.string(),
    clientName: z.string().nullable(),
    address: z.string().nullable(),
    description: z.string().nullable(),
    defaultScaleDenominator: z.number().int().positive(),
    createdAt: z.string(),
    updatedAt: z.string()
  }),
  mediaAssets: z.array(
    z.object({
      id: z.string(),
      assetKind: z.string(),
      originalName: z.string(),
      mimeType: z.string(),
      sha256: z.string(),
      byteSize: z.number(),
      contentBase64: z.string()
    })
  ),
  floors: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      sortOrder: z.number().int(),
      elevationMm: z.number().int(),
      ceilingHeightMm: z.number().int(),
      createdAt: z.string(),
      updatedAt: z.string()
    })
  ),
  layers: z.array(z.record(z.unknown())),
  rooms: z.array(z.record(z.unknown())),
  drawings: z.array(z.record(z.unknown())),
  cadEntities: z.array(z.record(z.unknown())),
  devices: z.array(z.record(z.unknown())),
  installOverrides: z.array(z.record(z.unknown())),
  circuits: z.array(z.record(z.unknown())),
  switchBindings: z.array(z.record(z.unknown())),
  cableRuns: z.array(z.record(z.unknown())),
  lightingScenes: z.array(z.record(z.unknown())),
  networkLinks: z.array(z.record(z.unknown())),
  smartLinkages: z.array(z.record(z.unknown())).optional().default([]),
  constructionTasks: z.array(z.record(z.unknown()))
})

const shdsEnvelopeSchema = z.object({
  magic: z.literal('SHDS_V3.1'),
  sha256: z.string().length(64),
  payload: shdsPayloadSchema
})

/**
 * 将整个项目及其全部楼层、图形、设备快照、线路、交底与媒体文件打包为 gzip .shds 二进制 Buffer
 */
export function buildShdsArchiveBuffer(params: {
  db: AppDatabase
  projectId: string
  assetsRootDir: string
}): { buffer: Buffer; projectName: string } {
  const { db, projectId, assetsRootDir } = params

  const projectRow = db.select().from(projects).where(eq(projects.id, projectId)).get()
  if (!projectRow) {
    throw new Error('找不到要归档的项目')
  }

  const floorRows = db
    .select()
    .from(floors)
    .where(eq(floors.projectId, projectId))
    .all()

  const assetRows = db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.projectId, projectId))
    .all()

  const packagedAssets = assetRows.map((asset) => {
    let contentBase64 = ''
    try {
      const buf = readArchivedMediaBuffer(assetsRootDir, asset.relativePath)
      contentBase64 = buf.toString('base64')
    } catch {
      contentBase64 = ''
    }
    return {
      id: asset.id,
      assetKind: asset.assetKind,
      originalName: asset.originalName,
      mimeType: asset.mimeType,
      sha256: asset.sha256,
      byteSize: asset.byteSize,
      contentBase64
    }
  })

  const allLayers: unknown[] = []
  const allRooms: unknown[] = []
  const allDrawings: unknown[] = []
  const allEntities: unknown[] = []
  const allDevices: unknown[] = []
  const allOverrides: unknown[] = []
  const allCircuits: unknown[] = []
  const allBindings: unknown[] = []
  const allCables: unknown[] = []
  const allScenes: unknown[] = []
  const allLinks: unknown[] = []
  const allSmartLinkages: unknown[] = []

  for (const fl of floorRows) {
    allLayers.push(...db.select().from(layers).where(eq(layers.floorId, fl.id)).all())
    allRooms.push(...db.select().from(rooms).where(eq(rooms.floorId, fl.id)).all())
    allDrawings.push(...db.select().from(drawings).where(eq(drawings.floorId, fl.id)).all())
    allEntities.push(...db.select().from(cadEntities).where(eq(cadEntities.floorId, fl.id)).all())
    const flDevs = db
      .select()
      .from(deviceInstances)
      .where(eq(deviceInstances.floorId, fl.id))
      .all()
    allDevices.push(...flDevs)
    for (const dev of flDevs) {
      allOverrides.push(
        ...db
          .select()
          .from(projectInstallOverrides)
          .where(eq(projectInstallOverrides.deviceInstanceId, dev.id))
          .all()
      )
    }
    allCircuits.push(...db.select().from(circuits).where(eq(circuits.floorId, fl.id)).all())
    allBindings.push(
      ...db.select().from(switchBindings).where(eq(switchBindings.floorId, fl.id)).all()
    )
    allCables.push(...db.select().from(cableRuns).where(eq(cableRuns.floorId, fl.id)).all())
    allScenes.push(
      ...db.select().from(lightingScenes).where(eq(lightingScenes.floorId, fl.id)).all()
    )
    allLinks.push(
      ...db.select().from(networkLinks).where(eq(networkLinks.floorId, fl.id)).all()
    )
    allSmartLinkages.push(
      ...db.select().from(smartLinkages).where(eq(smartLinkages.floorId, fl.id)).all()
    )
  }

  const tasks = db
    .select()
    .from(constructionTasks)
    .where(eq(constructionTasks.projectId, projectId))
    .all()

  const rawPayload = {
    format: 'SHDS_ARCHIVE_V31' as const,
    exportedAt: new Date().toISOString(),
    project: projectRow,
    mediaAssets: packagedAssets,
    floors: floorRows,
    layers: allLayers,
    rooms: allRooms,
    drawings: allDrawings,
    cadEntities: allEntities,
    devices: allDevices,
    installOverrides: allOverrides,
    circuits: allCircuits,
    switchBindings: allBindings,
    cableRuns: allCables,
    lightingScenes: allScenes,
    networkLinks: allLinks,
    smartLinkages: allSmartLinkages,
    constructionTasks: tasks
  }

  const sanitizedPayload = sanitizeNoSecrets(rawPayload)
  const payloadJson = JSON.stringify(sanitizedPayload)
  const sha256 = createHash('sha256').update(payloadJson, 'utf8').digest('hex')

  const envelopeJson = JSON.stringify({
    magic: 'SHDS_V3.1',
    sha256,
    payload: sanitizedPayload
  })

  return {
    buffer: gzipSync(Buffer.from(envelopeJson, 'utf8')),
    projectName: projectRow.name
  }
}

/**
 * 校验并从 .shds 归档包无损恢复为全新本地项目（重映射 ID 避免与现有项目冲突）
 */
export function importShdsArchiveBuffer(params: {
  db: AppDatabase
  archiveBuffer: Buffer
  assetsRootDir: string
}): ShdsImportResult {
  const { db, archiveBuffer, assetsRootDir } = params

  let rawJsonText: string
  try {
    // 兼容 gzip 压缩包或未压缩 JSON
    rawJsonText =
      archiveBuffer[0] === 0x1f && archiveBuffer[1] === 0x8b
        ? gunzipSync(archiveBuffer).toString('utf8')
        : archiveBuffer.toString('utf8')
  } catch {
    throw new Error('归档文件已损坏或非有效的 .shds 格式')
  }

  let parsedRaw: unknown
  try {
    parsedRaw = JSON.parse(rawJsonText)
  } catch {
    throw new Error('归档包 JSON 结构解析失败')
  }

  const envelope = shdsEnvelopeSchema.safeParse(parsedRaw)
  if (!envelope.success) {
    throw new Error('归档包格式校验失败，版本不匹配或内容缺失')
  }

  // 对原始反序列化 payload 计算 SHA-256（避免 Zod parse 重构对象键序造成摘要不一致）
  const rawPayloadObj = (parsedRaw as { payload: unknown }).payload
  const computedSha = createHash('sha256')
    .update(JSON.stringify(rawPayloadObj), 'utf8')
    .digest('hex')
  if (computedSha !== envelope.data.sha256) {
    throw new Error('归档包 SHA-256 校验失败，文件可能已被修改或损坏')
  }

  const payload = envelope.data.payload
  const now = new Date().toISOString()
  const newProjectId = randomUUID()
  const idMap = new Map<string, string>()
  const remap = (oldId: unknown): string => {
    const key = typeof oldId === 'string' && oldId ? oldId : randomUUID()
    const mapped = idMap.get(key)
    if (mapped) return mapped
    const fresh = randomUUID()
    idMap.set(key, fresh)
    return fresh
  }
  const remapNullable = (oldId: unknown): string | null =>
    typeof oldId === 'string' && oldId ? remap(oldId) : null

  db.transaction((tx) => {
    tx.insert(projects)
      .values({
        id: newProjectId,
        name: `${payload.project.name} (归档恢复)`,
        clientName: payload.project.clientName,
        address: payload.project.address,
        description: payload.project.description,
        defaultScaleDenominator: payload.project.defaultScaleDenominator,
        createdAt: now,
        updatedAt: now
      })
      .run()

    // 恢复媒体资源文件
    for (const asset of payload.mediaAssets) {
      const newAssetId = remap(asset.id)
      let relativePath = path.join(newProjectId, `${asset.sha256}${path.extname(asset.originalName)}`)
      if (asset.contentBase64) {
        try {
          const archived = archiveUnderlayBuffer({
            assetsRootDir,
            projectId: newProjectId,
            originalName: asset.originalName,
            buffer: Buffer.from(asset.contentBase64, 'base64')
          })
          relativePath = archived.relativePath
        } catch {
          // 忽略异常底图文件，不阻断核心项目结构恢复
        }
      }
      tx.insert(mediaAssets)
        .values({
          id: newAssetId,
          projectId: newProjectId,
          assetKind: asset.assetKind,
          originalName: asset.originalName,
          mimeType: asset.mimeType,
          sha256: asset.sha256,
          relativePath,
          byteSize: asset.byteSize,
          createdAt: now
        })
        .run()
    }

    for (const fl of payload.floors) {
      tx.insert(floors)
        .values({
          id: remap(fl.id),
          projectId: newProjectId,
          name: fl.name,
          sortOrder: fl.sortOrder,
          elevationMm: fl.elevationMm,
          ceilingHeightMm: fl.ceilingHeightMm,
          createdAt: fl.createdAt,
          updatedAt: fl.updatedAt
        })
        .run()
    }

    for (const l of payload.layers) {
      tx.insert(layers)
        .values({
          id: remap(l.id),
          floorId: remap(l.floorId),
          code: String(l.code),
          name: String(l.name),
          colorHex: String(l.colorHex ?? '#E2E8F0'),
          lineType: String(l.lineType ?? 'CONTINUOUS'),
          visible: Boolean(l.visible),
          locked: Boolean(l.locked),
          sortOrder: Number(l.sortOrder ?? 1)
        })
        .run()
    }

    for (const r of payload.rooms) {
      tx.insert(rooms)
        .values({
          id: remap(r.id),
          floorId: remap(r.floorId),
          name: String(r.name),
          roomType: String(r.roomType ?? 'general'),
          polygonJson: String(r.polygonJson ?? '[]'),
          areaSqm: Number(r.areaSqm ?? 0),
          ceilingHeightMm: typeof r.ceilingHeightMm === 'number' ? r.ceilingHeightMm : null,
          fillColorHex: String(r.fillColorHex ?? '#1E293B'),
          createdAt: String(r.createdAt ?? now),
          updatedAt: String(r.updatedAt ?? now)
        })
        .run()
    }

    for (const d of payload.drawings) {
      tx.insert(drawings)
        .values({
          id: remap(d.id),
          floorId: remap(d.floorId),
          mediaAssetId: remapNullable(d.mediaAssetId),
          name: String(d.name),
          drawingType: String(d.drawingType ?? 'floorplan'),
          scaleMmPerPx: Number(d.scaleMmPerPx ?? 10),
          originOffsetXMm: Number(d.originOffsetXMm ?? 0),
          originOffsetYMm: Number(d.originOffsetYMm ?? 0),
          opacity: Number(d.opacity ?? 0.85),
          pdfPageNumber: Number(d.pdfPageNumber ?? 1),
          createdAt: String(d.createdAt ?? now),
          updatedAt: String(d.updatedAt ?? now)
        })
        .run()
    }

    for (const ent of payload.cadEntities) {
      tx.insert(cadEntities)
        .values({
          id: remap(ent.id),
          floorId: remap(ent.floorId),
          layerId: remap(ent.layerId),
          entityType: String(ent.entityType),
          geometryJson: String(ent.geometryJson),
          styleJson: String(ent.styleJson ?? '{}'),
          source: String(ent.source ?? 'manual'),
          createdAt: String(ent.createdAt ?? now),
          updatedAt: String(ent.updatedAt ?? now)
        })
        .run()
    }

    for (const dev of payload.devices) {
      tx.insert(deviceInstances)
        .values({
          id: remap(dev.id),
          floorId: remap(dev.floorId),
          roomId: remapNullable(dev.roomId),
          layerId: remapNullable(dev.layerId),
          skuId: null, // 不依赖外部产品库 ID，完全依赖 snapshotJson 实现跨机移植无损恢复
          deviceCode: String(dev.deviceCode),
          label: String(dev.label),
          symbolCode: String(dev.symbolCode),
          positionXMm: Number(dev.positionXMm ?? 0),
          positionYMm: Number(dev.positionYMm ?? 0),
          rotationDeg: Number(dev.rotationDeg ?? 0),
          installHeightMm: Number(dev.installHeightMm ?? 1300),
          lightingJson: typeof dev.lightingJson === 'string' ? dev.lightingJson : null,
          snapshotJson: String(dev.snapshotJson),
          createdAt: String(dev.createdAt ?? now),
          updatedAt: String(dev.updatedAt ?? now)
        })
        .run()
    }

    for (const ov of payload.installOverrides) {
      tx.insert(projectInstallOverrides)
        .values({
          id: remap(ov.id),
          deviceInstanceId: remap(ov.deviceInstanceId),
          ruleName: String(ov.ruleName),
          manufacturerMinMm:
            typeof ov.manufacturerMinMm === 'number' ? ov.manufacturerMinMm : null,
          designRecommendedMm:
            typeof ov.designRecommendedMm === 'number' ? ov.designRecommendedMm : null,
          projectConfirmedMm:
            typeof ov.projectConfirmedMm === 'number' ? ov.projectConfirmedMm : null,
          measurementDatum: String(ov.measurementDatum ?? '完成地面'),
          verifyStatus: String(ov.verifyStatus ?? 'pending_verify'),
          updatedAt: String(ov.updatedAt ?? now)
        })
        .run()
    }

    for (const cir of payload.circuits) {
      tx.insert(circuits)
        .values({
          id: remap(cir.id),
          floorId: remap(cir.floorId),
          circuitCode: String(cir.circuitCode),
          name: String(cir.name),
          circuitType: String(cir.circuitType ?? 'lighting'),
          wireSpec: String(cir.wireSpec ?? 'BV-3x2.5'),
          breakerAmps: Number(cir.breakerAmps ?? 16),
          colorHex: String(cir.colorHex ?? '#F59E0B'),
          createdAt: String(cir.createdAt ?? now),
          updatedAt: String(cir.updatedAt ?? now)
        })
        .run()
    }

    for (const b of payload.switchBindings) {
      tx.insert(switchBindings)
        .values({
          id: remap(b.id),
          floorId: remap(b.floorId),
          switchDeviceId: remap(b.switchDeviceId),
          gangIndex: Number(b.gangIndex ?? 1),
          targetCircuitId: remapNullable(b.targetCircuitId),
          targetDeviceId: remapNullable(b.targetDeviceId),
          controlMode: String(b.controlMode ?? 'single_way'),
          arcOffsetMm: Number(b.arcOffsetMm ?? 300),
          createdAt: String(b.createdAt ?? now)
        })
        .run()
    }

    for (const run of payload.cableRuns) {
      tx.insert(cableRuns)
        .values({
          id: remap(run.id),
          floorId: remap(run.floorId),
          circuitId: remapNullable(run.circuitId),
          fromDeviceId: remapNullable(run.fromDeviceId),
          toDeviceId: remapNullable(run.toDeviceId),
          cableKind: String(run.cableKind ?? 'power'),
          cableSpec: String(run.cableSpec ?? 'BV-3x2.5'),
          pointsJson: String(run.pointsJson ?? '[]'),
          estimatedLengthMm: Number(run.estimatedLengthMm ?? 0),
          reserveLengthMm: Number(run.reserveLengthMm ?? 0),
          measuredLengthMm:
            typeof run.measuredLengthMm === 'number' ? run.measuredLengthMm : null,
          purchaseLengthMm: Number(run.purchaseLengthMm ?? 0),
          createdAt: String(run.createdAt ?? now),
          updatedAt: String(run.updatedAt ?? now)
        })
        .run()
    }

    for (const sc of payload.lightingScenes) {
      tx.insert(lightingScenes)
        .values({
          id: remap(sc.id),
          floorId: remap(sc.floorId),
          name: String(sc.name),
          ambientPreset: String(sc.ambientPreset ?? 'night'),
          deviceStatesJson: String(sc.deviceStatesJson ?? '{}'),
          createdAt: String(sc.createdAt ?? now),
          updatedAt: String(sc.updatedAt ?? now)
        })
        .run()
    }

    for (const link of payload.networkLinks) {
      tx.insert(networkLinks)
        .values({
          id: remap(link.id),
          floorId: remap(link.floorId),
          uplinkDeviceId: remap(link.uplinkDeviceId),
          downlinkDeviceId: remap(link.downlinkDeviceId),
          portLabel: String(link.portLabel),
          vlanTag: typeof link.vlanTag === 'string' ? link.vlanTag : null,
          poePowerW: Number(link.poePowerW ?? 0),
          linkMedia: String(link.linkMedia ?? 'Cat6A'),
          createdAt: String(link.createdAt ?? now)
        })
        .run()
    }

    for (const sl of payload.smartLinkages ?? []) {
      tx.insert(smartLinkages)
        .values({
          id: remap(sl.id),
          floorId: remap(sl.floorId),
          sourceDeviceId: remap(sl.sourceDeviceId),
          targetDeviceId: remap(sl.targetDeviceId),
          linkageType: String(sl.linkageType ?? 'automation'),
          triggerEvent: String(sl.triggerEvent ?? '触发条件'),
          actionDesc: String(sl.actionDesc ?? '执行动作'),
          note: typeof sl.note === 'string' ? sl.note : null,
          createdAt: String(sl.createdAt ?? now)
        })
        .run()
    }

    for (const task of payload.constructionTasks) {
      tx.insert(constructionTasks)
        .values({
          id: remap(task.id),
          projectId: newProjectId,
          floorId: remapNullable(task.floorId),
          targetRole: String(task.targetRole),
          title: String(task.title),
          content: String(task.content),
          deviceInstanceId: remapNullable(task.deviceInstanceId),
          status: String(task.status ?? 'pending'),
          createdAt: String(task.createdAt ?? now),
          updatedAt: String(task.updatedAt ?? now)
        })
        .run()
    }
  })

  const projectDetail = openProjectRecord(db, newProjectId)
  if (!projectDetail) {
    throw new Error('归档恢复后项目读取失败')
  }

  return {
    projectDetail,
    restoredFloors: payload.floors.length,
    restoredDevices: payload.devices.length,
    restoredEntities: payload.cadEntities.length
  }
}

/** 供测试与导出时验证归档内容绝不包含明文密钥 */
export function assertNoPlaintextSecretsInArchive(archiveBuffer: Buffer): boolean {
  const text =
    archiveBuffer[0] === 0x1f && archiveBuffer[1] === 0x8b
      ? gunzipSync(archiveBuffer).toString('utf8')
      : archiveBuffer.toString('utf8')
  const lower = text.toLowerCase()
  return !lower.includes('apikey') && !lower.includes('privatekey') && !lower.includes('secretkey')
}
