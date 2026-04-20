import { NextRequest, NextResponse } from "next/server";
import { getSql, hasDb } from "@/lib/db";
import { SOURCES } from "@/lib/mock";
import { relativeTime } from "@/lib/hash";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const limit = Math.min(parseInt(searchParams.get("limit") || "100"), 200);

  if (!hasDb()) {
    return NextResponse.json({
      items: [],
      sources: SOURCES,
      lastSync: null,
      usingMock: true,
      message: "数据库未配置，前端使用 mock 数据",
    });
  }

  try {
    const sql = getSql();
    const rows = await sql`
      select c.*,
        exists(select 1 from tasks t where t.candidate_id=c.id
               and t.status in ('pending','claimed','running','done')) as has_task
      from candidates c
      where c.dedup_status != 'hidden'
      order by c.ai_score desc, c.fetched_at desc
      limit ${limit}
    `;

    const items = rows.map((r: any) => ({
      id: `db${r.id}`,
      source: r.source,
      time: relativeTime(r.published_at || r.fetched_at),
      title: r.title,
      summary: r.summary || "",
      url: r.source_url,
      aiScore: r.ai_score,
      hotness: r.hotness || "—",
      growth: r.growth || "—",
      trend: r.trend || "flat",
      tagMatch: r.keywords || [],
      competitorCovered: r.competitor_covered,
      published: r.dedup_status === "already_published",
    }));

    const lastSync = await sql`select max(fetched_at) as t from candidates`;
    const lastSyncTime = lastSync[0]?.t;

    const srcRows = await sql`
      select kind || '_' || id as id, display_name as name, dot from sources where enabled=true
    `;
    const dynamicSources = srcRows.length > 0 ? srcRows : SOURCES;

    return NextResponse.json({
      items,
      sources: dynamicSources,
      lastSync: lastSyncTime
        ? new Date(lastSyncTime).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })
        : null,
      usingMock: false,
    });
  } catch (err: any) {
    console.error("[candidates] error:", err);
    return NextResponse.json(
      { items: [], sources: SOURCES, usingMock: true, error: err.message },
      { status: 200 }
    );
  }
}
