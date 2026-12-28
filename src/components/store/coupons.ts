export interface StoreCoupon {
  code: string;
  label: string;
  description: string;
  minSpend: number;
  discount: number;
}

export const STORE_COUPONS: StoreCoupon[] = [
  {
    code: "NEW20",
    label: "满 ¥199 减 ¥20",
    description: "新人专享无门槛叠加券",
    minSpend: 199,
    discount: 20,
  },
  {
    code: "VIP50",
    label: "满 ¥399 减 ¥50",
    description: "双旦会员专享满减券",
    minSpend: 399,
    discount: 50,
  },
  {
    code: "FEST80",
    label: "满 ¥599 减 ¥80",
    description: "年终大促满额立减券",
    minSpend: 599,
    discount: 80,
  },
];

export function calculateCouponDiscount(
  subtotal: number,
  couponCode?: string | null
): { coupon: StoreCoupon | null; discountAmount: number; error?: string } {
  if (!couponCode || !couponCode.trim()) {
    return { coupon: null, discountAmount: 0 };
  }
  const normalized = couponCode.trim().toUpperCase();
  const coupon = STORE_COUPONS.find((c) => c.code === normalized) || null;
  if (!coupon) {
    return { coupon: null, discountAmount: 0, error: "优惠券码无效" };
  }
  if (subtotal < coupon.minSpend) {
    return {
      coupon: null,
      discountAmount: 0,
      error: `优惠券【${coupon.label}】需满 ¥${coupon.minSpend} 可用`,
    };
  }
  return { coupon, discountAmount: coupon.discount };
}
