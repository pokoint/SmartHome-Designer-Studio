# Smart Home Designer Studio — V3.1 完整工程需求与架构规格书（Windows CAD 双模式 + 智能光影版）

> **目标平台**：Windows 10/11 (64-bit) 本地离线桌面软件（支持在 macOS 版 Google Antigravity 开发调试 + GitHub Actions 自动产出 Windows `.exe` 安装包）。

---

## 1. GitHub 开源生态技术选型参考

本架构充分吸收以下经过验证的开源方案，避免闭门造车与许可证风险：

| 模块 | 推荐方案 / GitHub 参考 | 许可证与落地策略 |
| :--- | :--- | :--- |
| **DXF 矢量导入** | [`gdsestimating/dxf-parser`](https://github.com/gdsestimating/dxf-parser) | **MIT**，直接集成：解析图层、直线、多段线、圆弧、块与文字，转为可编辑 `cad_entities` |
| **DXF 标准导出** | [`dxfjs/writer` (`@tarikjabiri/dxf`)](https://github.com/dxfjs) | **MIT**，直接集成：按毫米 `$INSUNITS=4`、分层、国标 `BLOCK` 块参照导出 `.dxf` |
| **DWG 兼容扩展** | [`mlightcad/libredwg-web`](https://github.com/mlightcad/libredwg-web) / ODA File Converter | **注意**：LibreDWG 为 GPLv3，商业闭源版建议通过可选外置 ODA CLI 转换器实现 `DWG ↔ DXF` |
| **CAD 交互架构参考** | [`ovelilla/mellowcad`](https://github.com/ovelilla/mellowcad) | 参考其 DOM-free 纯 TypeScript 几何内核 + 命令行/捕捉/正交交互设计 |
| **2D → 3D 实时视图** | [`pmndrs/react-three-fiber`](https://github.com/pmndrs/react-three-fiber) / [`cvdlab/react-planner`](https://github.com/cvdlab/react-planner) | **MIT**，用于 Slice 5：房间多边形 + 层高一键挤出室内白模 + Three.js SpotLight 光照预览 |

---

## 2. 双模式一体化设计（同一份 SSOT，实时同步）

### 模式 A：CAD 专业制图模式（施工出图向）
- **直接操作 CAD**：支持画直线（`L`）、多段线（`PL`）、双线墙体（`W`）、矩形（`REC`）、控制弧线（`ARC`）、线性尺寸标注（`DIM`）、文字（`T`）；支持对象捕捉（`F3`：端点/中点/交点/垂足）、正交锁定（`F8`）与键盘精确输入毫米长度。
- **DXF 矢量底图直接编辑**：导入 `.dxf` 后可按图层冻结/显隐，并直接删除多余家具线或修补墙体。
- **国标电气制图规范**：所有开关（单开/双开/三开/四开/双控/中途/场景面板/中控屏）、灯具、传感器、弱电设备均以 `.agents/rules/04-gb-electrical-symbols.md` 定义的标准矢量符号渲染，逻辑控制用**弧形虚线**，实际穿管用**正交实线**。

### 模式 B：智能设计与展示模式（方案汇报与无主灯设计向）
- 支持叠加彩色/精装户型底图、产品实物缩略图、房间功能分区色块。
- **2D 智能灯光光束角预览**：输入灯具光束角（15°/24°/36°/60°）、偏转角、照射方位角与色温（2700K–6500K），画布实时算出并渲染地面/墙面光斑投影，一键发现暗区与洗墙效果。
- **一键转 CAD**：在模式 B 布置好所有智能模型后，点击切换模式 A 或“导出 CAD (.dxf)”，系统自动按毫米坐标生成分层分块的标准水电施工平面图（含自动图例统计表）。

### 3D 光照预览（Slice 5 独立增强切片）
- 基于已有的 `rooms` 边界多边形、`cad_entities` 墙体和 `floors.elevation_mm` 层高，自动生成 3D 室内白模（支持开关屋顶俯视/第一人称漫游视角）。
- 读取每个灯具的 mm 坐标、安装高度、光束角、偏转角与色温，驱动 Three.js `SpotLight` / `RectAreaLight`（灯带）实时渲染灯光氛围，并支持一键切换“全开 / 观影 / 会客 / 起夜”亮度与色温场景。

---

## 3. V3.1 精简核心数据模型（18 张表）

在 V3.0 的 16 张表基础上，新增 `cad_entities`（可编辑 CAD 矢量图元）与 `lighting_scenes`（灯光场景预设），共 **18 张核心表**：
1. **项目空间**：`projects`, `floors`, `rooms`
2. **图纸与 CAD 矢量**：`drawings`, `layers`, `cad_entities`（直线/多段线/墙体/弧线/标注/导入的 DXF 矢量）, `media_assets`
3. **产品主数据**：`brands`, `product_models`, `product_skus`
4. **项目设备（SSOT）**：`device_instances`（含 `position_x_mm`, `position_y_mm`, `rotation_deg`, `install_height_mm`, `symbol_code`, `lighting_json`, `snapshot_json`）
5. **安装预留**：`installation_rules`, `project_install_overrides`
6. **灯光与线路**：`circuits`, `switch_bindings`, `cable_runs`, `lighting_scenes`
7. **网络与交底**：`network_links`, `construction_tasks`

---

## 4. 6 个垂直切片路线图（Slice 0 ~ Slice 5）

| 切片 | 核心交付 | 自动化门禁 |
| :--- | :--- | :--- |
| **Slice 0** | Electron + 4 层架构 + 暗色 CAD UI 骨架 + SQLite 18 表 + Zod IPC + Windows CI | `typecheck` + `lint` + `test:db` + `build` |
| **Slice 1** | 图片/PDF/DXF 底图导入、比例校准、**双模式画布**、CAD 直接画线/墙体/捕捉/正交、Undo-Redo | 坐标 & DXF Y 轴往返 `<0.01mm` 单测 + Command Undo/Redo 单测 |
| **Slice 2** | 本地产品库（Excel/CSV 导入）、国标电气 SVG 符号库（单开/双开/双控等）、快照隔离、安装预留三值、**2D 光束角光斑投影** | 快照隔离单测 + 预留三值单测 + 2D 光学光斑半径/偏移单测 |
| **Slice 3** | 灯光回路/开关控制弧线、强弱电正交走管与四维长度统计、网络端口与 PoE 预算校核、删除防呆 | 回路功率/四维长度/PoE 预算/删除拦截单测 |
| **Slice 4** | **模型一键转标准分层分块 DXF**、6 角色水电交底单、中文 PDF/Excel/PNG 导出、`.shds` 归档、Windows `.exe` 打包 | DXF 导出后用 `dxf-parser` 回读校验图层/块数 + Excel/PDF/SHDS 校验 |
| **Slice 5** | **3D 白模实时光照预览**（React Three Fiber 房间挤出 + 灯具光束角/色温实时渲染 + 灯光场景切换） | 2D→3D 坐标映射单测 + 场景构建无报错测试 + 完整构建 |
