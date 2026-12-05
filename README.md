# Smart Home Designer Studio V3.1 — 双模式 CAD + 智能光影设计工作台（Antigravity 启动包）

本启动包面向 **Windows 10/11 (64-bit) 桌面端目标软件**，专为在 **macOS 版 Google Antigravity App**（或 Windows/Linux IDE/CLI）中进行 Agentic 开发优化。

## 核心升级亮点（V3.1）

1. **双模式实时联动（共享同一套 mm 世界坐标 SSOT）**：
   - **模式 A（CAD 专业制图模式）**：直接画线/多段线/墙体/标注、端点/中点/正交（F8）捕捉、直接编辑导入的 DXF 矢量线段、按中国建筑电气规范渲染国标图例（单开/双开/双控/控制弧线）。
   - **模式 B（智能设计与展示模式）**：彩图底图、产品实物图标、**2D 智能灯光光束角光斑投影**与暗区提示，并支持一键切换 **3D 白模实时光照预览（Slice 5）**。
2. **布置模型一键转标准 CAD**：在设计模式摆好智能设备与灯光后，一键导出分层分块（`BLOCK` / `INSERT` / `$INSUNITS=4` 毫米）的标准 `.dxf` 施工平面图，AutoCAD / 浩辰 / 天正直接可打开编辑。
3. **内置 UI/UX 视觉规范与国标电气图例库**：消除 AI 自由发挥导致的界面简陋与符号不规范问题。
4. **Mac 开发 → Windows 自动出包**：内置 `.github/workflows/build-windows.yml`，在 Mac 上写完代码 push 到 GitHub 即可自动产出 Windows `.exe` 安装包。

## Mac 版 Antigravity App 快速上手

1. 解压本压缩包到新建目录（如 `~/Projects/smart-home-designer`），在终端执行：
   ```bash
   git init && git add . && git commit -m "chore: init V3.1 CAD dual-mode kit"
   ```
2. 打开 **Mac 版 Antigravity App**，在 `Settings -> Projects -> Folders` 添加该文件夹（单线开发选 **Local**）。
3. 在左侧边栏 `Customizations -> Installed -> Skills & Rules` 确认 `AGENTS.md`、7 个规则文件和 3 个技能已加载。
4. 打开 `docs/ANTIGRAVITY_PROMPTS.md`，从 **Slice 0** 开始用 `/plan` 粘贴提示词，审阅 Implementation Plan 后批准执行。
