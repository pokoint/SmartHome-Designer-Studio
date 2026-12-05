---
name: verify-slice
description: 在完成某个垂直切片（Slice）后执行全套自动化验证门禁，生成可审阅的验收报告并提示创建 Git 检查点。
---
# 技能：执行切片验证门禁（verify-slice）

1. 运行 `pnpm run typecheck` 与 `pnpm run lint`，确保 0 errors。
2. 运行 `pnpm run test:unit` 与 `pnpm run test:db`，确认所有用例通过且 `skipped === 0`。
3. 安全与平台扫描：
   - 确认 `src/renderer/` 无 `fs`/`better-sqlite3`/`safeStorage` 引用；
   - 确认路径拼接无硬编码 `/` 分隔符（兼容 Windows）；
   - 确认 `.shds` 导出与日志无明文密钥。
4. 运行 `pnpm run build` 验证三端构建无报错。
5. 输出真实命令结果与 Walkthrough，建议用户执行 `git commit` 与 `git tag milestone/sN`。
