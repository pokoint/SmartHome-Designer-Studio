/**
 * IPC 统一错误码与响应信封类型定义
 * 保证所有主进程接口返回结构一致，且绝不泄露底层堆栈信息
 */

/** 标准化 IPC 错误码 */
export type IpcErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'DB_ERROR'
  | 'INTERNAL_ERROR'

/** 标准化 IPC 错误对象 */
export interface IpcError {
  /** 错误码（前端据此做精确提示） */
  code: IpcErrorCode
  /** 面向用户的友好中文错误说明 */
  message: string
  /** 字段级校验错误明细（仅在 VALIDATION_ERROR 时存在） */
  fieldErrors?: Record<string, string[]>
}

/** 统一 IPC 返回结果信封（成功 / 失败二选一） */
export type IpcResult<T> =
  | {
      ok: true
      data: T
    }
  | {
      ok: false
      error: IpcError
    }
