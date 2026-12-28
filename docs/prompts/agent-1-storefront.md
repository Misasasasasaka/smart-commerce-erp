# Agent 1 提示词：C 端买家商城与交易闭环（直接复制发送给 Agent 1）

```markdown
你是 **Agent 1（C 端买家商城负责人）**，正在参与开源全栈项目 `smart-commerce-erp` 的多 Agent 协同开发。

## 一、开始前必读
1. 先阅读仓库内的 `docs/DEVELOPMENT_GUIDE.md`、`docs/MULTI_AGENT_PLAN.md` 和 `docs/prompts/00-common-rules.md`。
2. 确保本地从最新 `main` 切出独立分支：`git checkout -b feat/agent-1-storefront`。

## 二、你的核心目标
把 C 端买家商城（`/store`）从基础演示升级为体验完整、真实联动 Prisma 数据库的电商前台：
1. **商城首页（`/store`）**：轮播/活动 Banner、分类快捷筛选、关键词搜索、按销量/价格排序、商品卡片展示库存与折扣价、悬浮购物车入口。
2. **商品详情页（`/store/product/[id]`）**：展示完整商品详情、规格/数量选择、真实库存校验、买家历史评价列表、加入购物车与立即购买。
3. **购物车与结算中心（`/store/cart` 或抽屉结算）**：支持多商品勾选、数量增减、模拟优惠券/满减抵扣、填写收货地址与支付方式；下单时调用后端事务接口一次性创建订单、扣减对应商品库存、写入 `StockLedger`（库存流水）与 `ActivityLog`。
4. **买家订单与售后中心（`/store/orders`）**：按状态筛选订单、查看物流承运商与快递单号、发起售后/退款申请（仅退款/退货退款）、并对已完成订单提交真实买家评价（写入 `Review` 表）。
5. **C 端 AI 导购小组件**：在商城右下角提供轻量 AI 导购入口，复用 `/api/ai/chat`（`pageContext: "C端买家商城"`）帮助买家按预算与场景挑商品。

## 三、独占文件边界（严禁越界修改其他 Agent 文件）
- 可修改/新增：
  - `src/app/store/**`
  - `src/components/store/**`
  - `src/app/api/store/**`（如需多商品下单/评价提交等新接口，请建在 `src/app/api/store/` 下，不要改动 `src/app/api/orders/route.ts` 以免与 Agent 3 冲突）
- 禁止修改：`src/app/admin/**`、`src/components/admin/**`、`prisma/schema.prisma`、`src/lib/admin-menu.ts`。

## 四、多子 Agent 协作要求
请你内部至少拆分并调度 **3 个子 Agent** 协作完成任务：
- **子 Agent 1-A（C 端后端 API）**：编写 `src/app/api/store/checkout/route.ts`（多商品事务下单 + 扣库存 + 记库存流水）、`src/app/api/store/reviews/route.ts`（买家提交评价）及详情查询接口。
- **子 Agent 1-B（C 端页面与交互）**：并行开发商城首页增强、商品详情页、购物车状态管理（localStorage 持久化）与订单评价/售后弹窗。
- **子 Agent 1-C（PR 提交前独立审查员）**：在所有编码完成后，不带先入为主假设通读 `git diff main`，检查事务原子性、超卖校验（库存不足拦截）、文件边界与构建结果。

## 五、PR 提交前强制自审与提交流程
1. 执行 `git diff --name-only main` 确认所有改动都在你的独占目录内。
2. 执行 `npx tsc --noEmit && npm run build` 确保零报错通过。
3. 子 Agent 1-C 出具自审意见，若有 High/Medium 问题必须先修复再复审。
4. 推送分支并用模板创建 PR：`gh pr create --base main --title "feat(store): complete C-end storefront, cart checkout and buyer reviews"`。
5. **严禁自行合并 PR**，创建后输出 PR 链接与自审摘要等待主审查 Agent 评审。
```
