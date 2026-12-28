"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export interface CartItem {
  productId: string;
  skuCode: string;
  name: string;
  category: string;
  spec: string;
  price: number;
  originalPrice: number;
  stock: number;
  imageEmoji: string;
  quantity: number;
  selected: boolean;
  unavailable?: boolean;
  unavailableReason?: string;
}

export interface AddToCartPayload {
  productId: string;
  skuCode: string;
  name: string;
  category: string;
  spec: string;
  price: number;
  originalPrice: number;
  stock: number;
  imageEmoji: string;
  quantity?: number;
}

export interface ProductAvailabilityInfo {
  exists: boolean;
  status: string;
  stock: number;
  price: number;
  originalPrice?: number;
  spec?: string;
  available: boolean;
  reason?: string;
}

interface CartContextValue {
  items: CartItem[];
  hydrated: boolean;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  checkoutLocked: boolean;
  setCheckoutLocked: (locked: boolean) => void;
  totalCount: number;
  unavailableCount: number;
  selectedItems: CartItem[];
  selectedCount: number;
  selectedSubtotal: number;
  selectedOriginalSubtotal: number;
  addItem: (payload: AddToCartPayload) => { ok: boolean; message: string };
  updateQuantity: (productId: string, quantity: number) => void;
  removeItem: (productId: string) => void;
  removeUnavailableItems: () => void;
  toggleSelect: (productId: string) => void;
  toggleSelectAll: (selected: boolean) => void;
  reconcileCheckedOutItems: (submitted: Array<{ productId: string; quantity: number }>) => void;
  clearSelected: () => void;
  clearAll: () => void;
  syncProductStocks: (stockMap: Record<string, { stock: number; price?: number }>) => void;
  syncCartAvailability: (availabilityMap: Record<string, ProductAvailabilityInfo>) => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

const STORAGE_KEY = "smart-commerce-store-cart-v1";
export const MAX_CART_ITEM_QTY = 999;

export function getMaxPurchasableQty(stock: number): number {
  if (!Number.isFinite(stock) || stock <= 0) return 0;
  return Math.min(Math.floor(stock), MAX_CART_ITEM_QTY);
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [checkoutLocked, setCheckoutLocked] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = parsed
            .filter(
              (it) =>
                it &&
                typeof it.productId === "string" &&
                typeof it.name === "string" &&
                typeof it.price === "number" &&
                typeof it.quantity === "number" &&
                it.quantity > 0
            )
            .map((it) => {
              const cap =
                typeof it.stock === "number" && it.stock > 0
                  ? getMaxPurchasableQty(it.stock)
                  : MAX_CART_ITEM_QTY;
              return {
                ...it,
                quantity: Math.max(1, Math.min(cap, Math.floor(it.quantity))),
              };
            });
          setItems(valid);
        }
      }
    } catch {
      // ignore corrupted storage
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // ignore quota errors
    }
  }, [items, hydrated]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 2600);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const addItem = useCallback(
    (payload: AddToCartPayload): { ok: boolean; message: string } => {
      if (checkoutLocked) {
        showToast("订单正在提交中，请稍后再修改购物车");
        return { ok: false, message: "订单正在提交中" };
      }
      const maxQty = getMaxPurchasableQty(payload.stock);
      if (maxQty <= 0) {
        showToast("该商品当前已售罄");
        return { ok: false, message: "该商品当前已售罄" };
      }
      const addQty = Math.max(1, Math.floor(payload.quantity || 1));

      let result = { ok: true, message: `已将「${payload.name}」加入购物车` };
      setItems((prev) => {
        const idx = prev.findIndex((i) => i.productId === payload.productId);
        if (idx >= 0) {
          const existing = prev[idx];
          const requestedTotal = existing.quantity + addQty;
          const nextQty = Math.min(maxQty, requestedTotal);
          if (requestedTotal > maxQty) {
            result = {
              ok: true,
              message:
                maxQty >= MAX_CART_ITEM_QTY && payload.stock > MAX_CART_ITEM_QTY
                  ? `单品单次最多购买 ${MAX_CART_ITEM_QTY} 件，已自动调整至上限`
                  : `已更新数量至当前最大可售库存（${maxQty} 件）`,
            };
          }
          const copy = [...prev];
          copy[idx] = {
            ...existing,
            spec: payload.spec,
            price: payload.price,
            originalPrice: payload.originalPrice,
            stock: payload.stock,
            quantity: nextQty,
            selected: true,
            unavailable: false,
            unavailableReason: undefined,
          };
          return copy;
        }
        if (addQty > maxQty) {
          result = {
            ok: true,
            message:
              maxQty >= MAX_CART_ITEM_QTY && payload.stock > MAX_CART_ITEM_QTY
                ? `单品单次最多购买 ${MAX_CART_ITEM_QTY} 件，已自动调整至上限`
                : `已按当前最大可售库存（${maxQty} 件）加入购物车`,
          };
        }
        return [
          {
            productId: payload.productId,
            skuCode: payload.skuCode,
            name: payload.name,
            category: payload.category,
            spec: payload.spec,
            price: payload.price,
            originalPrice: payload.originalPrice,
            stock: payload.stock,
            imageEmoji: payload.imageEmoji,
            quantity: Math.min(maxQty, addQty),
            selected: true,
            unavailable: false,
          },
          ...prev,
        ];
      });
      showToast(result.message);
      return result;
    },
    [checkoutLocked, showToast]
  );

  const updateQuantity = useCallback(
    (productId: string, quantity: number) => {
      if (checkoutLocked) return;
      setItems((prev) =>
        prev.map((item) => {
          if (item.productId !== productId || item.unavailable || item.stock <= 0) return item;
          const maxQty = Math.max(1, getMaxPurchasableQty(item.stock));
          const clamped = Math.max(1, Math.min(maxQty, Math.floor(quantity) || 1));
          return { ...item, quantity: clamped };
        })
      );
    },
    [checkoutLocked]
  );

  const removeItem = useCallback(
    (productId: string) => {
      if (checkoutLocked) return;
      setItems((prev) => prev.filter((item) => item.productId !== productId));
    },
    [checkoutLocked]
  );

  const removeUnavailableItems = useCallback(() => {
    if (checkoutLocked) return;
    setItems((prev) => prev.filter((item) => !item.unavailable && item.stock > 0));
    showToast("已清理全部失效/下架商品");
  }, [checkoutLocked, showToast]);

  const toggleSelect = useCallback(
    (productId: string) => {
      if (checkoutLocked) return;
      setItems((prev) =>
        prev.map((item) => {
          if (item.productId !== productId) return item;
          if (item.unavailable || item.stock <= 0) return { ...item, selected: false };
          return { ...item, selected: !item.selected };
        })
      );
    },
    [checkoutLocked]
  );

  const toggleSelectAll = useCallback(
    (selected: boolean) => {
      if (checkoutLocked) return;
      setItems((prev) =>
        prev.map((item) =>
          item.unavailable || item.stock <= 0 ? { ...item, selected: false } : { ...item, selected }
        )
      );
    },
    [checkoutLocked]
  );

  /**
   * 结算成功后仅按本次提交快照精确核销对应商品与数量，
   * 绝不误删结算期间新勾选或未参与本次结算的其他商品。
   */
  const reconcileCheckedOutItems = useCallback(
    (submitted: Array<{ productId: string; quantity: number }>) => {
      const submittedMap = new Map<string, number>();
      for (const s of submitted) {
        submittedMap.set(s.productId, (submittedMap.get(s.productId) || 0) + s.quantity);
      }
      setItems((prev) => {
        const next: CartItem[] = [];
        for (const item of prev) {
          const orderedQty = submittedMap.get(item.productId);
          if (!orderedQty) {
            next.push(item);
            continue;
          }
          const remaining = item.quantity - orderedQty;
          if (remaining > 0) {
            next.push({ ...item, quantity: remaining });
          }
        }
        return next;
      });
    },
    []
  );

  const clearSelected = useCallback(() => {
    if (checkoutLocked) return;
    setItems((prev) => prev.filter((item) => !item.selected));
  }, [checkoutLocked]);

  const clearAll = useCallback(() => {
    if (checkoutLocked) return;
    setItems([]);
  }, [checkoutLocked]);

  const syncProductStocks = useCallback(
    (stockMap: Record<string, { stock: number; price?: number }>) => {
      setItems((prev) =>
        prev.map((item) => {
          const info = stockMap[item.productId];
          if (!info) return item;
          const nextStock = Math.max(0, info.stock);
          const maxQty = getMaxPurchasableQty(nextStock);
          const nextQty = maxQty > 0 ? Math.min(item.quantity, maxQty) : item.quantity;
          return {
            ...item,
            stock: nextStock,
            price: info.price !== undefined ? info.price : item.price,
            quantity: nextQty,
            unavailable: nextStock <= 0,
            unavailableReason: nextStock <= 0 ? "商品已售罄" : undefined,
            selected: nextStock > 0 ? item.selected : false,
          };
        })
      );
    },
    []
  );

  /**
   * 显式对账购物车中每件商品的最新在售状态、库存、价格与规格：
   * 下架/删除/售罄商品自动标记不可购并取消勾选，避免单件过期商品阻断全单结算。
   */
  const syncCartAvailability = useCallback(
    (availabilityMap: Record<string, ProductAvailabilityInfo>) => {
      setItems((prev) =>
        prev.map((item) => {
          const info = availabilityMap[item.productId];
          if (!info) return item;
          if (!info.available) {
            return {
              ...item,
              stock: 0,
              selected: false,
              unavailable: true,
              unavailableReason: info.reason || "商品已下架或售罄",
            };
          }
          return {
            ...item,
            stock: info.stock,
            price: info.price,
            originalPrice:
              info.originalPrice !== undefined ? info.originalPrice : item.originalPrice,
            spec: info.spec || item.spec,
            quantity: Math.min(item.quantity, Math.max(1, getMaxPurchasableQty(info.stock))),
            unavailable: false,
            unavailableReason: undefined,
          };
        })
      );
    },
    []
  );

  const value = useMemo<CartContextValue>(() => {
    const availableItems = items.filter((i) => !i.unavailable && i.stock > 0);
    const unavailableCount = items.length - availableItems.length;
    const totalCount = availableItems.reduce((sum, i) => sum + i.quantity, 0);
    const selectedItems = availableItems.filter((i) => i.selected);
    const selectedCount = selectedItems.reduce((sum, i) => sum + i.quantity, 0);
    const selectedSubtotal = Number(
      selectedItems.reduce((sum, i) => sum + i.price * i.quantity, 0).toFixed(2)
    );
    const selectedOriginalSubtotal = Number(
      selectedItems.reduce((sum, i) => sum + Math.max(i.originalPrice, i.price) * i.quantity, 0).toFixed(2)
    );

    return {
      items,
      hydrated,
      drawerOpen,
      setDrawerOpen,
      checkoutLocked,
      setCheckoutLocked,
      totalCount,
      unavailableCount,
      selectedItems,
      selectedCount,
      selectedSubtotal,
      selectedOriginalSubtotal,
      addItem,
      updateQuantity,
      removeItem,
      removeUnavailableItems,
      toggleSelect,
      toggleSelectAll,
      reconcileCheckedOutItems,
      clearSelected,
      clearAll,
      syncProductStocks,
      syncCartAvailability,
      toastMessage,
      showToast,
    };
  }, [
    items,
    hydrated,
    drawerOpen,
    checkoutLocked,
    addItem,
    updateQuantity,
    removeItem,
    removeUnavailableItems,
    toggleSelect,
    toggleSelectAll,
    reconcileCheckedOutItems,
    clearSelected,
    clearAll,
    syncProductStocks,
    syncCartAvailability,
    toastMessage,
    showToast,
  ]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error("useCart must be used within CartProvider");
  }
  return ctx;
}
