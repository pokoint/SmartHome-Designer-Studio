---
trigger: always_on
---
# 规则 07：测试先行与确定性验证门禁

## 1. 防作弊铁律

- **严禁**通过删除、跳过（`skip`/`only`）、注释测试或放宽断言来通过门禁。
- 核心纯数学与工程模块必须编写 `vitest` 单元测试：坐标变换（含 DXF Y 轴翻转往返误差 `< 0.01mm`）、2D 光束角光斑计算、DXF 导出内容解析校验、快照隔离、预留三值计算、回路功率与 PoE 预算。

## 2. 强制门禁命令（package.json）

- `pnpm run typecheck`：`tsc --noEmit`（零错误）
- `pnpm run lint`：ESLint 检查（零 error）
- `pnpm run test:unit`：Vitest 单元测试
- `pnpm run test:db`：SQLite 18 表迁移、外键与快照隔离测试
- `pnpm run build`：`electron-vite build` 完整构建验证

## 3. 停机规则

连续 2 次定向修复同一报错仍未通过门禁时，立即停止重试，输出精确根因、日志与人工决策选项。
