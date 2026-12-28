## 变更摘要
<!-- 说明本 PR 所属 Agent 编号、负责模块及核心交付能力 -->
- **Agent 编号与角色**：Agent X - ...
- **对应模块与页面**：
- **核心改动**：

## 子 Agent 协作记录
<!-- 列出内部拆分的子 Agent 分工 -->
- 子 Agent A（后端 API / 数据库）：
- 子 Agent B（前端页面 / 交互）：
- 子 Agent C（独立代码审查与验证）：

## 改动文件范围自查
- [ ] 所有改动均位于本 Agent 分配的独占目录内，未越界修改其他 Agent 文件
- [ ] 未破坏性修改 `prisma/schema.prisma`、`AdminShell.tsx`、`admin-menu.ts` 或 `package.json`（如有必要新增请在下方说明）

## PR 提交前强制自审结果（Pre-PR Self-Review Gate）
- [ ] `npx tsc --noEmit` 零报错通过
- [ ] `npm run build` 生产构建通过
- [ ] 所有新增/修改接口已对接真实 Prisma 数据库（无硬编码假写入）
- [ ] 页面在浅色模式与暗黑模式下视觉均正常
- [ ] 独立审查子 Agent 已完成 diff 审查，并修复所有 High/Medium 问题

## 额外说明 / 需主审 Agent 关注项
<!-- 如有 schema 追加字段、新增依赖或跨模块接口约定，请在此说明 -->
