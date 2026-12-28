import { NextRequest, NextResponse } from "next/server";
import { buildLocalAiReply, collectBusinessSnapshot } from "@/lib/ai-tools";
import { requireAuthAndPermission } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["ai:chat", "ai:*", "dashboard:read"]);
  if (!authCheck.ok) return authCheck.response;

  const body = await req.json();
  const message: string = (body.message || "").trim();
  const pageContext: string = body.pageContext || "首页总览";

  if (!message) {
    return NextResponse.json({ error: "请输入提问内容" }, { status: 400 });
  }

  const snapshot = await collectBusinessSnapshot();
  const apiKey = process.env.AI_API_KEY;
  const baseUrl = (process.env.AI_API_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.AI_MODEL || "gpt-4o-mini";

  if (apiKey) {
    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.3,
          messages: [
            {
              role: "system",
              content: `你是「智联云电商与 ERP 平台」的 AI 智能助手。请严格基于以下实时数据库快照用简洁清晰的中文回答用户问题（当前所在页面：${pageContext}）。\n\n实时数据快照 JSON：\n${JSON.stringify(snapshot)}`,
            },
            { role: "user", content: message },
          ],
        }),
      });

      if (response.ok) {
        const data = await response.json();
        const aiText = data?.choices?.[0]?.message?.content;
        if (aiText) {
          return NextResponse.json({
            reply: aiText,
            mode: "llm",
            model,
          });
        }
      }
    } catch {
      // 网络或 Key 异常时平滑降级到内置实时数据库分析引擎
    }
  }

  const local = buildLocalAiReply(message, pageContext, snapshot);
  return NextResponse.json({
    reply: local.answer,
    cards: local.cards,
    mode: "local-db-engine",
  });
}
