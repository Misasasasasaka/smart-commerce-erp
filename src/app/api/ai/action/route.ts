import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { formatCurrency } from "@/lib/format";
import { parseExactCents, SignedPurchaseDraftPayload } from "@/lib/ai-tools";
import {
  AuthConfigError,
  requireAuthAndPermission,
  verifyPayloadToken,
} from "@/app/api/system/_lib/auth";

export const dynamic = "force-dynamic";

const MAX_SINGLE_ACTION_TOTAL_CENTS = 50_000_000 * 100; // 50,000,000.00 CNY in exact cents
const MAX_DAYS_AHEAD = 365;

interface DraftItemOverrideInput {
  skuCode?: unknown;
  quantity?: unknown;
  expectedDate?: unknown;
  unitCost?: unknown;
  estimatedAmount?: unknown;
}

interface NormalizedPurchaseOrderItem {
  materialName: string;
  category: string;
  quantity: number;
  unit: string;
  amount: number;
  supplierId: string;
  expectedDate: string;
}

const globalForAiActionLock = globalThis as unknown as {
  aiActionInFlight?: Set<string>;
};

const inFlightActions = globalForAiActionLock.aiActionInFlight ?? new Set<string>();
if (!globalForAiActionLock.aiActionInFlight) {
  globalForAiActionLock.aiActionInFlight = inFlightActions;
}

function isValidRealCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [yStr, mStr, dStr] = value.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return false;
  }

  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const targetUtc = parsed.getTime();
  const maxUtc = todayUtc + MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000;
  return targetUtc >= todayUtc && targetUtc <= maxUtc;
}

function isStrictPositiveInteger(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}

