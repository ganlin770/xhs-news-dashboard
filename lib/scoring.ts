import Anthropic from "@anthropic-ai/sdk";
import { RawItem } from "./fetchers/exa";

export interface ScoredItem extends RawItem {
  ai_score: number;
  score_burst: number;
  score_drama: number;
  score_fresh: number;
  score_sat: number;
  score_reason: string;
  angle: string;
  keywords: string[];
  hotness: string;
  growth: string;
  trend: "up" | "flat";
  competitor_covered: boolean;
}

const SYSTEM = `你是「Ai科研研究员」公众号选题编辑。参考格隆汇/城北徐公叙事风格：争议优先、人物冲突优先、故事性优先。
给候选新闻打分，严格输出 JSON 数组。禁止夸大。
- 读者画像：科研人员、论文写作者、AI 重度用户
- 爆款信号：具体数字/人物对立/监管争议/公司撕逼
- 避雷信号：官方新闻稿/小道消息/产品迭代小版本`;

function fresh(publishedAt?: string): number {
  if (!publishedAt) return 40;
  const hours = (Date.now() - new Date(publishedAt).getTime()) / 3600000;
  if (hours < 0) return 60;
  if (hours <= 6) return 100;
  if (hours <= 24) return 90;
  if (hours <= 48) return 70;
  if (hours <= 72) return 50;
  return 30;
}

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

export async function scoreBatch(items: RawItem[]): Promise<ScoredItem[]> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || items.length === 0) {
    return items.map((it) => ({
      ...it,
      ai_score: 50,
      score_burst: 50,
      score_drama: 50,
      score_fresh: fresh(it.published_at),
      score_sat: 50,
      score_reason: "未评分（缺 ANTHROPIC_API_KEY）",
      angle: "",
      keywords: [],
      hotness: "—",
      growth: "—",
      trend: "flat",
      competitor_covered: false,
    }));
  }

  const client = new Anthropic({ apiKey: key });
  const out: ScoredItem[] = [];

  for (const batch of chunk(items, 5)) {
    const prompt = `候选新闻（${batch.length} 条）：
${batch
  .map(
    (it, i) => `【${i + 1}】标题：${it.title}
来源：${it.source} / ${it.published_at || "未知"}
摘要：${(it.summary || "").slice(0, 600)}`
  )
  .join("\n\n")}

为每条按下列维度打分 0-100：
- burst：爆点性（具体数字/人物事件/戏剧性）
- drama：争议性（读者会不会在评论区吵起来）
- sat：反饱和（是否独家；满世界都在写的话扣分）
- growth：估算增速百分比（"+245%"/"+80%"/"—"），如果是小道消息/爆料/炸裂新闻标记 "up"，否则 "flat"
- hotness：估算热度（基于摘要中的阅读/转发/讨论量，输出格式如 "12w" "3.5w" "—"）
- keywords：5 个关键词（中英混合，对齐中文科技媒体用词）
- reason：20 字以内评语
- angle：30 字以内推荐切入角度
- competitor_covered：主流中文科技号（量子位/机器之心/新智元）近期是否可能写过（true/false 估算）

严格输出 JSON 数组（不要额外文字）：
[{"idx":1,"burst":90,"drama":85,"sat":70,"growth":"+245%","trend":"up","hotness":"12w","keywords":["..."],"reason":"...","angle":"...","competitor_covered":false}, ...]`;

    try {
      const resp = await client.messages.create({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 2000,
        system: [
          {
            type: "text",
            text: SYSTEM,
            cache_control: { type: "ephemeral" },
          },
        ],
        messages: [{ role: "user", content: prompt }],
      });
      const text = resp.content
        .filter((c: any) => c.type === "text")
        .map((c: any) => c.text)
        .join("");
      const m = text.match(/\[[\s\S]*\]/);
      if (!m) throw new Error("no JSON");
      const arr = JSON.parse(m[0]);
      batch.forEach((it, i) => {
        const s = arr.find((x: any) => x.idx === i + 1) || arr[i] || {};
        const freshV = fresh(it.published_at);
        const burst = s.burst ?? 50;
        const drama = s.drama ?? 50;
        const sat = s.sat ?? 50;
        out.push({
          ...it,
          score_burst: burst,
          score_drama: drama,
          score_fresh: freshV,
          score_sat: sat,
          ai_score: Math.round(0.3 * burst + 0.3 * drama + 0.2 * freshV + 0.2 * sat),
          score_reason: s.reason || "",
          angle: s.angle || "",
          keywords: Array.isArray(s.keywords) ? s.keywords.slice(0, 5) : [],
          hotness: s.hotness || "—",
          growth: s.growth || "—",
          trend: s.trend === "up" ? "up" : "flat",
          competitor_covered: Boolean(s.competitor_covered),
        });
      });
    } catch (e: any) {
      console.error("[scoring] batch error:", e.message);
      batch.forEach((it) => {
        out.push({
          ...it,
          ai_score: 40,
          score_burst: 40,
          score_drama: 40,
          score_fresh: fresh(it.published_at),
          score_sat: 40,
          score_reason: `评分失败: ${e.message}`,
          angle: "",
          keywords: [],
          hotness: "—",
          growth: "—",
          trend: "flat",
          competitor_covered: false,
        });
      });
    }
  }
  return out;
}
