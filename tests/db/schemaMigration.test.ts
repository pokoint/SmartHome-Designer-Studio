import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { createDatabase, type DatabaseHandle } from '../../src/main/db/client'
import { saveFloorCadSnapshotRecord } from '../../src/main/db/repositories/floorWorkspaceRepo'
import {
  brands,
  cadEntities,
  deviceInstances,
  floors,
  layers,
  productModels,
  productSkus,
  projects
} from '../../src/main/db/schema'

/**
 * 数据库迁移与约束门禁测试（tests/db/schemaMigration.test.ts）
 * 覆盖：
 * 1. PRAGMA foreign_keys = ON 与 WAL 日志模式
 * 2. PRD 第 3 节全部 19 张核心表均成功创建
 * 3. 外键约束拦截非法插入
 * 4. 删除项目级联删除楼层与图层
 * 5. 产品快照隔离（修改主产品库 SKU 不影响已布置设备 snapshot_json）
 * 6. 重复执行迁移保持幂等不报错
 */

const tempDirs: string[] = []
const handles: DatabaseHandle[] = []

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shds-db-test-'))
  tempDirs.push(dir)
  return path.join(dir, 'nested', 'test.db')
}

afterEach(() => {
  while (handles.length > 0) {
    handles.pop()?.close()
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('SQLite 19 张核心表迁移与外键约束', () => {
  it('必须强制开启 foreign_keys 与 WAL 模式，并生成全部 19 张核心表', () => {
    const dbPath = createTempDbPath()
    const handle = createDatabase(dbPath)
    handles.push(handle)

    const fkRow = handle.sqlite.pragma('foreign_keys', { simple: true })
    const journalMode = handle.sqlite.pragma('journal_mode', { simple: true })

    expect(fkRow).toBe(1)
    expect(String(journalMode).toLowerCase()).toBe('wal')

    const tableRows = handle.sqlite
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle_%'"
      )
      .all() as Array<{ name: string }>

    const tableNames = tableRows.map((row) => row.name)
    const expectedTables = [
      'projects',
      'floors',
      'rooms',
      'drawings',
      'layers',
      'cad_entities',
      'media_assets',
      'brands',
      'product_models',
      'product_skus',
      'device_instances',
      'installation_rules',
      'project_install_overrides',
      'circuits',
      'switch_bindings',
      'cable_runs',
      'lighting_scenes',
      'network_links',
      'construction_tasks',
      'smart_linkages'
    ]

    for (const table of expectedTables) {
      expect(tableNames).toContain(table)
    }
    expect(tableNames).toHaveLength(20)
  })

  it('外键约束必须拦截引用不存在项目的楼层写入，且删除项目时自动级联清理', () => {
    const dbPath = createTempDbPath()
    const handle = createDatabase(dbPath)
    handles.push(handle)

    const now = new Date().toISOString()

    // 插入不存在的 projectId，必须触发 SQLite 外键错误
    expect(() => {
      handle.db
        .insert(floors)
        .values({
          id: 'floor-orphan',
          projectId: 'non-existent-project',
          name: '孤儿楼层',
          sortOrder: 1,
          elevationMm: 2800,
          ceilingHeightMm: 2600,
          createdAt: now,
          updatedAt: now
        })
        .run()
    }).toThrow()

    // 正常插入项目、楼层与图层，验证级联删除
    handle.db
      .insert(projects)
      .values({
        id: 'proj-1',
        name: '级联测试项目',
        defaultScaleDenominator: 100,
        createdAt: now,
        updatedAt: now
      })
      .run()

    handle.db
      .insert(floors)
      .values({
        id: 'floor-1',
        projectId: 'proj-1',
        name: '1F',
        sortOrder: 1,
        elevationMm: 2800,
        ceilingHeightMm: 2600,
        createdAt: now,
        updatedAt: now
      })
      .run()

    handle.db
      .insert(layers)
      .values({
        id: 'layer-1',
        floorId: 'floor-1',
        code: 'A-WALL',
        name: '建筑墙体',
        colorHex: '#94A3B8',
        lineType: 'CONTINUOUS',
        visible: true,
        locked: false,
        sortOrder: 1
      })
      .run()

    handle.db.delete(projects).where(eq(projects.id, 'proj-1')).run()

    expect(handle.db.select().from(floors).all()).toHaveLength(0)
    expect(handle.db.select().from(layers).all()).toHaveLength(0)
  })

  it('产品快照隔离：修改主库 SKU 单价与规格后，已布置设备的 snapshot_json 保持不变', () => {
    const dbPath = createTempDbPath()
    const handle = createDatabase(dbPath)
    handles.push(handle)

    const now = new Date().toISOString()

    handle.db
      .insert(brands)
      .values({ id: 'brand-1', name: 'Aqara', createdAt: now })
      .run()

    handle.db
      .insert(productModels)
      .values({
        id: 'model-1',
        brandId: 'brand-1',
        category: 'switch',
        modelName: 'Z1 Pro 四键开关',
        symbolCode: 'SW_4G_1W',
        protocol: 'Zigbee',
        powerMode: 'L+N',
        ratedPowerW: 1.5,
        poeWatts: 0,
        portCount: 0,
        defaultInstallHeightMm: 1300,
        createdAt: now,
        updatedAt: now
      })
      .run()

    handle.db
      .insert(productSkus)
      .values({
        id: 'sku-1',
        modelId: 'model-1',
        skuCode: 'AQ-Z1P-4G-GRY',
        variantName: '星空灰',
        unitPriceCny: 399,
        dimensionsMmJson: '{"w":86,"h":86,"d":42}',
        createdAt: now,
        updatedAt: now
      })
      .run()

    handle.db
      .insert(projects)
      .values({
        id: 'proj-snap',
        name: '快照隔离测试项目',
        defaultScaleDenominator: 100,
        createdAt: now,
        updatedAt: now
      })
      .run()

    handle.db
      .insert(floors)
      .values({
        id: 'floor-snap',
        projectId: 'proj-snap',
        name: '1F',
        sortOrder: 1,
        elevationMm: 2800,
        ceilingHeightMm: 2600,
        createdAt: now,
        updatedAt: now
      })
      .run()

    const originalSnapshot = JSON.stringify({
      skuCode: 'AQ-Z1P-4G-GRY',
      variantName: '星空灰',
      unitPriceCny: 399
    })

    handle.db
      .insert(deviceInstances)
      .values({
        id: 'dev-1',
        floorId: 'floor-snap',
        skuId: 'sku-1',
        deviceCode: 'SW-001',
        label: '客厅主开关',
        symbolCode: 'SW_4G_1W',
        positionXMm: 2400,
        positionYMm: 1800,
        rotationDeg: 0,
        installHeightMm: 1300,
        snapshotJson: originalSnapshot,
        createdAt: now,
        updatedAt: now
      })
      .run()

    // 模拟产品库后续涨价改名
    handle.db
      .update(productSkus)
      .set({ variantName: '曜石黑', unitPriceCny: 499 })
      .where(eq(productSkus.id, 'sku-1'))
      .run()

    const device = handle.db
      .select()
      .from(deviceInstances)
      .where(eq(deviceInstances.id, 'dev-1'))
      .get()

    expect(device?.snapshotJson).toBe(originalSnapshot)
    expect(JSON.parse(device!.snapshotJson).unitPriceCny).toBe(399)
  })

  it('重复连接已有数据库执行迁移必须幂等且不丢失数据', () => {
    const dbPath = createTempDbPath()
    const first = createDatabase(dbPath)
    const now = new Date().toISOString()

    first.db
      .insert(projects)
      .values({
        id: 'proj-idempotent',
        name: '幂等验证项目',
        defaultScaleDenominator: 100,
        createdAt: now,
        updatedAt: now
      })
      .run()
    first.close()

    const second = createDatabase(dbPath)
    handles.push(second)

    const rows = second.db.select().from(projects).all()
    expect(rows).toHaveLength(1)
    expect(rows[0].name).toBe('幂等验证项目')
  })

  it('saveFloorCadSnapshotRecord 支持 4000+ 条大批量 CAD 图元分片入库，不触发 SQLite 变量数上限报错', () => {
    const dbPath = createTempDbPath()
    const handle = createDatabase(dbPath)
    handles.push(handle)
    const now = new Date().toISOString()

    handle.db
      .insert(projects)
      .values({
        id: 'proj-bulk',
        name: '大批量图元分片保存测试',
        defaultScaleDenominator: 100,
        createdAt: now,
        updatedAt: now
      })
      .run()
    handle.db
      .insert(floors)
      .values({
        id: 'floor-bulk',
        projectId: 'proj-bulk',
        name: '1F',
        sortOrder: 1,
        elevationMm: 2800,
        ceilingHeightMm: 2600,
        createdAt: now,
        updatedAt: now
      })
      .run()
    handle.db
      .insert(layers)
      .values({
        id: 'layer-bulk',
        floorId: 'floor-bulk',
        code: 'A-WALL',
        name: '墙体',
        colorHex: '#E2E8F0',
        lineType: 'CONTINUOUS',
        visible: true,
        locked: false,
        sortOrder: 1
      })
      .run()

    const entities = Array.from({ length: 4000 }, (_, idx) => ({
      id: `bulk-wall-${idx}`,
      floorId: 'floor-bulk',
      layerId: 'layer-bulk',
      entityType: 'wall' as const,
      geometry: {
        type: 'wall' as const,
        start: { xMm: 0, yMm: idx * 300 },
        end: { xMm: 4000, yMm: idx * 300 }
      },
      style: { wallThicknessMm: 200 },
      source: 'manual' as const,
      createdAt: now,
      updatedAt: now
    }))

    const result = saveFloorCadSnapshotRecord(handle.db, {
      floorId: 'floor-bulk',
      entities
    })
    expect(result.savedCount).toBe(4000)
    expect(
      handle.db.select().from(cadEntities).where(eq(cadEntities.floorId, 'floor-bulk')).all()
    ).toHaveLength(4000)
  })
})
