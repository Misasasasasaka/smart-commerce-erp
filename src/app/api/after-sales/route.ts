import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const AFTER_SALE_STATUS_ZH: Record<string, string> = {
  PENDING: "待审核",
  COMPLETED: "已完成退款",
  REJECTED: "审核未通过",
};

const UNSHIPPED_STATUSES = ["PENDING_AUDIT", "PENDING_CONFIRM", "PENDING_SHIP"];

function toCents(amount: number): number {
  return Math.round(Number(amount || 0) * 100);
}

function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

function allocateOrderItemCents(
  orderTotalCents: number,
  items: Array<{ id: string; unitPrice: number; quantity: number }>
): Map<string, number> {
  const result = new Map<string, number>();
  if (items.length === 0 || orderTotalCents <= 0) {
    for (const it of items) result.set(it.id, 0);
    return result;
  }
  const sorted = [...items].sort((a, b) => a.id.localeCompare(b.id));
  const entries = sorted.map((it) => ({
    id: it.id,
    grossCents: Math.max(0, toCents(it.unitPrice) * it.quantity),
  }));
  const grossTotal = entries.reduce((sum, e) => sum + e.grossCents, 0);
  if (grossTotal <= 0) {
    entries.forEach((e, idx) => result.set(e.id, idx === 0 ? orderTotalCents : 0));
    return result;
  }
  const totalBig = BigInt(orderTotalCents);
  const grossTotalBig = BigInt(grossTotal);
  const parts = entries.map((e) => {
    const num = totalBig * BigInt(e.grossCents);
    return {
      id: e.id,
      grossCents: e.grossCents,
      floorVal: Number(num / grossTotalBig),
      remainder: num % grossTotalBig,
    };
  });
  const leftover = orderTotalCents - parts.reduce((sum, pt) => sum + pt.floorVal, 0);
  const ranked = [...parts].sort((a, b) => {
    if (a.remainder !== b.remainder) return b.remainder > a.remainder ? 1 : -1;
    if (a.grossCents !== b.grossCents) return b.grossCents - a.grossCents;
    return a.id.localeCompare(b.id);
  });
  const bonusSet = new Set(ranked.slice(0, Math.max(0, leftover)).map((pt) => pt.id));
  for (const pt of parts) {
    result.set(pt.id, pt.floorVal + (bonusSet.has(pt.id) ? 1 : 0));
  }
  return result;
}

