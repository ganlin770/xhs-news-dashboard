import { NextRequest, NextResponse } from "next/server";
import { getSql, hasDb } from "@/lib/db";
import { fetchExa, RawItem } from "@/lib/fetchers/exa";
import { fetchRss } from "@/lib/fetchers/rss";
import { fetchXProfile } from "@/lib/fetchers/jina";
import { scoreBatch } from "@/lib/scoring";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

async function isAuthorized(req: NextRequest): Promise<boolean> {
  const auth = req.headers.get("authorization");
  const secret = process.env.CRON_SECRET;
  if (!secret) return true;
  return auth === `Bearer ${secret}`;
}

async function fetchAllSources(): Promise<RawItem[]> {
  if (!hasDb()) {
    const [exa1, exa2, rss1, rss2, x1, x2] = await Promise.allSettled([
      fetchExa("AI news today Anthropic Claude OpenAI", 15, 48),
      fetchExa("Anthropic OpenAI controversy layoff", 10, 48),
      fetchRss("https://www.anthropic.com/news/rss.xml", "anthropic"),
      fetchRss("https://openai.com/blog/rss.xml", "openai"),
      fetchXProfile("AnthropicAI"),
      fetchXProfile("sama"),
    ]);
    return [
      ...(exa1.status === "fulfilled" ? exa1.value : []),
      ...(exa2.status === "fulfilled" ? exa2.value : []),
      ...(rss1.status === "fulfilled" ? rss1.value : []),
      ...(rss2.status === "fulfilled" ? rss2.value : []),
      ...(x1.status === "fulfilled" ? x1.value : []),
      ...(x2.status === "fulfilled" ? x2.value : []),
    ];
  }

  const sql = getSql();
  const sources = await sql`select * from sources where enabled=true`;
  const tasks = sources.map(async (row: any) => {
    try {
      let items: RawItem[] = [];
      if (row.kind === "exa_search") {
        items = await fetchExa(
          row.config.query,
          row.config.numResults || 15,
          row.config.hoursBack || 48
        );
      } else if (row.kind === "rss") {
        items = await fetchRss(row.config.url, `rss_${row.id}`);
      } else if (row.kind === "jina_x_profile") {
        items = await fetchXProfile(row.config.handle);
      }
      await sql`update sources set last_run_at=now(), last_ok=true where id=${row.id}`;
      return items;
    } catch (e: any) {
      await sql`update sources set last_run_at=now(), last_ok=false where id=${row.id}`;
      console.error(`[cron source ${row.id}] ${e.message}`);
      return [];
    }
  });
  const results = await Promise.allSettled(tasks);
  return results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}

function dedupe(items: RawItem[]): RawItem[] {
  const seen = new Set<string>();
  return items.filter((it) => {
    if (seen.has(it.hash)) return false;
    seen.add(it.hash);
    return true;
  });
}

async function markAgainstHistory(items: any[]): Promise<any[]> {
  if (!hasDb()) return items;
  const sql = getSql();
  const history = await sql`select keywords, title from published_articles order by date desc limit 60`;
  return items.map((it) => {
    const overlap = history.find((h: any) => {
      const hkw: string[] = h.keywords || [];
      const mine: string[] = it.keywords || [];
      const kwOverlap = mine.filter((k) => hkw.some((x) => x.toLowerCase() === k.toLowerCase())).length;
      return kwOverlap >= 3;
    });
    return { ...it, dedup_status: overlap ? "already_published" : "new" };
  });
}

export async function GET(req: NextRequest) {
  return handleFetch(req);
}
export async function POST(req: NextRequest) {
  return handleFetch(req);
}

async function handleFetch(req: NextRequest) {
  if (!(await isAuthorized(req))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const t0 = Date.now();
  try {
    const raw = await fetchAllSources();
    const deduped = dedupe(raw);
    if (deduped.length === 0) {
      return NextResponse.json({ fetched: 0, new: 0, note: "no items fetched" });
    }

    let toScore = deduped;
    if (hasDb()) {
      const sql = getSql();
      const hashes = deduped.map((x) => x.hash);
      const exist = await sql`select hash from candidates where hash = any(${hashes}::text[])`;
      const existSet = new Set(exist.map((r: any) => r.hash));
      toScore = deduped.filter((x) => !existSet.has(x.hash));
    }

    if (toScore.length === 0) {
      return NextResponse.json({ fetched: deduped.length, new: 0, note: "all already in DB" });
    }

    const scored = await scoreBatch(toScore);
    const withHistory = await markAgainstHistory(scored);

    if (!hasDb()) {
      return NextResponse.json({
        fetched: deduped.length,
        new: scored.length,
        preview: withHistory.slice(0, 3).map((x) => ({ title: x.title, score: x.ai_score })),
        note: "DB 未配置，结果未持久化",
      });
    }

    const sql = getSql();
    let inserted = 0;
    for (const it of withHistory) {
      try {
        await sql`
          insert into candidates (
            hash, source, source_url, title, author, published_at,
            summary, image_url,
            ai_score, score_burst, score_drama, score_fresh, score_sat,
            score_reason, angle, keywords, hotness, growth, trend,
            competitor_covered, dedup_status
          ) values (
            ${it.hash}, ${it.source}, ${it.source_url}, ${it.title},
            ${it.author || null}, ${it.published_at || null},
            ${it.summary || null}, ${it.image_url || null},
            ${it.ai_score}, ${it.score_burst}, ${it.score_drama},
            ${it.score_fresh}, ${it.score_sat},
            ${it.score_reason}, ${it.angle}, ${it.keywords},
            ${it.hotness}, ${it.growth}, ${it.trend},
            ${it.competitor_covered}, ${it.dedup_status}
          ) on conflict (hash) do nothing
        `;
        inserted++;
      } catch (e: any) {
        console.warn("[cron insert] skip:", e.message);
      }
    }

    return NextResponse.json({
      fetched: deduped.length,
      new: inserted,
      duration_ms: Date.now() - t0,
    });
  } catch (err: any) {
    console.error("[cron] fatal:", err);
    return NextResponse.json(
      { error: err.message, duration_ms: Date.now() - t0 },
      { status: 500 }
    );
  }
}
