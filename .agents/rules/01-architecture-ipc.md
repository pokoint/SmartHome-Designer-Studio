---
trigger: glob
glob: "src/{main,preload,shared}/**"
---
# 规则 01：Electron 架构边界、Zod 白名单 IPC 与 Windows 兼容

## 1. 进程职责硬边界

- **Main 进程 (`src/main/`)**：唯一允许访问 SQLite、文件系统、`safeStorage`（Windows DPAPI）和导出 Worker 的进程。
- **Preload 脚本 (`src/preload/`)**：仅暴露类型化的 `window.api.<domain>.<action>(payload)`，严禁暴露 `ipcRenderer` 或 Node API。
- **Renderer 进程 (`src/renderer/`)**：严禁引入 Node 内置模块或数据库驱动。
- **Worker 隔离**：DXF 大图解析、PDF 渲染、Excel/PDF/DXF 导出必须在 Worker Thread 执行，不得卡死画布。

## 2. Windows 平台路径与文件安全

- 所有本地路径拼接必须使用 Node `path.join` / `path.resolve`，数据根目录通过 `app.getPath('userData')` 获取（Windows 下为 `%APPDATA%\SmartHomeDesigner`）。
- 导入底图（PNG/JPG/SVG/PDF/DXF）须校验扩展名、文件头与体积上限（默认 50MB），按 SHA-256 归档到项目资源目录。

## 3. Zod 白名单 IPC

- 所有通道在 `src/shared/ipc/channels.ts` 注册，输入输出在 `src/shared/ipc/schemas.ts` 用 Zod 定义。
- Main 端统一通过 `registerIpcHandler(channel, schema, handler)` 校验入参并返回标准化错误对象，严禁向前端泄露内部堆栈或密钥。
