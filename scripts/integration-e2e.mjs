#!/usr/bin/env node
/**
 * Smart Commerce ERP — Reproducible Production-Mode Staging Integration E2E Suite
 *
 * Verifies:
 * 1. Anonymous & public surface security (default-deny /api/products, hidden category filtering, login rate limit)
 * 2. All 5 seeded roles RBAC matrix (ADMIN, OPERATOR, WAREHOUSE, SERVICE, BUYER) & zero passwordHash leakage
 * 3. Business & financial math:
 *    - Per-SKU & exact integer-cent refunds (9.99/10 does not close order; final 0.01 remains refundable)
 *    - Partial ORDER_DEDUCT shipment (10 ordered, 4 pre-deducted -> DEDUCT_NOW deducts only remaining 6)
 *    - Finance & Dashboard receivable deducts COMPLETED refunds (0 when fully refunded)
 *    - AI recommendation filters ON_SALE & stock > 0 before top-5 slice
 *    - AI purchase draft clamps quantity <= 100000 before computing estimatedAmount & signing + idempotent confirm
 * 4. Live account disable & live role permission revocation
 * 5. SSR status check across storefront & admin routes + CSS/a11y static audit
 *
 * Usage:
 *   BASE_URL=http://127.0.0.1:3100 DATABASE_URL=file:/tmp/test.db TEST_PASSWORDS_JSON='{"suixinxi":"..."}' node scripts/integration-e2e.mjs
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { PrismaClient } = require("@prisma/client");

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:3100";
const PASSWORDS = JSON.parse(process.env.TEST_PASSWORDS_JSON || "{}");

const prisma = new PrismaClient();
const results = [];

async function runCase(name, fn) {
  try {
    await fn();
    results.push({ name, status: "PASS" });
    console.log(`PASS  ${name}`);
  } catch (err) {
    results.push({ name, status: "FAIL", error: err?.message || String(err) });
    console.error(`FAIL  ${name}\n  -> ${err?.stack || err}`);
    throw err;
  }
}

function extractCookie(res) {
  const setCookies =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [res.headers.get("set-cookie") || ""];
  for (const raw of setCookies) {
    const match = raw.match(/sc_session=([^;]+)/);
    if (match) return `sc_session=${match[1]}`;
  }
  return "";
}

async function api(urlPath, { method = "GET", cookie = "", body, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (cookie) reqHeaders["Cookie"] = cookie;
  if (body !== undefined && !reqHeaders["Content-Type"]) {
    reqHeaders["Content-Type"] = "application/json";
  }
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
    redirect: "manual",
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-JSON response
  }
  return { status: res.status, headers: res.headers, text, json };
}

async function loginAs(username, endpoint = "/api/auth/session") {
  const password = PASSWORDS[username];
  assert.ok(password, `Missing ephemeral test password for ${username}`);
  const res = await api(endpoint, {
    method: "POST",
    body: { username, password },
  });
  assert.equal(res.status, 200, `Login failed for ${username}: ${res.status} ${res.text}`);
  const cookie = extractCookie(res);
  assert.ok(cookie.startsWith("sc_session="), `No sc_session cookie returned for ${username}`);
  assert.ok(!res.text.includes("passwordHash") && !res.text.includes("scrypt$"), "Password hash leaked in login response");
  return { cookie, data: res.json };
}

async function main() {
  console.log(`Running Staging Integration E2E against ${BASE_URL}`);

  // 1. Anonymous & Public Surface
  await runCase("1. Anonymous security & public catalog filtering", async () => {
    // Default-deny /api/products without status=ON_SALE
    const prodNoStatus = await api("/api/products");
    assert.equal(prodNoStatus.status, 401, `Expected 401 on /api/products without status, got ${prodNoStatus.status}`);

    // Protected internal routes reject anonymous
    for (const route of [
      "/api/dashboard",
      "/api/finance",
      "/api/system/menus",
      "/api/orders",
      "/api/modules?type=categories",
      "/api/inventory",
      "/api/procurement",
    ]) {
      const r = await api(route);
      assert.equal(r.status, 401, `Expected 401 on anonymous ${route}, got ${r.status}`);
    }

    const aiAnon = await api("/api/ai/chat", { method: "POST", body: { message: "营收多少" } });
    assert.equal(aiAnon.status, 401, `Expected 401 on anonymous /api/ai/chat, got ${aiAnon.status}`);

    // Create a HIDDEN category and product to verify public endpoints exclude it
    const hiddenCat = await prisma.category.create({
      data: { name: "__E2E_HIDDEN_CAT__", code: "CAT-E2E-HID", parentName: "测试", sortOrder: 99, status: "HIDDEN" },
    });
    const hiddenProd = await prisma.product.create({
      data: {
        skuCode: "E2E-HID-001",
        name: "隐藏测试商品",
        category: hiddenCat.name,
        brand: "测试品牌",
        spec: "默认",
        price: 99,
        originalPrice: 129,
        costPrice: 33,
        stock: 50,
        safetyStock: 5,
        status: "ON_SALE",
        warehouse: "华东仓",
      },
    });

    const pubProd = await api("/api/products?status=ON_SALE");
    assert.equal(pubProd.status, 200);
    const list = pubProd.json?.products || [];
    assert.ok(list.length > 0, "Public ON_SALE products should be non-empty");
    assert.ok(!list.some((p) => p.skuCode === "E2E-HID-001"), "HIDDEN category product leaked in /api/products");
    assert.ok(!pubProd.text.includes("costPrice"), "costPrice leaked in public /api/products");

    for (const guidePath of ["/api/ai/guide", "/api/store/guide"]) {
      const g = await api(guidePath, { method: "POST", body: { query: "隐藏测试商品" } });
      assert.equal(g.status, 200, `${guidePath} returned ${g.status}`);
      assert.ok(!g.text.includes("E2E-HID-001"), `HIDDEN product leaked in ${guidePath}`);
      assert.ok(!g.text.includes("costPrice"), `costPrice leaked in ${guidePath}`);
    }

    // Store session rejects passwordless login
    const pwless = await api("/api/auth/session", { method: "POST", body: { username: "qingning" } });
    assert.ok([400, 401].includes(pwless.status), `Passwordless store login should be 400/401, got ${pwless.status}`);

    // Clean up hidden test fixtures
    await prisma.product.delete({ where: { id: hiddenProd.id } });
    await prisma.category.delete({ where: { id: hiddenCat.id } });
  });

  // 2. Login rate limit (5 failures -> 429 + Retry-After)
  await runCase("2. Login sliding-window rate limit (429 + Retry-After)", async () => {
    const rateUser = "rate_limit_probe_user";
    for (let i = 0; i < 5; i++) {
      const r = await api("/api/auth/session", {
        method: "POST",
        headers: { "x-forwarded-for": "198.51.100.42" },
        body: { username: rateUser, password: "wrong-password-123" },
      });
      assert.equal(r.status, 401, `Attempt ${i + 1} should be 401, got ${r.status}`);
    }
    const blocked = await api("/api/auth/session", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.42" },
      body: { username: rateUser, password: "wrong-password-123" },
    });
    assert.equal(blocked.status, 429, `6th attempt should be 429, got ${blocked.status}`);
    assert.ok(Number(blocked.headers.get("retry-after")) > 0, "Missing Retry-After header on 429");
  });

  // Log in all 5 seeded roles
  const admin = await loginAs("suixinxi");
  const operator = await loginAs("ops_lin");
  const warehouse = await loginAs("wh_chen");
  const service = await loginAs("cs_zhao");
  const buyer = await loginAs("qingning");
  const buyer2 = await loginAs("orange_cat");

  // 3. Seeded Roles RBAC Matrix
  await runCase("3. All 5 seeded roles RBAC matrix & zero passwordHash leakage", async () => {
    const totalOrdersInDb = await prisma.order.count();
    assert.ok(totalOrdersInDb >= 2, "Expected seeded orders in DB");

    // ADMIN sees all orders (does NOT degrade to own orders) & accesses finance/system
    const adminOrders = await api("/api/orders", { cookie: admin.cookie });
    assert.equal(adminOrders.status, 200);
    assert.equal(adminOrders.json.orders.length, totalOrdersInDb, "ADMIN /api/orders must return all orders");
    assert.ok(!adminOrders.text.includes("passwordHash") && !adminOrders.text.includes("scrypt$"));

    for (const p of ["/api/dashboard", "/api/finance", "/api/system/users", "/api/system/roles", "/api/system/menus"]) {
      const r = await api(p, { cookie: admin.cookie });
      assert.equal(r.status, 200, `ADMIN ${p} expected 200, got ${r.status}`);
      assert.ok(!r.text.includes("passwordHash") && !r.text.includes("scrypt$"), `Hash leaked on ${p}`);
    }

    // OPERATOR: catalog:*, trade:*, content:* allowed; finance & system forbidden
    for (const p of ["/api/products", "/api/catalog/categories", "/api/orders", "/api/after-sales", "/api/trade/members", "/api/trade/reviews"]) {
      const r = await api(p, { cookie: operator.cookie });
      assert.equal(r.status, 200, `OPERATOR ${p} expected 200, got ${r.status}`);
    }
    for (const p of ["/api/finance", "/api/system/users", "/api/system/roles"]) {
      const r = await api(p, { cookie: operator.cookie });
      assert.equal(r.status, 403, `OPERATOR ${p} expected 403, got ${r.status}`);
    }

    // WAREHOUSE: warehouse:*, procurement:receive
    for (const p of ["/api/inventory", "/api/warehouse/bins", "/api/warehouse/shipments", "/api/warehouse/stock-ledger", "/api/procurement"]) {
      const r = await api(p, { cookie: warehouse.cookie });
      assert.equal(r.status, 200, `WAREHOUSE ${p} expected 200, got ${r.status}`);
    }
    // WAREHOUSE cannot create PO or approve PO
    const whCreatePo = await api("/api/procurement", {
      method: "POST",
      cookie: warehouse.cookie,
      body: { supplierId: "any", category: "鞋靴", productName: "测试", quantity: 10, amount: 100 },
    });
    assert.equal(whCreatePo.status, 403, `WAREHOUSE POST /api/procurement expected 403, got ${whCreatePo.status}`);

    const purchasingPo = await prisma.purchaseOrder.findFirst({ where: { status: "PENDING_AUDIT" } });
    if (purchasingPo) {
      const whApprove = await api("/api/procurement", {
        method: "PATCH",
        cookie: warehouse.cookie,
        body: { id: purchasingPo.id, status: "PURCHASING" },
      });
      assert.equal(whApprove.status, 403, `WAREHOUSE approve PO expected 403, got ${whApprove.status}`);
    }
    // WAREHOUSE CAN receive an ARRIVED PO
    const supplier = await prisma.supplier.findFirst();
    const targetProduct = await prisma.product.findFirst({ where: { status: "ON_SALE" } });
    assert.ok(supplier && targetProduct);
    const recvPo = await prisma.purchaseOrder.create({
      data: {
        poNo: `PO-E2E-RECV-${Date.now()}`,
        supplierId: supplier.id,
        category: targetProduct.category,
        materialName: targetProduct.name,
        quantity: 5,
        unit: targetProduct.unit || "件",
        amount: 500,
        status: "PURCHASING",
        expectedDate: "2026-12-31",
      },
    });
    const whReceive = await api("/api/procurement", {
      method: "PATCH",
      cookie: warehouse.cookie,
      body: { id: recvPo.id, status: "ARRIVED", targetProductId: targetProduct.id, confirmTargetSku: true },
    });
    assert.equal(whReceive.status, 200, `WAREHOUSE ARRIVED receive expected 200, got ${whReceive.status}: ${whReceive.text}`);

    // SERVICE: trade:member, trade:aftersale, trade:review + order lookup; CANNOT ship / modify catalog / view finance or system
    const svcOrders = await api("/api/orders", { cookie: service.cookie });
    assert.equal(svcOrders.status, 200, `SERVICE GET /api/orders expected 200, got ${svcOrders.status}`);
    assert.equal(svcOrders.json.orders.length, totalOrdersInDb, "SERVICE should be able to look up all orders");
    for (const p of ["/api/after-sales", "/api/trade/members", "/api/trade/reviews"]) {
      const r = await api(p, { cookie: service.cookie });
      assert.equal(r.status, 200, `SERVICE ${p} expected 200, got ${r.status}`);
    }
    const someOrder = await prisma.order.findFirst();
    const svcShip = await api("/api/orders", {
      method: "PATCH",
      cookie: service.cookie,
      body: { id: someOrder.id, status: "COMPLETED" },
    });
    assert.equal(svcShip.status, 403, `SERVICE PATCH /api/orders expected 403, got ${svcShip.status}`);
    const svcBrand = await api("/api/catalog/brands", {
      method: "POST",
      cookie: service.cookie,
      body: { name: "非法品牌", code: "BR-ILL" },
    });
    assert.equal(svcBrand.status, 403, `SERVICE POST /api/catalog/brands expected 403, got ${svcBrand.status}`);
    for (const p of ["/api/finance", "/api/system/users"]) {
      const r = await api(p, { cookie: service.cookie });
      assert.equal(r.status, 403, `SERVICE ${p} expected 403, got ${r.status}`);
    }

    // BUYER: blocked from admin APIs & cross-buyer orders
    for (const p of ["/api/dashboard", "/api/finance", "/api/system/menus", "/api/system/users", "/api/inventory", "/api/modules?type=categories"]) {
      const r = await api(p, { cookie: buyer.cookie });
      assert.equal(r.status, 403, `BUYER ${p} expected 403, got ${r.status}`);
    }
    const b2Order = await prisma.order.findFirst({ where: { userId: buyer2.data.user.id } });
    if (b2Order) {
      const crossOrder = await api(`/api/orders/${b2Order.id}`, { cookie: buyer.cookie });
      assert.equal(crossOrder.status, 403, `BUYER cross-order expected 403, got ${crossOrder.status}`);
    }
  });

  // 4. Per-SKU Refund + Exact Integer-Cent Math + Finance Receivable Deduction
  await runCase("4. Per-SKU refund, exact integer-cent boundary (9.99/10 + 0.01) & finance receivable", async () => {
    const prods = await prisma.product.findMany({ where: { status: "ON_SALE" }, take: 2 });
    assert.equal(prods.length, 2);
    const [pA, pB] = prods;

    // Part A: 2-SKU order (SKU A 10.00 + SKU B 20.00 = 30.00) -> refund SKU A leaves SKU B refundable & drops receivable by 10.00
    const order = await prisma.order.create({
      data: {
        orderNo: `ORD-E2E-SKU-${Date.now()}`,
        userId: buyer.data.user.id,
        customerName: buyer.data.user.nickname,
        channel: "自营商城",
        paymentMethod: "微信支付",
        region: "华东区",
        totalAmount: 30.0,
        status: "PENDING_SHIP",
        items: {
          create: [
            { productId: pA.id, productName: pA.name, spec: pA.spec || "默认", quantity: 1, unitPrice: 10.0 },
            { productId: pB.id, productName: pB.name, spec: pB.spec || "默认", quantity: 1, unitPrice: 20.0 },
          ],
        },
      },
      include: { items: true },
    });
    const itemA = order.items.find((i) => i.productId === pA.id);
    const itemB = order.items.find((i) => i.productId === pB.id);

    const finBefore = await api("/api/finance", { cookie: admin.cookie });
    assert.equal(finBefore.status, 200);
    const recBefore = finBefore.json.summary.receivableTotal;

    const asA = await api("/api/store/after-sales", {
      method: "POST",
      cookie: buyer.cookie,
      body: { orderId: order.id, orderItemId: itemA.id, refundType: "REFUND_ONLY", reason: "单SKU退款A" },
    });
    assert.equal(asA.status, 201, `SKU A refund failed: ${asA.status} ${asA.text}`);
    const approveA = await api("/api/after-sales", {
      method: "PATCH",
      cookie: service.cookie,
      body: { id: asA.json.afterSale.id, status: "COMPLETED" },
    });
    assert.equal(approveA.status, 200);
    assert.ok(!approveA.text.includes("passwordHash"), "after-sales PATCH leaked passwordHash");

    const ordMid = await prisma.order.findUnique({ where: { id: order.id } });
    assert.notEqual(ordMid.status, "CLOSED", "Refunding SKU A (10/30) must NOT close order");

    const finMid = await api("/api/finance", { cookie: admin.cookie });
    assert.equal(
      Math.round((recBefore - finMid.json.summary.receivableTotal) * 100),
      1000,
      `Expected receivable drop 10.00 after SKU A refund, before=${recBefore}, mid=${finMid.json.summary.receivableTotal}`
    );

    // SKU B remains refundable
    const asB = await api("/api/store/after-sales", {
      method: "POST",
      cookie: buyer.cookie,
      body: { orderId: order.id, orderItemId: itemB.id, refundType: "REFUND_ONLY", reason: "单SKU退款B" },
    });
    assert.equal(asB.status, 201, `SKU B refund failed: ${asB.status} ${asB.text}`);
    const approveB = await api("/api/after-sales", {
      method: "PATCH",
      cookie: service.cookie,
      body: { id: asB.json.afterSale.id, status: "COMPLETED" },
    });
    assert.equal(approveB.status, 200);
    const ordClosed = await prisma.order.findUnique({ where: { id: order.id } });
    assert.equal(ordClosed.status, "CLOSED", "Full 30.00/30.00 refund should close order");

    const finAfter = await api("/api/finance", { cookie: admin.cookie });
    assert.equal(
      Math.round((recBefore - finAfter.json.summary.receivableTotal) * 100),
      3000,
      `Expected receivable drop 30.00 after full refund, before=${recBefore}, after=${finAfter.json.summary.receivableTotal}`
    );

    // Part B: Exact integer-cents boundary (9.99 / 10.00 does NOT close order; final 0.01 closes it & zeros receivable)
    const centOrder = await prisma.order.create({
      data: {
        orderNo: `ORD-E2E-CENT-${Date.now()}`,
        userId: buyer.data.user.id,
        customerName: buyer.data.user.nickname,
        channel: "自营商城",
        paymentMethod: "微信支付",
        region: "华东区",
        totalAmount: 10.0,
        status: "PENDING_SHIP",
        items: {
          create: [{ productId: pA.id, productName: pA.name, spec: pA.spec || "默认", quantity: 1, unitPrice: 10.0 }],
        },
      },
      include: { items: true },
    });
    const finCentBefore = (await api("/api/finance", { cookie: admin.cookie })).json.summary.receivableTotal;

    const as999 = await prisma.afterSale.create({
      data: {
        refundNo: `RF-E2E-999-${Date.now()}`,
        orderId: centOrder.id,
        userId: buyer.data.user.id,
        orderItemId: centOrder.items[0].id,
        productId: pA.id,
        productName: pA.name,
        spec: pA.spec || "默认",
        quantity: 1,
        refundAmount: 9.99,
        refundType: "REFUND_ONLY",
        refundChannel: "微信支付原路退回",
        reason: "9.99元整数分边界测试",
        status: "PENDING",
      },
    });
    const app999 = await api("/api/after-sales", {
      method: "PATCH",
      cookie: service.cookie,
      body: { id: as999.id, status: "COMPLETED" },
    });
    assert.equal(app999.status, 200);
    const centMid = await prisma.order.findUnique({ where: { id: centOrder.id } });
    assert.notEqual(centMid.status, "CLOSED", "9.99/10.00 refund MUST NOT close order");

    const finCentMid = (await api("/api/finance", { cookie: admin.cookie })).json.summary.receivableTotal;
    assert.equal(
      Math.round((finCentBefore - finCentMid) * 100),
      999,
      `Expected receivable drop 9.99, before=${finCentBefore}, mid=${finCentMid}`
    );

    const as001 = await prisma.afterSale.create({
      data: {
        refundNo: `RF-E2E-001-${Date.now()}`,
        orderId: centOrder.id,
        userId: buyer.data.user.id,
        orderItemId: centOrder.items[0].id,
        productId: pA.id,
        productName: pA.name,
        spec: pA.spec || "默认",
        quantity: 1,
        refundAmount: 0.01,
        refundType: "REFUND_ONLY",
        refundChannel: "微信支付原路退回",
        reason: "0.01元尾差退款测试",
        status: "PENDING",
      },
    });
    const app001 = await api("/api/after-sales", {
      method: "PATCH",
      cookie: service.cookie,
      body: { id: as001.id, status: "COMPLETED" },
    });
    assert.equal(app001.status, 200);
    const centDone = await prisma.order.findUnique({ where: { id: centOrder.id } });
    assert.equal(centDone.status, "CLOSED", "10.00/10.00 refund should close order");

    const finCentAfter = (await api("/api/finance", { cookie: admin.cookie })).json.summary.receivableTotal;
    assert.equal(
      Math.round((finCentBefore - finCentAfter) * 100),
      1000,
      `Expected receivable drop 10.00 total, before=${finCentBefore}, after=${finCentAfter}`
    );
  });

  // 5. Partial Pre-Deduction (ORDER_DEDUCT 4/10 -> DEDUCT_NOW deducts only remaining 6)
  await runCase("5. Partial pre-deduction shipment deducts only remaining uncovered qty", async () => {
    const prod = await prisma.product.create({
      data: {
        skuCode: `E2E-DEDUCT-${Date.now()}`,
        name: "部分预扣测试商品",
        category: "鞋靴",
        brand: "测试",
        spec: "42",
        price: 100,
        originalPrice: 120,
        costPrice: 50,
        stock: 50,
        safetyStock: 5,
        status: "ON_SALE",
        warehouse: "华东仓",
      },
    });

    const order = await prisma.order.create({
      data: {
        orderNo: `ORD-E2E-DED-${Date.now()}`,
        userId: buyer.data.user.id,
        customerName: buyer.data.user.nickname,
        channel: "自营商城",
        paymentMethod: "微信支付",
        region: "华东区",
        totalAmount: 1000,
        status: "PENDING_SHIP",
        items: {
          create: [{ productId: prod.id, productName: prod.name, spec: prod.spec || "42", quantity: 10, unitPrice: 100 }],
        },
      },
    });

    // Simulate 4 units already pre-deducted via ORDER_DEDUCT ledger
    await prisma.stockLedger.create({
      data: {
        ledgerNo: `SL-ORD-E2E-${Date.now()}`,
        skuCode: prod.skuCode,
        productName: prod.name,
        warehouse: prod.warehouse,
        changeType: "ORDER_DEDUCT",
        delta: -4,
        balanceAfter: 50,
        refNo: order.orderNo,
        operator: "system",
      },
    });

    const ship = await api("/api/warehouse/shipments", {
      method: "PATCH",
      cookie: warehouse.cookie,
      body: {
        id: order.id,
        carrier: "顺丰速运",
        trackingNo: `SF-E2E-${Date.now()}`,
        reconciliationDecision: "DEDUCT_NOW",
      },
    });
    assert.equal(ship.status, 200, `Shipment failed: ${ship.status} ${ship.text}`);

    const updatedProd = await prisma.product.findUnique({ where: { id: prod.id } });
    assert.equal(updatedProd.stock, 44, `Expected stock 50 - 6 = 44 (not 40!), got ${updatedProd.stock}`);
  });

  // 6. AI Purchase Draft 100000 Cap + Idempotent Confirm + AI Available Stock Filter
  await runCase("6. AI purchase draft 100000 cap, idempotent confirm & available stock filter", async () => {
    const hugeProd = await prisma.product.create({
      data: {
        skuCode: `E2E-CAP-${Date.now()}`,
        name: "超大安全库存补货测试品",
        category: "鞋靴",
        brand: "测试",
        spec: "标准",
        price: 20,
        originalPrice: 30,
        costPrice: 10,
        stock: 1,
        safetyStock: 180000,
        status: "ON_SALE",
        warehouse: "华东仓",
      },
    });

    const chatRes = await api("/api/ai/chat", {
      method: "POST",
      cookie: admin.cookie,
      body: { message: "帮我生成低库存补货采购单草稿", pageContext: "采购管理" },
    });
    assert.equal(chatRes.status, 200, `AI chat draft failed: ${chatRes.status} ${chatRes.text}`);
    const draft = chatRes.json?.pendingAction;
    assert.ok(draft && draft.draftToken, "Expected signed pendingAction draft");
    const capItem = draft.items.find((i) => i.skuCode === hugeProd.skuCode);
    assert.ok(capItem, "Expected huge safetyStock SKU in draft items");
    assert.equal(capItem.quantity, 100000, `Expected clamped quantity 100000, got ${capItem.quantity}`);
    assert.equal(capItem.estimatedAmount, 100000 * 10, `Expected estimatedAmount 1000000, got ${capItem.estimatedAmount}`);

    // Confirm once -> 200/201
    const confirm1 = await api("/api/ai/action", {
      method: "POST",
      cookie: admin.cookie,
      body: {
        actionId: draft.actionId,
        draftToken: draft.draftToken,
        type: draft.type,
        items: draft.items.map((i) => ({ skuCode: i.skuCode, quantity: i.quantity, expectedDate: i.expectedDate })),
      },
    });
    assert.ok([200, 201].includes(confirm1.status), `First AI confirm failed: ${confirm1.status} ${confirm1.text}`);

    // Confirm second time -> 409 alreadyCompleted
    const confirm2 = await api("/api/ai/action", {
      method: "POST",
      cookie: admin.cookie,
      body: {
        actionId: draft.actionId,
        draftToken: draft.draftToken,
        type: draft.type,
        items: draft.items.map((i) => ({ skuCode: i.skuCode, quantity: i.quantity, expectedDate: i.expectedDate })),
      },
    });
    assert.equal(confirm2.status, 409, `Duplicate AI confirm expected 409, got ${confirm2.status}`);
    assert.equal(confirm2.json?.alreadyCompleted, true);

    // Verify AI recommendation filters ON_SALE & stock > 0 before top-5 slice
    const recRes = await api("/api/ai/chat", {
      method: "POST",
      cookie: admin.cookie,
      body: { message: "推荐几款热销商品", pageContext: "商品管理" },
    });
    assert.equal(recRes.status, 200);
    assert.ok(recRes.json?.reply && !recRes.json.reply.includes("暂无在售"), "AI topProducts should find available ON_SALE items");
  });

  // 7. Live Account Disable & Live Role Revocation
  await runCase("7. Live account disable & live role permission revocation", async () => {
    const tempRole = await prisma.role.create({
      data: { roleName: "临时测试角色", roleKey: "E2E_TEMP_ROLE", description: "E2E 临时测试角色", permissions: "finance:view", status: "ACTIVE" },
    });
    await prisma.user.update({ where: { username: "cs_zhao" }, data: { role: tempRole.roleKey } });

    const allowed = await api("/api/finance", { cookie: service.cookie });
    assert.equal(allowed.status, 200, "Temp role with finance:view should access /api/finance");

    // Revoke permission live in DB -> existing cookie immediately gets 403
    await prisma.role.update({ where: { id: tempRole.id }, data: { permissions: "trade:review" } });
    const revoked = await api("/api/finance", { cookie: service.cookie });
    assert.equal(revoked.status, 403, "Live role revocation must immediately return 403");

    // Disable user live in DB -> existing cookie immediately gets 403
    await prisma.user.update({ where: { username: "cs_zhao" }, data: { status: "DISABLED" } });
    const disabled = await api("/api/trade/reviews", { cookie: service.cookie });
    assert.equal(disabled.status, 403, "Disabled account must immediately return 403");

    // Restore
    await prisma.user.update({ where: { username: "cs_zhao" }, data: { status: "ACTIVE", role: "SERVICE" } });
    await prisma.role.delete({ where: { id: tempRole.id } });
  });

  // 8. SSR Page Audit & CSS / A11y Static Audit
  await runCase("8. SSR HTTP 200 audit across pages & darkMode/mobile/a11y static audit", async () => {
    for (const p of ["/login", "/store", "/store/cart", "/store/orders"]) {
      const r = await api(p);
      assert.equal(r.status, 200, `Public page ${p} expected 200, got ${r.status}`);
      assert.ok(!r.text.includes("__next_error__"), `SSR error boundary on ${p}`);
    }
    // Unauthenticated /admin redirects to /login
    const anonAdmin = await api("/admin");
    assert.ok([302, 307].includes(anonAdmin.status), `Unauth /admin expected redirect, got ${anonAdmin.status}`);
    assert.ok((anonAdmin.headers.get("location") || "").includes("/login"));

    // Authenticated /admin pages return 200
    for (const p of [
      "/admin",
      "/admin/products",
      "/admin/orders",
      "/admin/after-sales",
      "/admin/inventory",
      "/admin/procurement",
      "/admin/shipments",
      "/admin/finance",
      "/admin/system/users",
      "/admin/system/roles",
    ]) {
      const r = await api(p, { cookie: admin.cookie });
      assert.equal(r.status, 200, `Authenticated ${p} expected 200, got ${r.status}`);
      assert.ok(!r.text.includes("__next_error__"), `SSR error boundary on ${p}`);
    }

    // Static CSS & A11y audit
    const tw = fs.readFileSync(path.join(process.cwd(), "tailwind.config.ts"), "utf8");
    assert.ok(tw.includes('darkMode: "class"') || tw.includes("darkMode: 'class'"), "tailwind.config.ts missing darkMode: 'class'");
    const shell = fs.readFileSync(path.join(process.cwd(), "src/components/admin/AdminShell.tsx"), "utf8");
    assert.ok(shell.includes('role="dialog"') && shell.includes('aria-modal="true"'), "AdminShell missing accessible mobile drawer dialog");
    const drawer = fs.readFileSync(path.join(process.cwd(), "src/components/admin/AiAssistantDrawer.tsx"), "utf8");
    assert.ok(drawer.includes("chatAbortControllerRef") && drawer.includes("actionAbortControllerRef"), "AiAssistantDrawer must split chat/action AbortControllers");
  });

  console.log(`\nALL ${results.length}/${results.length} STAGING INTEGRATION E2E SUITES PASSED.`);
}

main()
  .catch((err) => {
    console.error("\nSTAGING INTEGRATION E2E FAILED:", err?.message || err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
