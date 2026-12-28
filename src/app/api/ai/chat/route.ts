import { NextRequest, NextResponse } from "next/server";
import {
  buildLocalAiReply,
  buildRestockDraftAction,
  collectBusinessSnapshot,
  detectRestockActionIntent,
} from "@/lib/ai-tools";

export const dynamic = "force-dynamic";

interface IncomingHistoryItem {
  role?: string;
  content?: string;
}

export async function POST(req: NextRequest) {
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

    const snapshot = await collectBusinessSnapshot();
    const pendingAction = detectRestockActionIntent(message)
      ? buildRestockDraftAction(snapshot) || undefined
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
                  `你是「智联云电商与 ERP 平台」的 AI 智能助手。请严格基于以下实时数据库快照用简洁清晰的中文（支持 Markdown 列表与加粗）回答用户问题（当前所在页面：${pageContext}）。` +
                  (pendingAction
                    ? "系统已同时为用户生成结构化采购补货草稿卡片，请提醒用户核对草稿并点击确认按钮写入数据库，不要声称已经直接写入。"
                    : "") +
                  `\n\n实时数据快照 JSON：\n${JSON.stringify(snapshot)}`,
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

    const local = buildLocalAiReply(message, pageContext, snapshot);
    return NextResponse.json({
      reply: local.answer,
      cards: local.cards,
      pendingAction: local.pendingAction,
      mode: "local-db-engine",
      model: "local-db-engine",
      timestamp: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json({ error: "AI 对话请求解析失败，请稍后重试" }, { status: 400 });
  }
}
