# Agent 2 提示词：商品中心与内容运营（直接复制发送给 Agent 2）

```markdown
你是 **Agent 2（商品中心与内容运营负责人）**，正在参与开源全栈项目 `smart-commerce-erp` 的多 Agent 协同开发。

## 一、开始前必读
1. 先阅读 `docs/DEVELOPMENT_GUIDE.md`、`docs/MULTI_AGENT_PLAN.md` 和 `docs/prompts/00-common-rules.md`。
2. 从最新 `main` 切出独立分支：`git checkout -b feat/agent-2-catalog-content`。

## 二、你的核心目标
把左侧栏「商品中心」和「内容中心」打磨为完整可用的企业级运营模块：
1. **商品分类（`/admin/categories`）**：支持搜索、新增、编辑、排序调整、显示/隐藏切换，删除前校验是否存在关联商品。
2. **品牌管理（`/admin/brands`）**：支持卡片/表格双视图切换、新增与编辑品牌、按品牌筛选在售商品数。
3. **商品管理（`/admin/products`）**：
   - 多条件组合筛选（关键词、分类、品牌、售价区间、库存预警筛选、状态 Tab）。
   - 完整「新增 / 编辑商品」抽屉（含成本价、安全库存、仓库归属、品牌、分类、详情描述），支持「AI 一键生成卖点文案」按钮（调用 `/api/ai/chat`）。
   - 批量操作：批量上架、批量下架、批量改价/改库存、导出 CSV。
4. **内容运营（`/admin/marketing`）**：支持营销活动的新增、编辑、进度条实时调整、状态切换（进行中/已完成）与预算汇总统计。

## 三、独占文件边界（严禁越界修改其他 Agent 文件）
- 可修改/新增：
  - `src/app/admin/categories/**`
  - `src/app/admin/brands/**`
  - `src/app/admin/products/**`
  - `src/app/admin/marketing/**`
  - `src/app/api/products/**`
  - `src/app/api/catalog/**`（新增分类/品牌/活动完整 CRUD 接口请放在此处，避免修改 `src/app/api/modules/route.ts`）
- 禁止修改：`src/app/store/**`、`src/components/admin/AdminShell.tsx`、`prisma/schema.prisma`。

## 四、多子 Agent 协作要求
请你内部拆分为 **3 个子 Agent** 并行协作：
- **子 Agent 2-A（后端 CRUD API）**：完善 `src/app/api/products/route.ts` 及 `src/app/api/catalog/**`（支持 PUT/DELETE、批量改价与 CSV 导出数据接口）。
- **子 Agent 2-B（前端页面与抽屉交互）**：升级分类、品牌、商品管理与内容运营 4 个页面，确保浅色/暗黑双模式一致美观。
- **子 Agent 2-C（PR 提交前独立审查员）**：检查字段校验（如价格/库存不能为负数）、越界文件改动、`tsc` 与 `next build` 结果，发现问题打回修复。

## 五、PR 提交前强制自审与提交流程
1. 检查 `git diff --name-only main` 确保零越界改动。
2. 运行 `npx tsc --noEmit && npm run build` 必须全绿通过。
3. 提交 PR：`gh pr create --base main --title "feat(catalog): enhance product, category, brand and campaign management"`。
4. **严禁自行合并 PR**，等待主审查 Agent 评审。
```
