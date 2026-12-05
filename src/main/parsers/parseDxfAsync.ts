import createDxfWorker from '../workers/dxfWorker?nodeWorker'
import { parseDxfContent, type ParsedDxfResult } from './dxfConverter'

interface WorkerOutcome {
  ok: boolean
  result?: ParsedDxfResult
  error?: string
}

/**
 * 异步调用 Worker 线程解析 DXF 文本
 * 说明：在 Vitest 测试环境（未经过 electron-vite 编译 ?nodeWorker）下，自动回退为同逻辑异步解析
 */
export async function parseDxfAsync(dxfText: string): Promise<ParsedDxfResult> {
  // 检测打包后的 electron-vite worker 工厂是否可用
  if (typeof createDxfWorker === 'function') {
    return new Promise<ParsedDxfResult>((resolve, reject) => {
      let worker: ReturnType<typeof createDxfWorker>
      try {
        worker = createDxfWorker({ workerData: { dxfText } })
      } catch {
        // 测试或未编译环境回退解析
        try {
          resolve(parseDxfContent(dxfText))
        } catch (err) {
          reject(err)
        }
        return
      }

      worker.once('message', (msg: WorkerOutcome) => {
        if (msg.ok && msg.result) {
          resolve(msg.result)
        } else {
          reject(new Error(msg.error || 'DXF 解析失败'))
        }
      })

      worker.once('error', (err) => {
        reject(err)
      })
    })
  }

  return parseDxfContent(dxfText)
}
