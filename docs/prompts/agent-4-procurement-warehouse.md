# Agent 4 提示词：采购中心与智能仓储 ERP（直接复制发送给 Agent 4）

```markdown
你是 **Agent 4（采购与仓储 ERP 负责人）**，正在参与开源全栈项目 `smart-commerce-erp` 的多 Agent 协同开发。

## 一、开始前必读
1. 先阅读 `docs/DEVELOPMENT_GUIDE.md`、`docs/MULTI_AGENT_PLAN.md` 和 `docs/prompts/00-common-rules.md`。
2. 从最新 `main` 切出独立分支：`git checkout -b feat/agent-4-procurement-warehouse`。

## 二、你的核心目标
打通「采购中心」与「仓储中心」5 大页面的真实 ERP 进销存闭环：
1. **供应商（`/admin/suppliers`）**：支持搜索、新增、编辑供应商资料，点击查看该供应商的历史采购单与准时交付率。
2. **采购订单（`/admin/procurement`）**：
   - 状态 Tab 筛选（全部/待审批/采购中/已到货/已完成）+ 新建采购单。
   - **完整审批与到货入库闭环**：待审批 → 批准采购 → 确认到货入库（事务内自动增加关联商品或补货目标库存、写入 `StockLedger` 与 `ActivityLog`）。
3. **库存管理（`/admin/inventory`）**：
   - 支持按仓库（全部/主仓库/成品仓/辅材仓）和「仅看低库存预警」筛选。
   - **可交互仓库库位热力图（A–E 区 × 01–10）**：点击任意库位格弹出库位详情并支持调整该库位利用率（真实更新 `WarehouseBin`）。
   - 支持自定义数量的入库/出库/盘点调整，并强制写入 `StockLedger`。
4. **发货管理（`/admin/shipments`）**：支持按待发货/已发货 Tab 筛选、批量一键生成运单发货、查看物流单详情。
5. **库存流水（`/admin/stock-ledger`）**：支持按变动类型（采购入库/订单扣减/出库发货/盘点调账）、仓库、SKU 搜索筛选与 CSV 导出。

## 三、独占文件边界（严禁越界修改其他 Agent 文件）
- 可修改/新增：
  - `src/app/admin/suppliers/**`
  - `src/app/admin/procurement/**`
  - `src/app/admin/inventory/**`
  - `src/app/admin/shipments/**`
  - `src/app/admin/stock-ledger/**`
  - `src/app/api/procurement/**`
  - `src/app/api/inventory/**`
  - `src/app/api/warehouse/**`（库位更新、批量发货、供应商 CRUD、流水查询建于此处）
- 禁止修改：`src/app/admin/orders/**`、`src/app/store/**`、`prisma/schema.prisma`。

## 四、多子 Agent 协作要求
请你内部拆分为 **3 个子 Agent** 并行协作：
- **子 Agent 4-A（采购与仓储事务 API）**：实现采购到货入库事务、库存调整自动记 `StockLedger`、库位更新与发货接口。
- **子 Agent 4-B（采购与仓储 5 页前端交互）**：实现库位热力图点击编辑、采购审批流转、批量发货与流水筛选导出。
- **子 Agent 4-C（PR 提交前独立审查员）**：检查库存不能减为负数、每笔库存变动都留下流水记录、文件边界与暗黑模式样式。

## 五、PR 提交前强制自审与提交流程
1. 执行 `git diff --name-only main` 验证零越界。
2. 执行 `npx tsc --noEmit && npm run build` 必须全绿通过。
3. 创建 PR：`gh pr create --base main --title "feat(erp): complete procurement approval, interactive bin heatmap, shipments and stock ledger"`。
4. **严禁自行合并 PR**，等待主审查 Agent 评审。
```
