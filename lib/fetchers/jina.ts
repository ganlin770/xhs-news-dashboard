import { hashUrl } from "../hash";
import { RawItem } from "./exa";

/**
 * 通过 jina.ai Reader 抓 X (Twitter) profile
 * 无需 Twitter API key，直接 HTTP
 */
export async function fetchXProfile(handle: string): Promise<RawItem[]> {
  const url = `https://r.jina.ai/https://x.com/${handle}`;
  try {
    const resp = await fetch(url, {
      headers: { "X-No-Cache": "true", "X-Return-Format": "markdown" },
      signal: AbortSignal.timeout(15000),
    });
    if (!resp.ok) return [];
    const md = await resp.text();

    // jina 返回的 markdown 里每条推文大致是：
    // [@handle](https://x.com/handle) · timestamp
    // tweet text...
    // [post link](https://x.com/handle/status/xxx)
    const statusMatches = Array.from(
      md.matchAll(/https?:\/\/(?:x|twitter)\.com\/[^/]+\/status\/(\d+)/g)
    );
    const seen = new Set<string>();
    const items: RawItem[] = [];
    for (const m of statusMatches) {
      const tweetUrl = m[0];
      if (seen.has(tweetUrl)) continue;
      seen.add(tweetUrl);
      // 简单提取 URL 前 600 字作为 summary
      const idx = md.indexOf(tweetUrl);
      const ctx = md.slice(Math.max(0, idx - 600), idx).trim();
      const title = ctx.split("\n").filter(Boolean).slice(-3).join(" ").slice(0, 180) || `@${handle} 最新推文`;
      items.push({
        hash: hashUrl(tweetUrl),
        source: `x_${handle.toLowerCase()}`,
        source_url: tweetUrl,
        title,
        author: `@${handle}`,
        summary: ctx.slice(-1000),
      });
      if (items.length >= 8) break;
    }
    return items;
  } catch (e: any) {
    console.error(`[jina x/${handle}] error:`, e.message);
    return [];
  }
}

/**
 * 通过 jina.ai 抓任意 URL 的纯文本
 */
export async function jinaRead(url: string): Promise<string> {
  try {
    const r = await fetch(`https://r.jina.ai/${url}`, {
      headers: { "X-Return-Format": "markdown" },
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) return "";
    return await r.text();
  } catch {
    return "";
  }
}
