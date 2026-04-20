"use client";

import { useEffect, useMemo, useState } from "react";
import { Candidate, Source, Tweaks } from "@/lib/types";
import { MOCK_ITEMS, SOURCES } from "@/lib/mock";

const TWEAK_DEFAULTS: Tweaks = {
  minScore: 0,
  onlyMatched: false,
  hidePeer: false,
  trending: false,
  theme: "light",
};

type Tab = "unread" | "starred" | "picked" | "all";
type Sort = "score" | "hot" | "trend" | "time";

function parseHot(s: string): number {
  if (!s) return 0;
  const map: Record<string, number> = { 亿: 1e8, 万: 1e4, w: 1e4, W: 1e4, k: 1e3, K: 1e3 };
  const m = String(s).match(/([\d.]+)\s*([亿万wWkK])?/);
  return m ? parseFloat(m[1]) * (map[m[2]] || 1) : 0;
}
function parseGrowth(s: string): number {
  if (!s || s === "—") return 0;
  const m = String(s).match(/([+\-]?\d+)/);
  return m ? parseFloat(m[1]) : 0;
}
function timeRank(t: string): number {
  const m = String(t).match(/(\d+)\s*(分钟|小时|天)/);
  if (!m) return 1e9;
  const n = +m[1];
  const u = m[2] === "分钟" ? 1 : m[2] === "小时" ? 60 : 1440;
  return n * u;
}

