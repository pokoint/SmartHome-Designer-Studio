import { parentPort, workerData } from 'node:worker_threads'
import { generateFloorDxfContent } from '../exporters/dxfExporter'
import type { ExportUnderlayVectorItem } from '../exporters/underlayLoader'
import type { FloorWorkspaceData } from '../../shared/types/domain'

/**
 * DXF 标准施工图后台导出 Worker 线程（规则 01：导出必须在 Worker 执行）
 */
interface DxfExportWorkerInput {
  projectName: string
  workspace: FloorWorkspaceData
  extraUnderlayVectors?: ExportUnderlayVectorItem[]
}

if (parentPort) {
  try {
    const input = workerData as DxfExportWorkerInput
    const result = generateFloorDxfContent(
      input.projectName,
      input.workspace,
      input.extraUnderlayVectors
    )
    parentPort.postMessage({ ok: true, result })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'DXF 导出失败'
    parentPort.postMessage({ ok: false, error: message })
  }
}
