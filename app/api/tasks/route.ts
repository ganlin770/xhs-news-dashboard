import { NextRequest, NextResponse } from "next/server";
import { getSql, hasDb } from "@/lib/db";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  items: z
    .array(
      z.object({
        candidate_id: z.string().optional(),
        topic: z.string().min(3).max(300),
        mode: z.enum(["create", "draft", "news"]).optional().default("create"),
      })
    )
    .min(1)
    .max(10),
});

export async function POST(req: NextRequest) {
  const json = await req.json().catch(() => null);
  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid body", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  if (!hasDb()) {
    return NextResponse.json(
      { error: "db not configured", hint: "前端会降级为复制命令到剪贴板" },
      { status: 503 }
    );
  }

  const sql = getSql();
  const created: number[] = [];
  for (const it of parsed.data.items) {
    try {
      const candId = it.candidate_id?.startsWith("db")
        ? parseInt(it.candidate_id.slice(2))
        : null;
      const r = await sql`
        insert into tasks (candidate_id, topic, mode, status)
        values (${candId}, ${it.topic}, ${it.mode || "create"}, 'pending')
        returning id
      `;
      created.push(r[0].id);
      if (candId) {
        await sql`update candidates set dedup_status='queued' where id=${candId}`;
      }
    } catch (e: any) {
      console.warn("[tasks] skip:", e.message);
    }
  }
  return NextResponse.json({ created: created.length, ids: created });
}

export async function GET() {
  if (!hasDb()) return NextResponse.json({ tasks: [] });
  const sql = getSql();
  const r = await sql`
    select id, candidate_id, topic, status, app_msg_id, error,
           requested_at, started_at, finished_at
    from tasks order by requested_at desc limit 50
  `;
  return NextResponse.json({ tasks: r });
}
