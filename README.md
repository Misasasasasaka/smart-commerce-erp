# Smart Commerce ERP（智联云电商与 ERP 一体化平台）

集 **C 端买家商城前台**、**B 端电商运营后台**、**进销存与财务 ERP** 以及 **AI 智能经营助手（Copilot）** 于一体的全栈电商平台。

## 核心特性

- **C 端买家商城（`/store`）**：商品搜索与分类筛选、SKU 规格选择、实时下单扣减库存、买家订单中心与一键售后退款申请，所有数据与 B 端后台实时联动。
- **B 端运营总览（`/admin`）**：KPI 经营卡片、近 6 个月销售趋势、订单执行概况环形图、库存预警、待处理审批、最近业务动态，以及右侧常驻 **AI 智能助手卡片 + 快捷入口 + 任务提醒 + 今日信息**。
- **全链路业务模块**：
  - **商品管理（`/admin/products`）**：多条件筛选、状态 Tab（上架中/已下架/违规/审核中）、新增商品、批量上下架/改价/改库存。
  - **销售订单管理（`/admin/orders`）**：6 大销售指标、区域销售排名、目标完成进度、订单状态流转与发货跟踪。
  - **售后管理（`/admin/after-sales`）**：退货汇总、待审核/已完成退款/审核未通过 Tab、一键同意退款或驳回。
  - **采购管理（`/admin/procurement`）**：采购订单管理、新建采购单、供应商评分排行、采购分类占比、到货及时率趋势。
  - **库存管理（`/admin/inventory`）**：库存总额与库位利用率、**仓库库位分布热力图（A–E 区 × 01–10）**、分仓库库存占比、今日出入库/盘点任务、实时库存微调。
  - **财务管理（`/admin/finance`）**：营收/毛利率/应收账款/现金流、营收与成本趋势、应收账款账龄分析、预算执行对比表、费用报销与发票统计、AI 经营洞察。
  - **营销与评价（`/admin/marketing`）** & **系统与 AI 配置（`/admin/settings`）**。
- **AI 智能助手（Copilot）**：
  - 复刻首页右侧「智能助手」卡片与全局侧边抽屉，支持上下文一键提问。
  - 内置数据库直连工具（查销量、查低库存预警、查售后退款、查财务毛利、生成补货建议与商品卖点文案）。
  - 支持配置任意 **OpenAI 兼容接口**（OpenAI / New API / DeepSeek / Gemini 等），未配置 API Key 时自动启用内置真实数据库智能分析引擎。

## 技术栈

- **框架**：Next.js 14 (App Router) + TypeScript
- **样式与图标**：Tailwind CSS + Lucide React
- **数据库**：Prisma ORM + SQLite（零配置本地运行，支持一键切换 PostgreSQL）
- **AI 能力**：OpenAI-Compatible Chat & Tool Calling API + 本地数据库直连降级引擎

## 快速启动

```bash
# 1. 安装依赖
npm install

# 2. 复制环境变量
cp .env.example .env

# 3. 初始化数据库并写入完整演示数据（商品/订单/售后/采购/库位热力图/财务预算等）
npm run setup

# 4. 启动本地开发服务器
npm run dev
```

启动后访问：
- **B 端电商运营 + ERP 后台**：http://localhost:3000/admin
- **C 端买家商城前台**：http://localhost:3000/store

## 切换到 PostgreSQL

将 `prisma/schema.prisma` 中的 `provider = "sqlite"` 改为 `provider = "postgresql"`，并在 `.env` 中将 `DATABASE_URL` 替换为 PostgreSQL 连接串后重新运行 `npm run setup`。

详细系统架构见 [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)。
