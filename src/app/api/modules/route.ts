import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthAndPermission } from "@/lib/auth";

export const dynamic = "force-dynamic";

const MODULE_PERMISSION_MAP: Record<string, string[]> = {
  categories: ["catalog:category", "catalog:*"],
  brands: ["catalog:brand", "catalog:*"],
  suppliers: ["procurement:supplier", "procurement:*"],
  shipments: ["warehouse:shipment", "warehouse:*"],
  "stock-ledger": ["warehouse:ledger", "warehouse:*"],
  members: ["trade:member", "trade:*"],
  reviews: ["trade:review", "trade:*"],
  users: ["system:user"],
  roles: ["system:role"],
};

const VALID_CATEGORY_STATUSES = new Set(["ACTIVE", "HIDDEN"]);
const VALID_USER_STATUSES = new Set(["ACTIVE", "DISABLED"]);
const SHIPPABLE_ORDER_STATUSES = new Set(["PENDING_CONFIRM", "PENDING_SHIP", "PARTIAL_SHIPPED"]);

export async function GET(req: NextRequest) {
  const type = (new URL(req.url).searchParams.get("type") || "").trim();
  const requiredPerms = MODULE_PERMISSION_MAP[type];
  if (!requiredPerms) {
    const authOnly = await requireAuthAndPermission(req, []);
    if (!authOnly.ok) return authOnly.response;
    return NextResponse.json({ error: "未知模块类型" }, { status: 400 });
  }

  const authCheck = await requireAuthAndPermission(req, requiredPerms);
  if (!authCheck.ok) return authCheck.response;

  switch (type) {
    case "categories": {
      const [categories, products] = await Promise.all([
        prisma.category.findMany({ orderBy: { sortOrder: "asc" } }),
        prisma.product.findMany({ select: { category: true } }),
      ]);
      const countMap = products.reduce<Record<string, number>>((acc, p) => {
        acc[p.category] = (acc[p.category] || 0) + 1;
        return acc;
      }, {});
      return NextResponse.json({
        items: categories.map((c) => ({ ...c, productCount: countMap[c.name] || 0 })),
      });
    }

    case "brands": {
      const [brands, products] = await Promise.all([
        prisma.brand.findMany({ orderBy: { createdAt: "desc" } }),
        prisma.product.findMany({ select: { brand: true } }),
      ]);
      const countMap = products.reduce<Record<string, number>>((acc, p) => {
        acc[p.brand] = (acc[p.brand] || 0) + 1;
        return acc;
      }, {});
      return NextResponse.json({
        items: brands.map((b) => ({ ...b, productCount: countMap[b.name] || 0 })),
      });
    }

    case "suppliers": {
      const suppliers = await prisma.supplier.findMany({
        include: { purchaseOrders: true },
        orderBy: { rating: "desc" },
      });
      return NextResponse.json({ items: suppliers });
    }

    case "shipments": {
      const orders = await prisma.order.findMany({
        include: { items: true, afterSales: true },
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json({ items: orders });
    }

    case "stock-ledger": {
      const items = await prisma.stockLedger.findMany({ orderBy: { createdAt: "desc" } });
      return NextResponse.json({ items });
    }

    case "members": {
      const members = await prisma.user.findMany({
        where: { role: "BUYER" },
        select: {
          id: true,
          username: true,
          nickname: true,
          email: true,
          region: true,
          status: true,
          createdAt: true,
          orders: true,
          afterSales: true,
        },
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json({
        items: members.map((m) => ({
          id: m.id,
          username: m.username,
          nickname: m.nickname,
          email: m.email,
          region: m.region,
          status: m.status,
          orderCount: m.orders.length,
          totalSpent: m.orders.reduce((s, o) => s + o.totalAmount, 0),
          refundCount: m.afterSales.length,
          createdAt: m.createdAt,
        })),
      });
    }

    case "reviews": {
      const items = await prisma.review.findMany({
        include: {
          product: true,
          user: {
            select: {
              id: true,
              username: true,
              nickname: true,
              role: true,
              region: true,
              status: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json({ items });
    }

    case "users": {
      const items = await prisma.user.findMany({
        select: {
          id: true,
          username: true,
          nickname: true,
          email: true,
          role: true,
          region: true,
          status: true,
          avatar: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json({ items });
    }

    case "roles": {
      const [roles, users] = await Promise.all([
        prisma.role.findMany({ orderBy: { createdAt: "asc" } }),
        prisma.user.findMany({ select: { role: true } }),
      ]);
      const countMap = users.reduce<Record<string, number>>((acc, u) => {
        acc[u.role] = (acc[u.role] || 0) + 1;
        return acc;
      }, {});
      return NextResponse.json({
        items: roles.map((r) => ({ ...r, userCount: countMap[r.roleKey] || 0 })),
      });
    }

    default:
      return NextResponse.json({ error: "未知模块类型" }, { status: 400 });
  }
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求体格式错误" }, { status: 400 });
  }

  const type = typeof body.type === "string" ? body.type.trim() : "";
  const requiredPerms = MODULE_PERMISSION_MAP[type];
  if (!requiredPerms) {
    const authOnly = await requireAuthAndPermission(req, []);
    if (!authOnly.ok) return authOnly.response;
    return NextResponse.json({ error: "不支持的新增类型" }, { status: 400 });
  }

  const authCheck = await requireAuthAndPermission(req, requiredPerms);
  if (!authCheck.ok) return authCheck.response;

  try {
    if (type === "categories") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!name) return NextResponse.json({ error: "分类名称不能为空" }, { status: 400 });
      const created = await prisma.category.create({
        data: {
          name,
          code:
            typeof body.code === "string" && body.code.trim()
              ? body.code.trim()
              : `CAT-${Date.now().toString().slice(-4)}`,
          parentName: typeof body.parentName === "string" && body.parentName.trim() ? body.parentName.trim() : "顶级分类",
          sortOrder: Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : 10,
        },
      });
      return NextResponse.json({ item: created }, { status: 201 });
    }

    if (type === "brands") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!name) return NextResponse.json({ error: "品牌名称不能为空" }, { status: 400 });
      const created = await prisma.brand.create({
        data: {
          name,
          logoEmoji: typeof body.logoEmoji === "string" && body.logoEmoji.trim() ? body.logoEmoji.trim() : "🏷️",
          origin: typeof body.origin === "string" && body.origin.trim() ? body.origin.trim() : "中国",
          description: typeof body.description === "string" ? body.description.trim() : "",
        },
      });
      return NextResponse.json({ item: created }, { status: 201 });
    }

    if (type === "suppliers") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!name) return NextResponse.json({ error: "供应商名称不能为空" }, { status: 400 });
      const created = await prisma.supplier.create({
        data: {
          name,
          category: typeof body.category === "string" && body.category.trim() ? body.category.trim() : "综合供应链",
          contactName: typeof body.contactName === "string" && body.contactName.trim() ? body.contactName.trim() : "业务经理",
          contactPhone: typeof body.contactPhone === "string" && body.contactPhone.trim() ? body.contactPhone.trim() : "138-0000-0000",
          rating: Number.isFinite(Number(body.rating)) ? Number(body.rating) : 95.0,
          onTimeRate: Number.isFinite(Number(body.onTimeRate)) ? Number(body.onTimeRate) : 96.0,
        },
      });
      return NextResponse.json({ item: created }, { status: 201 });
    }

    if (type === "users") {
      const username = typeof body.username === "string" ? body.username.trim() : "";
      if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
        return NextResponse.json({ error: "用户名格式不合法" }, { status: 400 });
      }
      const role = typeof body.role === "string" ? body.role.trim().toUpperCase() : "OPERATOR";
      const roles = await prisma.role.findMany({ select: { roleKey: true } });
      const allowedRoles = new Set([...roles.map((r) => r.roleKey), "BUYER"]);
      if (!allowedRoles.has(role)) {
        return NextResponse.json({ error: `无效的角色标识：${role}` }, { status: 400 });
      }
      const created = await prisma.user.create({
        data: {
          username,
          nickname: typeof body.nickname === "string" && body.nickname.trim() ? body.nickname.trim() : username,
          email:
            typeof body.email === "string" && body.email.trim()
              ? body.email.trim()
              : `${username}@smartcommerce.local`,
          role,
          region: typeof body.region === "string" && body.region.trim() ? body.region.trim() : "华东区",
        },
        select: {
          id: true,
          username: true,
          nickname: true,
          email: true,
          role: true,
          region: true,
          status: true,
          createdAt: true,
        },
      });
      return NextResponse.json({ item: created }, { status: 201 });
    }

    return NextResponse.json({ error: "不支持的新增类型" }, { status: 400 });
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === "P2002") {
      return NextResponse.json({ error: "记录已存在，请勿重复创建" }, { status: 400 });
    }
    return NextResponse.json({ error: "创建失败，请检查参数" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求体格式错误" }, { status: 400 });
  }

  const type = typeof body.type === "string" ? body.type.trim() : "";
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const requiredPerms = MODULE_PERMISSION_MAP[type];
  if (!requiredPerms) {
    const authOnly = await requireAuthAndPermission(req, []);
    if (!authOnly.ok) return authOnly.response;
    return NextResponse.json({ error: "不支持的更新类型" }, { status: 400 });
  }

  const authCheck = await requireAuthAndPermission(req, requiredPerms);
  if (!authCheck.ok) return authCheck.response;

  if (!id) {
    return NextResponse.json({ error: "缺少目标记录 ID" }, { status: 400 });
  }

  try {
    if (type === "shipments") {
      const result = await prisma.$transaction(async (tx) => {
        const order = await tx.order.findUnique({
          where: { id },
          include: { afterSales: true },
        });
        if (!order) {
          return { error: "订单不存在", status: 404 as const };
        }
        if (order.status === "CLOSED") {
          return { error: "已关闭/取消的订单禁止发货", status: 400 as const };
        }
        const hasBlockingRefund = order.afterSales.some(
          (a) => a.status === "COMPLETED" || a.status === "PENDING"
        );
        if (hasBlockingRefund) {
          return { error: "该订单存在待处理或已完成的售后退款，禁止发货", status: 400 as const };
        }
        if (order.status === "COMPLETED" && order.trackingNo) {
          return { error: "该订单已完成发货且已有运单号", status: 409 as const };
        }
        if (order.status !== "COMPLETED" && !SHIPPABLE_ORDER_STATUSES.has(order.status)) {
          return { error: `当前订单状态（${order.status}）不可执行发货`, status: 400 as const };
        }

        const carrier =
          typeof body.carrier === "string" && body.carrier.trim() ? body.carrier.trim() : "顺丰速运";
        const trackingNo =
          typeof body.trackingNo === "string" && body.trackingNo.trim()
            ? body.trackingNo.trim()
            : `SF${Date.now().toString().slice(-10)}`;

        const updated = await tx.order.update({
          where: { id },
          data: {
            carrier,
            trackingNo,
            status: "COMPLETED",
          },
        });
        await tx.activityLog.create({
          data: {
            type: "SHIPMENT",
            title: "订单发货更新",
            detail: `操作员 ${authCheck.auth.user.username} 为订单 ${order.orderNo} 录入 ${carrier} 运单 ${trackingNo}`,
            timeLabel: "刚刚",
          },
        });
        return { item: updated, status: 200 as const };
      });

      if ("error" in result) {
        return NextResponse.json({ error: result.error }, { status: result.status });
      }
      return NextResponse.json({ item: result.item });
    }

    if (type === "reviews") {
      const reply = typeof body.reply === "string" ? body.reply.trim() : "";
      if (!reply) return NextResponse.json({ error: "回复内容不能为空" }, { status: 400 });
      const updated = await prisma.review.update({
        where: { id },
        data: { reply },
      });
      return NextResponse.json({ item: updated });
    }

    if (type === "categories") {
      const status = typeof body.status === "string" ? body.status.trim().toUpperCase() : "";
      if (!VALID_CATEGORY_STATUSES.has(status)) {
        return NextResponse.json({ error: "无效的分类状态" }, { status: 400 });
      }
      const updated = await prisma.category.update({
        where: { id },
        data: { status },
      });
      return NextResponse.json({ item: updated });
    }

    if (type === "users") {
      const status = typeof body.status === "string" ? body.status.trim().toUpperCase() : "";
      if (!VALID_USER_STATUSES.has(status)) {
        return NextResponse.json({ error: "无效的用户状态" }, { status: 400 });
      }
      const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.user.findUnique({ where: { id } });
        if (!existing) return { error: "目标用户不存在", status: 404 as const };
        if (existing.role === "ADMIN" && existing.status === "ACTIVE" && status !== "ACTIVE") {
          const activeAdmins = await tx.user.count({ where: { role: "ADMIN", status: "ACTIVE" } });
          if (activeAdmins <= 1) {
            return { error: "系统至少需保留一名启用状态的超级管理员", status: 400 as const };
          }
        }
        const updated = await tx.user.update({
          where: { id },
          data: { status },
          select: {
            id: true,
            username: true,
            nickname: true,
            email: true,
            role: true,
            region: true,
            status: true,
            createdAt: true,
          },
        });
        return { item: updated, status: 200 as const };
      });
      if ("error" in result) {
        return NextResponse.json({ error: result.error }, { status: result.status });
      }
      return NextResponse.json({ item: result.item });
    }

    return NextResponse.json({ error: "不支持的更新类型" }, { status: 400 });
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === "P2025") {
      return NextResponse.json({ error: "目标记录不存在" }, { status: 404 });
    }
    return NextResponse.json({ error: "更新失败，请检查参数" }, { status: 500 });
  }
}
