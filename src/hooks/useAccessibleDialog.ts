"use client";

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

// 跨多模态共享的滚动锁引用计数与顶层模态栈，避免叠加/切换时污染 body.style.overflow 或触发双重 Esc
let bodyLockCount = 0;
let savedBodyOverflow: string | null = null;
const activeDialogStack: symbol[] = [];

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      !el.hasAttribute("disabled") &&
      el.getAttribute("aria-hidden") !== "true" &&
      el.getClientRects().length > 0
  );
}

export interface UseAccessibleDialogOptions {
  open: boolean;
  onClose: () => void;
  /** 提交中传入 false 以阻止 Escape 关闭，避免中断进行中的请求 */
  canClose?: boolean;
}

/**
 * 统一模态框/抽屉无障碍 Hook：
 * 1. 引用计数 body 滚动锁（多模态叠加/连续切换不污染原始 overflow）
 * 2. 打开时将初始焦点移入对话框内首个可聚焦元素，关闭后自动恢复至触发元素
 * 3. Tab / Shift+Tab 焦点循环约束在当前顶层对话框内
 * 4. 仅顶层对话框响应 Escape，且受 canClose 守卫保护，杜绝双重 Esc 与提交中误关
 */
export function useAccessibleDialog<T extends HTMLElement = HTMLDivElement>({
  open,
  onClose,
  canClose = true,
}: UseAccessibleDialogOptions): RefObject<T> {
  const dialogRef = useRef<T>(null);
  const onCloseRef = useRef(onClose);
  const canCloseRef = useRef(canClose);

  onCloseRef.current = onClose;
  canCloseRef.current = canClose;

  useEffect(() => {
    if (!open) return;

    const dialogId = Symbol("accessible-dialog");
    activeDialogStack.push(dialogId);

    if (bodyLockCount === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    bodyLockCount += 1;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const rafId = window.requestAnimationFrame(() => {
      const container = dialogRef.current;
      if (!container) return;
      if (container.contains(document.activeElement)) return;
      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        container.focus();
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      // 仅顶层模态框响应键盘事件，防止嵌套/重叠模态触发双重关闭或焦点抢占
      if (activeDialogStack[activeDialogStack.length - 1] !== dialogId) return;

      if (e.key === "Escape") {
        if (!canCloseRef.current) return;
        e.preventDefault();
        onCloseRef.current();
        return;
      }

      if (e.key === "Tab") {
        const container = dialogRef.current;
        if (!container) return;
        const focusables = getFocusableElements(container);
        if (focusables.length === 0) {
          e.preventDefault();
          container.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || !container.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (!active || active === last || !container.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("keydown", onKeyDown);

      const wasTop = activeDialogStack[activeDialogStack.length - 1] === dialogId;
      const idx = activeDialogStack.lastIndexOf(dialogId);
      if (idx !== -1) {
        activeDialogStack.splice(idx, 1);
      }

      bodyLockCount = Math.max(0, bodyLockCount - 1);
      if (bodyLockCount === 0) {
        document.body.style.overflow = savedBodyOverflow ?? "";
        savedBodyOverflow = null;
      }

      if (
        wasTop &&
        previouslyFocused &&
        previouslyFocused.isConnected &&
        typeof previouslyFocused.focus === "function"
      ) {
        previouslyFocused.focus();
      }
    };
  }, [open]);

  return dialogRef;
}
