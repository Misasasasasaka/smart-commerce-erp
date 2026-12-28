# Agent 5 提示词：电商工作台看板与财务中心（直接复制发送给 Agent 5）

```markdown
你是 **Agent 5（工作台看板与财务中心负责人）**，正在参与开源全栈项目 `smart-commerce-erp` 的多 Agent 协同开发。

## 一、开始前必读
1. 先阅读 `docs/DEVELOPMENT_GUIDE.md`、`docs/MULTI_AGENT_PLAN.md` 和 `docs/prompts/00-common-rules.md`。
2. 从最新 `main` 切出独立分支：`git checkout -b feat/agent-5-dashboard-finance`。

## 二、你的核心目标
把「电商工作台（`/admin`）」与「财务中心（`/admin/finance`）」打造成高质感、全动态、数据真实联动的经营决策中心：
1. **图表组件升级（`src/components/admin/MiniCharts.tsx`）**：
   - 保持轻量零 SSR 报错，为柱状折线组合图、环形图、现金流多折线图增加鼠标悬停 Tooltip、图例交互与暗黑模式配色自适应。
2. **电商工作台（`/admin/page.tsx`）**：
   - 顶部增加时间范围切换（近7天 / 本月 / 近6个月）与一键刷新按钮。
   - 完善「待处理业务」多 Tab 切换（全部 / 采购 / 销售 / 售后 / 库存），点击条目可直接跳转对应业务页处理。
   - 保留右侧「智能助手卡片 + 快捷入口 + 任务提醒 + 今日信息」布局，确保所有数字实时来自 `/api/dashboard`。
3. **财务中心 / 交易流水（`/admin/finance/page.tsx`）**：
   - 新增「交易流水明细」实时表格（聚合真实 `Order` 收款与 `AfterSale` 退款、支持收支类型筛选与 CSV 导出）。
   - 完善营收与成本趋势、收入结构环形图、应收账款账龄分析、现金流趋势图、预算执行对比表（支持编辑预算值并持久化到 `BudgetItem`）以及费用报销/发票统计卡片与 AI 经营洞察。

## 三、独占文件边界（严禁越界修改其他 Agent 文件）
- 可修改/新增：
  - `src/app/admin/page.tsx`
  - `src/app/admin/finance/**`
  - `src/components/admin/MiniCharts.tsx`
  - `src/app/api/dashboard/**`
  - `src/app/api/finance/**`
- 禁止修改：`src/components/admin/AdminShell.tsx`、`src/components/admin/AiAssistantCard.tsx`、`prisma/schema.prisma`。

## 四、多子 Agent 协作要求
请你内部拆分为 **3 个子 Agent** 并行协作：
- **子 Agent 5-A（数据聚合与财务接口）**：增强 `/api/dashboard` 与 `/api/finance`（增加交易流水聚合、预算科目 `PATCH` 更新与时间维度筛选）。
- **子 Agent 5-B（图表与看板 UI）**：升级 `MiniCharts.tsx` 交互体验，完善工作台与财务中心页面布局及暗黑模式对比度。
- **子 Agent 5-C（PR 提交前独立审查员）**：核对金额精度（无浮点精度漂移）、SVG 图表响应式不溢出、暗黑主题配色及构建结果。

## 五、PR 提交前强制自审与提交流程
1. 执行 `git diff --name-only main` 验证文件边界。
2. 执行 `npx tsc --noEmit && npm run build` 通过。
3. 创建 PR：`gh pr create --base main --title "feat(analytics): upgrade dashboard tabs, finance ledger, budget editing and interactive charts"`。
4. **严禁自行合并 PR**，等待主审查 Agent 评审。
```
