import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("正在初始化 Smart Commerce ERP 全量演示数据...");

  await prisma.review.deleteMany();
  await prisma.afterSale.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.purchaseOrder.deleteMany();
  await prisma.supplier.deleteMany();
  await prisma.warehouseBin.deleteMany();
  await prisma.stockLedger.deleteMany();
  await prisma.warehouseTask.deleteMany();
  await prisma.budgetItem.deleteMany();
  await prisma.campaign.deleteMany();
  await prisma.activityLog.deleteMany();
  await prisma.product.deleteMany();
  await prisma.category.deleteMany();
  await prisma.brand.deleteMany();
  await prisma.role.deleteMany();
  await prisma.user.deleteMany();

  // 1. 角色
  await prisma.role.createMany({
    data: [
      { roleName: "超级管理员", roleKey: "ADMIN", description: "拥有平台全模块及系统配置权限", permissions: "all:*", status: "ACTIVE" },
      { roleName: "电商运营", roleKey: "OPERATOR", description: "负责商品上下架、订单管理、内容运营与评价回复", permissions: "dashboard:view,catalog:*,trade:*,content:*", status: "ACTIVE" },
      { roleName: "仓库管理员", roleKey: "WAREHOUSE", description: "负责库存管理、发货出库、库存流水与采购验收", permissions: "dashboard:view,warehouse:*,procurement:receive", status: "ACTIVE" },
      { roleName: "电商客服", roleKey: "SERVICE", description: "负责会员维护、订单查询与售后退款初审", permissions: "dashboard:view,trade:member,trade:aftersale,trade:review", status: "ACTIVE" },
    ],
  });

  // 2. 用户（管理员 + 员工 + C 端会员）
  const operator = await prisma.user.create({
    data: { username: "suixinxi", nickname: "随心系", email: "admin@smartcommerce.local", role: "ADMIN", region: "华东区" },
  });
  await prisma.user.createMany({
    data: [
      { username: "ops_lin", nickname: "林运营", email: "ops@smartcommerce.local", role: "OPERATOR", region: "华东区" },
      { username: "wh_chen", nickname: "陈仓管", email: "wh@smartcommerce.local", role: "WAREHOUSE", region: "华南区" },
      { username: "cs_zhao", nickname: "赵客服", email: "cs@smartcommerce.local", role: "SERVICE", region: "华北区" },
    ],
  });

  const buyers = await Promise.all([
    prisma.user.create({ data: { username: "qingning", nickname: "青柠气泡水", email: "qingning@example.com", role: "BUYER", region: "华东区" } }),
    prisma.user.create({ data: { username: "orange_cat", nickname: "小橘猫打盹", email: "cat@example.com", role: "BUYER", region: "华南区" } }),
    prisma.user.create({ data: { username: "wanfeng", nickname: "晚风读诗句", email: "wanfeng@example.com", role: "BUYER", region: "华北区" } }),
    prisma.user.create({ data: { username: "cheese_moon", nickname: "芝士焗月亮", email: "cheese@example.com", role: "BUYER", region: "西南区" } }),
    prisma.user.create({ data: { username: "yunbian", nickname: "云边存星光", email: "yunbian@example.com", role: "BUYER", region: "华东区" } }),
  ]);

  // 3. 商品分类
  await prisma.category.createMany({
    data: [
      { name: "鞋靴", code: "CAT-SHOES", parentName: "服饰鞋包", sortOrder: 1, status: "ACTIVE" },
      { name: "男装", code: "CAT-MENS", parentName: "服饰鞋包", sortOrder: 2, status: "ACTIVE" },
      { name: "女装", code: "CAT-WOMENS", parentName: "服饰鞋包", sortOrder: 3, status: "ACTIVE" },
      { name: "运动户外", code: "CAT-SPORTS", parentName: "运动健康", sortOrder: 4, status: "ACTIVE" },
      { name: "数码配件", code: "CAT-DIGITAL", parentName: "3C 数码", sortOrder: 5, status: "ACTIVE" },
      { name: "箱包配饰", code: "CAT-BAGS", parentName: "服饰鞋包", sortOrder: 6, status: "ACTIVE" },
    ],
  });

  // 4. 品牌管理
  await prisma.brand.createMany({
    data: [
      { name: "智联优品", logoEmoji: "✨", origin: "上海", description: "主打高性价比通勤鞋服与极简生活好物", status: "ACTIVE" },
      { name: "森野工坊", logoEmoji: "🌲", origin: "杭州", description: "复古工装与天然棉麻设计师品牌", status: "ACTIVE" },
      { name: "疾风运动", logoEmoji: "⚡", origin: "厦门", description: "轻量缓震跑步鞋与专业户外装备", status: "ACTIVE" },
      { name: "声境声学", logoEmoji: "🎧", origin: "深圳", description: "主动降噪音频与桌搭外设品牌", status: "ACTIVE" },
    ],
  });

  // 5. 商品
  const products = await Promise.all([
    prisma.product.create({
      data: {
        skuCode: "PROD20251005001", name: "复古擦色小皮鞋", category: "鞋靴", brand: "智联优品", spec: "白色/40码",
        warehouse: "主仓库", price: 139, originalPrice: 219, costPrice: 68, stock: 1250, safetyStock: 800,
        totalSales: 13457, status: "ON_SALE", imageEmoji: "👞", description: "头层软牛皮手工擦色工艺，防滑橡胶厚底，通勤百搭不累脚。",
      },
    }),
    prisma.product.create({
      data: {
        skuCode: "PROD20265115525", name: "斜纹棉复古工装夹克", category: "男装", brand: "森野工坊", spec: "米白/L码",
        warehouse: "成品仓", price: 158, originalPrice: 259, costPrice: 82, stock: 620, safetyStock: 1000,
        totalSales: 9840, status: "ON_SALE", imageEmoji: "🧥", description: "重磅纯棉斜纹面料，水洗做旧质感，多口袋立体剪裁。",
      },
    }),
    prisma.product.create({
      data: {
        skuCode: "PROD20251005003", name: "飞织透气缓震运动鞋", category: "运动户外", brand: "疾风运动", spec: "白色/40码",
        warehouse: "主仓库", price: 108, originalPrice: 189, costPrice: 54, stock: 3280, safetyStock: 2000,
        totalSales: 15620, status: "ON_SALE", imageEmoji: "👟", description: "一体飞织透气鞋面搭配高弹缓震中底，轻量回弹适合日常慢跑。",
      },
    }),
    prisma.product.create({
      data: {
        skuCode: "PROD20251005004", name: "高弹显瘦烟管牛仔裤", category: "女装", brand: "智联优品", spec: "蓝色/M码",
        warehouse: "成品仓", price: 142, originalPrice: 228, costPrice: 65, stock: 215, safetyStock: 300,
        totalSales: 7320, status: "ON_SALE", imageEmoji: "👖", description: "高腰微弹牛仔面料，修饰腿型不紧绷，四季实穿款。",
      },
    }),
    prisma.product.create({
      data: {
        skuCode: "PROD20251005005", name: "收腰系带亚麻衬衫裙", category: "女装", brand: "森野工坊", spec: "白色/L码",
        warehouse: "成品仓", price: 139, originalPrice: 239, costPrice: 62, stock: 850, safetyStock: 1500,
        totalSales: 6210, status: "ON_SALE", imageEmoji: "👗", description: "天然棉麻混纺亲肤透气，可拆卸腰带设计勾勒轻盈身姿。",
      },
    }),
    prisma.product.create({
      data: {
        skuCode: "PROD20251005006", name: "极简降噪蓝牙头戴耳机", category: "数码配件", brand: "声境声学", spec: "雾霾蓝/标准版",
        warehouse: "主仓库", price: 299, originalPrice: 399, costPrice: 145, stock: 95, safetyStock: 200,
        totalSales: 4890, status: "ON_SALE", imageEmoji: "🎧", description: "42dB 混合主动降噪，60 小时超长续航，蛋白皮耳罩久戴不压耳。",
      },
    }),
    prisma.product.create({
      data: {
        skuCode: "PROD20251005007", name: "轻量级铝合金机械键盘", category: "数码配件", brand: "声境声学", spec: "阳极银/87键",
        warehouse: "主仓库", price: 459, originalPrice: 599, costPrice: 230, stock: 420, safetyStock: 150,
        totalSales: 3120, status: "PENDING_AUDIT", imageEmoji: "⌨️", description: "CNC 阳极氧化铝机身，Gasket 结构，三模热插拔支持 Mac/Win。",
      },
    }),
    prisma.product.create({
      data: {
        skuCode: "PROD20251005008", name: "大容量防泼水通勤双肩包", category: "箱包配饰", brand: "智联优品", spec: "曜石黑/16寸",
        warehouse: "辅材仓", price: 189, originalPrice: 269, costPrice: 88, stock: 0, safetyStock: 120,
        totalSales: 5410, status: "OFF_SALE", imageEmoji: "🎒", description: "独立加厚电脑隔层，防泼水牛津布，减负蜂窝背垫设计。",
      },
    }),
  ]);

  // 6. 销售订单（包含实际创建的商品明细及 SKU，供初始售后单建立稳定绑定）
  const orderItemsInclude = {
    items: {
      include: {
        product: { select: { skuCode: true } },
      },
    },
  } as const;

  const order1 = await prisma.order.create({
    data: {
      orderNo: "XL-20261228-03821", userId: buyers[0].id, customerName: buyers[0].nickname,
      region: "华东区", channel: "线上商城", paymentMethod: "微信支付", totalAmount: 139,
      status: "COMPLETED", salesRep: "线上自营", carrier: "顺丰速运", trackingNo: "SF14892038123",
      items: { create: [{ productId: products[0].id, productName: products[0].name, spec: products[0].spec, unitPrice: 139, quantity: 1 }] },
    },
    include: orderItemsInclude,
  });
  const order2 = await prisma.order.create({
    data: {
      orderNo: "XL-20261228-04514", userId: buyers[1].id, customerName: buyers[1].nickname,
      region: "华南区", channel: "移动端", paymentMethod: "支付宝", totalAmount: 158,
      status: "PENDING_SHIP", salesRep: "线上自营",
      items: { create: [{ productId: products[1].id, productName: products[1].name, spec: products[1].spec, unitPrice: 158, quantity: 1 }] },
    },
    include: orderItemsInclude,
  });
  const order3 = await prisma.order.create({
    data: {
      orderNo: "XL-20261227-01494", userId: buyers[2].id, customerName: buyers[2].nickname,
      region: "华北区", channel: "线上商城", paymentMethod: "微信支付", totalAmount: 108,
      status: "COMPLETED", salesRep: "线上自营", carrier: "京东物流", trackingNo: "JD00981273411",
      items: { create: [{ productId: products[2].id, productName: products[2].name, spec: products[2].spec, unitPrice: 108, quantity: 1 }] },
    },
    include: orderItemsInclude,
  });
  const order4 = await prisma.order.create({
    data: {
      orderNo: "SO-20261228-001", userId: buyers[3].id, customerName: "深圳市华瑞科技有限公司",
      region: "华南区", channel: "合作渠道", paymentMethod: "银行卡", totalAmount: 125600,
      status: "PENDING_AUDIT", salesRep: "张三",
      items: { create: [{ productId: products[5].id, productName: products[5].name, spec: products[5].spec, unitPrice: 299, quantity: 420 }] },
    },
    include: orderItemsInclude,
  });
  await prisma.order.create({
    data: {
      orderNo: "SO-20261228-002", userId: buyers[4].id, customerName: "东莞市宏达电子有限公司",
      region: "华东区", channel: "线下门店", paymentMethod: "银行卡", totalAmount: 89750,
      status: "PENDING_SHIP", salesRep: "李四",
      items: { create: [{ productId: products[1].id, productName: products[1].name, spec: products[1].spec, unitPrice: 158, quantity: 568 }] },
    },
  });

  // 7. 售后退款（严格绑定真实订单商品行的 orderItemId / productId / skuCode）
  const bindSeedAfterSaleItem = (
    order: typeof order1,
    expectedProduct: (typeof products)[number],
    refundQty: number,
    refundAmount: number
  ) => {
    const matched = order.items.find(
      (it) =>
        it.productId === expectedProduct.id &&
        it.product.skuCode === expectedProduct.skuCode &&
        it.productName === expectedProduct.name &&
        it.spec === expectedProduct.spec
    );
    if (!matched) {
      throw new Error(
        `种子数据校验失败：订单 ${order.orderNo} 未找到匹配 SKU(${expectedProduct.skuCode}) 的商品行`
      );
    }
    if (refundQty <= 0 || refundQty > matched.quantity) {
      throw new Error(
        `种子数据校验失败：订单 ${order.orderNo} 售后数量 ${refundQty} 超出下单数量 ${matched.quantity}`
      );
    }
    if (refundAmount <= 0 || refundAmount > order.totalAmount) {
      throw new Error(
        `种子数据校验失败：订单 ${order.orderNo} 售后金额 ${refundAmount} 超出订单总额 ${order.totalAmount}`
      );
    }
    return {
      orderId: order.id,
      userId: order.userId,
      orderItemId: matched.id,
      productId: matched.productId,
      skuCode: matched.product.skuCode,
      productName: matched.productName,
      spec: matched.spec,
      quantity: refundQty,
      refundAmount,
    };
  };

  await prisma.afterSale.createMany({
    data: [
      {
        refundNo: "RF-20261228-001",
        ...bindSeedAfterSaleItem(order1, products[0], 1, 139),
        refundType: "RETURN_REFUND",
        refundChannel: "微信原路退回",
        reason: "尺码偏小半码，希望退货重拍",
        status: "PENDING",
      },
      {
        refundNo: "RF-20261228-002",
        ...bindSeedAfterSaleItem(order2, products[1], 1, 158),
        refundType: "REFUND_ONLY",
        refundChannel: "支付宝原路退回",
        reason: "未发货前多拍了一件",
        status: "PENDING",
      },
      {
        refundNo: "RF-20261227-003",
        ...bindSeedAfterSaleItem(order3, products[2], 1, 108),
        refundType: "REFUND_ONLY",
        refundChannel: "微信原路退回",
        reason: "活动价差退补",
        status: "COMPLETED",
      },
      {
        refundNo: "RF-20261226-004",
        ...bindSeedAfterSaleItem(order4, products[5], 2, 598),
        refundType: "RETURN_REFUND",
        refundChannel: "对公账户退回",
        reason: "外包装物流挤压破损",
        status: "REJECTED",
      },
    ],
  });

  // 8. 供应商与采购单
  const suppliers = await Promise.all([
    prisma.supplier.create({ data: { name: "华东科技有限公司", category: "电子元器件", rating: 98.5, onTimeRate: 98.2, contactName: "陈经理", contactPhone: "138-0011-2233" } }),
    prisma.supplier.create({ data: { name: "深圳市精工服饰供应链", category: "成衣面料", rating: 96.2, onTimeRate: 96.8, contactName: "林总监", contactPhone: "139-2233-4455" } }),
    prisma.supplier.create({ data: { name: "东莞市宏达鞋业制造厂", category: "鞋靴代工", rating: 94.1, onTimeRate: 95.4, contactName: "周厂长", contactPhone: "137-5566-7788" } }),
    prisma.supplier.create({ data: { name: "苏州联创包装实业", category: "包装材料", rating: 92.3, onTimeRate: 94.0, contactName: "吴主管", contactPhone: "136-8899-0011" } }),
  ]);

  await prisma.purchaseOrder.createMany({
    data: [
      { poNo: "PO-20261228-001", supplierId: suppliers[0].id, materialName: "蓝牙降噪主控芯片 QCC-3084", category: "电子元器件", quantity: 1000, unit: "pcs", amount: 125600, expectedDate: "2027-01-05", status: "PENDING_AUDIT" },
      { poNo: "PO-20261228-002", supplierId: suppliers[1].id, materialName: "重磅纯棉斜纹工装面料", category: "成衣面料", quantity: 5000, unit: "米", amount: 78500, expectedDate: "2027-01-03", status: "PURCHASING" },
      { poNo: "PO-20261227-006", supplierId: suppliers[2].id, materialName: "头层擦色牛皮鞋面半成品", category: "鞋靴代工", quantity: 3000, unit: "双", amount: 96000, expectedDate: "2026-12-31", status: "ARRIVED" },
      { poNo: "PO-20261225-015", supplierId: suppliers[3].id, materialName: "加厚环保瓦楞快递箱", category: "包装材料", quantity: 10000, unit: "个", amount: 18500, expectedDate: "2026-12-28", status: "COMPLETED" },
    ],
  });

  // 9. 仓库库位热力图与库存流水
  const zones = ["A区", "B区", "C区", "D区", "E区"];
  const heatMatrix = [
    [92, 48, 35, 18, 22, 65, 58, 30, 82, 74],
    [45, 76, 38, 16, 42, 88, 61, 28, 34, 46],
    [32, 35, 78, 52, 24, 62, 72, 41, 19, 36],
    [54, 44, 68, 70, 91, 95, 79, 55, 42, 84],
    [41, 29, 47, 83, 64, 52, 88, 76, 39, 33],
  ];
  const binRecords = [];
  for (let zi = 0; zi < zones.length; zi++) {
    for (let slot = 1; slot <= 10; slot++) {
      binRecords.push({ warehouse: "主仓库", zone: zones[zi], slot, utilization: heatMatrix[zi][slot - 1], skuCount: Math.max(4, Math.round(heatMatrix[zi][slot - 1] / 4)) });
    }
  }
  await prisma.warehouseBin.createMany({ data: binRecords });

  await prisma.stockLedger.createMany({
    data: [
      { ledgerNo: "SL-20261228-001", skuCode: "PROD20251005001", productName: "复古擦色小皮鞋", warehouse: "主仓库", changeType: "INBOUND", delta: 300, balanceAfter: 1250, refNo: "PO-20261227-006", operator: "陈仓管" },
      { ledgerNo: "SL-20261228-002", skuCode: "PROD20265115525", productName: "斜纹棉复古工装夹克", warehouse: "成品仓", changeType: "ORDER_DEDUCT", delta: -1, balanceAfter: 620, refNo: "XL-20261228-04514", operator: "系统自动" },
      { ledgerNo: "SL-20261227-003", skuCode: "PROD20251005006", productName: "极简降噪蓝牙头戴耳机", warehouse: "主仓库", changeType: "OUTBOUND", delta: -45, balanceAfter: 95, refNo: "XSCK-20261227-011", operator: "陈仓管" },
      { ledgerNo: "SL-20261226-004", skuCode: "PROD20251005003", productName: "飞织透气缓震运动鞋", warehouse: "主仓库", changeType: "ADJUST", delta: 120, balanceAfter: 3280, refNo: "KCPD-20261226-002", operator: "随心系" },
    ],
  });

  await prisma.warehouseTask.createMany({
    data: [
      { taskNo: "XSCK-20261228-001", type: "OUTBOUND", partnerName: "华东科技有限公司", priority: "高", status: "待分拣", plannedTime: "今天 10:00" },
      { taskNo: "XSCK-20261228-002", type: "OUTBOUND", partnerName: "华南贸易有限公司", priority: "中", status: "拣货中", plannedTime: "今天 14:00" },
      { taskNo: "CGRK-20261228-004", type: "INBOUND", partnerName: "东莞市宏达鞋业制造厂", priority: "中", status: "待质检", plannedTime: "明天 09:00" },
      { taskNo: "KCPD-20261228-005", type: "STOCKTAKE", partnerName: "成品仓 B区月度盘点", priority: "低", status: "进行中", plannedTime: "明天 11:00" },
    ],
  });

  // 10. 财务预算、营销与评价
  await prisma.budgetItem.createMany({
    data: [
      { subject: "营业收入", budgetAmt: 3000.0, actualAmt: 3268.88, yoyPercent: 18.42, momPercent: 10.81 },
      { subject: "营业成本", budgetAmt: 2160.0, actualAmt: 2333.15, yoyPercent: 16.75, momPercent: 9.32 },
      { subject: "毛利", budgetAmt: 840.0, actualAmt: 935.73, yoyPercent: 21.91, momPercent: 13.45 },
      { subject: "销售费用", budgetAmt: 210.0, actualAmt: 186.52, yoyPercent: 4.32, momPercent: -6.75 },
      { subject: "管理费用", budgetAmt: 180.0, actualAmt: 172.64, yoyPercent: -2.18, momPercent: -3.42 },
      { subject: "财务费用", budgetAmt: 30.0, actualAmt: 28.17, yoyPercent: -7.88, momPercent: -4.21 },
      { subject: "净利润", budgetAmt: 420.0, actualAmt: 548.2, yoyPercent: 35.67, momPercent: 22.15 },
    ],
  });

  await prisma.campaign.createMany({
    data: [
      { name: "年终双旦大促活动", dateRange: "2026-12-20 ~ 2027-01-03", progress: 78, status: "进行中", budget: 180000 },
      { name: "VIP 会员体系升级", dateRange: "2026-12-01 ~ 2027-01-15", progress: 45, status: "进行中", budget: 95000 },
      { name: "AI 智能导购上线推广", dateRange: "2026-12-15 ~ 2027-01-10", progress: 90, status: "进行中", budget: 60000 },
      { name: "秋季新品清仓特惠", dateRange: "2026-11-01 ~ 2026-12-10", progress: 100, status: "已完成", budget: 120000 },
    ],
  });

  await prisma.review.createMany({
    data: [
      { productId: products[0].id, userId: buyers[0].id, rating: 5, content: "皮质很软，上脚显气质，发货速度也非常快！", reply: "感谢您的认可，期待再次光临！" },
      { productId: products[1].id, userId: buyers[1].id, rating: 4, content: "版型挺括很百搭，就是 L 码对我来说稍微宽松一点点。" },
      { productId: products[5].id, userId: buyers[2].id, rating: 5, content: "降噪效果超出预期，通勤地铁里戴着非常安静。" },
    ],
  });

  await prisma.activityLog.createMany({
    data: [
      { type: "ORDER", title: "销售订单已审核", detail: "订单号: SO-20261228-001 已进入待审批队列", timeLabel: "今天 09:20" },
      { type: "PURCHASE", title: "采购入库完成", detail: "采购订单 PO-20261227-006 部分验收入库", timeLabel: "今天 08:50" },
      { type: "STOCK", title: "库存预警通知", detail: "商品【极简降噪蓝牙头戴耳机】库存 95 低于安全线 200", timeLabel: "昨天 17:30" },
      { type: "FINANCE", title: "收款单已核销", detail: "收款单 SK-20261227-001 已完成财务对账核销", timeLabel: "昨天 16:45" },
      { type: "SYSTEM", title: "AI 智能助手已就绪", detail: `欢迎 ${operator.nickname}，可随时向智能助手查询经营数据`, timeLabel: "昨天 10:15" },
    ],
  });

  console.log("Smart Commerce ERP 全量演示数据写入完成！");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
