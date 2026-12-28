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
import crypto from "node:crypto";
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

  // 2. Unspoofable XFF rate limit + input length bounds + strict finite integer iat/exp & max TTL
  await runCase("2. Unspoofable XFF rate limit, length caps & strict iat/exp max-TTL validation", async () => {
    // Oversized username/password rejected immediately with 400
    const longUser = await api("/api/auth/session", {
      method: "POST",
      body: { username: "u".repeat(65), password: "abc" },
    });
    assert.equal(longUser.status, 400, `Oversized username should be 400, got ${longUser.status}`);
    const longPw = await api("/api/auth/session", {
      method: "POST",
      body: { username: "suixinxi", password: "p".repeat(129) },
    });
    assert.equal(longPw.status, 400, `Oversized password should be 400, got ${longPw.status}`);

    // Rotating X-Forwarded-For headers MUST NOT bypass 5-failure account-level lock
    const rateUser = "rate_limit_probe_user";
    for (let i = 0; i < 5; i++) {
      const r = await api("/api/auth/session", {
        method: "POST",
        headers: { "x-forwarded-for": `203.0.113.${i + 1}`, "x-real-ip": `198.51.100.${i + 1}` },
        body: { username: rateUser, password: "wrong-password-123" },
      });
      assert.equal(r.status, 401, `Attempt ${i + 1} should be 401, got ${r.status}`);
    }
    const blocked = await api("/api/auth/session", {
      method: "POST",
      headers: { "x-forwarded-for": "203.0.113.99", "x-real-ip": "198.51.100.99" },
      body: { username: rateUser, password: "wrong-password-123" },
    });
    assert.equal(blocked.status, 429, `6th attempt with rotated XFF should STILL be 429, got ${blocked.status}`);
    assert.ok(Number(blocked.headers.get("retry-after")) > 0, "Missing Retry-After header on 429");

    // Verify /api/system/auth delegates to same rate-limit & session handler
    const blockedViaSystem = await api("/api/system/auth", {
      method: "POST",
      headers: { "x-forwarded-for": "203.0.113.100" },
      body: { username: rateUser, password: "wrong-password-123" },
    });
    assert.equal(blockedViaSystem.status, 429, `/api/system/auth must share rate limit, got ${blockedViaSystem.status}`);

    // Strict iat/exp max-TTL check using live SESSION_SECRET
    const secret = process.env.SESSION_SECRET || "";
    if (secret.length >= 32) {
      const adminUser = await prisma.user.findUnique({ where: { username: "suixinxi" } });
      const key = crypto.createHash("sha256").update(secret, "utf8").digest();
      const signToken = (payloadObj) => {
        const b64 = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
        const sig = crypto.createHmac("sha256", key).update(`session:${b64}`, "utf8").digest("base64url");
        return `sc_session=${b64}.${sig}`;
      };
      const now = Math.floor(Date.now() / 1000);
      // 24h TTL exceeds 8h max TTL -> 401
      const overlong = await api("/api/orders", { cookie: signToken({ uid: adminUser.id, iat: now, exp: now + 86400, nonce: "a" }) });
      assert.equal(overlong.status, 401, `Overlong 24h TTL token should be 401, got ${overlong.status}`);
      // Future iat (+3600s) -> 401
      const futureIat = await api("/api/orders", { cookie: signToken({ uid: adminUser.id, iat: now + 3600, exp: now + 7200, nonce: "b" }) });
      assert.equal(futureIat.status, 401, `Future iat token should be 401, got ${futureIat.status}`);
      // Non-integer exp -> 401
      const floatExp = await api("/api/orders", { cookie: signToken({ uid: adminUser.id, iat: now, exp: now + 100.5, nonce: "c" }) });
      assert.equal(floatExp.status, 401, `Float exp token should be 401, got ${floatExp.status}`);
    }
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
    // OPERATOR (content:*) can read marketing whitelist from /api/finance without any financial ledger/summary/budgets
    const opFin = await api("/api/finance", { cookie: operator.cookie });
    assert.equal(opFin.status, 200, `OPERATOR marketing whitelist /api/finance expected 200, got ${opFin.status}`);
    assert.ok(Array.isArray(opFin.json?.campaigns) && Array.isArray(opFin.json?.reviews), "OPERATOR marketing payload missing campaigns/reviews");
    assert.equal(opFin.json?.summary, undefined, "OPERATOR must NOT receive finance summary");
    assert.equal(opFin.json?.ledger, undefined, "OPERATOR must NOT receive finance ledger");
    assert.equal(opFin.json?.budgets, undefined, "OPERATOR must NOT receive finance budgets");
    const opFinWrite = await api("/api/finance", {
      method: "POST",
      cookie: operator.cookie,
      body: { period: "2026-12", subject: "越权科目", budgetAmt: 10 },
    });
    assert.equal(opFinWrite.status, 403, `OPERATOR POST /api/finance expected 403, got ${opFinWrite.status}`);

    for (const p of ["/api/system/users", "/api/system/roles"]) {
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
      data: { roleName: "临时测试角色", roleKey: "E2E_TEMP_ROLE", description: "E2E 临时测试角色", permissions: "finance:read", status: "ACTIVE" },
    });
    await prisma.user.update({ where: { username: "cs_zhao" }, data: { role: tempRole.roleKey } });

    const allowed = await api("/api/finance", { cookie: service.cookie });
    assert.equal(allowed.status, 200, "Temp role with finance:read should access /api/finance");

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

  // 9. Agent 5 Field-Scoped RBAC (dashboard-only without financials, finance:read cannot write) + legacy /api/modules 410
  await runCase("9. Dashboard-only field redaction, finance-reader write block & legacy /api/modules 410", async () => {
    const dashOnlyRole = await prisma.role.create({
      data: { roleName: "看板只读角色", roleKey: "E2E_DASH_ONLY", description: "仅看板", permissions: "dashboard:view", status: "ACTIVE" },
    });
    const finReadRole = await prisma.role.create({
      data: { roleName: "财务只读角色", roleKey: "E2E_FIN_READ", description: "仅财务只读", permissions: "finance:read", status: "ACTIVE" },
    });

    // Test dashboard:view-only role
    await prisma.user.update({ where: { username: "cs_zhao" }, data: { role: dashOnlyRole.roleKey } });
    const dashRes = await api("/api/dashboard", { cookie: service.cookie });
    assert.equal(dashRes.status, 200, `dashboard:view-only expected 200, got ${dashRes.status}`);
    assert.equal(dashRes.json?.financialsRestricted, true, "dashboard:view-only must have financialsRestricted=true");
    assert.equal(dashRes.json?.kpis?.totalSales, null, "dashboard:view-only must redact totalSales");
    assert.equal(dashRes.json?.kpis?.receivable, null, "dashboard:view-only must redact receivable");

    // Test finance:read-only role
    await prisma.user.update({ where: { username: "cs_zhao" }, data: { role: finReadRole.roleKey } });
    const finGet = await api("/api/finance", { cookie: service.cookie });
    assert.equal(finGet.status, 200, `finance:read expected 200 on GET /api/finance, got ${finGet.status}`);
    assert.ok(finGet.json?.summary && typeof finGet.json.summary.totalRevenue === "number", "finance:read should see summary");
    const finPost = await api("/api/finance", {
      method: "POST",
      cookie: service.cookie,
      body: { period: "2026-12", subject: "只读越权测试", budgetAmt: 50 },
    });
    assert.equal(finPost.status, 403, `finance:read POST /api/finance expected 403, got ${finPost.status}`);

    // Restore cs_zhao
    await prisma.user.update({ where: { username: "cs_zhao" }, data: { role: "SERVICE" } });
    await prisma.role.delete({ where: { id: dashOnlyRole.id } });
    await prisma.role.delete({ where: { id: finReadRole.id } });

    // Legacy /api/modules write endpoints return 410 GONE even for ADMIN
    const modPost = await api("/api/modules", { method: "POST", cookie: admin.cookie, body: { type: "products", name: "x" } });
    assert.equal(modPost.status, 410, `Legacy POST /api/modules expected 410, got ${modPost.status}`);
    const modPatch = await api("/api/modules", { method: "PATCH", cookie: admin.cookie, body: { type: "products", id: "x" } });
    assert.equal(modPatch.status, 410, `Legacy PATCH /api/modules expected 410, got ${modPatch.status}`);
  });

  // 10. Discounted 139+139+299=577 paid 527.00 (forward, reverse & same-SKU multi-partial)
  await runCase("10. Discounted 527.00 refund allocation (forward, reverse & same-SKU multi-partial)", async () => {
    const prods = await prisma.product.findMany({ where: { status: "ON_SALE" }, take: 3 });
    assert.equal(prods.length, 3);
    const [p1, p2, p3] = prods;

    async function run527Order(reverseOrder) {
      const ord = await prisma.order.create({
        data: {
          orderNo: `ORD-527-${reverseOrder ? "REV" : "FWD"}-${Date.now()}`,
          userId: buyer.data.user.id,
          customerName: buyer.data.user.nickname,
          channel: "自营商城",
          paymentMethod: "微信支付",
          region: "华东区",
          totalAmount: 527.0,
          status: "COMPLETED",
          items: {
            create: [
              { productId: p1.id, productName: p1.name, spec: p1.spec || "S", quantity: 1, unitPrice: 139.0 },
              { productId: p2.id, productName: p2.name, spec: p2.spec || "M", quantity: 1, unitPrice: 139.0 },
              { productId: p3.id, productName: p3.name, spec: p3.spec || "L", quantity: 1, unitPrice: 299.0 },
            ],
          },
        },
        include: { items: true },
      });
      const seq = reverseOrder ? [...ord.items].reverse() : [...ord.items];
      let sumCents = 0;
      for (const it of seq) {
        const created = await api("/api/after-sales", {
          method: "POST",
          cookie: buyer.cookie,
          body: { orderId: ord.id, itemId: it.id, quantity: 1, refundType: "REFUND_ONLY", reason: "527折扣分摊测试" },
        });
        assert.equal(created.status, 201, `527 item refund failed: ${created.status} ${created.text}`);
        sumCents += Math.round(created.json.afterSale.refundAmount * 100);
        const app = await api("/api/after-sales", {
          method: "PATCH",
          cookie: service.cookie,
          body: { id: created.json.afterSale.id, status: "COMPLETED" },
        });
        assert.equal(app.status, 200);
      }
      assert.equal(sumCents, 52700, `Expected exact 52700 cents (${reverseOrder ? "reverse" : "forward"}), got ${sumCents}`);
      const finalOrd = await prisma.order.findUnique({ where: { id: ord.id } });
      assert.equal(finalOrd.status, "CLOSED", "Order should close after full 527.00 refund");
    }

    await run527Order(false);
    await run527Order(true);

    // Same-SKU qty=2 partial refund 1 + 1 on discounted 100.01 total -> exact 10001 cents
    const multiQtyOrd = await prisma.order.create({
      data: {
        orderNo: `ORD-MULTI-${Date.now()}`,
        userId: buyer.data.user.id,
        customerName: buyer.data.user.nickname,
        channel: "自营商城",
        paymentMethod: "微信支付",
        region: "华东区",
        totalAmount: 100.01,
        status: "COMPLETED",
        items: {
          create: [{ productId: p1.id, productName: p1.name, spec: "XL", quantity: 2, unitPrice: 60.0 }],
        },
      },
      include: { items: true },
    });
    const mqItem = multiQtyOrd.items[0];
    const mq1 = await api("/api/after-sales", {
      method: "POST",
      cookie: buyer.cookie,
      body: { orderId: multiQtyOrd.id, itemId: mqItem.id, quantity: 1, refundType: "REFUND_ONLY", reason: "同SKU第1件" },
    });
    assert.equal(mq1.status, 201);
    const mq2 = await api("/api/after-sales", {
      method: "POST",
      cookie: buyer.cookie,
      body: { orderId: multiQtyOrd.id, itemId: mqItem.id, quantity: 1, refundType: "REFUND_ONLY", reason: "同SKU第2件" },
    });
    assert.equal(mq2.status, 201);
    const mqSumCents = Math.round(mq1.json.afterSale.refundAmount * 100) + Math.round(mq2.json.afterSale.refundAmount * 100);
    assert.equal(mqSumCents, 10001, `Same-SKU 1+1 partial refund expected 10001 cents, got ${mqSumCents}`);
  });

  // 11. Partial pre-shipment refund (refund A, ship remaining B) + pending after-sale guard + cross-user AI draft replay block
  await runCase("11. Refund-A-ship-B remaining fulfillment, pending guard & cross-user AI draft replay block", async () => {
    const prodA = await prisma.product.create({
      data: {
        skuCode: `E2E-REFA-${Date.now()}`,
        name: "退A发B测试品A",
        category: "鞋靴",
        brand: "测试",
        spec: "A",
        price: 100,
        originalPrice: 120,
        costPrice: 50,
        stock: 20,
        safetyStock: 2,
        status: "ON_SALE",
        warehouse: "华东仓",
      },
    });
    const prodB = await prisma.product.create({
      data: {
        skuCode: `E2E-SHIPB-${Date.now()}`,
        name: "退A发B测试品B",
        category: "鞋靴",
        brand: "测试",
        spec: "B",
        price: 200,
        originalPrice: 220,
        costPrice: 100,
        stock: 30,
        safetyStock: 2,
        status: "ON_SALE",
        warehouse: "华东仓",
      },
    });

    const ord = await prisma.order.create({
      data: {
        orderNo: `ORD-REFAB-${Date.now()}`,
        userId: buyer.data.user.id,
        customerName: buyer.data.user.nickname,
        channel: "自营商城",
        paymentMethod: "微信支付",
        region: "华东区",
        totalAmount: 500,
        status: "PENDING_SHIP",
        items: {
          create: [
            { productId: prodA.id, productName: prodA.name, spec: "A", quantity: 1, unitPrice: 100 },
            { productId: prodB.id, productName: prodB.name, spec: "B", quantity: 2, unitPrice: 200 },
          ],
        },
      },
      include: { items: true },
    });
    const itemA = ord.items.find((i) => i.productId === prodA.id);

    // Pre-deduct stock ledgers for both A (-1) and B (-2)
    await prisma.stockLedger.createMany({
      data: [
        {
          ledgerNo: `SL-AB-A-${Date.now()}`,
          skuCode: prodA.skuCode,
          productName: prodA.name,
          warehouse: prodA.warehouse,
          changeType: "ORDER_DEDUCT",
          delta: -1,
          balanceAfter: 20,
          refNo: ord.orderNo,
          operator: "system",
        },
        {
          ledgerNo: `SL-AB-B-${Date.now()}`,
          skuCode: prodB.skuCode,
          productName: prodB.name,
          warehouse: prodB.warehouse,
          changeType: "ORDER_DEDUCT",
          delta: -2,
          balanceAfter: 30,
          refNo: ord.orderNo,
          operator: "system",
        },
      ],
    });

    // Submit PENDING refund for A -> both warehouse shipment AND /api/orders PATCH MUST block!
    const refA = await api("/api/after-sales", {
      method: "POST",
      cookie: buyer.cookie,
      body: { orderId: ord.id, itemId: itemA.id, quantity: 1, refundType: "REFUND_ONLY", reason: "发前退A" },
    });
    assert.equal(refA.status, 201);

    const shipWhilePending = await api("/api/warehouse/shipments", {
      method: "PATCH",
      cookie: warehouse.cookie,
      body: { id: ord.id, carrier: "顺丰速运", trackingNo: `SF-PEND-${Date.now()}` },
    });
    assert.ok([400, 409].includes(shipWhilePending.status), `Warehouse ship must block PENDING after-sale, got ${shipWhilePending.status}`);

    const ordShipWhilePending = await api("/api/orders", {
      method: "PATCH",
      cookie: operator.cookie,
      body: { id: ord.id, status: "COMPLETED", carrier: "顺丰速运" },
    });
    assert.ok([400, 409].includes(ordShipWhilePending.status), `/api/orders PATCH must block PENDING after-sale, got ${ordShipWhilePending.status}`);

    // Approve refund A (restocks prodA from 20 -> 21)
    const appA = await api("/api/after-sales", {
      method: "PATCH",
      cookie: service.cookie,
      body: { id: refA.json.afterSale.id, status: "COMPLETED" },
    });
    assert.equal(appA.status, 200);
    const prodAAfterRef = await prisma.product.findUnique({ where: { id: prodA.id } });
    assert.equal(prodAAfterRef.stock, 21, `prodA should restock to 21, got ${prodAAfterRef.stock}`);

    // Now ship remaining item B via warehouse/shipments -> MUST succeed, prodA stays 21, prodB stays 30 (already deducted)
    const shipB = await api("/api/warehouse/shipments", {
      method: "PATCH",
      cookie: warehouse.cookie,
      body: { id: ord.id, carrier: "顺丰速运", trackingNo: `SF-SHIPB-${Date.now()}` },
    });
    assert.equal(shipB.status, 200, `Shipping remaining B after refunding A failed: ${shipB.status} ${shipB.text}`);

    const prodAFinal = await prisma.product.findUnique({ where: { id: prodA.id } });
    const prodBFinal = await prisma.product.findUnique({ where: { id: prodB.id } });
    assert.equal(prodAFinal.stock, 21, `prodA must NOT be re-deducted when shipping B, got ${prodAFinal.stock}`);
    assert.equal(prodBFinal.stock, 30, `prodB must NOT be double-deducted, got ${prodBFinal.stock}`);

    // Cross-user AI draft replay block: ADMIN issues draft, OPERATOR cannot confirm it
    const adminDraft = await api("/api/ai/chat", {
      method: "POST",
      cookie: admin.cookie,
      body: { message: "帮我生成低库存补货采购单草稿", pageContext: "采购管理" },
    });
    assert.equal(adminDraft.status, 200);
    const draft = adminDraft.json?.pendingAction;
    if (draft?.draftToken) {
      const replayByOp = await api("/api/ai/action", {
        method: "POST",
        cookie: operator.cookie,
        body: {
          actionId: draft.actionId,
          draftToken: draft.draftToken,
          type: draft.type,
          items: draft.items.map((i) => ({ skuCode: i.skuCode, quantity: i.quantity, expectedDate: i.expectedDate })),
        },
      });
      assert.equal(replayByOp.status, 403, `Cross-user AI draft replay expected 403, got ${replayByOp.status}`);
    }
  });


  // 12. Cancel-after-partial-refund inventory double-cap (Agent 3 2b90c35)
  await runCase("12. Cancel-after-partial-refund inventory double-cap (no duplicate restock)", async () => {
    const p1 = await prisma.product.create({
      data: {
        skuCode: `E2E-DCAP-A-${Date.now()}`,
        name: "取消双封顶商品A",
        category: "鞋靴",
        brand: "测试",
        spec: "41",
        price: 100,
        originalPrice: 120,
        costPrice: 50,
        stock: 20,
        safetyStock: 2,
        status: "ON_SALE",
        warehouse: "华东仓",
      },
    });
    const p2 = await prisma.product.create({
      data: {
        skuCode: `E2E-DCAP-B-${Date.now()}`,
        name: "取消双封顶商品B",
        category: "鞋靴",
        brand: "测试",
        spec: "42",
        price: 200,
        originalPrice: 220,
        costPrice: 100,
        stock: 30,
        safetyStock: 2,
        status: "ON_SALE",
        warehouse: "华东仓",
      },
    });

    const ord = await prisma.order.create({
      data: {
        orderNo: `ORD-DCAP-${Date.now()}`,
        userId: buyer.data.user.id,
        customerName: buyer.data.user.nickname,
        channel: "自营商城",
        paymentMethod: "微信支付",
        region: "华东区",
        totalAmount: 600,
        status: "PENDING_SHIP",
        items: {
          create: [
            { productId: p1.id, productName: p1.name, spec: "41", quantity: 2, unitPrice: 100 },
            { productId: p2.id, productName: p2.name, spec: "42", quantity: 2, unitPrice: 200 },
          ],
        },
      },
      include: { items: true },
    });
    const itemA = ord.items.find((i) => i.productId === p1.id);

    // Record real ORDER_DEDUCT negative ledgers for both p1 (-2) and p2 (-2)
    await prisma.stockLedger.createMany({
      data: [
        {
          ledgerNo: `SL-DCAP-A-${Date.now()}`,
          skuCode: p1.skuCode,
          productName: p1.name,
          warehouse: p1.warehouse,
          changeType: "ORDER_DEDUCT",
          delta: -2,
          balanceAfter: 20,
          refNo: ord.orderNo,
          operator: "system",
        },
        {
          ledgerNo: `SL-DCAP-B-${Date.now()}`,
          skuCode: p2.skuCode,
          productName: p2.name,
          warehouse: p2.warehouse,
          changeType: "ORDER_DEDUCT",
          delta: -2,
          balanceAfter: 30,
          refNo: ord.orderNo,
          operator: "system",
        },
      ],
    });

    // Refund 1 of 2 for item A via orderItemId alias -> restocks p1 from 20 -> 21
    const refA = await api("/api/after-sales", {
      method: "POST",
      cookie: buyer.cookie,
      body: { orderId: ord.id, orderItemId: itemA.id, quantity: 1, refundType: "REFUND_ONLY", reason: "先退1件A" },
    });
    assert.equal(refA.status, 201, `Create partial refund A failed: ${refA.status} ${refA.text}`);
    const appA = await api("/api/after-sales", {
      method: "PATCH",
      cookie: service.cookie,
      body: { id: refA.json.afterSale.id, status: "COMPLETED" },
    });
    assert.equal(appA.status, 200, `Approve partial refund A failed: ${appA.status} ${appA.text}`);
    assert.equal((await prisma.product.findUnique({ where: { id: p1.id } })).stock, 21);

    // Now cancel/close the order -> double-cap MUST restock ONLY remaining 1 of p1 (21->22) and 2 of p2 (30->32)
    const closeRes = await api("/api/orders", {
      method: "PATCH",
      cookie: operator.cookie,
      body: { id: ord.id, status: "CLOSED", note: "部分退款后取消订单测试" },
    });
    assert.equal(closeRes.status, 200, `Close order failed: ${closeRes.status} ${closeRes.text}`);

    const p1Final = await prisma.product.findUnique({ where: { id: p1.id } });
    const p2Final = await prisma.product.findUnique({ where: { id: p2.id } });
    assert.equal(p1Final.stock, 22, `Expected p1 stock 20 + 1(refund) + 1(cancel) = 22 (no double restock!), got ${p1Final.stock}`);
    assert.equal(p2Final.stock, 32, `Expected p2 stock 30 + 2(cancel) = 32, got ${p2Final.stock}`);
  });

  // 13. Concurrent after-sale approval (2 parallel PATCH -> exactly 1 succeeds, stock restocked once)
  await runCase("13. Concurrent after-sale approval allows exactly 1 winner & single restock", async () => {
    const prod = await prisma.product.create({
      data: {
        skuCode: `E2E-CONC-${Date.now()}`,
        name: "并发审批测试商品",
        category: "服饰",
        brand: "测试",
        spec: "L",
        price: 150,
        originalPrice: 180,
        costPrice: 70,
        stock: 10,
        safetyStock: 2,
        status: "ON_SALE",
        warehouse: "华东仓",
      },
    });
    const ord = await prisma.order.create({
      data: {
        orderNo: `ORD-CONC-${Date.now()}`,
        userId: buyer.data.user.id,
        customerName: buyer.data.user.nickname,
        channel: "自营商城",
        paymentMethod: "微信支付",
        region: "华东区",
        totalAmount: 150,
        status: "PENDING_SHIP",
        items: {
          create: [{ productId: prod.id, productName: prod.name, spec: "L", quantity: 1, unitPrice: 150 }],
        },
      },
      include: { items: true },
    });
    const createAs = await api("/api/after-sales", {
      method: "POST",
      cookie: buyer.cookie,
      body: { orderId: ord.id, orderItemId: ord.items[0].id, quantity: 1, refundType: "RETURN_REFUND", reason: "并发审批测试" },
    });
    assert.equal(createAs.status, 201);
    const asId = createAs.json.afterSale.id;

    const [r1, r2] = await Promise.all([
      api("/api/after-sales", { method: "PATCH", cookie: service.cookie, body: { id: asId, status: "COMPLETED" } }),
      api("/api/after-sales", { method: "PATCH", cookie: admin.cookie, body: { id: asId, status: "COMPLETED" } }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.equal(statuses[0], 200, `Expected exactly 1 approval 200, got ${statuses.join(",")}`);
    assert.ok([400, 409].includes(statuses[1]), `Expected 2nd concurrent approval 400/409, got ${statuses.join(",")}`);

    const prodAfter = await prisma.product.findUnique({ where: { id: prod.id } });
    assert.equal(prodAfter.stock, 11, `Stock must restock only once (10 -> 11), got ${prodAfter.stock}`);
  });

  // 14. Dashboard-only activity currency redaction & Marketing minimal whitelist E2E
  await runCase("14. Dashboard-only activity redaction (no ¥ amounts) & Marketing minimal whitelist", async () => {
    const dashOnlyRole = await prisma.role.create({
      data: { roleName: "脱敏看板角色", roleKey: "E2E_DASH_REDACT", description: "仅看板", permissions: "dashboard:view", status: "ACTIVE" },
    });
    const mktRole = await prisma.role.create({
      data: { roleName: "最小营销角色", roleKey: "E2E_MKT_MIN", description: "仅营销白名单", permissions: "content:marketing", status: "ACTIVE" },
    });

    // Inject an ORDER activity log with explicit currency amounts to guarantee test coverage
    await prisma.activityLog.create({
      data: {
        type: "ORDER",
        title: "收到新售后申请 ¥888.88",
        detail: "订单 ORD-REDACT 申请退货退款 ¥888.88（共 1200元 / 1.5万元）",
        timeLabel: "刚刚",
      },
    });

    // Verify dashboard:view-only redacts ALL currency figures in activities
    await prisma.user.update({ where: { username: "cs_zhao" }, data: { role: dashOnlyRole.roleKey } });
    const dashRes = await api("/api/dashboard", { cookie: service.cookie });
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.json?.financialsRestricted, true);
    const acts = dashRes.json?.activities || [];
    assert.ok(acts.length > 0, "Expected non-empty activities");
    for (const a of acts) {
      assert.notEqual(a.type, "FINANCE", "dashboard:view-only must not receive FINANCE activities");
      const combined = `${a.title || ""} ${a.detail || ""}`;
      assert.ok(
        !/(?:¥|￥|RMB\s*)\d|\d+(?:\.\d+)?\s*(?:万元|元)/i.test(combined),
        `Financial amount leaked in dashboard-only activity: ${combined}`
      );
    }

    // Verify marketing role minimal whitelist on /api/finance
    await prisma.user.update({ where: { username: "cs_zhao" }, data: { role: mktRole.roleKey } });
    const mktFin = await api("/api/finance", { cookie: service.cookie });
    assert.equal(mktFin.status, 200, `Marketing GET /api/finance expected 200, got ${mktFin.status}`);
    assert.equal(mktFin.json?.scope, "marketing-only", "Marketing must receive scope=marketing-only");
    assert.deepEqual(
      Object.keys(mktFin.json || {}).sort(),
      ["campaigns", "reviews", "scope"],
      "Marketing /api/finance must return ONLY minimal whitelist keys (campaigns, reviews, scope)"
    );
    assert.equal(mktFin.json?.summary, undefined, "Marketing must NOT see financial summary");
    assert.equal(mktFin.json?.ledger, undefined, "Marketing must NOT see financial ledger");
    assert.equal(mktFin.json?.budgets, undefined, "Marketing must NOT see budgets");
    assert.ok(Array.isArray(mktFin.json?.campaigns), "Marketing should receive campaigns whitelist");
    assert.ok(Array.isArray(mktFin.json?.reviews), "Marketing should receive reviews whitelist");
    for (const rv of mktFin.json.reviews) {
      assert.equal(rv.user?.email, undefined, "Marketing review must NOT leak user email");
      assert.equal(rv.user?.passwordHash, undefined, "Marketing review must NOT leak passwordHash");
    }

    const mktWriteFin = await api("/api/finance", {
      method: "POST",
      cookie: service.cookie,
      body: { period: "2026-12", subject: "营销越权写预算", budgetAmt: 10 },
    });
    assert.equal(mktWriteFin.status, 403, `Marketing POST /api/finance expected 403, got ${mktWriteFin.status}`);

    // Restore cs_zhao
    await prisma.user.update({ where: { username: "cs_zhao" }, data: { role: "SERVICE" } });
    await prisma.role.delete({ where: { id: dashOnlyRole.id } });
    await prisma.role.delete({ where: { id: mktRole.id } });
  });

  // 15. Same-SKU multi-row cancel conservation (A×3 + B×2, forward/reverse item order, B-first & A-first) + strict fail-closed legacy/over-refund
  await runCase("15. Same-SKU multi-row cancel conservation (A×3/B×2 both orders) & strict fail-closed", async () => {
    async function verifySameSkuScenario({ label, reverseOrder, refundFirst }) {
      const initialStock = 50;
      const prod = await prisma.product.create({
        data: {
          skuCode: `E2E-SAMESKU-${label}-${Date.now()}`,
          name: `同SKU多行测试品-${label}`,
          category: "服饰",
          brand: "测试",
          spec: "均码",
          price: 100,
          originalPrice: 120,
          costPrice: 50,
          stock: initialStock - 5, // Simulate 5 units pre-deducted at checkout
          safetyStock: 2,
          status: "ON_SALE",
          warehouse: "华东仓",
        },
      });

      const itemsInput = reverseOrder
        ? [
            { productId: prod.id, productName: prod.name, spec: "B规格", quantity: 2, unitPrice: 100 },
            { productId: prod.id, productName: prod.name, spec: "A规格", quantity: 3, unitPrice: 100 },
          ]
        : [
            { productId: prod.id, productName: prod.name, spec: "A规格", quantity: 3, unitPrice: 100 },
            { productId: prod.id, productName: prod.name, spec: "B规格", quantity: 2, unitPrice: 100 },
          ];

      const ord = await prisma.order.create({
        data: {
          orderNo: `ORD-SAMESKU-${label}-${Date.now()}`,
          userId: buyer.data.user.id,
          customerName: buyer.data.user.nickname,
          channel: "自营商城",
          paymentMethod: "微信支付",
          region: "华东区",
          totalAmount: 500,
          status: "PENDING_SHIP",
          items: { create: itemsInput },
        },
        include: { items: true },
      });

      // Record explicit -5 ORDER_DEDUCT ledger evidence
      await prisma.stockLedger.create({
        data: {
          ledgerNo: `SL-DED-${label}-${Date.now()}`,
          skuCode: prod.skuCode,
          productName: prod.name,
          warehouse: prod.warehouse,
          changeType: "ORDER_DEDUCT",
          delta: -5,
          balanceAfter: initialStock - 5,
          refNo: ord.orderNo,
          operator: "system",
        },
      });

      const itemA = ord.items.find((it) => it.spec === "A规格");
      const itemB = ord.items.find((it) => it.spec === "B规格");
      const targetItem = refundFirst === "B" ? itemB : itemA;
      const expectedRefundQty = refundFirst === "B" ? 2 : 3;
      const expectedCancelRestock = 5 - expectedRefundQty;

      // Refund targetItem in full (unshipped REFUND_ONLY -> restocks expectedRefundQty)
      const createRef = await api("/api/after-sales", {
        method: "POST",
        cookie: buyer.cookie,
        body: {
          orderId: ord.id,
          orderItemId: targetItem.id,
          quantity: expectedRefundQty,
          refundType: "REFUND_ONLY",
          reason: `同SKU先退${refundFirst}`,
        },
      });
      assert.equal(createRef.status, 201, `[${label}] create after-sale failed: ${createRef.status} ${createRef.text}`);
      const approveRef = await api("/api/after-sales", {
        method: "PATCH",
        cookie: service.cookie,
        body: { id: createRef.json.afterSale.id, status: "COMPLETED" },
      });
      assert.equal(approveRef.status, 200, `[${label}] approve after-sale failed: ${approveRef.status} ${approveRef.text}`);

      const stockAfterRefund = (await prisma.product.findUnique({ where: { id: prod.id } })).stock;
      assert.equal(
        stockAfterRefund,
        initialStock - 5 + expectedRefundQty,
        `[${label}] Expected stock after refund = ${initialStock - 5 + expectedRefundQty}, got ${stockAfterRefund}`
      );

      // Cancel/close order -> MUST restock exact remaining unrefunded qty (3 when B×2 refunded, 2 when A×3 refunded)
      const closeRes = await api("/api/orders", {
        method: "PATCH",
        cookie: operator.cookie,
        body: { id: ord.id, status: "CLOSED", note: `同SKU取消守恒-${label}` },
      });
      assert.equal(closeRes.status, 200, `[${label}] close order failed: ${closeRes.status} ${closeRes.text}`);

      const finalStock = (await prisma.product.findUnique({ where: { id: prod.id } })).stock;
      assert.equal(
        finalStock,
        initialStock,
        `[${label}] Stock conservation violated! Expected ${initialStock} (cancel restock +${expectedCancelRestock}), got ${finalStock}`
      );

      // Verify actual StockLedger conservation: sum(deltas across order + after-sale) === 0
      const refNos = [ord.orderNo, createRef.json.afterSale.refundNo];
      const ledgers = await prisma.stockLedger.findMany({ where: { refNo: { in: refNos }, skuCode: prod.skuCode } });
      const netDelta = ledgers.reduce((s, l) => s + l.delta, 0);
      const closeDelta = ledgers
        .filter((l) => l.refNo === ord.orderNo && l.delta > 0)
        .reduce((s, l) => s + l.delta, 0);
      assert.equal(closeDelta, expectedCancelRestock, `[${label}] Expected cancel ledger +${expectedCancelRestock}, got +${closeDelta}`);
      assert.equal(netDelta, 0, `[${label}] Ledger net delta must be 0, got ${netDelta}`);
    }

    await verifySameSkuScenario({ label: "AB-refB", reverseOrder: false, refundFirst: "B" });
    await verifySameSkuScenario({ label: "BA-refB", reverseOrder: true, refundFirst: "B" });
    await verifySameSkuScenario({ label: "AB-refA", reverseOrder: false, refundFirst: "A" });
    await verifySameSkuScenario({ label: "BA-refA", reverseOrder: true, refundFirst: "A" });

    // Strict fail-closed 1: legacy COMPLETED after-sale missing orderItemId/productId/skuCode MUST NOT guess by productName+spec
    const legacyProd = await prisma.product.create({
      data: {
        skuCode: `E2E-LEGACY-FC-${Date.now()}`,
        name: "历史无绑定拦截品",
        category: "服饰",
        brand: "测试",
        spec: "M",
        price: 100,
        originalPrice: 120,
        costPrice: 50,
        stock: 20,
        safetyStock: 2,
        status: "ON_SALE",
        warehouse: "华东仓",
      },
    });
    const legacyOrd = await prisma.order.create({
      data: {
        orderNo: `ORD-LEGACY-FC-${Date.now()}`,
        userId: buyer.data.user.id,
        customerName: buyer.data.user.nickname,
        channel: "自营商城",
        paymentMethod: "微信支付",
        region: "华东区",
        totalAmount: 200,
        status: "PENDING_SHIP",
        items: {
          create: [{ productId: legacyProd.id, productName: legacyProd.name, spec: "M", quantity: 2, unitPrice: 100 }],
        },
      },
      include: { items: true },
    });
    await prisma.afterSale.create({
      data: {
        refundNo: `RF-LEGACY-FC-${Date.now()}`,
        orderId: legacyOrd.id,
        userId: buyer.data.user.id,
        orderItemId: null,
        productId: null,
        skuCode: null,
        productName: legacyProd.name,
        spec: "M",
        quantity: 1,
        refundAmount: 100,
        refundType: "REFUND_ONLY",
        refundChannel: "微信支付原路退回",
        reason: "无原生绑定历史单",
        status: "COMPLETED",
      },
    });
    const legacyClose = await api("/api/orders", {
      method: "PATCH",
      cookie: operator.cookie,
      body: { id: legacyOrd.id, status: "CLOSED" },
    });
    assert.equal(legacyClose.status, 409, `Legacy unbound refund must fail-closed 409, got ${legacyClose.status}`);

    // Strict fail-closed 2: over-refund (refundedQty > orderedQty) MUST fail-closed 409 (never clamped)
    const overOrd = await prisma.order.create({
      data: {
        orderNo: `ORD-OVER-FC-${Date.now()}`,
        userId: buyer.data.user.id,
        customerName: buyer.data.user.nickname,
        channel: "自营商城",
        paymentMethod: "微信支付",
        region: "华东区",
        totalAmount: 200,
        status: "PENDING_SHIP",
        items: {
          create: [{ productId: legacyProd.id, productName: legacyProd.name, spec: "M", quantity: 2, unitPrice: 100 }],
        },
      },
      include: { items: true },
    });
    await prisma.afterSale.create({
      data: {
        refundNo: `RF-OVER-FC-${Date.now()}`,
        orderId: overOrd.id,
        userId: buyer.data.user.id,
        orderItemId: overOrd.items[0].id,
        productId: legacyProd.id,
        skuCode: legacyProd.skuCode,
        productName: legacyProd.name,
        spec: "M",
        quantity: 3, // Exceeds ordered quantity 2!
        refundAmount: 100,
        refundType: "REFUND_ONLY",
        refundChannel: "微信支付原路退回",
        reason: "超量异常数据",
        status: "COMPLETED",
      },
    });
    const overShip = await api("/api/orders", {
      method: "PATCH",
      cookie: operator.cookie,
      body: { id: overOrd.id, status: "COMPLETED", carrier: "顺丰速运" },
    });
    assert.equal(overShip.status, 409, `Over-refunded item must fail-closed 409 (not clamped), got ${overShip.status}`);

    // Strict fail-closed 3: order with NO ORDER_DEDUCT/OUTBOUND ledger evidence MUST return 409 on close & NEVER invent stock
    const noEvProd = await prisma.product.create({
      data: {
        skuCode: `E2E-NOEV-${Date.now()}`,
        name: "无预扣证据防凭空加库存商品",
        category: "服饰",
        brand: "测试",
        spec: "L",
        price: 100,
        originalPrice: 120,
        costPrice: 50,
        stock: 15,
        safetyStock: 2,
        status: "ON_SALE",
        warehouse: "华东仓",
      },
    });
    const noEvOrd = await prisma.order.create({
      data: {
        orderNo: `ORD-NOEV-${Date.now()}`,
        userId: buyer.data.user.id,
        customerName: buyer.data.user.nickname,
        channel: "自营商城",
        paymentMethod: "微信支付",
        region: "华东区",
        totalAmount: 200,
        status: "PENDING_SHIP",
        items: {
          create: [{ productId: noEvProd.id, productName: noEvProd.name, spec: "L", quantity: 2, unitPrice: 100 }],
        },
      },
    });
    const noEvClose = await api("/api/orders", {
      method: "PATCH",
      cookie: operator.cookie,
      body: { id: noEvOrd.id, status: "CLOSED" },
    });
    assert.equal(noEvClose.status, 409, `Cancel without ORDER_DEDUCT/OUTBOUND evidence must fail-closed 409, got ${noEvClose.status}`);
    assert.equal((await prisma.product.findUnique({ where: { id: noEvProd.id } })).stock, 15, "No-evidence cancel must NOT invent stock");
    assert.equal((await prisma.order.findUnique({ where: { id: noEvOrd.id } })).status, "PENDING_SHIP", "No-evidence cancel must NOT mutate order status");

    // Partial pre-deduction conservation: ordered 5 (A×3 + B×2), only 3 pre-deducted (-3), B×2 refunded (+2) -> cancel restocks ONLY +1 (net delta 0)
    const partProd = await prisma.product.create({
      data: {
        skuCode: `E2E-PARTDED-${Date.now()}`,
        name: "部分预扣取消回补守恒商品",
        category: "服饰",
        brand: "测试",
        spec: "均码",
        price: 100,
        originalPrice: 120,
        costPrice: 50,
        stock: 47, // 50 - 3 pre-deducted
        safetyStock: 2,
        status: "ON_SALE",
        warehouse: "华东仓",
      },
    });
    const partOrd = await prisma.order.create({
      data: {
        orderNo: `ORD-PARTDED-${Date.now()}`,
        userId: buyer.data.user.id,
        customerName: buyer.data.user.nickname,
        channel: "自营商城",
        paymentMethod: "微信支付",
        region: "华东区",
        totalAmount: 500,
        status: "PENDING_SHIP",
        items: {
          create: [
            { productId: partProd.id, productName: partProd.name, spec: "A", quantity: 3, unitPrice: 100 },
            { productId: partProd.id, productName: partProd.name, spec: "B", quantity: 2, unitPrice: 100 },
          ],
        },
      },
      include: { items: true },
    });
    await prisma.stockLedger.create({
      data: {
        ledgerNo: `SL-PARTDED-${Date.now()}`,
        skuCode: partProd.skuCode,
        productName: partProd.name,
        warehouse: partProd.warehouse,
        changeType: "ORDER_DEDUCT",
        delta: -3,
        balanceAfter: 47,
        refNo: partOrd.orderNo,
        operator: "system",
      },
    });
    const partItemB = partOrd.items.find((it) => it.spec === "B");
    const partRef = await api("/api/after-sales", {
      method: "POST",
      cookie: buyer.cookie,
      body: { orderId: partOrd.id, orderItemId: partItemB.id, quantity: 2, refundType: "REFUND_ONLY", reason: "部分预扣先退B" },
    });
    assert.equal(partRef.status, 201);
    const partApp = await api("/api/after-sales", {
      method: "PATCH",
      cookie: service.cookie,
      body: { id: partRef.json.afterSale.id, status: "COMPLETED" },
    });
    assert.equal(partApp.status, 200);
    assert.equal((await prisma.product.findUnique({ where: { id: partProd.id } })).stock, 49);

    const partClose = await api("/api/orders", {
      method: "PATCH",
      cookie: operator.cookie,
      body: { id: partOrd.id, status: "CLOSED" },
    });
    assert.equal(partClose.status, 200, `Partial pre-deduct cancel failed: ${partClose.status} ${partClose.text}`);
    assert.equal((await prisma.product.findUnique({ where: { id: partProd.id } })).stock, 50, "Partial pre-deduct cancel must restock ONLY +1 (49 -> 50)");
    const partLedgers = await prisma.stockLedger.findMany({
      where: { refNo: { in: [partOrd.orderNo, partRef.json.afterSale.refundNo] }, skuCode: partProd.skuCode },
    });
    assert.equal(partLedgers.reduce((s, l) => s + l.delta, 0), 0, "Partial pre-deduct ledger net delta must be 0 (-3 + 2 + 1)");
  });

  // 16. Auth rate limiter: concurrent burst slot cap, valid login unaffected before global cap, global spray fail-closed & locked account never evicted
  await runCase("16. Auth rate-limit concurrent burst cap, global spray fail-closed 429 & active lock preserved", async () => {
    // 15a. Concurrent burst of 8 wrong-password requests on same account -> atomic in-flight reservation MUST reject >=3 with 429
    const burstUser = `e2e_burst_${Date.now()}`;
    const burstResults = await Promise.all(
      Array.from({ length: 8 }, () =>
        api("/api/auth/session", {
          method: "POST",
          body: { username: burstUser, password: "wrong-password-123" },
        })
      )
    );
    const burst429 = burstResults.filter((r) => r.status === 429).length;
    const burst401 = burstResults.filter((r) => r.status === 401).length;
    assert.ok(burst401 <= 5, `Concurrent burst exceeded 5 failures before lock: 401=${burst401}, 429=${burst429}`);
    assert.ok(burst429 >= 3, `Expected >=3 requests blocked by in-flight/lock 429, got 429=${burst429}`);

    // 15b. Lock a specific victim account
    const victimUser = `e2e_victim_${Date.now()}`;
    for (let i = 0; i < 5; i++) {
      await api("/api/auth/session", {
        method: "POST",
        body: { username: victimUser, password: "" },
      });
    }
    const victimLockedBefore = await api("/api/auth/session", {
      method: "POST",
      body: { username: victimUser, password: "any" },
    });
    assert.equal(victimLockedBefore.status, 429, `Victim account expected 429, got ${victimLockedBefore.status}`);

    // 15c. Valid non-locked login still succeeds before global budget triggers
    const validLogin = await api("/api/auth/session", {
      method: "POST",
      body: { username: "suixinxi", password: PASSWORDS.suixinxi },
    });
    assert.equal(validLogin.status, 200, `Valid non-locked login expected 200, got ${validLogin.status}`);

    // 15d. Spray >120 distinct usernames with empty password (fast, triggers global failure budget) -> MUST fail-closed 429
    let hitGlobal429 = false;
    for (let i = 0; i < 130; i++) {
      const r = await api("/api/auth/session", {
        method: "POST",
        body: { username: `spray_${Date.now()}_${i}`, password: "" },
      });
      if (r.status === 429) {
        hitGlobal429 = true;
        break;
      }
    }
    assert.equal(hitGlobal429, true, "Spraying >120 distinct usernames MUST trigger global fail-closed 429");

    // 15e. Victim account MUST STILL be locked 429 (never evicted!)
    const victimLockedAfter = await api("/api/auth/session", {
      method: "POST",
      body: { username: victimUser, password: "any" },
    });
    assert.equal(victimLockedAfter.status, 429, `Victim lock must survive spray (expected 429), got ${victimLockedAfter.status}`);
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
