---
trigger: glob
glob: "src/{shared,main/services,renderer/modules}/**"
---
# 规则 06：工程安全红线与智能灯光光学模型

## 1. 安装尺寸三值分离 & 线缆四维长度

- **安装尺寸三值**：`manufacturer_min_*`（厂家最小要求）、`design_recommended_*`（设计推荐预留）、`project_confirmed_*`（现场最终确认值），严禁将产品本体外壳尺寸当作装修预留尺寸；缺失依据显示“待核实”，并记录测量基准（完成地面/完成吊顶等）。
- **线缆四维长度**：`estimated_length_mm`（图纸估算）、`reserve_length_mm`（含上下翻/机柜预留）、`measured_length_mm`（现场实测，可空）、`purchase_length_mm`（采购建议）。
- **强电安全声明**：所有强电回路导出文档必须附带免责与审核栏，明确由有资质电工按当地规范核定断路器、漏保与线径。

## 2. 智能灯光光学参数与 2D 光斑投影公式

灯具类设备在 `device_instances.lighting_json` 中必须支持以下光学字段：
- `beam_angle_deg`：光束角（常见 15° / 24° / 36° / 60° / 120° 泛光）
- `tilt_angle_deg`：可调偏转角（0° 垂直向下，15°–35° 洗墙/重点照明）
- `aim_azimuth_deg`：水平照射方位角（0°–360°）
- `luminous_flux_lm`：光通量（lm）与 `power_w`（功率）
- `cct_min_k` / `cct_max_k` / `preview_cct_k`：色温范围（如 2700K–6500K）与当前预览色温

**2D 平面光斑投影计算（`src/shared/lighting/optics.ts`）**：
- 设灯具安装高度为 $H$（mm，如吊顶高 2700mm），工作面高度为 $H_w$（默认地面 0mm 或桌面 750mm），垂直距离 $d = H - H_w$。
- 垂直向下时（`tilt_angle_deg = 0`），地面有效光斑半径 $r = d \cdot 	an(	ext{beam\_angle\_deg} / 2)$；有偏转角时计算椭圆光斑中心偏移 $\Delta = d \cdot 	an(	ext{tilt\_angle\_deg})$ 并在 2D 智能展示模式下以柔和径向渐变渲染（叠加色温 RGB 映射），直观暴露暗区与过曝重叠区。
