"use client";

import React, { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Home, X } from "lucide-react";
import { findMenuTitleByPath, isValidAdminPath } from "@/lib/admin-menu";

interface TagItem {
  path: string;
  title: string;
  closable: boolean;
}

export interface TagsBarProps {
  userId?: string | null;
  sessionReady?: boolean;
  allowedPaths?: string[];
}

const HOME_TAG: TagItem = { path: "/admin", title: "首页", closable: false };
const TAGS_STORAGE_PREFIX = "sc_admin_tags_";

function getTagsStorageKey(userId: string): string {
  return `${TAGS_STORAGE_PREFIX}${userId}`;
}

function buildAllowedPathSet(allowedPaths: string[] | undefined): Set<string> {
  const set = new Set<string>([HOME_TAG.path]);
  if (Array.isArray(allowedPaths)) {
    for (const p of allowedPaths) {
      if (isValidAdminPath(p)) {
        set.add(p);
      }
    }
  }
  return set;
}

function sanitizeTagList(candidates: unknown, allowedPathSet: Set<string>): TagItem[] {
  const result: TagItem[] = [HOME_TAG];
  const seen = new Set<string>([HOME_TAG.path]);

  if (!Array.isArray(candidates)) {
    return result;
  }

  for (const entry of candidates) {
    const rawPath =
      typeof entry === "string"
        ? entry
        : entry && typeof entry === "object" && "path" in entry
          ? (entry as { path?: unknown }).path
          : null;

    if (!isValidAdminPath(rawPath)) continue;
    if (seen.has(rawPath)) continue;
    if (!allowedPathSet.has(rawPath)) continue;

    seen.add(rawPath);
    result.push({
      path: rawPath,
      title: findMenuTitleByPath(rawPath),
      closable: true,
    });
  }

  return result;
}

function readStoredTags(userId: string, allowedPathSet: Set<string>): TagItem[] {
  if (typeof window === "undefined") return [HOME_TAG];
  try {
    const raw = window.sessionStorage.getItem(getTagsStorageKey(userId));
    if (!raw) return [HOME_TAG];
    const parsed: unknown = JSON.parse(raw);
    return sanitizeTagList(parsed, allowedPathSet);
  } catch {
    return [HOME_TAG];
  }
}

function writeStoredTags(userId: string, tags: TagItem[]): void {
  if (typeof window === "undefined") return;
  try {
    const paths = tags.map((t) => t.path);
    window.sessionStorage.setItem(getTagsStorageKey(userId), JSON.stringify(paths));
  } catch {
    // sessionStorage 不可用或超限时静默降级
  }
}

function appendTagIfAllowed(
  list: TagItem[],
  pathname: string | null | undefined,
  allowedPathSet: Set<string>
): TagItem[] {
  if (!isValidAdminPath(pathname)) return list;
  if (!allowedPathSet.has(pathname)) return list;
  if (list.some((t) => t.path === pathname)) return list;
  return [
    ...list,
    {
      path: pathname,
      title: findMenuTitleByPath(pathname),
      closable: pathname !== HOME_TAG.path,
    },
  ];
}

function areTagListsEqual(a: TagItem[], b: TagItem[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].path !== b[i].path || a[i].closable !== b[i].closable) {
      return false;
    }
  }
  return true;
}

/**
 * 动态标签栏（支持按 userId 隔离的 sessionStorage 持久化与权限/路径严格过滤）
 * - 首页固定在第一个且不可关闭（带房子图标）
 * - 仅保留当前账号合法且有权限访问的 /admin 路由，防止跨账号与非法路径恢复
 * - 关闭当前标签时自动跳到右侧或左侧标签，否则回首页
 */
export function TagsBar({ userId = null, sessionReady = false, allowedPaths }: TagsBarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [tags, setTags] = useState<TagItem[]>([HOME_TAG]);
  const [hydratedUserId, setHydratedUserId] = useState<string | null>(null);

  const allowedPathSet = useMemo(() => buildAllowedPathSet(allowedPaths), [allowedPaths]);

  // 1. 会话切换 / 初始化 hydration（防旧账号标签串写到新账号）
  useEffect(() => {
    if (!sessionReady || !userId) {
      setHydratedUserId(null);
      setTags([HOME_TAG]);
      return;
    }

    if (hydratedUserId !== userId) {
      const restored = readStoredTags(userId, allowedPathSet);
      const withCurrent = appendTagIfAllowed(restored, pathname, allowedPathSet);
      setTags(withCurrent);
      setHydratedUserId(userId);
    }
  }, [sessionReady, userId, hydratedUserId, allowedPathSet, pathname]);

  // 2. 路由变化或权限变化时：过滤失权标签、去重、追加合法当前路由
  useEffect(() => {
    if (!sessionReady || !userId || hydratedUserId !== userId) return;

    setTags((prev) => {
      const sanitized = sanitizeTagList(prev, allowedPathSet);
      const next = appendTagIfAllowed(sanitized, pathname, allowedPathSet);
      return areTagListsEqual(prev, next) ? prev : next;
    });
  }, [sessionReady, userId, hydratedUserId, allowedPathSet, pathname]);

  // 3. 仅在当前账号已完成 hydration 后写入该账号专属 sessionStorage
  useEffect(() => {
    if (!sessionReady || !userId || hydratedUserId !== userId) return;
    writeStoredTags(userId, tags);
  }, [sessionReady, userId, hydratedUserId, tags]);

  function handleClose(tag: TagItem, e: React.MouseEvent) {
    e.stopPropagation();
    if (!tag.closable || tag.path === HOME_TAG.path) return;

    const idx = tags.findIndex((t) => t.path === tag.path);
    if (idx === -1) return;

    const nextList = tags.filter((t) => t.path !== tag.path);
    const safeList = nextList.length > 0 ? nextList : [HOME_TAG];
    setTags(safeList);

    if (tag.path === pathname) {
      const target = safeList[idx] || safeList[idx - 1] || HOME_TAG;
      if (target.path !== pathname) {
        router.push(target.path);
      }
    }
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
                  aria-label={`关闭 ${tag.title}`}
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
