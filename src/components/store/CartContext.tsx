"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import { useBuyerSession } from "./BuyerSessionContext";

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

export const LEGACY_CART_STORAGE_KEY = "smart-commerce-store-cart-v1";
export const CART_STORAGE_KEY_PREFIX = "smart-commerce-store-cart-v2:";
export const GUEST_CART_STORAGE_KEY = `${CART_STORAGE_KEY_PREFIX}guest`;
const AUTH_SESSION_ENDPOINT = "/api/auth/session";
const PASSIVE_SYNC_MIN_INTERVAL_MS = 800;

export const MAX_CART_ITEM_QTY = 999;

export type CartScope =
  | { kind: "unknown" }
  | { kind: "guest"; storageKey: string }
  | { kind: "user"; userId: string; storageKey: string };

interface ScopedCartState {
  scope: CartScope;
  items: CartItem[];
  scopeVersion: number;
  dirty: boolean;
}

export function getMaxPurchasableQty(stock: number): number {
  if (!Number.isFinite(stock) || stock <= 0) return 0;
  return Math.min(Math.floor(stock), MAX_CART_ITEM_QTY);
}

export function getCartStorageKey(userId: string | null | undefined): string {
  const normalized = typeof userId === "string" ? userId.trim() : "";
  return normalized ? `${CART_STORAGE_KEY_PREFIX}${normalized}` : GUEST_CART_STORAGE_KEY;
}

function getScopeStorageKey(scope: CartScope): string | null {
  return scope.kind === "unknown" ? null : scope.storageKey;
}

function getSafeLocalStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function parseStoredCartItems(raw: string | null): { valid: boolean; items: CartItem[] } {
  if (raw === null) {
    return { valid: false, items: [] };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return { valid: false, items: [] };
    }

    const seenProductIds = new Set<string>();
    const validItems: CartItem[] = [];

    for (const it of parsed) {
      if (
        !it ||
        typeof it !== "object" ||
        typeof it.productId !== "string" ||
        !it.productId.trim() ||
        typeof it.name !== "string" ||
        typeof it.price !== "number" ||
        !Number.isFinite(it.price) ||
        it.price < 0 ||
        typeof it.quantity !== "number" ||
        !Number.isFinite(it.quantity) ||
        it.quantity <= 0
      ) {
        continue;
      }

      if (seenProductIds.has(it.productId)) {
        continue;
      }
      seenProductIds.add(it.productId);

      const rawStock =
        typeof it.stock === "number" && Number.isFinite(it.stock) && it.stock >= 0 ? it.stock : 0;
      const cap = rawStock > 0 ? getMaxPurchasableQty(rawStock) : MAX_CART_ITEM_QTY;
      const unavailable = Boolean(it.unavailable);
      const originalPrice =
        typeof it.originalPrice === "number" &&
        Number.isFinite(it.originalPrice) &&
        it.originalPrice >= 0
          ? it.originalPrice
          : it.price;

      validItems.push({
        productId: it.productId,
        skuCode: typeof it.skuCode === "string" ? it.skuCode : "",
        name: it.name,
        category: typeof it.category === "string" ? it.category : "",
        spec: typeof it.spec === "string" ? it.spec : "",
        price: it.price,
        originalPrice,
        stock: rawStock,
        imageEmoji: typeof it.imageEmoji === "string" ? it.imageEmoji : "",
        quantity: Math.max(1, Math.min(cap, Math.floor(it.quantity))),
        selected: unavailable || rawStock <= 0 ? false : Boolean(it.selected),
        unavailable,
        unavailableReason:
          typeof it.unavailableReason === "string" ? it.unavailableReason : undefined,
      });
    }

    return { valid: true, items: validItems };
  } catch {
    return { valid: false, items: [] };
  }
}

export function safeWriteCartItems(
  storageKey: string,
  items: CartItem[],
  storageOverride?: Storage | null
): boolean {
  const storage = storageOverride !== undefined ? storageOverride : getSafeLocalStorage();
  if (!storage) return false;
  try {
    const serialized = JSON.stringify(items);
    storage.setItem(storageKey, serialized);
    return storage.getItem(storageKey) === serialized;
  } catch {
    // 忽略隐私模式或配额超限错误，保留内存态正常运行
    return false;
  }
}

