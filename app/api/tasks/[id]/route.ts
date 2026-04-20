import { NextRequest, NextResponse } from "next/server";
import { getSql, hasDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!hasDb()) return NextResponse.json({ error: "db not configured" }, { status: 503 });
  const { id } = await params;
  const sql = getSql();
  const r = await sql`select * from tasks where id=${parseInt(id)}`;
  if (r.length === 0) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(r[0]);
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!hasDb()) return NextResponse.json({ error: "db not configured" }, { status: 503 });
  const { id } = await params;
  const key = req.headers.get("authorization");
  if (!key || key !== `Bearer ${process.env.WATCHER_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const sql = getSql();
  const body = await req.json();
  const { status, app_msg_id, error, log_tail } = body;
  await sql`
    update tasks set
      status = coalesce(${status ?? null}, status),
      app_msg_id = coalesce(${app_msg_id ?? null}, app_msg_id),
      error = coalesce(${error ?? null}, error),
      log_tail = coalesce(${log_tail ?? null}, log_tail),
      finished_at = case when ${status ?? null} in ('done','failed') then now() else finished_at end
    where id = ${parseInt(id)}
  `;
  return NextResponse.json({ ok: true });
}
