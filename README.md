# Smart Commerce ERP（智联云电商与 ERP 一体化平台）

集 **C 端买家商城前台**、**B 端电商运营后台**、**进销存与财务 ERP** 以及 **AI 智能经营助手（Copilot）** 于一体的全栈电商平台。

## 文档导航

- **开发规范与接口契约**：[`docs/DEVELOPMENT_GUIDE.md`](./docs/DEVELOPMENT_GUIDE.md)
- **系统架构说明**：[`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)
- **多 Agent 协同开发与 PR 审查总计划**：[`docs/MULTI_AGENT_PLAN.md`](./docs/MULTI_AGENT_PLAN.md)
- **各 Agent 可直接复制的提示词**：
  - 通用规范与自审清单：[`docs/prompts/00-common-rules.md`](./docs/prompts/00-common-rules.md)
  - Agent 1（C 端买家商城）：[`docs/prompts/agent-1-storefront.md`](./docs/prompts/agent-1-storefront.md)
  - Agent 2（商品中心与内容运营）：[`docs/prompts/agent-2-catalog-content.md`](./docs/prompts/agent-2-catalog-content.md)
  - Agent 3（交易中心与售后评价）：[`docs/prompts/agent-3-trade-aftersale.md`](./docs/prompts/agent-3-trade-aftersale.md)
  - Agent 4（采购与智能仓储 ERP）：[`docs/prompts/agent-4-procurement-warehouse.md`](./docs/prompts/agent-4-procurement-warehouse.md)
  - Agent 5（工作台看板与财务中心）：[`docs/prompts/agent-5-dashboard-finance.md`](./docs/prompts/agent-5-dashboard-finance.md)
  - Agent 6（AI 智能助手与系统 RBAC）：[`docs/prompts/agent-6-ai-system.md`](./docs/prompts/agent-6-ai-system.md)
  - **主审查与合并 Agent**：[`docs/prompts/master-reviewer-agent.md`](./docs/prompts/master-reviewer-agent.md)

## 技术栈

- **框架**：Next.js 14 (App Router) + TypeScript
- **样式与图标**：Tailwind CSS + Lucide React（支持浅色/暗黑主题圆形扩散切换与动态 TagsBar）
- **数据库**：Prisma ORM + SQLite（支持一键切换 PostgreSQL）
- **AI 能力**：OpenAI-Compatible Chat & Tool Calling API + 本地数据库直连分析引擎

## 快速启动

```bash
npm install
cp .env.example .env
npm run setup
npm run dev
```

启动后访问：
- **B 端电商运营 + ERP 后台**：http://localhost:3000/admin
- **C 端买家商城前台**：http://localhost:3000/store
