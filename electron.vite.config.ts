import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

// Electron-Vite 三端构建配置：主进程(main)、预加载桥接层(preload)、前端渲染层(renderer)
export default defineConfig({
  main: {
    // 外部化 node_modules 依赖（如 better-sqlite3 原生模块），同时允许打包 src/shared
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve(__dirname, 'src/shared')
      }
    }
  },
  preload: {
    // preload 运行在 sandbox: true 环境，需将 src/shared/* 内联打包进来，仅外部化 electron
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve(__dirname, 'src/shared')
      }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@shared': resolve(__dirname, 'src/shared'),
        '@renderer': resolve(__dirname, 'src/renderer/src')
      }
    },
    plugins: [react()]
  }
})
