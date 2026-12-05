# Google Antigravity 分步 `/plan` 启动提示词（V3.1 Slice 0 ~ Slice 5）

> **使用方式**：在 Mac 版 Antigravity App 中打开仓库，按顺序逐个切片复制对应提示词发送（带 `/plan`）。每次审阅并批准 **Implementation Plan** 后再执行，门禁全部通过并打 Git Tag 后再进入下一切片。

---

## Slice 0：Windows 目标工程底座、CAD 暗色 UI 骨架与 18 表 SQLite

```text
/plan
请阅读 AGENTS.md、.agents/rules/ 以及 docs/PRD_V3.1_CAD_DualMode.md，开始执行 **Slice 0（工程底座与 UI 骨架）**。

本切片目标：
1. 初始化 Electron + electron-vite + React + TypeScript(strict) + Tailwind CSS + Zustand + Immer + Zod 项目，严格采用 src/{shared,main,preload,renderer} 4 层结构，所有路径处理兼容 Windows。
2. 配置安全 Electron 窗口（contextIsolation: true, sandbox: true, nodeIntegration: false）与 Zod 白名单 IPC 框架。
3. 集成 SQLite (better-sqlite3) + Drizzle ORM，按 PRD V3.1 第 3 节建立 18 张核心表 Schema 与初始 Migration，强制开启 PRAGMA foreign_keys = ON 与 WAL。
4. 按 .agents/rules/05-ui-ux-design.md 搭建专业暗色 CAD 5 区工作台骨架（顶部双模式切换胶囊 CAD制图/智能展示/3D光照、左侧工具与资源抽屉、中央画布占位、右侧属性栏、底部 CAD 命令输入与坐标/F3捕捉/F8正交状态栏），并打通 project:create/list/open。
5. 配置 package.json 门禁脚本（typecheck, lint, test:unit, test:db, build, build:win）并验证 .github/workflows/build-windows.yml 配置一致；编写 IPC 校验与 18 表迁移测试。

约束：本切片暂不实现画布绘图与导入导出逻辑；全部门禁必须真实跑通。
```

---

## Slice 1：底图导入（图片/PDF/DXF）+ 双模式画布 + CAD 直接画线/捕捉/正交

```text
/plan
基于 Slice 0，开始执行 **Slice 1（底图导入与双模式 CAD 绘图内核）**。严格遵守 02-coordinate-ssot.md 与 03-cad-dual-mode.md。

本切片目标：
1. 实现楼层（floors）与房间（rooms）管理；支持导入 PNG/JPG/SVG、多页 PDF（pdfjs-dist 选页渲染）以及 DXF（dxf-parser 解析图层、直线、多段线、圆弧与文字，支持选择“作为参考底图”或“转为可编辑 cad_entities”）。
2. 实现两点已知距离比例校准与 src/shared/geometry/coords.ts（含 mm↔px 与内部 Y 轴向下 ↔ DXF Y 轴向上精确互转）。
3. 在 Konva.js 画布实现“CAD 专业制图模式”与“智能展示模式”实时切换，共享同一份 Zustand SSOT：
   - CAD 模式支持直接绘制直线(L)、多段线(PL)、双线墙体(W)、矩形(REC)、尺寸标注(DIM)与工程文字(T)；
   - 支持对象捕捉（F3：端点/中点/交点/垂足）、正交锁定（F8）以及底部命令行输入精确毫米长度；
   - 支持缩放、空格平移、多选/框选、图层显隐与锁定。
4. 实现 Command Pattern Undo/Redo（Ctrl+Z / Ctrl+Shift+Z）与 500ms 防抖 SQLite 事务保存 + Ctrl+S。

验收门禁：
- 编写并跑通 mm↔px↔DXF 坐标往返误差 < 0.01mm 的单元测试、DXF 解析测试与 Undo/Redo 测试；
- 调用 verify-slice 技能执行全套门禁。
```

---

## Slice 2：国标电气图例库、本地产品库、快照隔离与 2D 灯光光束角光斑

```text
/plan
基于 Slice 1，开始执行 **Slice 2（国标电气符号、产品库与 2D 光学预览）**。严格遵守 04-gb-electrical-symbols.md 与 06-engineering-safety.md。

本切片目标：
1. 建立 src/shared/symbols/gbCatalog.ts 国标电气符号库（单联/双联/三联/四联单控、单联/双联双控、中途开关、智能场景面板、中控屏、筒灯、带方向防眩射灯、磁吸轨道、灯带、存在传感器、吸顶 AP、弱电箱等），在 CAD 模式下渲染标准矢量符号 + 零火/安装高度角标，在智能展示模式下渲染产品图标/缩略图。
2. 实现本地产品库（brands/product_models/product_skus）与 Excel/CSV 批量导入模板及校验；从左侧设备库拖入画布创建 device_instances，自动编号（SW-001/LT-001/AP-001）并写入不可被主库覆盖的 snapshot_json。
3. 实现安装高度与预留规则三值分离（厂家最小 / 设计推荐 / 现场最终确认）与测量基准记录，缺失依据显示“待核实”。
4. 实现智能灯光光学模型（光束角、偏转角、照射方位、光通量、色温范围）与 src/shared/lighting/optics.ts 计算公式，在“智能展示模式”画布上实时渲染可开关的 2D 光斑投影与色温氛围效果。

验收门禁：
- 编写并跑通快照隔离集成测试、安装预留三值测试与 2D 光束角光斑半径/偏转中心单元测试；
- 调用 verify-slice 技能执行全套门禁。
```

