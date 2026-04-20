export type TrendDir = "up" | "flat";

export interface Source {
  id: string;
  name: string;
  dot: string; // 颜色 hex
}

export interface Candidate {
  id: string;
  source: string; // Source.id
  time: string; // "2 小时前"
  title: string;
  summary: string;
  url?: string;
  aiScore: number; // 0-100
  hotness: string; // "12w"
  growth: string; // "+243%"
  trend: TrendDir;
  tagMatch: string[];
  competitorCovered?: boolean;
  published?: boolean; // 本号已写过同主题
  publishedRef?: string; // 对应已发文章标题
}

export interface Tweaks {
  minScore: number;
  onlyMatched: boolean;
  hidePeer: boolean;
  trending: boolean;
  theme: "light" | "dark";
}
