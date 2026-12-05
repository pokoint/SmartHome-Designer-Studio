import { randomUUID } from 'node:crypto'
import { asc, desc, eq, sql } from 'drizzle-orm'
import { DEFAULT_STANDARD_LAYERS } from '../../../shared/cad/defaultLayers'
import type { CreateProjectInput } from '../../../shared/ipc/schemas'
import type {
  FloorSummary,
  LayerSummary,
  ProjectDetail,
  ProjectSummary
} from '../../../shared/types/domain'
import type { AppDatabase } from '../client'
import { floors, layers, projects } from '../schema'

/**
 * 项目数据仓库（只负责 SQLite 读写与事务，不包含 IPC 或 UI 逻辑）
 */

/**
 * 在单个 SQLite 同步事务中创建新项目：
 * 1. 写入项目主表记录
 * 2. 自动生成默认楼层“1F 一层”（默认结构层高 2800mm、吊顶高 2600mm）
 * 3. 为该楼层初始化 9 个国标 CAD 标准图层
 */
export function createProjectRecord(
  db: AppDatabase,
  input: CreateProjectInput
): ProjectDetail {
  const now = new Date().toISOString()
  const projectId = randomUUID()
  const floorId = randomUUID()
  const scaleDenominator = input.defaultScaleDenominator ?? 100

  return db.transaction((tx) => {
    tx.insert(projects)
      .values({
        id: projectId,
        name: input.name.trim(),
        clientName: input.clientName?.trim() || null,
        address: input.address?.trim() || null,
        description: input.description?.trim() || null,
        defaultScaleDenominator: scaleDenominator,
        createdAt: now,
        updatedAt: now
      })
      .run()

    tx.insert(floors)
      .values({
        id: floorId,
        projectId,
        name: '1F 一层',
        sortOrder: 1,
        elevationMm: 2800,
        ceilingHeightMm: 2600,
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

    const projectSummary: ProjectSummary = {
      id: projectId,
      name: input.name.trim(),
      clientName: input.clientName?.trim() || null,
      address: input.address?.trim() || null,
      description: input.description?.trim() || null,
      defaultScaleDenominator: scaleDenominator,
      floorCount: 1,
      createdAt: now,
      updatedAt: now
    }

    const floorSummary: FloorSummary = {
      id: floorId,
      projectId,
      name: '1F 一层',
      sortOrder: 1,
      elevationMm: 2800,
      ceilingHeightMm: 2600
    }

    const layerSummaries: LayerSummary[] = layerRows.map((row) => ({
      id: row.id,
      floorId: row.floorId,
      code: row.code,
      name: row.name,
      colorHex: row.colorHex,
      lineType: row.lineType,
      visible: row.visible,
      locked: row.locked,
      sortOrder: row.sortOrder
    }))

    return {
      project: projectSummary,
      floors: [floorSummary],
      activeFloorId: floorId,
      layers: layerSummaries
    }
  })
}

/**
 * 查询本地所有项目摘要（按最近更新时间倒序排列，并附带楼层统计数）
 */
export function listProjectRecords(db: AppDatabase): ProjectSummary[] {
  const rows = db
    .select({
      id: projects.id,
      name: projects.name,
      clientName: projects.clientName,
      address: projects.address,
      description: projects.description,
      defaultScaleDenominator: projects.defaultScaleDenominator,
      floorCount: sql<number>`count(${floors.id})`.mapWith(Number),
      createdAt: projects.createdAt,
      updatedAt: projects.updatedAt
    })
    .from(projects)
    .leftJoin(floors, eq(projects.id, floors.projectId))
    .groupBy(projects.id)
    .orderBy(desc(projects.updatedAt))
    .all()

  return rows
}

/**
 * 根据项目 ID 打开项目并加载楼层与全部图层；项目不存在时返回 null
 */
export function openProjectRecord(
  db: AppDatabase,
  projectId: string
): ProjectDetail | null {
  const projectRow = db
    .select()
    .from(projects)
    .where(eq(projects.id, projectId))
    .get()

  if (!projectRow) {
    return null
  }

  const floorRows = db
    .select()
    .from(floors)
    .where(eq(floors.projectId, projectId))
    .orderBy(asc(floors.sortOrder))
    .all()

  const activeFloorId = floorRows[0]?.id ?? ''

  // 查询该项目下所有楼层的图层列表
  const layerRows =
    floorRows.length > 0
      ? db
          .select({
            id: layers.id,
            floorId: layers.floorId,
            code: layers.code,
            name: layers.name,
            colorHex: layers.colorHex,
            lineType: layers.lineType,
            visible: layers.visible,
            locked: layers.locked,
            sortOrder: layers.sortOrder
          })
          .from(layers)
          .innerJoin(floors, eq(layers.floorId, floors.id))
          .where(eq(floors.projectId, projectId))
          .orderBy(asc(layers.sortOrder))
          .all()
      : []

  return {
    project: {
      id: projectRow.id,
      name: projectRow.name,
      clientName: projectRow.clientName,
      address: projectRow.address,
      description: projectRow.description,
      defaultScaleDenominator: projectRow.defaultScaleDenominator,
      floorCount: floorRows.length,
      createdAt: projectRow.createdAt,
      updatedAt: projectRow.updatedAt
    },
    floors: floorRows.map((f) => ({
      id: f.id,
      projectId: f.projectId,
      name: f.name,
      sortOrder: f.sortOrder,
      elevationMm: f.elevationMm,
      ceilingHeightMm: f.ceilingHeightMm
    })),
    activeFloorId,
    layers: layerRows
  }
}

/** 永久删除项目（SQLite 外键自动级联清理全部楼层、底图、设备与连线记录） */
export function deleteProjectRecord(db: AppDatabase, projectId: string): boolean {
  const res = db.delete(projects).where(eq(projects.id, projectId)).run()
  return res.changes > 0
}
