import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { calculateCouponDiscount } from "@/components/store/coupons";
import { requireSignedBuyerSession } from "../_lib/buyer-session";

export const dynamic = "force-dynamic";

interface CheckoutItemInput {
  productId: string;
  quantity: number;
  spec?: string;
}

class CheckoutBusinessError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const ALLOWED_PAYMENT_METHODS = ["微信支付", "支付宝", "银行卡"];

function buildOrderNo(idempotencyKey?: string, userId?: string): string {
  if (idempotencyKey) {
    const hash = crypto
      .createHash("sha256")
      .update(`${userId || ""}:${idempotencyKey}`)
      .digest("hex")
      .slice(0, 12)
      .toUpperCase();
    return `XL-IDEM-${hash}`;
  }
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randomSuffix = `${Math.floor(10000 + Math.random() * 89999)}${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;
  return `XL-${datePart}-${randomSuffix}`;
}

export async function POST(req: NextRequest) {
  let idempotencyKey = "";
  let orderNo = "";
  let sessionUserId = "";
  try {
    const sessionCheck = await requireSignedBuyerSession(req);
    if (!sessionCheck.ok) {
      return sessionCheck.response;
    }
    const sessionBuyer = sessionCheck.buyer;
    sessionUserId = sessionBuyer.id;

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "请求体 JSON 格式无效" }, { status: 400 });
    }

    const rawItems: CheckoutItemInput[] = Array.isArray(body.items)
      ? (body.items as CheckoutItemInput[])
      : [];
    const customerName = String(body.customerName || sessionBuyer.nickname || "").trim();
    const shippingAddr = String(body.shippingAddr || "").trim();
    const region = String(body.region || sessionBuyer.region || "华东区").trim() || "华东区";
    const paymentMethod = String(body.paymentMethod || "微信支付").trim();
    const couponCode = body.couponCode ? String(body.couponCode).trim() : "";
    const headerIdem = req.headers.get("x-idempotency-key")?.trim() || "";
    idempotencyKey = String(body.idempotencyKey || headerIdem || "").trim();

    if (rawItems.length === 0) {
      return NextResponse.json({ error: "请至少选择一件商品进行结算" }, { status: 400 });
    }
    if (!customerName) {
      return NextResponse.json({ error: "请填写收货人姓名或昵称" }, { status: 400 });
    }
    if (!shippingAddr || shippingAddr.length < 4) {
      return NextResponse.json({ error: "请填写完整的收货地址（至少 4 个字符）" }, { status: 400 });
    }
    if (!ALLOWED_PAYMENT_METHODS.includes(paymentMethod)) {
      return NextResponse.json({ error: "不支持的支付方式" }, { status: 400 });
    }

    // 合并相同商品的购买数量并校验合法性（合并后再次校验单品上限）
    const mergedMap = new Map<string, { productId: string; quantity: number; specs: string[] }>();
    for (const item of rawItems) {
      const productId = String(item?.productId || "").trim();
      const quantity = Number(item?.quantity);
      const spec = item?.spec !== undefined && item?.spec !== null ? String(item.spec).trim() : "";
      if (!productId) {
        return NextResponse.json({ error: "商品参数缺失" }, { status: 400 });
      }
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
        return NextResponse.json({ error: "购买数量必须为 1 到 999 之间的整数" }, { status: 400 });
      }
      const existing = mergedMap.get(productId);
      if (existing) {
        existing.quantity += quantity;
        if (spec) existing.specs.push(spec);
        if (existing.quantity > 999) {
          return NextResponse.json({ error: "单款商品累计购买数量不能超过 999 件" }, { status: 400 });
        }
      } else {
        mergedMap.set(productId, {
          productId,
          quantity,
          specs: spec ? [spec] : [],
        });
      }
    }

    const mergedItems = Array.from(mergedMap.values());
    orderNo = buildOrderNo(idempotencyKey || undefined, sessionUserId);

    // 幂等预检查：若当前买家使用同一幂等键已下单，直接返回原订单不重复扣库存
    if (idempotencyKey) {
      const existingOrder = await prisma.order.findFirst({
        where: { orderNo, userId: sessionUserId },
        include: { items: true },
      });
      if (existingOrder) {
        return NextResponse.json(
          {
            order: existingOrder,
            deduplicated: true,
            message: "检测到重复提交，已返回原订单记录",
          },
          { status: 200 }
        );
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      // 事务内再次幂等检查，防止并发竞态重复扣库存
      if (idempotencyKey) {
        const dup = await tx.order.findFirst({
          where: { orderNo, userId: sessionUserId },
          include: { items: true },
        });
        if (dup) {
          return {
            order: dup,
            subtotal: dup.totalAmount,
            discountAmount: 0,
            couponCode: null as string | null,
            deduplicated: true,
          };
        }
      }

      const productIds = mergedItems.map((i) => i.productId);
      const [products, hiddenCategories] = await Promise.all([
        tx.product.findMany({
          where: { id: { in: productIds } },
        }),
        tx.category.findMany({
          where: { status: "HIDDEN" },
          select: { name: true },
        }),
      ]);
      const hiddenCategorySet = new Set(hiddenCategories.map((c) => c.name));
      const productMap = new Map(products.map((p) => [p.id, p]));

      const orderItemsData: Array<{
        productId: string;
        productName: string;
        spec: string;
        unitPrice: number;
        quantity: number;
      }> = [];
      const ledgerPayload: Array<{
        skuCode: string;
        productName: string;
        warehouse: string;
        delta: number;
        balanceAfter: number;
      }> = [];

      let subtotal = 0;

      for (const reqItem of mergedItems) {
        const product = productMap.get(reqItem.productId);
        if (!product) {
          throw new CheckoutBusinessError("部分商品不存在，请刷新购物车重试", 404);
        }
        if (product.status !== "ON_SALE" || hiddenCategorySet.has(product.category)) {
          throw new CheckoutBusinessError(`商品【${product.name}】已下架或暂无法购买`, 400);
        }

        // 严格校验规格：只允许与真实库存记录完全一致的规格，禁止虚构规格下单
        for (const requestedSpec of reqItem.specs) {
          if (requestedSpec !== product.spec) {
            throw new CheckoutBusinessError(
              `商品【${product.name}】所选规格「${requestedSpec}」不存在，当前仅支持「${product.spec}」`,
              400
            );
          }
        }

        // 原子条件扣减库存，防止并发超卖
        const updated = await tx.product.updateMany({
          where: {
            id: product.id,
            status: "ON_SALE",
            stock: { gte: reqItem.quantity },
          },
          data: {
            stock: { decrement: reqItem.quantity },
            totalSales: { increment: reqItem.quantity },
          },
        });

        if (updated.count === 0) {
          const latest = await tx.product.findUnique({
            where: { id: product.id },
            select: { stock: true, name: true },
          });
          throw new CheckoutBusinessError(
            `商品【${latest?.name || product.name}】库存不足，当前仅剩 ${latest?.stock ?? 0} 件`,
            400
          );
        }

        const afterProduct = await tx.product.findUnique({
          where: { id: product.id },
          select: { stock: true },
        });

        subtotal = Number((subtotal + product.price * reqItem.quantity).toFixed(2));
        orderItemsData.push({
          productId: product.id,
          productName: product.name,
          spec: product.spec,
          unitPrice: product.price,
          quantity: reqItem.quantity,
        });
        ledgerPayload.push({
          skuCode: product.skuCode,
          productName: product.name,
          warehouse: product.warehouse,
          delta: -reqItem.quantity,
          balanceAfter: afterProduct?.stock ?? Math.max(0, product.stock - reqItem.quantity),
        });
      }

      const { coupon, discountAmount, error: couponError } = calculateCouponDiscount(
        subtotal,
        couponCode
      );
      if (couponError) {
        throw new CheckoutBusinessError(couponError, 400);
      }

      const totalAmount = Number(Math.max(0.01, subtotal - discountAmount).toFixed(2));

      // 严格绑定当前已验证签名会话的买家 userId，绝不信任客户端传参 userId
      const order = await tx.order.create({
        data: {
          orderNo,
          userId: sessionBuyer.id,
          customerName,
          region,
          channel: "线上商城",
          paymentMethod,
          totalAmount,
          status: "PENDING_SHIP",
          salesRep: "线上自营",
          shippingAddr,
          items: {
            create: orderItemsData,
          },
        },
        include: { items: true },
      });

      const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const orderTail = orderNo.slice(-8);
      for (let i = 0; i < ledgerPayload.length; i++) {
        const entry = ledgerPayload[i];
        const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
        await tx.stockLedger.create({
          data: {
            ledgerNo: `SL-${dateTag}-${orderTail}-${rand}-${i + 1}`,
            skuCode: entry.skuCode,
            productName: entry.productName,
            warehouse: entry.warehouse,
            changeType: "ORDER_DEDUCT",
            delta: entry.delta,
            balanceAfter: entry.balanceAfter,
            refNo: orderNo,
            operator: "C端商城自动",
          },
        });
      }

      const itemSummary =
        orderItemsData.length === 1
          ? `${orderItemsData[0].productName} × ${orderItemsData[0].quantity}`
          : `${orderItemsData[0].productName} 等 ${orderItemsData.length} 款商品`;
      const couponText = coupon ? `（已用券 ${coupon.code} 抵扣 ¥${discountAmount}）` : "";

      await tx.activityLog.create({
        data: {
          type: "ORDER",
          title: "C 端商城新订单",
          detail: `买家【${customerName}】下单 ${itemSummary}，实付 ¥${totalAmount}${couponText}`,
          timeLabel: "刚刚",
        },
      });

      return {
        order,
        subtotal,
        discountAmount,
        couponCode: coupon?.code || null,
        deduplicated: false,
      };
    });

    return NextResponse.json(result, { status: result.deduplicated ? 200 : 201 });
  } catch (err) {
    if (err instanceof CheckoutBusinessError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      if (idempotencyKey && orderNo && sessionUserId) {
        const committed = await prisma.order.findFirst({
          where: { orderNo, userId: sessionUserId },
          include: { items: true },
        });
        if (committed) {
          return NextResponse.json(
            {
              order: committed,
              deduplicated: true,
              message: "检测到并发重复提交，已返回原订单记录",
            },
            { status: 200 }
          );
        }
      }
      return NextResponse.json(
        { error: "订单正在处理中，请勿重复提交" },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: "提交订单失败，请稍后重试" }, { status: 500 });
  }
}
