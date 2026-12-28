import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  attachBuyerSessionCookie,
  clearBuyerSessionCookie,
  createBuyerSessionToken,
  requireSignedBuyerSession,
} from "../_lib/buyer-session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const demoBuyers = await prisma.user.findMany({
      where: { role: "BUYER", status: "ACTIVE" },
      select: { username: true, nickname: true, region: true },
      orderBy: { createdAt: "asc" },
      take: 8,
    });

    const check = await requireSignedBuyerSession(req);
    if (!check.ok) {
      return NextResponse.json({
        authenticated: false,
        buyer: null,
        demoBuyers,
      });
    }

    return NextResponse.json({
      authenticated: true,
      buyer: {
        id: check.buyer.id,
        username: check.buyer.username,
        nickname: check.buyer.nickname,
        region: check.buyer.region,
        role: check.buyer.role,
      },
      demoBuyers,
    });
  } catch {
    return NextResponse.json({ error: "获取登录状态失败" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "请求体 JSON 格式无效" }, { status: 400 });
    }

    if (process.env.ALLOW_DEMO_LOGIN === "false") {
      return NextResponse.json(
        { error: "当前环境已关闭演示登录" },
        { status: 403 }
      );
    }

    const username = typeof body.username === "string" ? body.username.trim() : "";
    if (!username) {
      return NextResponse.json({ error: "请选择或输入买家账号用户名" }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { username },
      select: {
        id: true,
        username: true,
        nickname: true,
        region: true,
        role: true,
        status: true,
      },
    });

    if (!user || user.role !== "BUYER") {
      return NextResponse.json({ error: "买家账号不存在" }, { status: 401 });
    }

    if (user.status !== "ACTIVE") {
      return NextResponse.json({ error: "该买家账号已被停用" }, { status: 403 });
    }

    const token = createBuyerSessionToken(user.id);
    const res = NextResponse.json({
      authenticated: true,
      buyer: {
        id: user.id,
        username: user.username,
        nickname: user.nickname,
        region: user.region,
        role: user.role,
      },
    });
    attachBuyerSessionCookie(res, token, req);
    return res;
  } catch {
    return NextResponse.json({ error: "买家登录失败，请稍后重试" }, { status: 500 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false, buyer: null });
  clearBuyerSessionCookie(res);
  return res;
}
