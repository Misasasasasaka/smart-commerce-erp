# Smart Commerce ERP 开发规范与契约文档

本文档为多 Agent 协同开发的唯一事实来源（Single Source of Truth）。所有负责具体模块的 Agent 在写代码、拆分子 Agent、提交 PR 前必须严格遵守本规范。

## 1. 技术栈与运行环境

- **框架**：Next.js 14 (App Router) + React 18 + TypeScript (`strict: true`)
- **样式**：Tailwind CSS 3 + CSS 变量（支持浅色 / 暗黑双主题与 View Transition 圆形扩散切换）
- **图标**：`lucide-react`
- **数据库**：Prisma ORM 5 + SQLite（本地零配置，Schema 保持 PostgreSQL 兼容语法）
- **AI 能力**：OpenAI Chat Completions 兼容协议（支持 `AI_API_BASE_URL` / `AI_API_KEY` / `AI_MODEL`），无 Key 时自动降级到本地数据库直连分析引擎

本地启动与验证命令：
```bash
npm install
cp -n .env.example .env
npm run setup        # prisma generate && prisma db push && tsx prisma/seed.ts
npm run dev          # 本地预览 http://localhost:3000
npx tsc --noEmit     # TypeScript 严格类型检查
npm run build        # 生产构建检查（提交 PR 前必须通过）
```

## 2. UI 与视觉设计规范

1. **整体框架（已锁定，非主审 Agent 批准不得随意重构）**：
   - B 端所有页面均包裹在 `src/components/admin/AdminShell.tsx` 中，采用左侧 210px/64px 可折叠多级菜单 + 60px 顶栏（面包屑 + AI 入口 + 主题切换 + 账号下拉）+ 40px 动态 `TagsBar`。
   - 左侧菜单数据源统一在 `src/lib/admin-menu.ts`。
2. **配色与暗黑模式兼容**：
   - 严禁硬编码不兼容暗黑模式的纯白背景或纯黑文字；优先使用 `.saas-card` 与 CSS 变量（`var(--el-bg-color)`、`var(--el-bg-color-page)`、`var(--el-border-color-light)`、`var(--el-text-color-primary)`、`var(--el-color-primary)`）。
   - 主品牌色：`#409eff` / `#1677ff`；语义色：成功 `#10b981`、预警 `#f59e0b`、危险 `#f56c6c` / `#ef4444`。
3. **页面交互标准**：
   - 列表页统一包含：顶部 KPI/统计区（如适用）+ 搜索与状态 Tab 筛选 + 数据表格（含空态与 Loading 态）+ 新增/编辑弹窗或详情抽屉 + 操作反馈提示。
   - 所有增删改操作必须真实写入 Prisma 数据库并刷新页面状态，禁止仅修改前端假数据。

## 3. API 与数据库契约

### 3.1 API 路由规范
- 所有接口位于 `src/app/api/**/route.ts`，使用 `NextRequest` / `NextResponse`。
- 统一状态码：`200`（查询/更新成功）、`201`（创建成功）、`400`（参数错误）、`404`（资源不存在）、`500`（服务端异常）。
- 错误响应格式：`{ "error": "清晰的中文错误说明" }`。
- 涉及库存变动、下单扣减、采购入库等跨表写操作时，必须使用 `prisma.$transaction(...)` 保证原子性，并同步写入 `StockLedger`（库存流水）与 `ActivityLog`（业务动态）。

### 3.2 共享文件修改约束（防 PR 冲突核心规则）
以下共享文件默认**只读**，Worker Agent 尽量通过新增独立路由/独立组件扩展：
- `prisma/schema.prisma`：若确需新增字段，**只能追加可选字段（`?`）或带 `@default(...)` 的字段**，严禁删除、重命名已有字段或破坏 `prisma/seed.ts`。
- `package.json`：严禁随意引入重型依赖；确需新增轻量包（如 `echarts`、`zod`）必须在 PR 描述中显式注明，由主审 Agent 统一把关。
- `src/components/admin/AdminShell.tsx`、`src/lib/admin-menu.ts`、`src/app/globals.css`：非分配到该文件归属权的 Agent 禁止改动。

## 4. Git 分支与 PR 工作流

1. **分支命名**：从最新 `main` 拉取，格式为 `feat/agent-<编号>-<模块英文名>`（例如 `feat/agent-1-storefront`）。
2. **提交规范**：遵循 Conventional Commits（`feat(...)` / `fix(...)` / `refactor(...)` / `docs(...)`）。
3. **提交 PR 前强制自审（Pre-PR Self-Review Gate）**：
   - 每个 Agent 在执行 `gh pr create` 之前，必须启用内部「独立审查子 Agent」按清单逐项核查（见 `docs/prompts/00-common-rules.md`）。
   - 必须通过 `npx tsc --noEmit`、`npm run build` 和对应 API/页面的端到端验证。
4. **PR 创建**：使用 `.github/pull_request_template.md` 模板，通过 `gh pr create --base main` 提交，等待主审查 Agent 评审合并，**Worker Agent 禁止自行合并 PR**。
