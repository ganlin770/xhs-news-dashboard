import Parser from "rss-parser";
import { hashUrl } from "../hash";
import { RawItem } from "./exa";

const parser = new Parser({ timeout: 15000 });

export async function fetchRss(url: string, sourceTag: string = "rss"): Promise<RawItem[]> {
  try {
    const feed = await parser.parseURL(url);
    return (feed.items || []).slice(0, 10).map((it) => ({
      hash: hashUrl(it.link || it.guid || `${sourceTag}-${it.title}`),
      source: sourceTag,
      source_url: it.link || "",
      title: (it.title || "").trim(),
      author: it.creator || feed.title,
      published_at: it.isoDate || it.pubDate,
      summary: (it.contentSnippet || it.content || "").slice(0, 1200),
    }));
  } catch (e: any) {
    console.error(`[rss] ${url} error:`, e.message);
    return [];
  }
}
