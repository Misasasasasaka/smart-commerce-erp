"use client";

export type ThemeMode = "light" | "dark";

const THEME_STORAGE_KEY = "smart-commerce-theme";
const DARK_CLASS = "dark";
const TRANSITION_GUARD_CLASS = "theme-change";

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

export function getCurrentTheme(): ThemeMode {
  if (!isBrowser()) return "light";
  return document.documentElement.classList.contains(DARK_CLASS) ? "dark" : "light";
}

function commitTheme(theme: ThemeMode, persist = true) {
  if (!isBrowser()) return;
  const root = document.documentElement;
  root.classList.toggle(DARK_CLASS, theme === "dark");
  root.style.colorScheme = theme;
  root.dataset.theme = theme;
  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }
}

export function initThemeTransition(): ThemeMode {
  if (!isBrowser()) return "light";
  let stored: ThemeMode | null = null;
  try {
    const val = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (val === "light" || val === "dark") stored = val;
  } catch {
    // ignore
  }
  const initial: ThemeMode = stored || "light";
  const root = document.documentElement;
  root.classList.add(TRANSITION_GUARD_CLASS);
  commitTheme(initial, Boolean(stored));
  void root.offsetHeight;
  root.classList.remove(TRANSITION_GUARD_CLASS);
  return initial;
}

export async function toggleThemeWithRipple(
  event?: { clientX?: number; clientY?: number } | null
): Promise<ThemeMode> {
  if (!isBrowser()) return "light";
  const current = getCurrentTheme();
  const next: ThemeMode = current === "dark" ? "light" : "dark";
  const root = document.documentElement;

  const docWithVT = document as Document & {
    startViewTransition?: (cb: () => void) => {
      updateCallbackDone: Promise<void>;
      finished: Promise<void>;
    };
  };

  const reduceMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (!docWithVT.startViewTransition || reduceMotion) {
    commitTheme(next, true);
    return next;
  }

  const vw = window.innerWidth || root.clientWidth || 0;
  const vh = window.innerHeight || root.clientHeight || 0;
  const x = typeof event?.clientX === "number" ? event.clientX : vw / 2;
  const y = typeof event?.clientY === "number" ? event.clientY : vh / 2;
  const r = Math.ceil(Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y)));

  root.style.setProperty("--x", `${x}px`);
  root.style.setProperty("--y", `${y}px`);
  root.style.setProperty("--r", `${r}px`);
  root.classList.add(TRANSITION_GUARD_CLASS);

  const cleanup = () => {
    root.style.removeProperty("--x");
    root.style.removeProperty("--y");
    root.style.removeProperty("--r");
    root.classList.remove(TRANSITION_GUARD_CLASS);
  };

  try {
    const transition = docWithVT.startViewTransition(() => {
      commitTheme(next, true);
    });
    const timer = setTimeout(cleanup, 600);
    await transition.finished.catch(() => {});
    clearTimeout(timer);
    cleanup();
  } catch {
    commitTheme(next, true);
    cleanup();
  }

  return next;
}
