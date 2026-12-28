import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const AFTER_SALE_STATUS_ZH: Record<string, string> = {
  PENDING: "待审核",
  COMPLETED: "已完成退款",
  REJECTED: "审核未通过",
};

function makeRestockLedgerNo(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = Math.floor(10000 + Math.random() * 89999);
  return `SL-RF-${datePart}-${rand}`;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") || "ALL";
    const refundType = searchParams.get("refundType") || "ALL";
    const q = searchParams.get("q")?.trim() || "";

    const where: Record<string, unknown> = {};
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
      prisma.afterSale.findMany(),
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

// C 端买家提交售后/退款申请（事务内防重复提交 & 禁止已关闭订单申请）
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      orderId,
      refundType = "RETURN_REFUND",
      reason = "商品尺码/规格不合适",
    } = body as { orderId?: string; refundType?: string; reason?: string };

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
      if (order.status === "CLOSED") {
        throw new Error("BAD_REQUEST:已关闭订单不可申请售后退款");
      }
      const existingActive = order.afterSales.find(
        (a) => a.status === "PENDING" || a.status === "COMPLETED"
      );
      if (existingActive) {
        throw new Error(
          `CONFLICT:该订单已存在${existingActive.status === "COMPLETED" ? "已完成" : "待审核"}售后单（${existingActive.refundNo}），请勿重复提交`
        );
      }

      const firstItem = order.items[0];
      const refundNo = `RF-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 8999)}`;

      const created = await tx.afterSale.create({
        data: {
          refundNo,
          orderId: order.id,
          userId: order.userId,
          productName: firstItem?.productName || "商城订单商品",
          spec: firstItem?.spec || "默认规格",
          quantity: firstItem?.quantity || 1,
          refundAmount: order.totalAmount,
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
          detail: `订单 ${order.orderNo} 申请${refundType === "RETURN_REFUND" ? "退货退款" : "仅退款"} ¥${order.totalAmount}（${created.reason}）`,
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

// B 端售后审核（事务原子乐观锁防重复退款 + 退货退款自动回补库存并写 StockLedger + 写 ActivityLog）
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

      if (status === "COMPLETED") {
        if (current.order.status === "CLOSED") {
          throw new Error(
            `BAD_REQUEST:关联订单 ${current.order.orderNo} 已关闭，禁止重复退款`
          );
        }

        const otherCompleted = current.order.afterSales.find(
          (a) => a.id !== current.id && a.status === "COMPLETED"
        );
        if (otherCompleted) {
          throw new Error(
            `CONFLICT:订单 ${current.order.orderNo} 已存在已完成退款单（${otherCompleted.refundNo}），禁止重复退款`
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

      let restocked: {
        productId: string;
        skuCode: string;
        productName: string;
        quantity: number;
        balanceAfter: number;
        ledgerNo: string;
      } | null = null;

      if (status === "COMPLETED") {
        // 退货退款类型自动回补对应商品库存并写入 StockLedger
        if (current.refundType === "RETURN_REFUND" && current.quantity > 0) {
          const matchedOrderItem =
            current.order.items.find(
              (it) => it.productName === current.productName && it.spec === current.spec
            ) ||
            current.order.items.find((it) => it.productName === current.productName) ||
            current.order.items[0];

          const targetProduct = matchedOrderItem
            ? await tx.product.findUnique({ where: { id: matchedOrderItem.productId } })
            : await tx.product.findFirst({ where: { name: current.productName } });

          if (targetProduct) {
            const updatedProd = await tx.product.update({
              where: { id: targetProduct.id },
              data: { stock: { increment: current.quantity } },
            });

            const ledgerNo = makeRestockLedgerNo();
            await tx.stockLedger.create({
              data: {
                ledgerNo,
                skuCode: targetProduct.skuCode,
                productName: targetProduct.name,
                warehouse: targetProduct.warehouse,
                changeType: "INBOUND",
                delta: current.quantity,
                balanceAfter: updatedProd.stock,
                refNo: current.refundNo,
                operator: "售后退货入库",
              },
            });

            restocked = {
              productId: targetProduct.id,
              skuCode: targetProduct.skuCode,
              productName: targetProduct.name,
              quantity: current.quantity,
              balanceAfter: updatedProd.stock,
              ledgerNo,
            };
          }
        }

        // 全额退款完成后关闭关联订单，阻断后续非法发货或二次退款
        if (current.refundAmount >= current.order.totalAmount && current.order.status !== "CLOSED") {
          await tx.order.update({
            where: { id: current.orderId },
            data: { status: "CLOSED" },
          });
        }

        const detailParts = [
          `售后单 ${current.refundNo}（订单 ${current.order.orderNo}）已同意退款 ¥${current.refundAmount}`,
        ];
        if (restocked) {
          detailParts.push(
            `退货入库回补 ${restocked.productName} +${restocked.quantity}（结余 ${restocked.balanceAfter}，流水 ${restocked.ledgerNo}）`
          );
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

      return { afterSale: updated, restocked };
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
