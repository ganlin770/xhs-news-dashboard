import Exa from "exa-js";
import { hashUrl } from "../hash";

export interface RawItem {
  hash: string;
  source: string;
  source_url: string;
  title: string;
  author?: string;
  published_at?: string;
  summary?: string;
  image_url?: string;
}

export async function fetchExa(
  query: string,
  numResults: number = 15,
  hoursBack: number = 48
): Promise<RawItem[]> {
  const key = process.env.EXA_API_KEY;
  if (!key) {
    console.warn("[exa] no EXA_API_KEY");
    return [];
  }
  const exa = new Exa(key);
  try {
    const since = new Date(Date.now() - hoursBack * 3600 * 1000).toISOString();
    const r = await exa.searchAndContents(query, {
      numResults,
      startPublishedDate: since,
      text: { maxCharacters: 1500 },
    });
    return (r.results || []).map((it: any) => ({
      hash: hashUrl(it.url),
      source: "exa",
      source_url: it.url,
      title: it.title || "(untitled)",
      author: it.author,
      published_at: it.publishedDate,
      summary: (it.text || "").slice(0, 1200),
      image_url: it.image,
    }));
  } catch (e: any) {
    console.error("[exa] error:", e.message);
    return [];
  }
}
