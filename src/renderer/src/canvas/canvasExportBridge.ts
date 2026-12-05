/**
 * 画布 Stage PNG 导出轻量桥接器（用于导出模态框安全获取高清 Konva 合成图像）
 */
type StagePngCaptureFn = () => string | null

let captureFn: StagePngCaptureFn | null = null

export function registerStagePngCapture(fn: StagePngCaptureFn | null): void {
  captureFn = fn
}

export function captureStagePngDataUrl(): string | null {
  return captureFn ? captureFn() : null
}
