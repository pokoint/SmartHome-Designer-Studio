import { randomUUID } from 'node:crypto'
import { asc, eq } from 'drizzle-orm'
import type { HandoverTaskDraft } from '../../../shared/engineering/handover'
import type {
  CreateHandoverTaskInput,
  UpdateHandoverStatusInput
} from '../../../shared/ipc/schemas'
import type { ConstructionTaskRecord, HandoverRole } from '../../../shared/types/domain'
import type { AppDatabase } from '../client'
import { constructionTasks } from '../schema'

/**
 * 6 角色施工交底任务单 SQLite 数据仓库
 */

export function listHandoverTasksRecord(
  db: AppDatabase,
  projectId: string
): ConstructionTaskRecord[] {
  const rows = db
    .select()
    .from(constructionTasks)
    .where(eq(constructionTasks.projectId, projectId))
    .orderBy(asc(constructionTasks.targetRole), asc(constructionTasks.createdAt))
    .all()

  return rows.map((r) => ({
    id: r.id,
    projectId: r.projectId,
    floorId: r.floorId,
    targetRole: r.targetRole as HandoverRole,
    title: r.title,
    content: r.content,
    deviceInstanceId: r.deviceInstanceId,
    status: (r.status as ConstructionTaskRecord['status']) ?? 'pending',
    createdAt: r.createdAt,
    updatedAt: r.updatedAt
  }))
}

export function createHandoverTaskRecord(
  db: AppDatabase,
  input: CreateHandoverTaskInput
): ConstructionTaskRecord {
  const now = new Date().toISOString()
  const id = randomUUID()
  db.insert(constructionTasks)
    .values({
      id,
      projectId: input.projectId,
      floorId: input.floorId ?? null,
      targetRole: input.targetRole,
      title: input.title.trim(),
      content: input.content.trim(),
      deviceInstanceId: input.deviceInstanceId ?? null,
      status: 'pending',
      createdAt: now,
      updatedAt: now
    })
    .run()

  return {
    id,
    projectId: input.projectId,
    floorId: input.floorId ?? null,
    targetRole: input.targetRole,
    title: input.title.trim(),
    content: input.content.trim(),
    deviceInstanceId: input.deviceInstanceId ?? null,
    status: 'pending',
    createdAt: now,
    updatedAt: now
  }
}

export function replaceAutoHandoverTasksRecord(
  db: AppDatabase,
  projectId: string,
  drafts: readonly HandoverTaskDraft[]
): ConstructionTaskRecord[] {
  const now = new Date().toISOString()
  db.transaction((tx) => {
    tx.delete(constructionTasks).where(eq(constructionTasks.projectId, projectId)).run()
    if (drafts.length > 0) {
      tx.insert(constructionTasks)
        .values(
          drafts.map((d) => ({
            id: randomUUID(),
            projectId,
            floorId: d.floorId,
            targetRole: d.targetRole,
            title: d.title,
            content: d.content,
            deviceInstanceId: d.deviceInstanceId,
            status: 'pending',
            createdAt: now,
            updatedAt: now
          }))
        )
        .run()
    }
  })
  return listHandoverTasksRecord(db, projectId)
}

export function updateHandoverStatusRecord(
  db: AppDatabase,
  input: UpdateHandoverStatusInput
): ConstructionTaskRecord | null {
  const existing = db
    .select()
    .from(constructionTasks)
    .where(eq(constructionTasks.id, input.taskId))
    .get()
  if (!existing) return null

  const now = new Date().toISOString()
  db.update(constructionTasks)
    .set({ status: input.status, updatedAt: now })
    .where(eq(constructionTasks.id, input.taskId))
    .run()

  return {
    id: existing.id,
    projectId: existing.projectId,
    floorId: existing.floorId,
    targetRole: existing.targetRole as HandoverRole,
    title: existing.title,
    content: existing.content,
    deviceInstanceId: existing.deviceInstanceId,
    status: input.status,
    createdAt: existing.createdAt,
    updatedAt: now
  }
}

export function deleteHandoverTaskRecord(db: AppDatabase, taskId: string): boolean {
  const res = db.delete(constructionTasks).where(eq(constructionTasks.id, taskId)).run()
  return res.changes > 0
}
