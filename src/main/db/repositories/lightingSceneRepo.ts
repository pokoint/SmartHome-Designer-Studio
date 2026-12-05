import { randomUUID } from 'node:crypto'
import { asc, eq } from 'drizzle-orm'
import type {
  CreateLightingSceneInput,
  UpdateLightingSceneInput
} from '../../../shared/ipc/schemas'
import { buildDefaultLightingScenes } from '../../../shared/lighting/scene3d'
import type {
  AmbientPreset,
  LightingSceneDeviceState,
  LightingSceneRecord
} from '../../../shared/types/domain'
import type { AppDatabase } from '../client'
import { lightingScenes } from '../schema'
import { listFloorDevices } from './deviceRepo'

/**
 * 智能灯光情景模式 SQLite 数据仓库
 * 管理照明场景（全亮/会客/观影/起夜及自定义场景）与每盏灯的开关/亮度/色温快照
 */

function mapRowToLightingScene(row: typeof lightingScenes.$inferSelect): LightingSceneRecord {
  let parsedStates: Record<string, LightingSceneDeviceState> = {}
  try {
    parsedStates = JSON.parse(row.deviceStatesJson) as Record<string, LightingSceneDeviceState>
  } catch {
    parsedStates = {}
  }
  const ambient: AmbientPreset =
    row.ambientPreset === 'day' || row.ambientPreset === 'dusk' || row.ambientPreset === 'night'
      ? row.ambientPreset
      : 'night'

  return {
    id: row.id,
    floorId: row.floorId,
    name: row.name,
    ambientPreset: ambient,
    deviceStates: parsedStates,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  }
}

/** 查询指定楼层的全部灯光情景列表 */
export function listFloorLightingScenes(db: AppDatabase, floorId: string): LightingSceneRecord[] {
  const rows = db
    .select()
    .from(lightingScenes)
    .where(eq(lightingScenes.floorId, floorId))
    .orderBy(asc(lightingScenes.createdAt))
    .all()

  return rows.map(mapRowToLightingScene)
}

/** 创建一条灯光情景记录 */
export function createLightingSceneRecord(
  db: AppDatabase,
  input: CreateLightingSceneInput
): LightingSceneRecord {
  const now = new Date().toISOString()
  const id = randomUUID()
  db.insert(lightingScenes)
    .values({
      id,
      floorId: input.floorId,
      name: input.name,
      ambientPreset: input.ambientPreset,
      deviceStatesJson: JSON.stringify(input.deviceStates),
      createdAt: now,
      updatedAt: now
    })
    .run()

  const created = db.select().from(lightingScenes).where(eq(lightingScenes.id, id)).get()
  if (!created) {
    throw new Error('创建灯光场景后未能读取记录')
  }
  return mapRowToLightingScene(created)
}

/** 更新灯光情景名称、环境时段或各灯具亮度色温状态 */
export function updateLightingSceneRecord(
  db: AppDatabase,
  input: UpdateLightingSceneInput
): LightingSceneRecord {
  const existing = db
    .select()
    .from(lightingScenes)
    .where(eq(lightingScenes.id, input.sceneId))
    .get()
  if (!existing) {
    throw new Error('目标灯光场景不存在或已被删除')
  }

  const now = new Date().toISOString()
  db.update(lightingScenes)
    .set({
      name: input.name ?? existing.name,
      ambientPreset: input.ambientPreset ?? existing.ambientPreset,
      deviceStatesJson:
        input.deviceStates !== undefined
          ? JSON.stringify(input.deviceStates)
          : existing.deviceStatesJson,
      updatedAt: now
    })
    .where(eq(lightingScenes.id, input.sceneId))
    .run()

  const updated = db
    .select()
    .from(lightingScenes)
    .where(eq(lightingScenes.id, input.sceneId))
    .get()
  if (!updated) {
    throw new Error('更新灯光场景后未能读取记录')
  }
  return mapRowToLightingScene(updated)
}

/** 删除灯光情景 */
export function deleteLightingSceneRecord(db: AppDatabase, sceneId: string): void {
  db.delete(lightingScenes).where(eq(lightingScenes.id, sceneId)).run()
}

/**
 * 一键为楼层补齐 4 套标准灯光情景（全亮模式 / 会客模式 / 观影模式 / 起夜模式）
 * 若同名场景已存在，则保留原有自定义参数并仅补充新增灯具的默认状态
 */
export function seedDefaultLightingScenesRecord(
  db: AppDatabase,
  floorId: string
): LightingSceneRecord[] {
  const devices = listFloorDevices(db, floorId)
  const drafts = buildDefaultLightingScenes(devices)
  const existing = listFloorLightingScenes(db, floorId)
  const byName = new Map(existing.map((scene) => [scene.name, scene]))
  const now = new Date().toISOString()

  db.transaction((tx) => {
    for (const draft of drafts) {
      const matched = byName.get(draft.name)
      if (!matched) {
        tx.insert(lightingScenes)
          .values({
            id: randomUUID(),
            floorId,
            name: draft.name,
            ambientPreset: draft.ambientPreset,
            deviceStatesJson: JSON.stringify(draft.deviceStates),
            createdAt: now,
            updatedAt: now
          })
          .run()
      } else {
        // 仅补充尚未配置过的灯具，避免覆盖设计师已手动调整的亮度/色温
        const mergedStates: Record<string, LightingSceneDeviceState> = {
          ...draft.deviceStates,
          ...matched.deviceStates
        }
        tx.update(lightingScenes)
          .set({
            deviceStatesJson: JSON.stringify(mergedStates),
            updatedAt: now
          })
          .where(eq(lightingScenes.id, matched.id))
          .run()
      }
    }
  })

  return listFloorLightingScenes(db, floorId)
}