function makeRestockLedgerNo(prefix: string, seq = 0): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = Math.floor(10000 + Math.random() * 89999);
  return `SL-${prefix}-${datePart}-${rand}${seq > 0 ? `-${seq}` : ""}`;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") || "ALL";
    const refundType = searchParams.get("refundType") || "ALL";
    const q = searchParams.get("q")?.trim() || "";
    // 不信任客户端可伪造的 x-user-role / x-user-id 请求头；真实 sc_session RBAC 鉴权待 PR #7 合入后由 requireAuthAndPermission 统一接管
    const buyerScopeId = searchParams.get("userId")?.trim() || "";

    const where: Record<string, unknown> = {};
    if (buyerScopeId) where.userId = buyerScopeId;
    if (status !== "ALL") where.status = status;
    if (refundType !== "ALL") where.refundType = refundType;
    if (q) {
      where.OR = [
        { refundNo: { contains: q } },
        { productName: { contains: q } },
        { order: { orderNo: { contains: q } } },
        { user: { nickname: { contains: q } } },
      ];
    }

    const summaryWhere = buyerScopeId ? { userId: buyerScopeId } : {};

    const [items, all] = await Promise.all([
      prisma.afterSale.findMany({
        where,
        include: {
          order: {
            include: {
              items: {
                include: {
                  product: { select: { id: true, skuCode: true, stock: true, warehouse: true } },
                },
              },
            },
          },
          user: { select: { id: true, nickname: true, username: true, email: true, region: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.afterSale.findMany({ where: summaryWhere }),
    ]);

    const totalCount = all.length;
    const totalAmount = all.reduce((s, a) => s + a.refundAmount, 0);
    const refundedAmount = all
      .filter((a) => a.status === "COMPLETED")
      .reduce((s, a) => s + a.refundAmount, 0);

    const counts = {
      ALL: all.length,
      PENDING: all.filter((a) => a.status === "PENDING").length,
      COMPLETED: all.filter((a) => a.status === "COMPLETED").length,
      REJECTED: all.filter((a) => a.status === "REJECTED").length,
    };

    return NextResponse.json({
      items,
      summary: { totalCount, totalAmount, refundedAmount },
      counts,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "查询售后列表失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// C 端买家提交售后/退款申请（支持多商品按 itemId/quantity 精准申请、买家越权拦截与防重复提交）
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      orderId,
      itemId,
      quantity,
      userId,
      refundType = "RETURN_REFUND",
      reason = "商品尺码/规格不合适",
    } = body as {
      orderId?: string;
      itemId?: string;
      quantity?: number;
      userId?: string;
      refundType?: string;
      reason?: string;
    };

    // 不信任客户端可伪造的 x-user-role / x-user-id 请求头；真实 sc_session RBAC 鉴权待 PR #7 合入后由 requireAuthAndPermission 统一接管
    const requesterUserId = userId?.trim() || "";

    if (!orderId) {
      return NextResponse.json({ error: "缺少订单 ID" }, { status: 400 });
    }
    if (!["REFUND_ONLY", "RETURN_REFUND"].includes(refundType)) {
      return NextResponse.json({ error: "无效的退款类型" }, { status: 400 });
    }

    const record = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { items: true, afterSales: true },
      });

      if (!order) {
        throw new Error("NOT_FOUND:订单不存在");
      }
      if (requesterUserId && order.userId !== requesterUserId) {
        throw new Error("FORBIDDEN:无权为其他买家的订单提交售后申请");
      }
      if (order.status === "CLOSED") {
        throw new Error("BAD_REQUEST:已关闭订单不可申请售后退款");
      }

      const activeAfterSales = order.afterSales.filter(
        (a) => a.status === "PENDING" || a.status === "COMPLETED"
      );
      const orderTotalCents = toCents(order.totalAmount);
      const activeTotalCents = activeAfterSales.reduce(
        (sum, a) => sum + toCents(a.refundAmount),
        0
      );
      const remainingRefundableCents = Math.max(0, orderTotalCents - activeTotalCents);

      let productName: string;
      let spec: string;
      let refundQty: number;
      let refundAmountCents: number;

      if (itemId) {
        const targetItem = order.items.find((it) => it.id === itemId);
        if (!targetItem) {
          throw new Error("BAD_REQUEST:订单中不存在指定的商品明细");
        }
        const reqQty = quantity !== undefined ? Number(quantity) : targetItem.quantity;
        if (!Number.isInteger(reqQty) || reqQty <= 0 || reqQty > targetItem.quantity) {
          throw new Error(`BAD_REQUEST:退款数量必须在 1 ~ ${targetItem.quantity} 之间`);
        }

        // 检查同一商品是否已有待审核或已超额退款
        const sameItemRecords = activeAfterSales.filter(
          (a) => a.productName === targetItem.productName && a.spec === targetItem.spec
        );
        const sameItemRefundedQty = sameItemRecords.reduce((s, a) => s + a.quantity, 0);
        const sameItemRefundedCents = sameItemRecords.reduce(
          (s, a) => s + toCents(a.refundAmount),
          0
        );
        const nextTotalQty = sameItemRefundedQty + reqQty;
        if (nextTotalQty > targetItem.quantity) {
          throw new Error(
            `CONFLICT:商品「${targetItem.productName}」已申请/完成退款 ${sameItemRefundedQty} 件，超出购买数量 ${targetItem.quantity} 件`
          );
        }

        // 统一整数分校验：若订单已全额申请/完成售后则禁止重复申请
        if (remainingRefundableCents <= 0) {
          throw new Error("CONFLICT:该订单已全额申请或完成售后退款，请勿重复提交");
        }

        const itemQuotaMap = allocateOrderItemCents(orderTotalCents, order.items);
        const itemQuotaCents = itemQuotaMap.get(targetItem.id) ?? 0;
        const targetCumulativeCents = Math.round(
          (itemQuotaCents * nextTotalQty) / targetItem.quantity
        );
        const itemDiffCents = Math.max(0, targetCumulativeCents - sameItemRefundedCents);

        productName = targetItem.productName;
        spec = targetItem.spec;
        refundQty = reqQty;
        refundAmountCents = Math.min(remainingRefundableCents, itemDiffCents);
      } else {
        // 整单申请：若已有任何进行中或已完成售后，防重复提交
        const existingActive = activeAfterSales[0];
        if (existingActive) {
          throw new Error(
            `CONFLICT:该订单已存在${existingActive.status === "COMPLETED" ? "已完成" : "待审核"}售后单（${existingActive.refundNo}），请勿重复提交`
          );
        }

        const firstItem = order.items[0];
        const totalQty = order.items.reduce((s, it) => s + it.quantity, 0) || 1;
        productName =
          order.items.length > 1 && firstItem
            ? `${firstItem.productName} 等${order.items.length}件商品`
            : firstItem?.productName || "商城订单商品";
        spec =
          order.items.length > 1
            ? `整单共 ${order.items.length} 项`
            : firstItem?.spec || "默认规格";
        refundQty = totalQty;
        refundAmountCents = orderTotalCents;
      }

      if (refundAmountCents <= 0) {
        throw new Error("BAD_REQUEST:可退金额不足，无法提交售后申请");
      }
      const refundAmount = fromCents(refundAmountCents);

      const refundNo = `RF-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 8999)}`;

      const created = await tx.afterSale.create({
        data: {
          refundNo,
          orderId: order.id,
          userId: order.userId,
          productName,
          spec,
          quantity: refundQty,
          refundAmount,
          refundType,
          refundChannel: `${order.paymentMethod}原路退回`,
          reason: reason.trim() || "买家申请售后退款",
          status: "PENDING",
        },
      });

      await tx.activityLog.create({
        data: {
          type: "ORDER",
          title: "收到新售后申请",
          detail: `订单 ${order.orderNo} 申请${refundType === "RETURN_REFUND" ? "退货退款" : "仅退款"} ¥${refundAmount}（${created.productName} × ${refundQty} · ${created.reason}）`,
          timeLabel: "刚刚",
        },
      });

      return created;
    });

    return NextResponse.json({ afterSale: record }, { status: 201 });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message.startsWith("NOT_FOUND:")) {
        return NextResponse.json({ error: err.message.replace("NOT_FOUND:", "") }, { status: 404 });
      }
      if (err.message.startsWith("FORBIDDEN:")) {
        return NextResponse.json({ error: err.message.replace("FORBIDDEN:", "") }, { status: 403 });
      }
      if (err.message.startsWith("BAD_REQUEST:")) {
        return NextResponse.json({ error: err.message.replace("BAD_REQUEST:", "") }, { status: 400 });
      }
      if (err.message.startsWith("CONFLICT:")) {
        return NextResponse.json({ error: err.message.replace("CONFLICT:", "") }, { status: 409 });
      }
    }
    const message = err instanceof Error ? err.message : "提交售后申请失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// B 端售后审核（原子乐观锁防重复退款 + 未发货仅退款与退货退款精准逐商品回补库存 + 已发货仅退款不回库存 + 写 StockLedger & ActivityLog）
