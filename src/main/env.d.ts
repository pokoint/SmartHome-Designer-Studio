/**
 * Electron-Vite Worker 模块类型声明（支持 *?nodeWorker 导入）
 */
declare module '*?nodeWorker' {
  import type { Worker } from 'node:worker_threads'
  const createWorker: (options?: Record<string, unknown>) => Worker
  export default createWorker
}
