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

interface CartContextValue {
  items: CartItem[];
  hydrated: boolean;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  totalCount: number;
  selectedItems: CartItem[];
  selectedCount: number;
  selectedSubtotal: number;
  selectedOriginalSubtotal: number;
  addItem: (payload: AddToCartPayload) => { ok: boolean; message: string };
  updateQuantity: (productId: string, quantity: number) => void;
  removeItem: (productId: string) => void;
  toggleSelect: (productId: string) => void;
  toggleSelectAll: (selected: boolean) => void;
  clearSelected: () => void;
  clearAll: () => void;
  syncProductStocks: (stockMap: Record<string, { stock: number; price?: number }>) => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

const STORAGE_KEY = "smart-commerce-store-cart-v1";

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(
            (it) =>
              it &&
              typeof it.productId === "string" &&
              typeof it.name === "string" &&
              typeof it.price === "number" &&
              typeof it.quantity === "number" &&
              it.quantity > 0
          );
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
      const addQty = Math.max(1, Math.floor(payload.quantity || 1));
      if (payload.stock <= 0) {
        showToast("该商品当前已售罄");
        return { ok: false, message: "该商品当前已售罄" };
      }

      let result = { ok: true, message: `已将「${payload.name}」加入购物车` };
      setItems((prev) => {
        const idx = prev.findIndex((i) => i.productId === payload.productId);
        if (idx >= 0) {
          const existing = prev[idx];
          const nextQty = Math.min(payload.stock, existing.quantity + addQty);
          if (existing.quantity + addQty > payload.stock) {
            result = {
              ok: true,
              message: `已更新数量至当前最大可售库存（${payload.stock} 件）`,
            };
          }
          const copy = [...prev];
          copy[idx] = {
            ...existing,
            spec: payload.spec || existing.spec,
            price: payload.price,
            originalPrice: payload.originalPrice,
            stock: payload.stock,
            quantity: nextQty,
            selected: true,
          };
          return copy;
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
            quantity: Math.min(payload.stock, addQty),
            selected: true,
          },
          ...prev,
        ];
      });
      showToast(result.message);
      return result;
    },
    [showToast]
  );

  const updateQuantity = useCallback((productId: string, quantity: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.productId !== productId) return item;
        const maxQty = Math.max(1, item.stock);
        const clamped = Math.max(1, Math.min(maxQty, Math.floor(quantity) || 1));
        return { ...item, quantity: clamped };
      })
    );
  }, []);

  const removeItem = useCallback((productId: string) => {
    setItems((prev) => prev.filter((item) => item.productId !== productId));
  }, []);

  const toggleSelect = useCallback((productId: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.productId === productId ? { ...item, selected: !item.selected } : item
      )
    );
  }, []);

  const toggleSelectAll = useCallback((selected: boolean) => {
    setItems((prev) => prev.map((item) => ({ ...item, selected })));
  }, []);

  const clearSelected = useCallback(() => {
    setItems((prev) => prev.filter((item) => !item.selected));
  }, []);

  const clearAll = useCallback(() => {
    setItems([]);
  }, []);

  const syncProductStocks = useCallback(
    (stockMap: Record<string, { stock: number; price?: number }>) => {
      setItems((prev) =>
        prev.map((item) => {
          const info = stockMap[item.productId];
          if (!info) return item;
          const nextStock = Math.max(0, info.stock);
          const nextQty = nextStock > 0 ? Math.min(item.quantity, nextStock) : item.quantity;
          return {
            ...item,
            stock: nextStock,
            price: info.price !== undefined ? info.price : item.price,
            quantity: nextQty,
            selected: nextStock > 0 ? item.selected : false,
          };
        })
      );
    },
    []
  );

  const value = useMemo<CartContextValue>(() => {
    const totalCount = items.reduce((sum, i) => sum + i.quantity, 0);
    const selectedItems = items.filter((i) => i.selected && i.stock > 0);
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
      totalCount,
      selectedItems,
      selectedCount,
      selectedSubtotal,
      selectedOriginalSubtotal,
      addItem,
      updateQuantity,
      removeItem,
      toggleSelect,
      toggleSelectAll,
      clearSelected,
      clearAll,
      syncProductStocks,
      toastMessage,
      showToast,
    };
  }, [
    items,
    hydrated,
    drawerOpen,
    addItem,
    updateQuantity,
    removeItem,
    toggleSelect,
    toggleSelectAll,
    clearSelected,
    clearAll,
    syncProductStocks,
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
