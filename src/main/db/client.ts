import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { drizzle, BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import * as schema from './schema'

/** 带完整 Schema 类型提示的 Drizzle 数据库实例类型 */
export type AppDatabase = BetterSQLite3Database<typeof schema>

/** 数据库连接句柄（同时暴露底层 sqlite 以供关闭连接或事务校验） */
export interface DatabaseHandle {
  db: AppDatabase
  sqlite: Database.Database
  close: () => void
}

/**
 * 解析默认的 Drizzle 迁移脚本目录
 * - 开发环境（electron-vite dev / vitest）：位于项目根目录下的 drizzle/
 * - 打包生产环境（electron-builder asarUnpack）：优先检查 process.resourcesPath/app.asar.unpacked/drizzle
 */
export function getDefaultMigrationsFolder(): string {
  const candidateDirs: string[] = [
    path.resolve(process.cwd(), 'drizzle'),
    path.resolve(__dirname, '../../drizzle')
  ]

  // 打包后若 drizzle 目录被拆包到 app.asar.unpacked，优先使用可正常读取的物理路径
  if (typeof process.resourcesPath === 'string' && process.resourcesPath.length > 0) {
    candidateDirs.unshift(path.join(process.resourcesPath, 'app.asar.unpacked', 'drizzle'))
    candidateDirs.unshift(path.join(process.resourcesPath, 'drizzle'))
  }

  for (const dir of candidateDirs) {
    if (fs.existsSync(dir)) {
      return dir
    }
  }

  return path.resolve(process.cwd(), 'drizzle')
}

/**
 * 创建并初始化本地 SQLite 数据库连接
 * 1. 自动创建父目录（使用 path.dirname，兼容 Windows 反斜杠与长路径）
 * 2. 强制开启 PRAGMA foreign_keys = ON 与 WAL 日志模式
 * 3. 自动执行 Drizzle 增量迁移建表
 */
export function createDatabase(
  dbPath: string,
  migrationsFolder: string = getDefaultMigrationsFolder()
): DatabaseHandle {
  // 确保数据库文件所在目录存在
  const parentDir = path.dirname(dbPath)
  fs.mkdirSync(parentDir, { recursive: true })

  const sqlite = new Database(dbPath)

  // 严格开启外键约束与 WAL 模式（并发读写更稳健且不易损坏）
  sqlite.pragma('foreign_keys = ON')
  sqlite.pragma('journal_mode = WAL')

  const db = drizzle(sqlite, { schema })

  // 执行初始建表或增量迁移（幂等操作，已执行的迁移会自动跳过）
  migrate(db, { migrationsFolder })

  return {
    db,
    sqlite,
    close: () => {
      if (sqlite.open) {
        sqlite.close()
      }
    }
  }
}