export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const { id, status, auditNote } = body as {
      id?: string;
      status?: string;
      auditNote?: string;
    };

    if (!id || !status || !["COMPLETED", "REJECTED"].includes(status)) {
      return NextResponse.json({ error: "无效的审核参数" }, { status: 400 });
    }

    const txResult = await prisma.$transaction(async (tx) => {
      const current = await tx.afterSale.findUnique({
        where: { id },
        include: {
          order: {
            include: {
              items: true,
              afterSales: true,
            },
          },
          user: true,
        },
      });

      if (!current) {
        throw new Error("NOT_FOUND:售后单不存在");
      }

      if (current.status !== "PENDING") {
        throw new Error(
          `BAD_REQUEST:售后单 ${current.refundNo} 当前状态为「${AFTER_SALE_STATUS_ZH[current.status] || current.status}」，禁止重复审核`
        );
      }

      const orderTotalCents = toCents(current.order.totalAmount);
      const otherCompleted = current.order.afterSales.filter(
        (a) => a.id !== current.id && a.status === "COMPLETED"
      );
      const otherCompletedCents = otherCompleted.reduce(
        (sum, a) => sum + toCents(a.refundAmount),
        0
      );
      const currentRefundCents = toCents(current.refundAmount);
      const totalCompletedAfterThisCents = otherCompletedCents + currentRefundCents;

      if (status === "COMPLETED") {
        if (current.order.status === "CLOSED") {
          throw new Error(
            `BAD_REQUEST:关联订单 ${current.order.orderNo} 已关闭，禁止重复退款`
          );
        }

        if (otherCompletedCents >= orderTotalCents) {
          throw new Error(
            `CONFLICT:订单 ${current.order.orderNo} 已完成全额退款，禁止重复退款`
          );
        }

        if (totalCompletedAfterThisCents > orderTotalCents) {
          throw new Error(
            `CONFLICT:本次退款后订单 ${current.order.orderNo} 累计退款额将超过实付总额，禁止超额退款`
          );
        }
      }

      // 原子条件更新（防止并发双审导致重复退款与重复回补库存）
      const lock = await tx.afterSale.updateMany({
        where: { id: current.id, status: "PENDING" },
        data: { status },
      });

      if (lock.count === 0) {
        throw new Error("CONFLICT:该售后单已被其他操作处理，请刷新页面后重试");
      }

      const restockedItems: Array<{
        productId: string;
        skuCode: string;
        productName: string;
        quantity: number;
        balanceAfter: number;
        ledgerNo: string;
      }> = [];

      if (status === "COMPLETED") {
        const isUnshippedOrder =
          UNSHIPPED_STATUSES.includes(current.order.status) && !current.order.trackingNo;
        const isFullOrderRefund = totalCompletedAfterThisCents >= orderTotalCents;

        // 回补策略：
        // 1. RETURN_REFUND（退货退款）：实物退回，需要回补库存（INBOUND）
        // 2. REFUND_ONLY（仅退款）且订单尚未发货：下单扣减的库存从未发出，需要释放回补（ADJUST）
        // 3. REFUND_ONLY（仅退款）且订单已发货：货已发出不退货，严禁回补库存
        const shouldRestoreStock =
          current.refundType === "RETURN_REFUND" ||
          (current.refundType === "REFUND_ONLY" && isUnshippedOrder);

        if (shouldRestoreStock && current.quantity > 0) {
          // 防重复回补：汇总该订单与关联售后单已产生的所有正向库存回补流水
          const relatedRefNos = [
            current.order.orderNo,
            ...current.order.afterSales.map((a) => a.refundNo),
          ];
          const existingPositiveLedgers = await tx.stockLedger.findMany({
            where: { refNo: { in: relatedRefNos }, delta: { gt: 0 } },
          });

          const alreadyRestockedForThisRefund = existingPositiveLedgers.some(
            (sl) => sl.refNo === current.refundNo
          );

          if (!alreadyRestockedForThisRefund) {
            const restockedBySku = new Map<string, number>();
            for (const sl of existingPositiveLedgers) {
              restockedBySku.set(sl.skuCode, (restockedBySku.get(sl.skuCode) || 0) + sl.delta);
            }

            // 识别是「单商品明细退款」还是「多商品整单全额退款」
            const exactMatches = current.order.items.filter(
              (it) => it.productName === current.productName && it.spec === current.spec
            );
            const nameMatches =
              exactMatches.length > 0
                ? exactMatches
                : current.order.items.filter((it) => it.productName === current.productName);
            const distinctProductIds = new Set(nameMatches.map((it) => it.productId));

            const isMultiItemFullRefund =
              current.order.items.length > 1 &&
              isFullOrderRefund &&
              (nameMatches.length === 0 || currentRefundCents >= orderTotalCents);

            // 防错品回补：在共享 schema 尚未落盘 orderItemId/productId 前，若订单内存在同名同规格的不同 SKU，拒绝按名称猜测自动回补，交人工核对
            if (!isMultiItemFullRefund && distinctProductIds.size > 1) {
              throw new Error(
                "CONFLICT:订单包含同名同规格的不同 SKU，当前售后记录缺少稳定的 orderItemId/productId 绑定，已拒绝自动回补库存，请人工核对处理"
              );
            }

            const matchedOrderItem = nameMatches[0];

            const itemsToRestore: Array<{ productId: string; maxOrderQty: number; restoreQty: number }> = [];

            if (isMultiItemFullRefund) {
              // 逐商品恢复整单内每个 SKU 尚未回补的数量
              for (const oi of current.order.items) {
                itemsToRestore.push({
                  productId: oi.productId,
                  maxOrderQty: oi.quantity,
                  restoreQty: oi.quantity,
                });
              }
            } else if (matchedOrderItem) {
              itemsToRestore.push({
                productId: matchedOrderItem.productId,
                maxOrderQty: matchedOrderItem.quantity,
                restoreQty: Math.min(current.quantity, matchedOrderItem.quantity),
              });
            } else if (current.order.items.length === 1) {
              const onlyItem = current.order.items[0];
              itemsToRestore.push({
                productId: onlyItem.productId,
                maxOrderQty: onlyItem.quantity,
                restoreQty: Math.min(current.quantity, onlyItem.quantity),
              });
            } else {
              // 严禁按商品名称回查全库猜测 SKU，交人工核对
              throw new Error(
                "CONFLICT:当前售后记录缺少稳定的 orderItemId/productId 且无法唯一匹配订单商品明细，已拒绝自动回补库存，请人工核对处理"
              );
            }

            const changeType = current.refundType === "RETURN_REFUND" ? "INBOUND" : "ADJUST";
            const ledgerPrefix = current.refundType === "RETURN_REFUND" ? "RF" : "UR";
            const operatorLabel =
              current.refundType === "RETURN_REFUND" ? "售后退货入库" : "未发货退款释放库存";

            let seq = 0;
            for (const target of itemsToRestore) {
              const targetProduct = await tx.product.findUnique({
                where: { id: target.productId },
              });
              if (!targetProduct) continue;

              const prevRestocked = restockedBySku.get(targetProduct.skuCode) || 0;
              const availableCap = Math.max(0, target.maxOrderQty - prevRestocked);
              const actualDelta = Math.min(target.restoreQty, availableCap);
              if (actualDelta <= 0) continue;

              restockedBySku.set(targetProduct.skuCode, prevRestocked + actualDelta);

              const updatedProd = await tx.product.update({
                where: { id: targetProduct.id },
                data: { stock: { increment: actualDelta } },
              });

              seq += 1;
              const ledgerNo = makeRestockLedgerNo(ledgerPrefix, seq);
              await tx.stockLedger.create({
                data: {
                  ledgerNo,
                  skuCode: targetProduct.skuCode,
                  productName: targetProduct.name,
                  warehouse: targetProduct.warehouse,
                  changeType,
                  delta: actualDelta,
                  balanceAfter: updatedProd.stock,
                  refNo: current.refundNo,
                  operator: operatorLabel,
                },
              });

              restockedItems.push({
                productId: targetProduct.id,
                skuCode: targetProduct.skuCode,
                productName: targetProduct.name,
                quantity: actualDelta,
                balanceAfter: updatedProd.stock,
                ledgerNo,
              });
            }
          }
        }

        // 累计完成全额退款后关闭关联订单，阻断后续发货或二次退款
        if (isFullOrderRefund && current.order.status !== "CLOSED") {
          await tx.order.update({
            where: { id: current.orderId },
            data: { status: "CLOSED" },
          });
        }

        const detailParts = [
          `售后单 ${current.refundNo}（订单 ${current.order.orderNo}）已同意退款 ¥${current.refundAmount}`,
        ];
        if (restockedItems.length > 0) {
          const restockSummary = restockedItems
            .map((r) => `${r.productName} +${r.quantity}（结余 ${r.balanceAfter}，流水 ${r.ledgerNo}）`)
            .join("；");
          detailParts.push(
            `${current.refundType === "RETURN_REFUND" ? "退货入库回补" : "未发货退款释放库存"}：${restockSummary}`
          );
        } else if (current.refundType === "REFUND_ONLY" && !isUnshippedOrder) {
          detailParts.push("已发货仅退款，不回补库存");
        }
        if (auditNote?.trim()) {
          detailParts.push(`审核备注：${auditNote.trim()}`);
        }

        await tx.activityLog.create({
          data: {
            type: "ORDER",
            title: "售后退款已同意",
            detail: detailParts.join(" · "),
            timeLabel: "刚刚",
          },
        });
      } else {
        const detailParts = [
          `售后单 ${current.refundNo}（订单 ${current.order.orderNo}）审核已驳回`,
        ];
        if (auditNote?.trim()) {
          detailParts.push(`驳回原因：${auditNote.trim()}`);
        }

        await tx.activityLog.create({
          data: {
            type: "ORDER",
            title: "售后申请已驳回",
            detail: detailParts.join(" · "),
            timeLabel: "刚刚",
          },
        });
      }

      const updated = await tx.afterSale.findUnique({
        where: { id: current.id },
        include: { order: true, user: true },
      });

      return {
        afterSale: updated,
        restocked: restockedItems[0] || null,
        restockedItems,
      };
    });

    return NextResponse.json(txResult);
  } catch (err) {
    if (err instanceof Error) {
      if (err.message.startsWith("NOT_FOUND:")) {
        return NextResponse.json({ error: err.message.replace("NOT_FOUND:", "") }, { status: 404 });
      }
      if (err.message.startsWith("BAD_REQUEST:")) {
        return NextResponse.json({ error: err.message.replace("BAD_REQUEST:", "") }, { status: 400 });
      }
      if (err.message.startsWith("CONFLICT:")) {
        return NextResponse.json({ error: err.message.replace("CONFLICT:", "") }, { status: 409 });
      }
    }
    const message = err instanceof Error ? err.message : "售后审核失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
