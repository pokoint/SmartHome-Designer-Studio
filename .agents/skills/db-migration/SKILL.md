---
name: db-migration
description: 使用 Drizzle ORM 安全新增或修改本地 SQLite 数据表，生成迁移脚本并验证外键与升级安全。
---
# 技能：SQLite 数据库迁移（db-migration）

1. 修改 `src/main/db/schema.ts`，严格遵守 SSOT（设备坐标在 `device_instances`，CAD 矢量线在 `cad_entities`）。
2. 运行 `pnpm run db:generate` 生成 SQL migration，核查无破坏性删表或静默丢列。
3. 在临时 SQLite 库中开启 `PRAGMA foreign_keys = ON;` 验证空库建表与增量升级。
4. 运行 `pnpm run test:db` 与 `pnpm run typecheck`。