---

## Slice 3：水电回路控制弧线、强弱电四维线缆与网络 PoE 校核

```text
/plan
基于 Slice 2，开始执行 **Slice 3（灯光控制、强弱电施工线路与网络校核）**。

本切片目标：
1. 实现专业图纸视角切换（智能点位图 / 灯光回路与开关控制图 / 网络及弱电图），共用 device_instances 坐标，拖动任一视图设备其余视图实时同步。
2. 灯光与开关绑定：创建回路（circuits）、统计回路功率、配置开关面板按键绑定（switch_bindings）；在画布上严格用“弧形细虚线（E-CTRL 图层）”表达开关到灯具的逻辑控制关系，用“正交实线（E-POWER 图层）”表达实际电气穿管走线。
3. 强弱电线缆统计（cable_runs）：绘制折线路径、指定线缆规格（BV 强电 / Cat6 / Cat6A / 光纤 / RS485），分别计算并保存四维长度（图纸估算 / 含预留设计 / 现场实测 / 采购建议）。
4. 网络端口与 PoE 校核（network_links）：记录端口连接、VLAN 与 PoE 功率，自动计算交换机端口余量与 PoE 总功率，超载时在属性栏与检查面板给出明确告警。
5. 删除防呆：删除设备前检查回路/按键/线缆/网络引用并弹窗提示级联影响。

验收门禁：
- 编写并跑通回路功率、四维线缆长度、PoE 超载告警与删除引用拦截单测；
- 调用 verify-slice 技能执行全套门禁。
```

---

## Slice 4：模型一键转标准 DXF、按角色水电交底、中文 PDF/Excel 与 Windows 打包

```text
/plan
基于 Slice 3，开始执行 **Slice 4（一键转 CAD/DXF、全套施工交付与 Windows 发布）**。

本切片目标：
1. 实现“模型布置一键转 CAD（.dxf）”导出器（使用 @tarikjabiri/dxf 在 Worker 线程执行）：
   - 写入 $INSUNITS = 4（毫米），将 Y 轴正确翻转至 CAD 坐标系；
   - 按标准图层（A-WALL / A-ROOM / E-LIGHT / E-SWITCH / E-CTRL / E-POWER / E-WEAK / E-DIM / E-TITLE）输出全部墙体、线缆、控制弧线与文字；
   - 将每个国标电气符号注册为 DXF BLOCK，所有布置好的设备实例以 INSERT 块参照输出，并自动在右侧生成当前图纸的图例与数量统计表；
   - 预留可选外置 ODA File Converter 路径配置，支持用户在本机一键将导出的 .dxf 转为 .dwg。
2. 实现施工交底中心（按室内设计师 / 水电工 / 弱电施工 / 木工吊顶 / 安装调试 / 业主 6 类角色输出）与自动材料采购/预留/报价清单。
3. 实现完整本地离线导出：中文零乱码 PDF（带标题栏、图例、比例尺与强电规范审核声明）、Excel (.xlsx)、PNG/SVG 与 `.shds` 归档包（含恢复校验与密钥零泄漏校验）。
4. 完善 electron-builder Windows NSIS 打包配置并内置一套“四层住宅验收样本项目”。

验收门禁：
- 编写关键闭环测试：将样本项目导出为 .dxf 后，立即用 dxf-parser 回读校验所有标准图层、BLOCK 数量与设备坐标误差 < 0.01mm；
- 校验 Excel 表单、PDF 文件头、`.shds` 导出再导入无损且无明文密钥；
- 调用 verify-slice 技能执行全套门禁。
```

---

## Slice 5：Three.js 3D 室内白模与智能灯光实时光照预览

```text
/plan
基于已验收的 Slice 4，开始执行 **Slice 5（3D 室内白模与实时光照预览）**。

本切片目标：
1. 集成 three、@react-three/fiber 与 @react-three/drei，激活顶部模式切换胶囊中的“3D 光照”视图（按需懒加载，不拖慢 2D 启动速度）。
2. 自动几何生成：根据当前楼层的 rooms 多边形、cad_entities 墙体线段与 floors.elevation_mm（默认 2800mm 层高），自动拉伸生成带地面、墙体与可半透明/隐藏吊顶的 3D 室内白模（使用 coords.ts 统一的 mm→m 转换）。
3. 智能灯光实时光照引擎：读取 device_instances 中所有灯具的 3D 坐标、安装高度、光束角（beam_angle_deg）、偏转角（tilt_angle_deg）、照射方向与色温（preview_cct_k），映射为 Three.js SpotLight / PointLight / 线性灯带发光体，支持开启真实阴影与环境光调节（白天/黄昏/夜晚底光）。
4. 交互与场景模拟：支持轨道旋转/缩放/第一人称漫游视角；支持在右侧面板创建并一键切换灯光场景（lighting_scenes，如“全亮 / 观影 / 会客 / 起夜”），实时调节单灯或分组的开关、亮度（0–100%）与色温（2700K–6500K）。

验收门禁：
- 编写并跑通 2D(mm) → 3D(m) 坐标及光束角弧度映射单元测试；
- 切换 2D/3D 模式确认不修改任何 SSOT 坐标、无 WebGL 上下文泄漏；
- 调用 verify-slice 技能执行全套门禁并完成最终发布。
```
