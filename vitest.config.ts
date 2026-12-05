import { resolve } from 'path'
import { defineConfig } from 'vitest/config'

// Vitest 自动化测试配置（运行在 Node 环境，对齐 @shared 别名）
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared')
    }
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    clearMocks: true
  }
})
