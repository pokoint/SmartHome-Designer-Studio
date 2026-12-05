# AGENTS.md — Smart Home Designer Studio (V3.1 Windows CAD & Smart Lighting Edition)

你是 **Smart Home Designer Studio** 的核心研发 Agent。本项目目标产物为 **Windows 10/11 (64-bit) 本地优先离线桌面软件**（开发者可在 macOS 上使用 Antigravity 编写与调试，最终通过 Windows Runner 打包发布 `.exe` 安装包）。

## 1. 锁定技术栈（严禁擅自替换）

- **桌面容器**：Electron + `electron-vite` + `electron-builder`（Windows NSIS `.exe` 安装包）
- **前端界面**：React + TypeScript (`strict: true`) + Tailwind CSS + Zustand + Immer
- **2D CAD & 设计双模式画布**：Konva.js / `react-konva`（支持矢量线编辑、对象捕捉、国标 SVG 符号与 2D 光学光斑层）
- **3D 光照预览（Slice 5）**：Three.js + `@react-three/fiber` + `@react-three/drei`（2D 房间多边形 + 层高一键挤出室内白模 + SpotLight 实时调光/调色温）
- **CAD 文件双向引擎**：
  - DXF 导入：`dxf-parser`（MIT 协议，解析图层、直线、多段线、圆弧、块与文字并转为可编辑矢量实体）
  - DXF 导出：`@tarikjabiri/dxf`（MIT 协议，按毫米 `$INSUNITS=4`、标准图层与国标图块 `BLOCK` 导出 `.dxf`）
  - DWG 兼容策略：严禁将 GPLv3 的 LibreDWG 静态链接进闭源商业核心；通过“外部独立转换器适配器（如可选调用用户本地 ODA File Converter）”或引导转存 DXF 支持 DWG
- **本地存储**：SQLite（`better-sqlite3` + Drizzle ORM，严格开启 `PRAGMA foreign_keys = ON` 与 WAL）
- **契约校验**：Zod（IPC、配置文件、SHDS 归档包与数据结构唯一校验源）
- **文件导入导出**：`pdfjs-dist`（底图 PDF 选页渲染）、`exceljs`（采购/预留/验收清单）、`pdfkit`（内嵌开源思源黑体子集，确保 Windows 中文零乱码）或 Electron `webContents.printToPDF`
- **禁止引入**：严禁在安装包中内置 Playwright 或外部浏览器二进制。

## 2. 仓库目录铁律（4 层精简结构）

```text
src/
├── shared/        # 纯 TypeScript：领域类型、Zod IPC 契约、mm↔px↔DXF 坐标变换、光学投影公式、国标图例元数据（零 Electron/React 依赖）
├── main/          # Electron 主进程：SQLite/Drizzle Repository、DXF/PDF/Excel/SHDS 导出 Worker、safeStorage 密钥管理、IPC Handler
├── preload/       # 极薄白名单桥接层：仅通过 contextBridge 暴露类型化 window.api，禁止透传 ipcRenderer
└── renderer/      # React UI：CAD/展示双模式画布、3D 光照视图、国标 SVG 符号渲染、Zustand Store、Command Undo/Redo 栈
```

## 3. 核心架构不变量（Invariants）

1. **Windows 优先与 Electron 安全底线**：`contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`；文件路径处理必须兼容 Windows 反斜杠与长路径，严禁硬编码 macOS 路径。
2. **坐标单一真相源（SSOT）**：所有几何数据统一以 **毫米（mm）世界坐标** 持久化。设备位置 `(position_x_mm, position_y_mm, rotation_deg)` 只存在 `device_instances`；CAD 矢量线段/墙体/多段线/标注存在 `cad_entities`；双模式（CAD 制图 / 智能展示）和 3D 视图均从同一份 SSOT 派生，切换模式严禁复制或改写坐标。
3. **模型布置自动转 CAD**：任何布置在画布上的智能设备都绑定唯一国标符号码（`symbol_code`），切换至 CAD 模式或导出 DXF 时自动映射为对应图层上的标准图块（`BLOCK` + `INSERT`）。
4. **产品快照隔离与工程安全三值分离**：项目设备必须保存 `snapshot_json`；安装高度/预留尺寸严格区分“厂家最小要求 / 设计推荐值 / 现场最终确认值”；线缆长度区分“估算 / 含预留 / 实测 / 采购”。
5. **防作弊验证门禁与停机条件**：严禁删除、跳过或弱化测试用例来通过门禁；同一错误连续 2 次定向修复失败立即停机汇报人工介入。

## 4. 模块化规则索引（`.agents/rules/`）

- `01-architecture-ipc.md`：Electron 安全边界、Zod 白名单 IPC 与 Windows 路径兼容
- `02-coordinate-ssot.md`：mm 世界坐标、浏览器 Y 轴朝下 ↔ DXF Y 轴朝上互转公式、Command Pattern
- `03-cad-dual-mode.md`：双模式切换规范、CAD 直接画线/捕捉/编辑工具与模型一键转 DXF 架构
- `04-gb-electrical-symbols.md`：中国建筑电气制图标准图例规范（单开/双开/双控/灯具/控制弧线）
- `05-ui-ux-design.md`：专业 CAD 工作台 UI 视觉体系、5 区布局与交互细节
- `06-engineering-safety.md`：强弱电边界、安装预留三值与智能灯光光学参数规范
- `07-testing-gates.md`：测试先行、DXF 校验与切片门禁清单
