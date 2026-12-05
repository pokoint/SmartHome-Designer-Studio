import { ipcMain } from 'electron'
import type { ZodType, ZodTypeDef } from 'zod'
import type { IpcChannel } from '../../shared/ipc/channels'
import type { IpcResult } from '../../shared/types/ipc'
import { AppServiceError } from '../services/projectService'

/**
 * 纯执行器：使用 Zod 校验入参、调用业务逻辑并统一包装 IpcResult
 * 独立导出此纯函数便于在 Vitest 中无 Electron 环境直接做全链路校验测试
 */
export async function executeValidatedHandler<TInput, TOutput>(
  schema: ZodType<TInput, ZodTypeDef, unknown>,
  rawInput: unknown,
  handler: (validatedInput: TInput) => Promise<TOutput> | TOutput
): Promise<IpcResult<TOutput>> {
  const parsed = schema.safeParse(rawInput)
  if (!parsed.success) {
    const flattened = parsed.error.flatten()
    const firstIssue = parsed.error.issues[0]?.message ?? '输入参数格式不正确'
    return {
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: firstIssue,
        fieldErrors: flattened.fieldErrors as Record<string, string[]>
      }
    }
  }

  try {
    const data = await handler(parsed.data)
    return { ok: true, data }
  } catch (err) {
    if (err instanceof AppServiceError) {
      return {
        ok: false,
        error: {
          code: err.code,
          message: err.message
        }
      }
    }

    // 规则 01：绝不向前端暴露内部堆栈、文件路径或敏感信息
    console.error('[IPC Handler Error]', err)
    return {
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: '操作失败，请检查本地数据或稍后重试'
      }
    }
  }
}

/**
 * 向 Electron 主进程注册受 Zod 校验保护的白名单 IPC 处理器
 */
export function registerIpcHandler<TInput, TOutput>(
  channel: IpcChannel,
  schema: ZodType<TInput, ZodTypeDef, unknown>,
  handler: (validatedInput: TInput) => Promise<TOutput> | TOutput
): void {
  // 防止开发热重载时重复注册同一通道
  ipcMain.removeHandler(channel)
  ipcMain.handle(channel, async (_event, rawInput: unknown) => {
    return executeValidatedHandler(schema, rawInput, handler)
  })
}