export async function POST(req: NextRequest) {
  // 1. 服务端严格身份与 RBAC 权限门禁（未登录 401，无权 403，生产未配密钥 503）
  const authCheck = await requireAuthAndPermission(req, ["ai:action", "procurement:order"]);
  if (!authCheck.ok) {
    return authCheck.response;
  }

  let acquiredActionId = "";
  let acquiredLock = false;

  try {
    const body = await req.json();
    const type = typeof body?.type === "string" ? body.type.trim() : "";
    const actionId = typeof body?.actionId === "string" ? body.actionId.trim() : "";
    const draftToken = typeof body?.draftToken === "string" ? body.draftToken.trim() : "";
    const rawItems: DraftItemOverrideInput[] | undefined = Array.isArray(body?.items)
      ? body.items
      : undefined;

    if (type !== "CREATE_PURCHASE_ORDERS") {
      return NextResponse.json({ error: "不支持的 AI 确认操作类型" }, { status: 400 });
    }

    if (!actionId || actionId.length < 6 || actionId.length > 80 || !/^[a-zA-Z0-9_-]+$/.test(actionId)) {
      return NextResponse.json({ error: "缺少合法的操作幂等标识 actionId" }, { status: 400 });
    }

    // 2. 强制校验服务端签发草稿令牌、发起用户归属与有效期，禁止伪造草稿或跨账号重放
    const signedDraft = verifyPayloadToken<SignedPurchaseDraftPayload>(draftToken, "ai-po-draft");
    if (!signedDraft || signedDraft.type !== "CREATE_PURCHASE_ORDERS" || signedDraft.actionId !== actionId) {
      return NextResponse.json(
        { error: "草稿签名无效或与操作标识不匹配，请通过 AI 助手重新生成采购补货草稿" },
        { status: 400 }
      );
    }

    if (
      typeof signedDraft.issuedByUserId !== "string" ||
      !signedDraft.issuedByUserId ||
      signedDraft.issuedByUserId !== authCheck.auth.user.id
    ) {
      return NextResponse.json(
        {
          error: "草稿归属校验失败：该采购草稿由其他账号发起，禁止跨账号确认或重放",
          code: "DRAFT_OWNER_MISMATCH",
        },
        { status: 403 }
      );
    }

    if (typeof signedDraft.exp !== "number" || signedDraft.exp <= Date.now()) {
      return NextResponse.json(
        { error: "该采购补货草稿已超过 30 分钟有效期，请重新生成最新库存草稿" },
        { status: 400 }
      );
    }

    if (!Array.isArray(signedDraft.items) || signedDraft.items.length === 0 || signedDraft.items.length > 20) {
      return NextResponse.json({ error: "服务端草稿明细无效" }, { status: 400 });
    }

    // 校验客户端传入明细（若传入，必须与服务端草稿 SKU 严格一致，数量/日期/价格精度均严格校验，严禁静默四舍五入）
    const overrideMap = new Map<string, DraftItemOverrideInput>();
    if (rawItems !== undefined) {
      if (rawItems.length !== signedDraft.items.length) {
        return NextResponse.json(
          { error: "提交明细条数与服务端签发草稿不一致，拒绝执行" },
          { status: 400 }
        );
      }
      for (const item of rawItems) {
        const skuCode = typeof item?.skuCode === "string" ? item.skuCode.trim() : "";
        if (!skuCode || overrideMap.has(skuCode)) {
          return NextResponse.json({ error: "提交明细包含无效或重复的 SKU 编码" }, { status: 400 });
        }
        // 若客户端附带价格字段，必须先通过精确到分的精度校验（拒绝小数分/非法精度，不静默四舍五入），随后仍以数据库成本重算为准
        if (item.unitCost !== undefined && parseExactCents(item.unitCost) === null) {
          return NextResponse.json(
            {
              error: `SKU ${skuCode} 的单价精度非法（仅接受大于 0 且最多两位小数的金额，拒绝小数分）`,
              code: "INVALID_PRICE_PRECISION",
            },
            { status: 400 }
          );
        }
        if (item.estimatedAmount !== undefined && parseExactCents(item.estimatedAmount) === null) {
          return NextResponse.json(
            {
              error: `SKU ${skuCode} 的金额精度非法（仅接受大于 0 且最多两位小数的金额，拒绝小数分）`,
              code: "INVALID_PRICE_PRECISION",
            },
            { status: 400 }
          );
        }
        overrideMap.set(skuCode, item);
      }
    }

    // 3. 严格持有锁检查：仅当本请求成功获取锁时才允许在 finally 中释放
    if (inFlightActions.has(actionId)) {
      return NextResponse.json(
        {
          error: "该采购草稿正在提交处理中，请稍候刷新查看结果",
          inProgress: true,
          alreadyCompleted: false,
          duplicate: false,
        },
        { status: 409 }
      );
    }

    inFlightActions.add(actionId);
    acquiredActionId = actionId;
    acquiredLock = true;

    // 4. 从真实数据库回查商品与供应商并按精确整数分重算金额（绝不信任客户端金额，绝不静默四舍五入小数分）
    const skuCodes = signedDraft.items.map((i) => i.skuCode);
    const supplierIds = Array.from(new Set(signedDraft.items.map((i) => i.supplierId)));

    const [products, suppliers] = await Promise.all([
      prisma.product.findMany({ where: { skuCode: { in: skuCodes } } }),
      prisma.supplier.findMany({ where: { id: { in: supplierIds } } }),
    ]);

    const productMap = new Map(products.map((p) => [p.skuCode, p]));
    const supplierMap = new Map(suppliers.map((s) => [s.id, s]));

    const normalizedItems: NormalizedPurchaseOrderItem[] = [];
    let grandTotalCents = 0;

    for (const signedItem of signedDraft.items) {
      const product = productMap.get(signedItem.skuCode);
      if (!product) {
        return NextResponse.json(
          { error: `草稿中的商品 ${signedItem.skuCode} 在数据库中已不存在，请重新生成草稿` },
          { status: 400 }
        );
      }

      const supplier = supplierMap.get(signedItem.supplierId);
      if (!supplier) {
        return NextResponse.json(
          { error: `商品「${product.name}」绑定的供应商已不存在，请重新生成草稿` },
          { status: 400 }
        );
      }

      const override = overrideMap.get(signedItem.skuCode);
      if (rawItems !== undefined && !override) {
        return NextResponse.json(
          { error: `提交明细缺少草稿商品 ${signedItem.skuCode}，禁止篡改草稿内容` },
          { status: 400 }
        );
      }

      const targetQuantity = override?.quantity !== undefined ? override.quantity : signedItem.quantity;
      if (!isStrictPositiveInteger(targetQuantity, 1, signedItem.maxQuantity)) {
        return NextResponse.json(
          {
            error: `商品「${product.name}」补货数量必须为 1 至 ${signedItem.maxQuantity} 的严格正整数（不接受小数或超额数量）`,
          },
          { status: 400 }
        );
      }

      const targetDate =
        override?.expectedDate !== undefined ? override.expectedDate : signedItem.expectedDate;
      if (typeof targetDate !== "string" || !isValidRealCalendarDate(targetDate)) {
        return NextResponse.json(
          {
            error: `商品「${product.name}」预计到货日期无效（需为今天起 365 天内的真实 YYYY-MM-DD 日期）`,
          },
          { status: 400 }
        );
      }

      // 严格校验数据库采购成本价为合法精确分（拒绝 <=0 或小数分，绝不 silently round）
      const unitCostCents = parseExactCents(product.costPrice);
      if (unitCostCents === null) {
        return NextResponse.json(
          {
            error: `商品「${product.name}」采购成本价非法（需大于 0 且最多两位小数，拒绝小数分或静默四舍五入）`,
            code: "INVALID_PRICE_PRECISION",
          },
          { status: 400 }
        );
      }

      const authoritativeCents = unitCostCents * targetQuantity;
      if (!Number.isSafeInteger(authoritativeCents) || authoritativeCents <= 0) {
        return NextResponse.json(
          { error: `商品「${product.name}」服务端金额计算溢出或异常`, code: "INVALID_PRICE_PRECISION" },
          { status: 400 }
        );
      }

      grandTotalCents += authoritativeCents;
      normalizedItems.push({
        materialName: `${product.name} (${product.skuCode} 补货)`,
        category: product.category || supplier.category,
        quantity: targetQuantity,
        unit: product.unit || "件",
        amount: authoritativeCents / 100,
        supplierId: supplier.id,
        expectedDate: targetDate,
      });
    }

    if (!Number.isSafeInteger(grandTotalCents) || grandTotalCents > MAX_SINGLE_ACTION_TOTAL_CENTS) {
      return NextResponse.json(
        {
          error: `单次 AI 确认采购总额超出安全限额（上限 ${formatCurrency(MAX_SINGLE_ACTION_TOTAL_CENTS / 100)}）`,
        },
        { status: 400 }
      );
    }

    const actionMarker = `[actionId:${actionId}]`;

    const result = await prisma.$transaction(async (tx) => {
      const existingLog = await tx.activityLog.findFirst({
        where: {
          type: "AI_ACTION",
          detail: { contains: actionMarker },
        },
      });

      if (existingLog) {
        return { duplicate: true as const, createdOrders: [] };
      }

      const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const createdOrders = [];

      for (let i = 0; i < normalizedItems.length; i++) {
        const entry = normalizedItems[i];
        const randomTag = randomBytes(3).toString("hex").toUpperCase();
        const poNo = `PO-${datePart}-AI${randomTag}${i + 1}`;
        const created = await tx.purchaseOrder.create({
          data: {
            poNo,
            supplierId: entry.supplierId,
            materialName: entry.materialName,
            category: entry.category,
            quantity: entry.quantity,
            unit: entry.unit,
            amount: entry.amount,
            expectedDate: entry.expectedDate,
            status: "PENDING_AUDIT",
          },
          include: { supplier: true },
        });
        createdOrders.push(created);
      }

      const totalAmount = grandTotalCents / 100;
      const poNos = createdOrders.map((po) => po.poNo).join("、");

      await tx.activityLog.create({
        data: {
          type: "AI_ACTION",
          title: "AI 确认创建采购补货单",
          detail: `操作人 ${authCheck.auth.user.username} 通过 AI 助手确认生成 ${createdOrders.length} 张采购单（${poNos}），服务端核定总金额 ${formatCurrency(totalAmount)} ${actionMarker}`,
          timeLabel: "刚刚",
        },
      });

      return { duplicate: false as const, createdOrders };
    });

    if (result.duplicate) {
      return NextResponse.json(
        {
          error: "该采购补货草稿已确认创建，请勿重复提交",
          inProgress: false,
          alreadyCompleted: true,
          duplicate: true,
        },
        { status: 409 }
      );
    }

    const totalAmount = grandTotalCents / 100;

    return NextResponse.json(
      {
        actionId,
        operator: authCheck.auth.user.username,
        count: result.createdOrders.length,
        totalAmount,
        createdOrders: result.createdOrders.map((po) => ({
          id: po.id,
          poNo: po.poNo,
          materialName: po.materialName,
          supplierName: po.supplier.name,
          quantity: po.quantity,
          unit: po.unit,
          amount: po.amount,
          status: po.status,
          expectedDate: po.expectedDate,
        })),
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AuthConfigError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    return NextResponse.json({ error: "确认创建采购单失败，请检查参数后重试" }, { status: 500 });
  } finally {
    if (acquiredLock && acquiredActionId) {
      inFlightActions.delete(acquiredActionId);
    }
  }
}
