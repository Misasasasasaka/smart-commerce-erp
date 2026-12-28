import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthAndPermission } from "@/app/api/system/_lib/auth";

export const dynamic = "force-dynamic";

function extractSafeHost(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return "invalid-url";
  }
}

async function runAuthorizedHealthCheck(probeUpstream: boolean) {
  const startedAt = Date.now();
  const apiKey = (process.env.AI_API_KEY || "").trim();
  const baseUrl = (process.env.AI_API_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = (process.env.AI_MODEL || "gpt-4o-mini").trim();
  const hasApiKey = apiKey.length > 0;

  let dbConnected = false;
  let dbStats = { products: 0, orders: 0, users: 0, roles: 0, purchaseOrders: 0 };

  try {
    const [products, orders, users, roles, purchaseOrders] = await Promise.all([
      prisma.product.count(),
      prisma.order.count(),
      prisma.user.count(),
      prisma.role.count(),
      prisma.purchaseOrder.count(),
    ]);
    dbConnected = true;
    dbStats = { products, orders, users, roles, purchaseOrders };
  } catch {
    dbConnected = false;
  }

  let llmReachable: boolean | null = null;
  let probeMessage = hasApiKey
    ? "已配置服务端 AI_API_KEY，当前处于 OpenAI 兼容大模型模式（点击检测可验证上游连通性）。"
    : "未配置 AI_API_KEY，当前自动运行「本地数据库直连智能分析引擎」，所有问答与确认式补货均可用。";

  if (hasApiKey && probeUpstream) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${baseUrl}/models`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      if (res.ok) {
        llmReachable = true;
        probeMessage = `上游 OpenAI 兼容服务连通正常（HTTP ${res.status}），可正常调用模型 ${model}。`;
      } else {
        llmReachable = false;
        probeMessage = `上游服务返回 HTTP ${res.status}，请检查端点或服务端密钥有效性；异常时将自动降级为本地数据库引擎。`;
      }
    } catch {
      llmReachable = false;
      probeMessage = "上游 LLM 端点连接超时或不可达，系统将自动平滑降级至本地数据库直连引擎。";
    }
  }

  const latencyMs = Date.now() - startedAt;

  return NextResponse.json({
    ok: dbConnected,
    status: dbConnected ? "online" : "degraded",
    mode: hasApiKey ? "llm" : "local-db-engine",
    model: hasApiKey ? model : "local-db-engine",
    baseUrlHost: extractSafeHost(baseUrl),
    apiKeyConfigured: hasApiKey,
    apiKeyStatusLabel: hasApiKey ? "已配置（仅服务端安全托管）" : "未配置（自动降级本地引擎）",
    llmReachable,
    dbConnected,
    dbStats,
    latencyMs,
    message: probeMessage,
    checkedAt: new Date().toISOString(),
  });
}

/**
 * GET /api/ai/health：
 * - 匿名或无 `system:settings` 权限时，仅返回最小在线状态（完全不暴露数据库统计、模型或上游配置）
 * - 已登录且具备 `system:settings` 权限时，返回完整诊断信息供系统配置页展示
 */
export async function GET(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["system:settings"]);
  if (!authCheck.ok) {
    return NextResponse.json({
      ok: true,
      status: "online",
      checkedAt: new Date().toISOString(),
    });
  }
  return runAuthorizedHealthCheck(false);
}

/**
 * POST /api/ai/health：
 * - 强制要求 `system:settings` 权限（未登录 401，无权 403，生产未配密钥 503），防止匿名触发上游探针与泄露 dbStats
 */
export async function POST(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["system:settings"]);
  if (!authCheck.ok) {
    return authCheck.response;
  }
  return runAuthorizedHealthCheck(true);
}
