# Smart Commerce ERP 系统架构文档

## 1. 总体架构

```text
+-------------------------------------------------------------------+
|                     Next.js 14 App Router                         |
|  +---------------------------+   +-----------------------------+  |
|  |   C 端买家商城 (/store)    |   |  B 端运营 & ERP (/admin)    |  |
|  | 首页 / 详情下单 / 售后申请  |   | 总览/商品/订单/售后/采购/    |  |
|  |                           |   | 库存热力图/财务/营销/设置    |  |
|  +-------------+-------------+   +--------------+--------------+  |
|                |                                |                 |
|                +---------------+----------------+                 |
|                                |                                  |
|               +----------------v-----------------+                |
|               |   REST API Routes (/api/*)       |                |
|               |   + AI Copilot (/api/ai/chat)    |                |
|               +----------------+-----------------+                |
|                                |                                  |
|               +----------------v-----------------+                |
|               |     Prisma ORM + SQLite / PG     |                |
|               +----------------------------------+                |
+-------------------------------------------------------------------+
```

## 2. 核心业务闭环

1. **C 端下单 → B 端履约**：买家在 `/store/product/[id]` 下单后，`POST /api/orders` 在同一事务内创建 `Order` 与 `OrderItem`，扣减 `Product.stock` 并累加 `Product.totalSales`，同时写入 `ActivityLog`。B 端 `/admin/orders` 与 `/admin` 首页总览实时更新。
2. **C 端申请售后 → B 端审核退款**：买家在 `/store/orders` 发起退款/退货申请后，`POST /api/after-sales` 创建 `AfterSale` 记录，B 端 `/admin/after-sales` 可执行「同意退款」或「审核驳回」。
3. **库存预警 → 采购补货**：当 `Product.stock < Product.safetyStock` 时，`/admin` 首页库存预警、`/admin/inventory` 与 AI 智能助手会自动识别缺货商品，运营人员可在 `/admin/procurement` 一键新建采购单或让 AI 生成补货建议。

## 3. AI 智能助手（Copilot）工具集

`src/lib/ai-tools.ts` 提供直接查询 Prisma 数据库的实时工具函数：
- `getSalesOverview()`：实时聚合总销售额、订单数、待发货数、渠道分布。
- `getLowStockProducts()`：检索低于安全库存的商品及建议补货量。
- `getAfterSaleSummary()`：聚合退款单量、待审核金额与高频退款商品。
- `getFinanceOverview()`：读取预算执行科目、营收、成本与净利润偏差。

当 `.env` 配置了 `AI_API_KEY`（支持 OpenAI / New API / DeepSeek / Gemini 兼容端点）时，`/api/ai/chat` 将实时业务上下文注入大模型进行自然语言分析；未配置 Key 时自动走内置数据库直连分析引擎，确保零配置即可演示完整 AI 能力。

## 4. 后续迭代路线图

- [ ] 接入 NextAuth.js 实现多角色登录与细粒度 RBAC 权限拦截
- [ ] C 端增加多商品购物车、优惠券核销与模拟支付回调
- [ ] 采购单到货自动触发入库单与库存回补事务
- [ ] AI 智能助手支持流式 SSE 输出与一键确认执行写操作（Function Calling）