export default function Home() {
  const [tab, setTab] = useState<Tab>("unread");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("score");
  const [tweaks, setTweaks] = useState<Tweaks>(TWEAK_DEFAULTS);
  const [tweaksOpen, setTweaksOpen] = useState(false);

  const [items, setItems] = useState<Candidate[]>(MOCK_ITEMS);
  const [sources] = useState<Source[]>(SOURCES);
  const [lastSync, setLastSync] = useState<string>("—");
  const [refreshing, setRefreshing] = useState(false);
  const [usingMock, setUsingMock] = useState(true);

  const [picked, setPicked] = useState<string[]>([]);
  const [starred, setStarred] = useState<string[]>([]);
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  // 读 localStorage 恢复状态
  useEffect(() => {
    try {
      const saved = localStorage.getItem("xhs-dash-state");
      if (saved) {
        const s = JSON.parse(saved);
        if (s.picked) setPicked(s.picked);
        if (s.starred) setStarred(s.starred);
        if (s.hiddenIds) setHiddenIds(s.hiddenIds);
        if (s.theme) setTheme(s.theme);
      }
    } catch {}
    fetchCandidates();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        "xhs-dash-state",
        JSON.stringify({ picked, starred, hiddenIds, theme })
      );
    } catch {}
  }, [picked, starred, hiddenIds, theme]);

  async function fetchCandidates() {
    try {
      const r = await fetch("/api/candidates?limit=100", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json();
      if (j.items && j.items.length > 0) {
        setItems(j.items);
        setUsingMock(false);
      }
      if (j.lastSync) setLastSync(j.lastSync);
    } catch {
      // 保持 mock 数据，首次打开也能看效果
      setLastSync(new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }));
    }
  }

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await fetch("/api/refresh", { method: "POST" });
      await fetchCandidates();
      showToast("已刷新");
    } catch {
      showToast("刷新失败，检查 Exa/DB 配置");
    } finally {
      setRefreshing(false);
    }
  }

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 2500);
  }

  async function handleExport() {
    if (picked.length === 0) return;
    setExporting(true);
    const chosenItems = items.filter((it) => picked.includes(it.id));
    try {
      const r = await fetch("/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          items: chosenItems.map((it) => ({
            candidate_id: it.id,
            topic: it.title,
          })),
        }),
      });
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json();
      showToast(`已导出 ${j.created ?? picked.length} 条到任务队列，Mac watcher 会依次处理`);
      setPicked([]);
    } catch {
      // fallback: 复制到剪贴板
      const cmds = chosenItems
        .map((it) => `/wechatfawen create ${it.title}`)
        .join("\n");
      try {
        await navigator.clipboard.writeText(cmds);
        showToast(`已复制 ${picked.length} 条命令到剪贴板（DB 未配置，降级为本地模式）`);
      } catch {
        showToast("导出失败，检查网络");
      }
    } finally {
      setExporting(false);
    }
  }

  const filtered = useMemo(() => {
    let list = items.slice();
    if (tab === "unread") list = list.filter((i) => !picked.includes(i.id) && !hiddenIds.includes(i.id));
    if (tab === "starred") list = list.filter((i) => starred.includes(i.id));
    if (tab === "picked") list = list.filter((i) => picked.includes(i.id));
    if (tab === "all") list = list.filter((i) => !hiddenIds.includes(i.id));

    if (tweaks.trending) list = list.filter((i) => i.trend === "up");
    if (tweaks.onlyMatched) list = list.filter((i) => i.tagMatch.length > 0);
    if (tweaks.hidePeer) list = list.filter((i) => !i.competitorCovered);
    if (tweaks.minScore > 0) list = list.filter((i) => i.aiScore >= tweaks.minScore);

    if (query.trim()) {
      const qs = query.toLowerCase().split(/\s+/).filter(Boolean);
      list = list.filter((i) =>
        qs.every(
          (q) =>
            i.title.toLowerCase().includes(q) ||
            i.summary.toLowerCase().includes(q) ||
            i.tagMatch.join(" ").toLowerCase().includes(q)
        )
      );
    }
    if (sort === "score") list.sort((a, b) => b.aiScore - a.aiScore);
    if (sort === "hot") list.sort((a, b) => parseHot(b.hotness) - parseHot(a.hotness));
    if (sort === "trend") list.sort((a, b) => parseGrowth(b.growth) - parseGrowth(a.growth));
    if (sort === "time") list.sort((a, b) => timeRank(a.time) - timeRank(b.time));
    return list;
  }, [tab, query, sort, tweaks, picked, starred, hiddenIds, items]);

  const counts = {
    unread: items.filter((i) => !picked.includes(i.id) && !hiddenIds.includes(i.id)).length,
    starred: starred.length,
    picked: picked.length,
    all: items.filter((i) => !hiddenIds.includes(i.id)).length,
  };

  const basketCount = picked.length;

  function jumpToCard(id: string) {
    const el = document.getElementById("card-" + id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("highlight");
      setTimeout(() => el.classList.remove("highlight"), 1400);
    }
  }

  function togglePick(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  }
  function toggleStar(id: string) {
    setStarred((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }
  function toggleHide(id: string) {
    setHiddenIds((h) => (h.includes(id) ? h.filter((x) => x !== id) : [...h, id]));
  }

  const top5 = items
    .filter((i) => !picked.includes(i.id) && !hiddenIds.includes(i.id))
    .sort((a, b) => b.aiScore - a.aiScore)
    .slice(0, 5);

  return (
    <div className="page">
      <div className="top">
        <div className="logo">
          <span className="bar" />
          选题台
        </div>
        <div className="sp" />
        <div className="search">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5 13.5 13.5" strokeLinecap="round" />
          </svg>
          <input
            placeholder="搜索标题 / 关键词"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button className="refresh" onClick={handleRefresh} disabled={refreshing} title="手动抓取最新新闻">
          {refreshing ? "抓取中…" : "↻ 刷新"}
        </button>
        <span className="sync" title={usingMock ? "示例数据 · DB 未连接" : "已连接数据库"}>
          <span className={"dot" + (usingMock ? " warn" : "")} />
          {lastSync} {usingMock ? "示例" : "已同步"}
        </span>
        <button
          className={"tbtn" + (theme === "dark" ? " on" : "")}
          onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
          title="深/浅色"
        >
          {theme === "dark" ? (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <circle cx="8" cy="8" r="3" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M6 1.5A6.5 6.5 0 1 0 14.5 10 5.5 5.5 0 0 1 6 1.5z" />
            </svg>
          )}
        </button>
        <button
          className={"tbtn" + (tweaksOpen ? " on" : "")}
          onClick={() => setTweaksOpen((v) => !v)}
          title="筛选参数"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3">
            <circle cx="4.5" cy="4.5" r="1.5" />
            <line x1="6" y1="4.5" x2="14" y2="4.5" />
            <line x1="2" y1="4.5" x2="3" y2="4.5" />
            <circle cx="10" cy="11.5" r="1.5" />
            <line x1="2" y1="11.5" x2="8.5" y2="11.5" />
            <line x1="11.5" y1="11.5" x2="14" y2="11.5" />
          </svg>
        </button>
      </div>

      <div className="tabs">
        {(["unread", "starred", "picked", "all"] as Tab[]).map((k) => {
          const label = k === "unread" ? "待看" : k === "starred" ? "收藏" : k === "picked" ? "今日选题" : "全部";
          return (
            <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
              {label} <span className="count">{counts[k]}</span>
            </button>
          );
        })}
        <div className="sp" />
      </div>

      <div className="filters">
        <button className={"chip" + (tweaks.trending ? " on" : "")} onClick={() => setTweaks({ ...tweaks, trending: !tweaks.trending })}>
          ↗ 正在飙升
        </button>
        <button className={"chip" + (tweaks.hidePeer ? " on" : "")} onClick={() => setTweaks({ ...tweaks, hidePeer: !tweaks.hidePeer })}>
          同行未发
        </button>
        <button className={"chip" + (tweaks.onlyMatched ? " on" : "")} onClick={() => setTweaks({ ...tweaks, onlyMatched: !tweaks.onlyMatched })}>
          命中关键词
        </button>
        <div className="sp" />
        <label>排序</label>
        <div className="sort">
          {([
            { k: "score", n: "选题分" },
            { k: "hot", n: "热度" },
            { k: "trend", n: "增速" },
            { k: "time", n: "时间" },
          ] as { k: Sort; n: string }[]).map((o) => (
            <button key={o.k} className={sort === o.k ? "on" : ""} onClick={() => setSort(o.k)}>
              {o.n}
            </button>
          ))}
        </div>
      </div>

      {tab === "unread" && !query.trim() && top5.length > 0 && (
        <div className="top5">
          <div className="hd">
            <span className="star">★</span>
            <h2>今日 Top 5 推荐</h2>
            <span className="sub">按选题分 · 结合热度/增速/关键词/同行</span>
          </div>
          <ol>
            {top5.map((it, idx) => {
              const src = sources.find((s) => s.id === it.source);
              const isPicked = picked.includes(it.id);
              return (
                <li key={it.id} onClick={() => jumpToCard(it.id)}>
                  <span className="rk">{idx + 1}</span>
                  <span className="t">
                    {it.title}
                    <span className="m">
                      {src?.name} · {it.time} · {it.trend === "up" ? "↗ " + it.growth : "稳定"}
                      {it.tagMatch.length > 0 ? " · #" + it.tagMatch.join(" #") : ""}
                    </span>
                  </span>
                  <span className="s">{it.aiScore}</span>
                  <button
                    className={"go" + (isPicked ? " on" : "")}
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePick(it.id);
                    }}
                  >
                    {isPicked ? "✓ 已选" : "+ 选它"}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {tab === "unread" && !query.trim() && <div className="section-label">全部待看</div>}

      <div className="list">
        {filtered.map((it) => {
          const src = sources.find((s) => s.id === it.source);
          const isPicked = picked.includes(it.id);
          const isStarred = starred.includes(it.id);
          const isHidden = hiddenIds.includes(it.id);
          return (
            <article
              key={it.id}
              id={"card-" + it.id}
              className={"card" + (isPicked ? " picked" : "") + (isHidden ? " dim" : "")}
            >
              <div className="score">
                <div className="n">{it.aiScore}</div>
                <div className="lbl">SCORE</div>
              </div>
              <div className="body">
                <div className="meta">
                  <span className="src">
                    <span className="d" style={{ background: src?.dot }} />
                    {src?.name ?? it.source}
                  </span>
                  <span>·</span>
                  <span>{it.time}</span>
                  <span>·</span>
                  <span className={"trend " + it.trend}>
                    {it.trend === "up" ? "↗" : "→"} {it.growth}
                  </span>
                </div>
                <h3 className="title">
                  {it.url ? (
                    <a href={it.url} target="_blank" rel="noopener noreferrer">
                      {it.title}
                    </a>
                  ) : (
                    it.title
                  )}
                </h3>
                <p className="sum">{it.summary}</p>
                <div className="tags">
                  <span className="tag hot">热度 {it.hotness}</span>
                  {it.tagMatch.map((t) => (
                    <span key={t} className="tag match">#{t}</span>
                  ))}
                  {it.competitorCovered && <span className="tag peer">同行已发</span>}
                  {it.published && <span className="tag published">我已写过</span>}
                </div>
              </div>
              <div className="act">
                <button className={"pick" + (isPicked ? " on" : "")} onClick={() => togglePick(it.id)}>
                  {isPicked ? "✓ 已选" : "+ 选题"}
                </button>
                <div className="mini">
                  <button className={isStarred ? "on" : ""} onClick={() => toggleStar(it.id)} title="收藏">
                    {isStarred ? "★" : "☆"}
                  </button>
                  <button onClick={() => toggleHide(it.id)} title="忽略">
                    {isHidden ? "↺" : "–"}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
        {filtered.length === 0 && <div className="empty">没有符合条件的内容</div>}
      </div>

      {basketCount > 0 && (
        <div className="basket">
          <span className="n">{basketCount}</span>
          <span>今日选题</span>
          <span className="hint">· 点导出后 Mac 会依次生成公众号文章</span>
          <div className="sp" />
          <button onClick={() => setPicked([])} disabled={exporting}>
            清空
          </button>
          <button className="pri" onClick={handleExport} disabled={exporting}>
            {exporting ? "导出中…" : "导出到公众号"}
          </button>
        </div>
      )}

      {tweaksOpen && (
        <div className="tweaks">
          <h4>
            <span>TWEAKS</span>
            <button onClick={() => setTweaksOpen(false)} style={{ color: "var(--ink3)" }}>
              ✕
            </button>
          </h4>
          <div className="row">
            <label>选题分 ≥</label>
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={tweaks.minScore}
              onChange={(e) => setTweaks({ ...tweaks, minScore: +e.target.value })}
            />
            <span className="val">{tweaks.minScore}</span>
          </div>
          <div className="row">
            <label>只看上升</label>
            <div className="seg">
              <button className={!tweaks.trending ? "on" : ""} onClick={() => setTweaks({ ...tweaks, trending: false })}>
                关
              </button>
              <button className={tweaks.trending ? "on" : ""} onClick={() => setTweaks({ ...tweaks, trending: true })}>
                开
              </button>
            </div>
          </div>
          <div className="row">
            <label>隐藏同行已发</label>
            <div className="seg">
              <button className={!tweaks.hidePeer ? "on" : ""} onClick={() => setTweaks({ ...tweaks, hidePeer: false })}>
                关
              </button>
              <button className={tweaks.hidePeer ? "on" : ""} onClick={() => setTweaks({ ...tweaks, hidePeer: true })}>
                开
              </button>
            </div>
          </div>
          <div className="row">
            <label>只看关键词命中</label>
            <div className="seg">
              <button className={!tweaks.onlyMatched ? "on" : ""} onClick={() => setTweaks({ ...tweaks, onlyMatched: false })}>
                关
              </button>
              <button className={tweaks.onlyMatched ? "on" : ""} onClick={() => setTweaks({ ...tweaks, onlyMatched: true })}>
                开
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          style={{
            position: "fixed",
            top: 20,
            left: "50%",
            transform: "translateX(-50%)",
            background: "var(--ink)",
            color: "var(--paper)",
            padding: "8px 16px",
            borderRadius: 8,
            fontSize: 13,
            zIndex: 50,
            boxShadow: "0 4px 12px rgba(0,0,0,.18)",
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
