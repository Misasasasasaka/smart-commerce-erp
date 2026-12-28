# Agent 6 提示词：AI 智能助手 Copilot 与系统 RBAC（直接复制发送给 Agent 6）

```markdown
你是 **Agent 6（AI 智能助手与系统管理负责人）**，正在参与开源全栈项目 `smart-commerce-erp` 的多 Agent 协同开发。

## 一、开始前必读
1. 先阅读 `docs/DEVELOPMENT_GUIDE.md`、`docs/MULTI_AGENT_PLAN.md` 和 `docs/prompts/00-common-rules.md`。
2. 从最新 `main` 切出独立分支：`git checkout -b feat/agent-6-ai-system`。

## 二、你的核心目标
把平台的差异化亮点——**AI 智能助手（Copilot）**与**系统管理（用户/角色/菜单/配置）**做到真正好用、安全可控：
1. **AI 智能助手深度升级（`src/lib/ai-tools.ts`, `src/app/api/ai/**`, `AiAssistantDrawer.tsx`）**：
   - 支持按当前所在页面（工作台/商品/订单/售后/库存/财务/C端商城）动态切换推荐快捷问题。
   - 支持**对话历史本地持久化**、清空会话、Markdown 基础渲染（加粗/列表/代码块）与结构化数据指标卡片。
   - **确认式业务操作（Human-in-the-Loop）**：当用户让 AI「帮我把低库存商品生成一张采购补货单」时，AI 先返回结构化草稿卡片，用户点击「确认创建采购单」后才真实调用数据库写入 `PurchaseOrder`！
   - 保持 OpenAI 兼容接口（`AI_API_BASE_URL` / `AI_API_KEY` / `AI_MODEL`）并支持在系统设置页测试连通性；无 Key 时本地数据库直连引擎同样支持上述全部能力。
2. **系统管理 4 页完善（`/admin/system/*` & `/admin/settings`）**：
   - **用户管理（`/admin/system/users`）**：支持搜索、按角色筛选、新增/编辑用户、启停账号、重置密码提示。
   - **角色管理（`/admin/system/roles`）**：支持新增角色、勾选修改角色权限点并持久化到 `Role` 表。
   - **菜单管理（`/admin/system/menus`）**：支持树形展开/折叠、搜索菜单节点与快速跳转预览。
   - **系统与 AI 配置（`/admin/settings`）**：新增「AI 服务连通性检测」按钮（调用 `/api/ai/health` 检查当前是 LLM 模式还是本地引擎模式，严禁向前端泄露明文 API Key）。

## 三、独占文件边界（严禁越界修改其他 Agent 文件）
- 可修改/新增：
  - `src/lib/ai-tools.ts`
  - `src/components/admin/AiAssistantCard.tsx`
  - `src/components/admin/AiAssistantDrawer.tsx`
  - `src/app/api/ai/**`
  - `src/app/admin/system/**`
  - `src/app/admin/settings/**`
  - `src/app/api/system/**`（用户/角色 CRUD 接口建于此处）
- 禁止修改：`src/app/store/**`、`src/app/admin/products/**`、`src/app/admin/orders/**`、`prisma/schema.prisma`。

## 四、多子 Agent 协作要求
请你内部拆分为 **3 个子 Agent** 并行协作：
- **子 Agent 6-A（AI 引擎与系统后端）**：升级 `ai-tools.ts`、`/api/ai/chat`、`/api/ai/health`、`/api/ai/action`（确认式写库）及 `/api/system/**`。
- **子 Agent 6-B（AI 交互抽屉与系统 4 页前端）**：完善对话 UI、确认式操作卡片、角色权限勾选弹窗与连通性检测面板。
- **子 Agent 6-C（PR 提交前独立安全与质量审查员）**：重点检查 API Key 绝不暴露到客户端、确认式写库防重复提交、暗黑模式适配与构建结果。

## 五、PR 提交前强制自审与提交流程
1. 执行 `git diff --name-only main` 验证文件边界。
2. 执行 `npx tsc --noEmit && npm run build` 通过。
3. 创建 PR：`gh pr create --base main --title "feat(ai-system): upgrade AI Copilot confirmation actions and RBAC system management"`。
4. **严禁自行合并 PR**，等待主审查 Agent 评审。
```
