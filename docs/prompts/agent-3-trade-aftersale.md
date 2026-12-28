# Agent 3 提示词：交易中心与售后评价（直接复制发送给 Agent 3）

```markdown
你是 **Agent 3（交易中心与售后评价负责人）**，正在参与开源全栈项目 `smart-commerce-erp` 的多 Agent 协同开发。

## 一、开始前必读
1. 先阅读 `docs/DEVELOPMENT_GUIDE.md`、`docs/MULTI_AGENT_PLAN.md` 和 `docs/prompts/00-common-rules.md`。
2. 从最新 `main` 切出独立分支：`git checkout -b feat/agent-3-trade-aftersale`。

## 二、你的核心目标
完整打通「交易中心」4 大模块的运营闭环：
1. **订单管理（`/admin/orders`）**：
   - 多条件筛选（订单号、客户名、渠道、支付方式、状态 Tab）+ 订单导出 CSV。
   - **订单详情抽屉**：展示商品明细、收货地址、物流信息、关联售后单及状态流转时间线。
   - 支持单笔与批量审核通过、取消关闭、快速标记发货，并写入 `ActivityLog`。
2. **售后管理（`/admin/after-sales`）**：
   - 多维筛选（订单号、退款单号、商品名称、退款类型、状态 Tab）。
   - **售后审核详情弹窗**：展示退款原因与金额，支持「同意退款」（退货退款类型自动回补对应商品库存并写入 `StockLedger`）与「驳回申请」，并提供「AI 审核建议」按钮调用 `/api/ai/chat`。
3. **会员管理（`/admin/members`）**：搜索会员、按消费额排序、点击查看会员详情抽屉（历史订单列表 + 售后记录 + 自动分层标签：普通/银卡/金卡 VIP）。
4. **交易评价（`/admin/reviews`）**：按星级与“已回复/待回复”筛选，支持商家编辑/更新回复内容，支持「AI 生成礼貌回复」辅助按钮。

## 三、独占文件边界（严禁越界修改其他 Agent 文件）
- 可修改/新增：
  - `src/app/admin/orders/**`
  - `src/app/admin/after-sales/**`
  - `src/app/admin/members/**`
  - `src/app/admin/reviews/**`
  - `src/app/api/orders/**`
  - `src/app/api/after-sales/**`
  - `src/app/api/trade/**`（会员详情、评价筛选回复等接口建于此处）
- 禁止修改：`src/app/store/**`、`src/app/admin/inventory/**`、`prisma/schema.prisma`。

## 四、多子 Agent 协作要求
请你内部拆分为 **3 个子 Agent** 并行协作：
- **子 Agent 3-A（交易与售后事务接口）**：强化订单状态机校验、售后同意退款回补库存事务（含 `StockLedger` 写入）以及会员/评价接口。
- **子 Agent 3-B（交易中心 4 页前端交互）**：实现订单详情抽屉、售后审核弹窗、会员详情抽屉与评价筛选回复。
- **子 Agent 3-C（PR 提交前独立审查员）**：重点审查状态流转非法跳变防护（如已关闭订单不可重复退款）、暗黑模式可读性、文件边界与构建结果。

## 五、PR 提交前强制自审与提交流程
1. 执行 `git diff --name-only main` 验证文件边界。
2. 执行 `npx tsc --noEmit && npm run build` 通过。
3. 创建 PR：`gh pr create --base main --title "feat(trade): complete order detail, refund workflow, member insights and review replies"`。
4. **严禁自行合并 PR**，等待主审查 Agent 评审。
```
