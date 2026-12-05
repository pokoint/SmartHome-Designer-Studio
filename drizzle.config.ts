import { defineConfig } from 'drizzle-kit'

// Drizzle ORM 迁移生成配置：指向主进程 SQLite 表结构定义
export default defineConfig({
  schema: './src/main/db/schema.ts',
  out: './drizzle',
  dialect: 'sqlite'
})
