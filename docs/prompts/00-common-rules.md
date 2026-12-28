# 通用多 Agent 协作规范与 PR 前自审清单

所有 Worker Agent（Agent 1 ~ Agent 6）在开始编码前均须阅读 `docs/DEVELOPMENT_GUIDE.md` 与 `docs/MULTI_AGENT_PLAN.md`，并执行以下统一流程：

## 1. 内部子 Agent 拆分建议（并行提效）
每个 Worker Agent 接到任务后，建议内部拆分为 **3 个并行子 Agent**：
1. **Sub-Agent A（后端与数据层）**：负责本模块的 API Routes、Prisma 事务逻辑、参数校验、库存流水/业务动态联动。
2. **Sub-Agent B（前端页面与交互）**：负责页面组件、筛选/分页/弹窗/抽屉、浅色与暗黑双主题适配、Loading/空态/错误提示。
3. **Sub-Agent C（独立代码审查与验收）**：在代码写完后以「冷眼审阅者」视角通读 `git diff`，执行构建与端到端冒烟验证，出具自审报告；发现任何问题必须由主 Worker 修复后重新复审，严禁带病提 PR。

## 2. PR 提交前强制自审清单（Pre-PR Self-Review Gate）
在执行 `gh pr create` 前，必须逐项确认并打勾：
1. **文件边界检查**：运行 `git status` 和 `git diff --name-only main`，确认没有误改其他 Agent 的文件或无关配置。
2. **类型与构建检查**：运行 `npx tsc --noEmit && npm run build`，确保零 TypeScript 错误、零 ESLint 阻断错误、零 SSR 水合报错。
3. **真实数据库闭环**：确认所有 CRUD 与状态流转真实读写 SQLite/Prisma，跨表操作使用 `prisma.$transaction`。
4. **双主题与响应式**：检查新增组件在 `html.dark` 暗黑模式下文字、边框、输入框、弹窗对比度清晰，无白底白字或黑底黑字。
5. **代码整洁度**：无残留 `console.log` 调试输出、无硬编码密钥、无死代码与未使用的 import。
6. **严禁自合并**：只允许创建 PR（`gh pr create --base main`），禁止自行执行 `gh pr merge`。
