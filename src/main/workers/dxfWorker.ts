import { parentPort, workerData } from 'node:worker_threads'
import { parseDxfContent } from '../parsers/dxfConverter'

/**
 * DXF 后台解析 Worker 线程（规则 01：大图解析必须在 Worker 执行，不得阻塞主线程或画布）
 */
interface DxfWorkerInput {
  dxfText: string
}

if (parentPort) {
  try {
    const input = workerData as DxfWorkerInput
    const result = parseDxfContent(input.dxfText)
    parentPort.postMessage({ ok: true, result })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'DXF 解析失败'
    parentPort.postMessage({ ok: false, error: message })
  }
}
