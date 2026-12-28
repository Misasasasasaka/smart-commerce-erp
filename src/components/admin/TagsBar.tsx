"use client";

import React, { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Home, X } from "lucide-react";
import { findMenuTitleByPath } from "@/lib/admin-menu";

interface TagItem {
  path: string;
  title: string;
  closable: boolean;
}

const HOME_TAG: TagItem = { path: "/admin", title: "首页", closable: false };

/**
 * 动态标签栏（对齐 uni-admin-web TagsBar.vue）
 * - 首页固定在第一个且不可关闭（带房子图标）
 * - 每访问新菜单自动追加标签，点击切换、点击 × 关闭
 * - 关闭当前标签时自动跳到右侧或左侧标签，否则回首页
 */
export function TagsBar() {
  const pathname = usePathname();
  const router = useRouter();
  const [tags, setTags] = useState<TagItem[]>([HOME_TAG]);

  useEffect(() => {
    if (!pathname || !pathname.startsWith("/admin")) return;
    setTags((prev) => {
      if (prev.some((t) => t.path === pathname)) return prev;
      return [
        ...prev,
        {
          path: pathname,
          title: findMenuTitleByPath(pathname),
          closable: pathname !== HOME_TAG.path,
        },
      ];
    });
  }, [pathname]);

  function handleClose(tag: TagItem, e: React.MouseEvent) {
    e.stopPropagation();
    if (!tag.closable) return;

    setTags((prev) => {
      const idx = prev.findIndex((t) => t.path === tag.path);
      if (idx === -1) return prev;
      const nextList = prev.filter((t) => t.path !== tag.path);
      if (tag.path === pathname) {
        const target = nextList[idx] || nextList[idx - 1] || HOME_TAG;
        router.push(target.path);
      }
      return nextList;
    });
  }

  return (
    <div
      className="flex items-center shrink-0 h-[40px] px-2 border-b overflow-x-auto overflow-y-hidden no-scrollbar"
      style={{
        backgroundColor: "var(--el-bg-color)",
        borderColor: "var(--el-border-color-light)",
      }}
    >
      <div className="flex items-center gap-[6px] whitespace-nowrap">
        {tags.map((tag) => {
          const isActive = tag.path === pathname;
          return (
            <div
              key={tag.path}
              role="tab"
              aria-selected={isActive}
              title={tag.title}
              onClick={() => {
                if (tag.path !== pathname) router.push(tag.path);
              }}
              className="inline-flex items-center gap-[5px] h-[26px] px-[9px] rounded-[4px] border text-[12px] leading-none cursor-pointer select-none transition-colors"
              style={{
                color: isActive ? "var(--el-color-primary)" : "var(--el-text-color-regular)",
                borderColor: isActive ? "var(--el-color-primary)" : "var(--el-border-color-light)",
                backgroundColor: isActive
                  ? "var(--el-color-primary-light-9)"
                  : "var(--el-fill-color-blank)",
              }}
            >
              {!tag.closable && <Home className="w-3 h-3 shrink-0" />}
              <span className="max-w-[120px] truncate">{tag.title}</span>
              {tag.closable && (
                <button
                  type="button"
                  title={`关闭 ${tag.title}`}
                  onClick={(e) => handleClose(tag, e)}
                  className="p-[1px] rounded-full hover:bg-[#409eff] hover:text-white transition-colors"
                >
                  <X className="w-[11px] h-[11px]" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
