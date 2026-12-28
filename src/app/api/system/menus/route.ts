import { NextRequest, NextResponse } from "next/server";
import { ADMIN_MENU_TREE, AdminMenuItem } from "@/lib/admin-menu";
import { requireAuthAndPermission } from "@/lib/auth";

export const dynamic = "force-dynamic";

function countNodes(items: AdminMenuItem[]): { total: number; directories: number; pages: number } {
  let total = 0;
  let directories = 0;
  let pages = 0;

  for (const item of items) {
    total += 1;
    if (item.children?.length) {
      directories += 1;
      const sub = countNodes(item.children);
      total += sub.total;
      directories += sub.directories;
      pages += sub.pages;
    } else {
      pages += 1;
    }
  }

  return { total, directories, pages };
}

export async function GET(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, [
    "system:menu",
    "system:role",
    "system:user",
    "dashboard:view",
    "dashboard:read",
    "catalog:read",
    "trade:order",
    "warehouse:stock",
    "procurement:order",
    "finance:view",
  ]);
  if (!authCheck.ok) return authCheck.response;

  const stats = countNodes(ADMIN_MENU_TREE);
  return NextResponse.json({
    tree: ADMIN_MENU_TREE,
    stats,
  });
}
