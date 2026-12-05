---
trigger: glob
glob: "src/{shared,renderer/canvas}/**"
---
# 规则 02：毫米世界坐标、DXF 坐标系转换与撤销重做

## 1. 三套坐标系精确转换公式（集中于 `src/shared/geometry/coords.ts`）

1. **世界坐标（mm）** ↔ **画布坐标（px）** ↔ **屏幕坐标（px）**：
   - 内部持久化一律采用毫米世界坐标 `(x_mm, y_mm)`，默认 Y 轴向下（与 Canvas 2D 一致）。
   - `x_canvas = x_mm / scale_mm_per_px`，`x_screen = x_canvas * stageScale + stageOffsetX`。
2. **内部世界坐标（Y 轴向下）** ↔ **标准 CAD / DXF 坐标（Y 轴向上）**：
   - 导出 DXF 时：`x_dxf = x_mm`，`y_dxf = -y_mm`（或 `maxY_mm - y_mm`，需保持同一张图纸内全局一致并写入测试），旋转角取反 `angle_dxf = -rotation_deg`。
   - 导入 DXF 时执行严格逆变换，确保“导出 DXF → 重新导入 DXF”坐标误差 `< 0.01mm`。
3. **内部世界坐标（mm）** → **Three.js 3D 场景坐标（米 m，Y 轴向上）**：
   - `x_3d = x_mm / 1000`
   - `y_3d = install_height_mm / 1000`（离地高度）
   - `z_3d = y_mm / 1000`

## 2. SSOT 单一真相源

- **设备实例 (`device_instances`)**：唯一存储设备坐标、旋转角、安装高度、编号、国标符号码、光学参数与产品快照。
- **CAD 矢量实体 (`cad_entities`)**：存储墙体、直线、多段线、圆弧、门窗块、尺寸标注与导入的 DXF 可编辑线段。
- **双模式与 3D 同步**：CAD 模式、智能展示模式、3D 光照视图全部订阅同一 Zustand 领域状态，绝不维护两份独立坐标。

## 3. Command Pattern 撤销重做

- 所有画线、删线、移动/旋转设备、修改属性操作均封装为 Command 对象入栈（上限 100 步），`Ctrl+Z` / `Ctrl+Shift+Z` 实时生效。
- SQLite 持久化采用 500ms 防抖事务 + `Ctrl+S` 立即落盘；异常时明确提示，严禁静默丢数据。
