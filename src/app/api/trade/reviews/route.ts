import { requireAuthAndPermission } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const __auth = await requireAuthAndPermission(req, ["trade:review", "trade:read", "trade:*"]);
  if (!__auth.ok) return __auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const ratingParam = searchParams.get("rating") || "ALL";
    const replyStatus = searchParams.get("replyStatus") || "ALL";
    const q = searchParams.get("q")?.trim() || "";

    const where: Record<string, unknown> = {};
    if (ratingParam !== "ALL") {
      const ratingNum = Number(ratingParam);
      if (Number.isInteger(ratingNum) && ratingNum >= 1 && ratingNum <= 5) {
        where.rating = ratingNum;
      }
    }
    if (replyStatus === "REPLIED") {
      where.AND = [{ reply: { not: null } }, { reply: { not: "" } }];
    } else if (replyStatus === "UNREPLIED") {
      where.OR = [{ reply: null }, { reply: "" }];
    }

    if (q) {
      const qFilter = {
        OR: [
          { content: { contains: q } },
          { product: { name: { contains: q } } },
          { user: { nickname: { contains: q } } },
        ],
      };
      if (where.OR) {
        where.AND = [{ OR: where.OR }, qFilter];
        delete where.OR;
      } else if (Array.isArray(where.AND)) {
        (where.AND as unknown[]).push(qFilter);
      } else {
        Object.assign(where, qFilter);
      }
    }

    const [items, all] = await Promise.all([
      prisma.review.findMany({
        where,
        include: {
          product: { select: { id: true, name: true, skuCode: true, imageEmoji: true } },
          user: { select: { id: true, nickname: true, username: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.review.findMany({ select: { rating: true, reply: true } }),
    ]);

    const totalCount = all.length;
    const repliedCount = all.filter((r) => Boolean(r.reply && r.reply.trim())).length;
    const unrepliedCount = totalCount - repliedCount;
    const avgRating =
      totalCount > 0
        ? Number((all.reduce((s, r) => s + r.rating, 0) / totalCount).toFixed(1))
        : 0;
    const goodRate =
      totalCount > 0
        ? Math.round((all.filter((r) => r.rating >= 4).length / totalCount) * 100)
        : 0;

    return NextResponse.json({
      items,
      summary: {
        totalCount,
        repliedCount,
        unrepliedCount,
        avgRating,
        goodRate,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "查询评价列表失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const __auth = await requireAuthAndPermission(req, ["trade:review", "trade:write", "trade:*"]);
  if (!__auth.ok) return __auth.response;

  try {
    const body = await req.json();
    const { id, reply } = body as { id?: string; reply?: string };

    if (!id) {
      return NextResponse.json({ error: "缺少评价 ID" }, { status: 400 });
    }
    const trimmed = typeof reply === "string" ? reply.trim() : "";
    if (!trimmed) {
      return NextResponse.json({ error: "回复内容不能为空" }, { status: 400 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.review.findUnique({
        where: { id },
        include: { product: { select: { name: true } }, user: { select: { nickname: true } } },
      });
      if (!existing) {
        return null;
      }

      const saved = await tx.review.update({
        where: { id },
        data: { reply: trimmed },
        include: {
          product: { select: { id: true, name: true, skuCode: true, imageEmoji: true } },
          user: { select: { id: true, nickname: true, username: true } },
        },
      });

      await tx.activityLog.create({
        data: {
          type: "ORDER",
          title: existing.reply ? "商家更新评价回复" : "商家回复商品评价",
          detail: `已回复买家【${existing.user.nickname}】对「${existing.product.name}」的 ${existing.rating} 星评价`,
          timeLabel: "刚刚",
        },
      });

      return saved;
    });

    if (!updated) {
      return NextResponse.json({ error: "评价不存在" }, { status: 404 });
    }

    return NextResponse.json({ item: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : "更新评价回复失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
