import { createHash } from "crypto";

export function canonicalizeUrl(u: string): string {
  try {
    const x = new URL(u);
    x.search = "";
    x.hash = "";
    return x.toString().toLowerCase().replace(/\/$/, "");
  } catch {
    return u.toLowerCase().trim();
  }
}

export function hashUrl(u: string): string {
  return createHash("sha256").update(canonicalizeUrl(u)).digest("hex").slice(0, 16);
}

export function relativeTime(iso: string | Date | null | undefined): string {
  if (!iso) return "—";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return "刚刚";
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} 天前`;
  return d.toLocaleDateString("zh-CN");
}
