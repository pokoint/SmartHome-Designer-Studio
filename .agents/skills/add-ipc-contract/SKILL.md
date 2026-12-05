---
name: add-ipc-contract
description: 在 Electron Main、Preload 和 Renderer 之间安全新增带 Zod 校验的白名单 IPC 接口。
---
# 技能：安全新增 IPC 契约（add-ipc-contract）

1. 在 `src/shared/ipc/channels.ts` 注册 `domain:action` 通道名，在 `schemas.ts` 定义 Zod 输入/输出 Schema。
2. 在 `src/main/ipc/` 使用 `registerIpcHandler` 注册，逻辑下沉至 `src/main/services/`。
3. 在 `src/preload/index.ts` 通过 `contextBridge` 暴露类型化方法并更新 `Window.api` 类型声明。
4. 在 `tests/ipc/` 补充合法请求与非法入参拦截（`VALIDATION_ERROR`）两类测试并跑通。