/**
 * 按作用域读取购物车：
 * - unknown：永不读写本地存储；
 * - user:<id>：仅读取该 userId 专属 v2 键，绝不把全局旧 v1 迁入登录账号；
 * - guest：优先读取已有有效 guest v2（绝不覆盖）；仅在无有效 guest v2 且存在有效旧 v1 时，
 *   先安全写入 guest v2 并回读确认成功，最后才清理旧 v1 键。
 */
export function loadCartItemsForScope(
  scope: CartScope,
  storageOverride?: Storage | null
): CartItem[] {
  if (scope.kind === "unknown") return [];
  const storage = storageOverride !== undefined ? storageOverride : getSafeLocalStorage();
  if (!storage) return [];

  if (scope.kind === "user") {
    try {
      const parsed = parseStoredCartItems(storage.getItem(scope.storageKey));
      return parsed.valid ? parsed.items : [];
    } catch {
      return [];
    }
  }

  // guest 作用域
  try {
    const guestParsed = parseStoredCartItems(storage.getItem(GUEST_CART_STORAGE_KEY));
    if (guestParsed.valid) {
      return guestParsed.items;
    }
  } catch {
    return [];
  }

  // 无有效 guest v2 时，尝试从旧键 v1 安全迁移
  let legacyRaw: string | null = null;
  try {
    legacyRaw = storage.getItem(LEGACY_CART_STORAGE_KEY);
  } catch {
    return [];
  }

  const legacyParsed = parseStoredCartItems(legacyRaw);
  if (!legacyParsed.valid) {
    return [];
  }

  const migratedOk = safeWriteCartItems(GUEST_CART_STORAGE_KEY, legacyParsed.items, storage);
  if (migratedOk) {
    try {
      storage.removeItem(LEGACY_CART_STORAGE_KEY);
    } catch {
      // 忽略清理异常
    }
  }

  return legacyParsed.items;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { buyer, loading: buyerLoading, loggingOut } = useBuyerSession();

  const [cartState, setCartState] = useState<ScopedCartState>({
    scope: { kind: "unknown" },
    items: [],
    scopeVersion: 0,
    dirty: false,
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [checkoutLocked, setCheckoutLockedState] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const cartStateRef = useRef<ScopedCartState>(cartState);
  cartStateRef.current = cartState;

  const mountedRef = useRef(true);
  const syncSeqRef = useRef(0);
  const sessionAbortRef = useRef<AbortController | null>(null);
  const inFlightSyncRef = useRef(false);
  const lastSyncStartedAtRef = useRef(0);
  const checkoutLockVersionRef = useRef<number | null>(null);
  const prevBuyerSignalRef = useRef<{
    initialized: boolean;
    buyerId: string | null;
    loggingOut: boolean;
  }>({
    initialized: false,
    buyerId: null,
    loggingOut: false,
  });

  const currentScopeVersion = cartState.scopeVersion;
  const currentScopeKey = getScopeStorageKey(cartState.scope);
  const hydrated = cartState.scope.kind !== "unknown";

  const resetCheckoutLock = useCallback(() => {
    checkoutLockVersionRef.current = null;
    setCheckoutLockedState(false);
  }, []);

  const setCheckoutLocked = useCallback(
    (locked: boolean) => {
      if (locked) {
        const latest = cartStateRef.current;
        if (latest.scope.kind === "unknown" || latest.scopeVersion !== currentScopeVersion) {
          return;
        }
        checkoutLockVersionRef.current = currentScopeVersion;
        setCheckoutLockedState(true);
        return;
      }
      // 防止旧作用域 checkout 结束时的 finally 误解锁新作用域正在进行的 checkout
      if (
        checkoutLockVersionRef.current !== null &&
        checkoutLockVersionRef.current !== currentScopeVersion
      ) {
        return;
      }
      checkoutLockVersionRef.current = null;
      setCheckoutLockedState(false);
    },
    [currentScopeVersion]
  );

  const invalidateToUnknownScope = useCallback(() => {
    resetCheckoutLock();
    setDrawerOpen(false);
    setCartState((prev) => {
      if (prev.scope.kind === "unknown" && prev.items.length === 0 && !prev.dirty) {
        return prev;
      }
      const next: ScopedCartState = {
        scope: { kind: "unknown" },
        items: [],
        scopeVersion: prev.scopeVersion + 1,
        dirty: false,
      };
      cartStateRef.current = next;
      return next;
    });
  }, [resetCheckoutLock]);

  const applyResolvedScope = useCallback(
    (nextScope: CartScope) => {
      if (nextScope.kind === "unknown") {
        invalidateToUnknownScope();
        return;
      }

      const prev = cartStateRef.current;
      const prevKey = getScopeStorageKey(prev.scope);
      if (prevKey === nextScope.storageKey) {
        // 同一作用域确认一致，保持当前内存状态与未提交编辑不动
        return;
      }

      // 切换账号或从未知态切换到明确作用域：先加载目标作用域数据，再原子替换
      const nextItems = loadCartItemsForScope(nextScope);
      if (prev.scope.kind !== "unknown") {
        resetCheckoutLock();
        setDrawerOpen(false);
      }

      setCartState((current) => {
        if (getScopeStorageKey(current.scope) === nextScope.storageKey) {
          return current;
        }
        const next: ScopedCartState = {
          scope: nextScope,
          items: nextItems,
          scopeVersion: current.scopeVersion + 1,
          dirty: false,
        };
        cartStateRef.current = next;
        return next;
      });
    },
    [invalidateToUnknownScope, resetCheckoutLock]
  );

  const syncAuthSession = useCallback(
    async (options?: { force?: boolean; invalidateFirst?: boolean }) => {
      const force = Boolean(options?.force);
      const invalidateFirst = Boolean(options?.invalidateFirst);

      if (!force) {
        const now = Date.now();
        if (inFlightSyncRef.current || now - lastSyncStartedAtRef.current < PASSIVE_SYNC_MIN_INTERVAL_MS) {
          return;
        }
      }

      if (invalidateFirst) {
        invalidateToUnknownScope();
      }

      const seq = ++syncSeqRef.current;
      if (sessionAbortRef.current) {
        sessionAbortRef.current.abort();
      }
      const controller = new AbortController();
      sessionAbortRef.current = controller;
      inFlightSyncRef.current = true;
      lastSyncStartedAtRef.current = Date.now();

      try {
        const res = await fetch(AUTH_SESSION_ENDPOINT, {
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal,
        });

        if (!mountedRef.current || seq !== syncSeqRef.current) return;

        if (res.status === 401) {
          const data = await res.json().catch(() => null);
          if (!mountedRef.current || seq !== syncSeqRef.current) return;
          if (data && data.authReady === false) {
            applyResolvedScope({ kind: "unknown" });
            return;
          }
          applyResolvedScope({ kind: "guest", storageKey: GUEST_CART_STORAGE_KEY });
          return;
        }

        if (!res.ok) {
          // 5xx / 429 等服务端或瞬时异常：进入 unknown 态，绝不降级为 guest 或继续展示旧账号数据
          applyResolvedScope({ kind: "unknown" });
          return;
        }

        const data = await res.json().catch(() => null);
        if (!mountedRef.current || seq !== syncSeqRef.current) return;

        if (
          data?.authenticated === true &&
          typeof data?.user?.id === "string" &&
          data.user.id.trim().length > 0
        ) {
          const userId = data.user.id.trim();
          applyResolvedScope({
            kind: "user",
            userId,
            storageKey: getCartStorageKey(userId),
          });
          return;
        }

        if (data?.authenticated === false && data?.authReady !== false) {
          applyResolvedScope({ kind: "guest", storageKey: GUEST_CART_STORAGE_KEY });
          return;
        }

        applyResolvedScope({ kind: "unknown" });
      } catch {
        if (!mountedRef.current || seq !== syncSeqRef.current || controller.signal.aborted) {
          return;
        }
        // 网络错误/离线：进入 unknown 态，防止泄露旧账号数据或误写 guest
        applyResolvedScope({ kind: "unknown" });
      } finally {
        if (seq === syncSeqRef.current) {
          inFlightSyncRef.current = false;
          if (sessionAbortRef.current === controller) {
            sessionAbortRef.current = null;
          }
        }
      }
    },
    [applyResolvedScope, invalidateToUnknownScope]
  );

  // 组件卸载清理在途请求
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      syncSeqRef.current += 1;
      if (sessionAbortRef.current) {
        sessionAbortRef.current.abort();
        sessionAbortRef.current = null;
      }
    };
  }, []);

  // 初始化与路由变化时向服务端核验真实会话身份
  useEffect(() => {
    void syncAuthSession({ force: true });
  }, [pathname, syncAuthSession]);

  // 监听现有 BuyerSessionContext 的登录/登出状态变更（仅作触发信号，真实 userId 仍由 /api/auth/session 核验）
  useEffect(() => {
    const nextBuyerId = buyer?.id ? String(buyer.id).trim() : null;
    const prev = prevBuyerSignalRef.current;

    if (loggingOut) {
      // 正在执行登出：立即清空内存态并中止旧请求，等待 DELETE 完成后再核验真实身份
      syncSeqRef.current += 1;
      if (sessionAbortRef.current) {
        sessionAbortRef.current.abort();
        sessionAbortRef.current = null;
      }
      inFlightSyncRef.current = false;
      invalidateToUnknownScope();
      prevBuyerSignalRef.current = {
        initialized: true,
        buyerId: null,
        loggingOut: true,
      };
      return;
    }

    if (prev.loggingOut) {
      // 登出请求结束：向服务端核验真实会话（成功则切为 guest，失败则按服务端真实态处理）
      prevBuyerSignalRef.current = {
        initialized: true,
        buyerId: nextBuyerId,
        loggingOut: false,
      };
      void syncAuthSession({ force: true });
      return;
    }

    if (buyerLoading) {
      return;
    }

    if (!prev.initialized) {
      prevBuyerSignalRef.current = {
        initialized: true,
        buyerId: nextBuyerId,
        loggingOut: false,
      };
      return;
    }

    if (prev.buyerId !== nextBuyerId) {
      const switchedAwayFromUser = prev.buyerId !== null && prev.buyerId !== nextBuyerId;
      prevBuyerSignalRef.current = {
        initialized: true,
        buyerId: nextBuyerId,
        loggingOut: false,
      };
      void syncAuthSession({ force: true, invalidateFirst: switchedAwayFromUser });
    }
  }, [buyer?.id, buyerLoading, loggingOut, invalidateToUnknownScope, syncAuthSession]);

  // 监听认证事件、标签页可见性/焦点切换、跨标签页 storage 同步
  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleAuthChanged = () => {
      void syncAuthSession({ force: true, invalidateFirst: true });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void syncAuthSession({ force: false });
      }
    };

    const handleWindowFocus = () => {
      void syncAuthSession({ force: false });
    };

    const handleStorage = (event: StorageEvent) => {
      const storage = getSafeLocalStorage();
      if (storage && event.storageArea && event.storageArea !== storage) {
        return;
      }

      const activeScope = cartStateRef.current.scope;

      if (event.key === null) {
        // localStorage.clear()
        if (activeScope.kind !== "unknown") {
          setCartState((prev) => {
            if (prev.scope.kind === "unknown") return prev;
            const next: ScopedCartState = { ...prev, items: [], dirty: false };
            cartStateRef.current = next;
            return next;
          });
        }
        return;
      }

      if (activeScope.kind !== "unknown" && event.key === activeScope.storageKey) {
        // 同账号其他标签页更新了购物车：直接同步内存态，且标记 dirty=false 避免回写死循环
        const nextItems =
          event.newValue === null
            ? []
            : (() => {
                const parsed = parseStoredCartItems(event.newValue);
                return parsed.valid ? parsed.items : [];
              })();
        setCartState((prev) => {
          if (prev.scope.kind === "unknown" || prev.scope.storageKey !== event.key) {
            return prev;
          }
          const next: ScopedCartState = { ...prev, items: nextItems, dirty: false };
          cartStateRef.current = next;
          return next;
        });
        return;
      }

      if (event.key.startsWith(CART_STORAGE_KEY_PREFIX)) {
        // 其他标签页修改了另一账号的购物车键，触发一次会话核验以防同浏览器已切换账号
        void syncAuthSession({ force: true });
      }
    };

    window.addEventListener("auth-session-changed", handleAuthChanged);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleWindowFocus);
    window.addEventListener("storage", handleStorage);

    return () => {
      window.removeEventListener("auth-session-changed", handleAuthChanged);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleWindowFocus);
      window.removeEventListener("storage", handleStorage);
    };
  }, [syncAuthSession]);

  // 仅在明确作用域（guest 或已认证 user）且数据发生有效变更后写入对应键，杜绝先写后加载与跨账号污染
  useEffect(() => {
    if (cartState.scope.kind === "unknown" || !cartState.dirty) return;
    safeWriteCartItems(cartState.scope.storageKey, cartState.items);
  }, [cartState]);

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
      if (!currentScopeKey || cartStateRef.current.scope.kind === "unknown") {
        showToast("正在校验登录状态，请稍后再试");
        void syncAuthSession({ force: true });
        return { ok: false, message: "正在校验登录状态，请稍后再试" };
      }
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

      const snapshotItems = cartStateRef.current.items;
      const existingSnapshot = snapshotItems.find((i) => i.productId === payload.productId);
      let result = { ok: true, message: `已将「${payload.name}」加入购物车` };
      if (existingSnapshot) {
        const requestedTotal = existingSnapshot.quantity + addQty;
        if (requestedTotal > maxQty) {
          result = {
            ok: true,
            message:
              maxQty >= MAX_CART_ITEM_QTY && payload.stock > MAX_CART_ITEM_QTY
                ? `单品单次最多购买 ${MAX_CART_ITEM_QTY} 件，已自动调整至上限`
                : `已更新数量至当前最大可售库存（${maxQty} 件）`,
          };
        }
      } else if (addQty > maxQty) {
        result = {
          ok: true,
          message:
            maxQty >= MAX_CART_ITEM_QTY && payload.stock > MAX_CART_ITEM_QTY
              ? `单品单次最多购买 ${MAX_CART_ITEM_QTY} 件，已自动调整至上限`
              : `已按当前最大可售库存（${maxQty} 件）加入购物车`,
        };
      }

      setCartState((prev) => {
        if (prev.scope.kind === "unknown" || prev.scopeVersion !== currentScopeVersion) {
          return prev;
        }
        const idx = prev.items.findIndex((i) => i.productId === payload.productId);
        let nextItems: CartItem[];
        if (idx >= 0) {
          const existing = prev.items[idx];
          const requestedTotal = existing.quantity + addQty;
          const nextQty = Math.min(maxQty, requestedTotal);
          const copy = [...prev.items];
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
          nextItems = copy;
        } else {
          nextItems = [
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
            ...prev.items,
          ];
        }
        const next: ScopedCartState = { ...prev, items: nextItems, dirty: true };
        cartStateRef.current = next;
        return next;
      });
      showToast(result.message);
      return result;
    },
    [checkoutLocked, currentScopeKey, currentScopeVersion, showToast, syncAuthSession]
  );

  const updateQuantity = useCallback(
    (productId: string, quantity: number) => {
      if (checkoutLocked || !currentScopeKey) return;
      setCartState((prev) => {
        if (prev.scope.kind === "unknown" || prev.scopeVersion !== currentScopeVersion) {
          return prev;
        }
        const nextItems = prev.items.map((item) => {
          if (item.productId !== productId || item.unavailable || item.stock <= 0) return item;
          const maxQty = Math.max(1, getMaxPurchasableQty(item.stock));
          const clamped = Math.max(1, Math.min(maxQty, Math.floor(quantity) || 1));
          return { ...item, quantity: clamped };
        });
        const next: ScopedCartState = { ...prev, items: nextItems, dirty: true };
        cartStateRef.current = next;
        return next;
      });
    },
    [checkoutLocked, currentScopeKey, currentScopeVersion]
  );

  const removeItem = useCallback(
    (productId: string) => {
      if (checkoutLocked || !currentScopeKey) return;
      setCartState((prev) => {
        if (prev.scope.kind === "unknown" || prev.scopeVersion !== currentScopeVersion) {
          return prev;
        }
        const nextItems = prev.items.filter((item) => item.productId !== productId);
        const next: ScopedCartState = { ...prev, items: nextItems, dirty: true };
        cartStateRef.current = next;
        return next;
      });
    },
    [checkoutLocked, currentScopeKey, currentScopeVersion]
  );

  const removeUnavailableItems = useCallback(() => {
    if (checkoutLocked || !currentScopeKey) return;
    setCartState((prev) => {
      if (prev.scope.kind === "unknown" || prev.scopeVersion !== currentScopeVersion) {
        return prev;
      }
      const nextItems = prev.items.filter((item) => !item.unavailable && item.stock > 0);
      const next: ScopedCartState = { ...prev, items: nextItems, dirty: true };
      cartStateRef.current = next;
      return next;
    });
    showToast("已清理全部失效/下架商品");
  }, [checkoutLocked, currentScopeKey, currentScopeVersion, showToast]);

  const toggleSelect = useCallback(
    (productId: string) => {
      if (checkoutLocked || !currentScopeKey) return;
      setCartState((prev) => {
        if (prev.scope.kind === "unknown" || prev.scopeVersion !== currentScopeVersion) {
          return prev;
        }
        const nextItems = prev.items.map((item) => {
          if (item.productId !== productId) return item;
          if (item.unavailable || item.stock <= 0) return { ...item, selected: false };
          return { ...item, selected: !item.selected };
        });
        const next: ScopedCartState = { ...prev, items: nextItems, dirty: true };
        cartStateRef.current = next;
        return next;
      });
    },
    [checkoutLocked, currentScopeKey, currentScopeVersion]
  );

  const toggleSelectAll = useCallback(
    (selected: boolean) => {
      if (checkoutLocked || !currentScopeKey) return;
      setCartState((prev) => {
        if (prev.scope.kind === "unknown" || prev.scopeVersion !== currentScopeVersion) {
          return prev;
        }
        const nextItems = prev.items.map((item) =>
          item.unavailable || item.stock <= 0 ? { ...item, selected: false } : { ...item, selected }
        );
        const next: ScopedCartState = { ...prev, items: nextItems, dirty: true };
        cartStateRef.current = next;
        return next;
      });
    },
    [checkoutLocked, currentScopeKey, currentScopeVersion]
  );

  /**
   * 结算成功后仅按本次提交快照精确核销对应商品与数量，
   * 绝不误删结算期间新勾选或未参与本次结算的其他商品；
   * 若结算在途期间账号作用域已切换，则丢弃旧作用域回包，绝不误改新购物车。
   */
  const reconcileCheckedOutItems = useCallback(
    (submitted: Array<{ productId: string; quantity: number }>) => {
      if (!currentScopeKey) return;
      const submittedMap = new Map<string, number>();
      for (const s of submitted) {
        submittedMap.set(s.productId, (submittedMap.get(s.productId) || 0) + s.quantity);
      }
      setCartState((prev) => {
        if (prev.scope.kind === "unknown" || prev.scopeVersion !== currentScopeVersion) {
          return prev;
        }
        const nextItems: CartItem[] = [];
        for (const item of prev.items) {
          const orderedQty = submittedMap.get(item.productId);
          if (!orderedQty) {
            nextItems.push(item);
            continue;
          }
          const remaining = item.quantity - orderedQty;
          if (remaining > 0) {
            nextItems.push({ ...item, quantity: remaining });
          }
        }
        const next: ScopedCartState = { ...prev, items: nextItems, dirty: true };
        cartStateRef.current = next;
        return next;
      });
    },
    [currentScopeKey, currentScopeVersion]
  );

  const clearSelected = useCallback(() => {
    if (checkoutLocked || !currentScopeKey) return;
    setCartState((prev) => {
      if (prev.scope.kind === "unknown" || prev.scopeVersion !== currentScopeVersion) {
        return prev;
      }
      const nextItems = prev.items.filter((item) => !item.selected);
      const next: ScopedCartState = { ...prev, items: nextItems, dirty: true };
      cartStateRef.current = next;
      return next;
    });
  }, [checkoutLocked, currentScopeKey, currentScopeVersion]);

  const clearAll = useCallback(() => {
    if (checkoutLocked || !currentScopeKey) return;
    setCartState((prev) => {
      if (prev.scope.kind === "unknown" || prev.scopeVersion !== currentScopeVersion) {
        return prev;
      }
      const next: ScopedCartState = { ...prev, items: [], dirty: true };
      cartStateRef.current = next;
      return next;
    });
  }, [checkoutLocked, currentScopeKey, currentScopeVersion]);

  const syncProductStocks = useCallback(
    (stockMap: Record<string, { stock: number; price?: number }>) => {
      if (!currentScopeKey) return;
      setCartState((prev) => {
        if (
          prev.scope.kind === "unknown" ||
          prev.scopeVersion !== currentScopeVersion ||
          prev.items.length === 0
        ) {
          return prev;
        }
        let changed = false;
        const nextItems = prev.items.map((item) => {
          const info = stockMap[item.productId];
          if (!info) return item;
          const nextStock = Math.max(0, info.stock);
          const maxQty = getMaxPurchasableQty(nextStock);
          const nextQty = maxQty > 0 ? Math.min(item.quantity, maxQty) : item.quantity;
          const nextPrice = info.price !== undefined ? info.price : item.price;
          const nextUnavailable = nextStock <= 0;
          const nextUnavailableReason = nextStock <= 0 ? "商品已售罄" : undefined;
          const nextSelected = nextStock > 0 ? item.selected : false;
          if (
            nextStock === item.stock &&
            nextPrice === item.price &&
            nextQty === item.quantity &&
            nextUnavailable === Boolean(item.unavailable) &&
            nextUnavailableReason === item.unavailableReason &&
            nextSelected === item.selected
          ) {
            return item;
          }
          changed = true;
          return {
            ...item,
            stock: nextStock,
            price: nextPrice,
            quantity: nextQty,
            unavailable: nextUnavailable,
            unavailableReason: nextUnavailableReason,
            selected: nextSelected,
          };
        });
        if (!changed) return prev;
        const next: ScopedCartState = { ...prev, items: nextItems, dirty: true };
        cartStateRef.current = next;
        return next;
      });
    },
    [currentScopeKey, currentScopeVersion]
  );

  /**
   * 显式对账购物车中每件商品的最新在售状态、库存、价格与规格：
   * 下架/删除/售罄商品自动标记不可购并取消勾选，避免单件过期商品阻断全单结算；
   * 绑定当前作用域版本，防止旧作用域异步库存回包污染新账号购物车。
   */
  const syncCartAvailability = useCallback(
    (availabilityMap: Record<string, ProductAvailabilityInfo>) => {
      if (!currentScopeKey) return;
      setCartState((prev) => {
        if (
          prev.scope.kind === "unknown" ||
          prev.scopeVersion !== currentScopeVersion ||
          prev.items.length === 0
        ) {
          return prev;
        }
        let changed = false;
        const nextItems = prev.items.map((item) => {
          const info = availabilityMap[item.productId];
          if (!info) return item;
          if (!info.available) {
            const nextReason = info.reason || "商品已下架或售罄";
            if (
              item.stock === 0 &&
              item.selected === false &&
              item.unavailable === true &&
              item.unavailableReason === nextReason
            ) {
              return item;
            }
            changed = true;
            return {
              ...item,
              stock: 0,
              selected: false,
              unavailable: true,
              unavailableReason: nextReason,
            };
          }
          const nextOriginalPrice =
            info.originalPrice !== undefined ? info.originalPrice : item.originalPrice;
          const nextSpec = info.spec || item.spec;
          const nextQty = Math.min(item.quantity, Math.max(1, getMaxPurchasableQty(info.stock)));
          if (
            item.stock === info.stock &&
            item.price === info.price &&
            item.originalPrice === nextOriginalPrice &&
            item.spec === nextSpec &&
            item.quantity === nextQty &&
            item.unavailable === false &&
            item.unavailableReason === undefined
          ) {
            return item;
          }
          changed = true;
          return {
            ...item,
            stock: info.stock,
            price: info.price,
            originalPrice: nextOriginalPrice,
            spec: nextSpec,
            quantity: nextQty,
            unavailable: false,
            unavailableReason: undefined,
          };
        });
        if (!changed) return prev;
        const next: ScopedCartState = { ...prev, items: nextItems, dirty: true };
        cartStateRef.current = next;
        return next;
      });
    },
    [currentScopeKey, currentScopeVersion]
  );

  const items = cartState.items;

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
      selectedItems
        .reduce((sum, i) => sum + Math.max(i.originalPrice, i.price) * i.quantity, 0)
        .toFixed(2)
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
    setCheckoutLocked,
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
