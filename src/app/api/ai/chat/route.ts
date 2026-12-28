import { NextRequest, NextResponse } from "next/server";
import {
  buildLocalAiReply,
  buildRestockDraftAction,
  collectScopedBusinessSnapshot,
  detectRequiredChatPermissions,
  detectRestockActionIntent,
} from "@/lib/ai-tools";
import {
  AuthConfigError,
  hasAnyRequiredPermission,
  requireAuthAndPermission,
} from "@/app/api/system/_lib/auth";

export const dynamic = "force-dynamic";

interface IncomingHistoryItem {
  role?: string;
  content?: string;
}

export async function POST(req: NextRequest) {
  // 1. 强制服务端身份认证（未登录 401，生产未配密钥 503，停用 403）
  const authCheck = await requireAuthAndPermission(req, []);
  if (!authCheck.ok) {
    return authCheck.response;
  }

  const { user, permissions } = authCheck.auth;

  // 2. 拒绝 C 端或无后台模块权限的账号访问内部经营 AI 助手
  if (permissions.length === 0) {
    return NextResponse.json(
      {
        error: "权限不足：当前账号不具备后台业务模块权限，无法访问内部 AI 经营助手（C 端商品导购请使用 /api/ai/guide）",
        code: "FORBIDDEN",
      },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const message: string = typeof body?.message === "string" ? body.message.trim() : "";
    const pageContext: string =
      typeof body?.pageContext === "string" && body.pageContext.trim()
        ? body.pageContext.trim().slice(0, 60)
        : "电商工作台";

    if (!message) {
      return NextResponse.json({ error: "请输入提问内容" }, { status: 400 });
    }
    if (message.length > 2000) {
      return NextResponse.json({ error: "提问内容过长，请控制在 2000 字以内" }, { status: 400 });
    }

    // 3. 按提问涉及的业务模块执行 RBAC 权限门禁（例如低权限账号试图读取财务/系统/采购 -> 403）
    const moduleReq = detectRequiredChatPermissions(message);
    if (
      moduleReq.requiredPermissions.length > 0 &&
      !hasAnyRequiredPermission(permissions, moduleReq.requiredPermissions)
    ) {
      return NextResponse.json(
        {
          error: `权限不足：当前角色 ${user.role} 无法通过 AI 助手访问「${moduleReq.moduleLabel}」（需具备 ${moduleReq.requiredPermissions.join(" 或 ")} 权限）`,
          code: "FORBIDDEN",
          module: moduleReq.moduleLabel,
        },
        { status: 403 }
      );
    }

    const rawHistory: IncomingHistoryItem[] = Array.isArray(body?.history) ? body.history : [];
    const safeHistory = rawHistory
      .filter(
        (m): m is { role: "user" | "assistant"; content: string } =>
          (m?.role === "user" || m?.role === "assistant") &&
          typeof m?.content === "string" &&
          m.content.trim().length > 0
      )
      .slice(-6)
      .map((m) => ({
        role: m.role,
        content: m.content.trim().slice(0, 800),
      }));

    // 4. 按权限裁剪实时数据库快照，未授权模块数据绝不查询、绝不注入 LLM 上下文
    const snapshot = await collectScopedBusinessSnapshot(permissions);
    const canGenerateDraft = hasAnyRequiredPermission(permissions, ["ai:action", "procurement:order"]);
    const pendingAction =
      detectRestockActionIntent(message) && canGenerateDraft
        ? buildRestockDraftAction(snapshot, { id: user.id, username: user.username }) || undefined
        : undefined;

    const apiKey = (process.env.AI_API_KEY || "").trim();
    const baseUrl = (process.env.AI_API_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
    const model = (process.env.AI_MODEL || "gpt-4o-mini").trim();

    if (apiKey) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        const response = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          signal: controller.signal,
          body: JSON.stringify({
            model,
            temperature: 0.3,
            messages: [
              {
                role: "system",
                content:
                  `你是「智联云电商与 ERP 平台」的 AI 智能助手。请严格基于以下已按当前用户权限裁剪的实时数据库快照用简洁清晰的中文（支持 Markdown 列表与加粗）回答用户问题（当前用户：${user.username}，角色：${user.role}，当前页面：${pageContext}）。严禁臆造未在快照中提供的财务、库存或采购数据。` +
                  (pendingAction
                    ? "系统已同时为用户生成绑定其账号的结构化采购补货草稿卡片，请提醒用户核对草稿并点击确认按钮写入数据库，不要声称已经直接写入。"
                    : "") +
                  `\n\n已授权实时数据快照 JSON：\n${JSON.stringify(snapshot)}`,
              },
              ...safeHistory,
              { role: "user", content: message },
            ],
          }),
        }).finally(() => clearTimeout(timer));

        if (response.ok) {
          const data = await response.json();
          const aiText = data?.choices?.[0]?.message?.content;
          if (typeof aiText === "string" && aiText.trim()) {
            return NextResponse.json({
              reply: aiText.trim(),
              pendingAction,
              mode: "llm",
              model,
              timestamp: new Date().toISOString(),
            });
          }
        }
      } catch {
        // 网络或上游异常时平滑降级到内置实时数据库分析引擎
      }
    }

    const local = buildLocalAiReply(
      message,
      pageContext,
      snapshot,
      { id: user.id, username: user.username },
      pendingAction
    );
    return NextResponse.json({
      reply: local.answer,
      cards: local.cards,
      pendingAction: local.pendingAction,
      mode: "local-db-engine",
      model: "local-db-engine",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    if (err instanceof AuthConfigError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    return NextResponse.json({ error: "AI 对话请求解析失败，请稍后重试" }, { status: 400 });
  }
}
