import { randomBytes } from "crypto";

export const CARRIER_PREFIX: Record<string, string> = {
  顺丰速运: "SF",
  京东物流: "JD",
  中通快递: "ZT",
  圆通速递: "YT",
  韵达快递: "YD",
};

export function parseStrictInteger(value: unknown): number | null {
  if (value === null || value === undefined || typeof value === "boolean") {
    return null;
  }
  if (typeof value === "string" && value.trim() === "") {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return null;
  }
  return num;
}

export function generateBusinessNo(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randPart = randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${datePart}-${randPart}`;
}

export function generateTrackingNo(carrier: string): string {
  const prefix = CARRIER_PREFIX[carrier] || "WL";
  const tsPart = Date.now().toString().slice(-8);
  const randPart = randomBytes(2).toString("hex").toUpperCase();
  return `${prefix}${tsPart}${randPart}`;
}

export function formatNowLabel(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return `今天 ${hh}:${mm}`;
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const trimmed = raw.trimStart();
  const needsFormulaGuard =
    typeof value === "string" && /^[=+\-@\t\r]/.test(trimmed);
  const safe = needsFormulaGuard ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
