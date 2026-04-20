import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 手动触发抓取（前端刷新按钮调用）
 * 内部转发到 /api/cron/fetch，带上 CRON_SECRET
 */
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const url = new URL("/api/cron/fetch", req.url);
  const r = await fetch(url.toString(), {
    method: "GET",
    headers: secret ? { Authorization: `Bearer ${secret}` } : {},
  });
  const data = await r.json();
  return NextResponse.json(data, { status: r.status });
}

export async function GET(req: NextRequest) {
  return POST(req);
}
