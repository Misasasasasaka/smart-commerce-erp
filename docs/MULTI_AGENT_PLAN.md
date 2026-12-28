# 多 Agent 协同开发与 PR 审查总计划

本项目采用 **「1 个主审查合入 Agent + 6 个并行研发 Agent（每个研发 Agent 内部可再开 2–4 个子 Agent 并行分工与自审）」** 的分层协作架构。

## 1. 协作架构图

```text
                       ┌────────────────────────────────────┐
                       │    Master Reviewer & Merge Agent   │
                       │  审查所有 PR · 解决冲突 · 顺序合入   │
                       └─────────────────▲──────────────────┘
                                         │ 提交 PR (feat/agent-*)
        ┌──────────┬──────────┬──────────┼──────────┬──────────┐
        │          │          │          │          │          │
   ┌────┴───┐ ┌────┴───┐ ┌────┴───┐ ┌────┴───┐ ┌────┴───┐ ┌────┴───┐
   │Agent 1 │ │Agent 2 │ │Agent 3 │ │Agent 4 │ │Agent 5 │ │Agent 6 │
   │C端商城 │ │商品内容 │ │交易售后 │ │采购仓储 │ │看板财务 │ │AI与系统│
   └────┬───┘ └────┬───┘ └────┬───┘ └────┬───┘ └────┬───┘ └────┴───┘
        │          │          │          │          │          │
   [子Agent并行: 前端UI / 后端API / 数据联动 / 独立自审Sub-Agent]
```

## 2. 六大并行 Agent 职责与文件归属矩阵（零冲突边界）

| Agent | 分支名 | 负责业务范围 | 独占可写目录 / 文件 | 提示词文件 |
| :--- | :--- | :--- | :--- | :--- |
| **Agent 1** | `feat/agent-1-storefront` | C 端买家商城（首页、商品详情、购物车、优惠券结算、买家订单与售后申请） | `src/app/store/**`<br>`src/components/store/**`<br>`src/app/api/store/**` | [`agent-1-storefront.md`](./prompts/agent-1-storefront.md) |
| **Agent 2** | `feat/agent-2-catalog-content` | 商品中心（分类、品牌、商品 SKU 全生命周期）+ 内容中心（活动/公告运营） | `src/app/admin/categories/**`<br>`src/app/admin/brands/**`<br>`src/app/admin/products/**`<br>`src/app/admin/marketing/**`<br>`src/app/api/products/**`<br>`src/app/api/catalog/**` | [`agent-2-catalog-content.md`](./prompts/agent-2-catalog-content.md) |
| **Agent 3** | `feat/agent-3-trade-aftersale` | 交易中心（订单详情/审核/批量操作、售后退款全流程、会员管理、评价回复） | `src/app/admin/orders/**`<br>`src/app/admin/after-sales/**`<br>`src/app/admin/members/**`<br>`src/app/admin/reviews/**`<br>`src/app/api/orders/**`<br>`src/app/api/after-sales/**`<br>`src/app/api/trade/**` | [`agent-3-trade-aftersale.md`](./prompts/agent-3-trade-aftersale.md) |
| **Agent 4** | `feat/agent-4-procurement-warehouse` | 采购中心（供应商、采购审批与到货入库）+ 仓储中心（库存热力图交互、发货运单、库存流水） | `src/app/admin/suppliers/**`<br>`src/app/admin/procurement/**`<br>`src/app/admin/inventory/**`<br>`src/app/admin/shipments/**`<br>`src/app/admin/stock-ledger/**`<br>`src/app/api/procurement/**`<br>`src/app/api/inventory/**`<br>`src/app/api/warehouse/**` | [`agent-4-procurement-warehouse.md`](./prompts/agent-4-procurement-warehouse.md) |
| **Agent 5** | `feat/agent-5-dashboard-finance` | 电商工作台首页总览 + 财务中心（交易流水、预算执行、应收账龄、报销/发票与图表升级） | `src/app/admin/page.tsx`<br>`src/app/admin/finance/**`<br>`src/components/admin/MiniCharts.tsx`<br>`src/app/api/dashboard/**`<br>`src/app/api/finance/**` | [`agent-5-dashboard-finance.md`](./prompts/agent-5-dashboard-finance.md) |
| **Agent 6** | `feat/agent-6-ai-system` | AI 智能助手 Copilot（流式对话、Tool Calling 查数与确认式操作、C 端导购接口）+ 系统管理（用户/角色/菜单/AI 配置与登录态） | `src/lib/ai-tools.ts`<br>`src/components/admin/AiAssistantCard.tsx`<br>`src/components/admin/AiAssistantDrawer.tsx`<br>`src/app/api/ai/**`<br>`src/app/admin/system/**`<br>`src/app/admin/settings/**`<br>`src/app/api/system/**` | [`agent-6-ai-system.md`](./prompts/agent-6-ai-system.md) |

> 注意：`src/app/api/modules/route.ts` 为初期公共聚合接口。各 Agent 如需扩展自己模块的接口，优先在各自独占的 `/api/<domain>/route.ts` 下新增或完善，避免多个 PR 同时修改 `modules/route.ts` 引发合并冲突。

## 3. 推荐执行与合入顺序

1. **并行开发阶段**：同时启动 Agent 1 ~ Agent 6，各自在独立分支开发、内部多开子 Agent 协作、完成自审并提交 6 个独立 PR。
2. **主审合入阶段**：启动 **Master Reviewer Agent**（[`master-reviewer-agent.md`](./prompts/master-reviewer-agent.md)），按以下低冲突顺序审查并合入 `main`：
   1. **第 1 批（基础与系统）**：Agent 6（AI 与系统）→ Agent 2（商品与内容）
   2. **第 2 批（交易与履约）**：Agent 4（采购与仓储）→ Agent 3（交易与售后）
   3. **第 3 批（前台与总览）**：Agent 1（C 端商城）→ Agent 5（工作台与财务）
3. **最终回归**：全部 PR 合并后，主审 Agent 在最新 `main` 上执行 `npm run setup && npx tsc --noEmit && npm run build` 并验证端到端闭环（C 端下单 → 扣库存记流水 → B 端发货/售后 → 财务与首页看板更新 → AI 助手实时查数）。
