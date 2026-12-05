import createDxfExportWorker from '../workers/dxfExportWorker?nodeWorker'
import type { FloorWorkspaceData } from '../../shared/types/domain'
import { generateFloorDxfContent, type ExportDxfMeta } from './dxfExporter'
import type { ExportUnderlayVectorItem } from './underlayLoader'

interface WorkerOutcome {
  ok: boolean
  result?: ExportDxfMeta
  error?: string
}

/**
 * 异步在 Worker 线程生成标准 DXF 文本（测试环境下自动回退为同逻辑直接调用）
 */
export async function exportDxfAsync(
  projectName: string,
  workspace: FloorWorkspaceData,
  extraUnderlayVectors?: readonly ExportUnderlayVectorItem[]
): Promise<ExportDxfMeta> {
  if (typeof createDxfExportWorker === 'function') {
    return new Promise<ExportDxfMeta>((resolve, reject) => {
      let worker: ReturnType<typeof createDxfExportWorker>
      try {
        worker = createDxfExportWorker({
          workerData: { projectName, workspace, extraUnderlayVectors }
        })
      } catch {
        try {
          resolve(generateFloorDxfContent(projectName, workspace, extraUnderlayVectors))
        } catch (err) {
          reject(err)
        }
        return
      }

      worker.once('message', (msg: WorkerOutcome) => {
        if (msg.ok && msg.result) {
          resolve(msg.result)
        } else {
          reject(new Error(msg.error || 'DXF 导出失败'))
        }
      })

      worker.once('error', (err) => {
        reject(err)
      })
    })
  }

  return generateFloorDxfContent(projectName, workspace, extraUnderlayVectors)
}
