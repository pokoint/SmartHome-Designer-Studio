import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'

// ESLint 9 扁平化配置：强化 TypeScript 严格校验与 Electron 4 层进程隔离边界
export default tseslint.config(
  {
    ignores: ['out/**', 'dist/**', 'release/**', 'node_modules/**', 'drizzle/**']
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.js', '**/*.cjs'],
    languageOptions: {
      globals: {
        ...globals.node
      }
    }
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: {
        ...globals.node,
        ...globals.browser
      }
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }
      ],
      '@typescript-eslint/no-explicit-any': 'error'
    }
  },
  {
    // 前端渲染层（Renderer）：强制禁止直接导入 Node 模块、数据库或 Electron API
    files: ['src/renderer/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'fs', message: '渲染进程禁止引入 fs，请通过 window.api 调用主进程' },
            { name: 'node:fs', message: '渲染进程禁止引入 node:fs，请通过 window.api 调用主进程' },
            { name: 'path', message: '渲染进程禁止引入 path，请由主进程处理路径' },
            { name: 'node:path', message: '渲染进程禁止引入 node:path，请由主进程处理路径' },
            { name: 'better-sqlite3', message: '渲染进程禁止直接访问 SQLite 数据库' },
            { name: 'electron', message: '渲染进程禁止直接引入 electron，请通过 preload 白名单调用' },
            { name: 'child_process', message: '渲染进程禁止引入 child_process' },
            { name: 'os', message: '渲染进程禁止引入 os' },
            { name: 'net', message: '渲染进程禁止引入 net' },
            { name: 'crypto', message: '渲染进程禁止引入 crypto' }
          ]
        }
      ]
    }
  },
  {
    // 共享纯 TypeScript 层（Shared）：严禁依赖 Electron、React 或 SQLite 驱动
    files: ['src/shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'electron', message: 'src/shared 必须保持零 Electron 依赖' },
            { name: 'react', message: 'src/shared 必须保持零 React 依赖' },
            { name: 'better-sqlite3', message: 'src/shared 必须保持零数据库驱动依赖' }
          ]
        }
      ]
    }
  }
)
