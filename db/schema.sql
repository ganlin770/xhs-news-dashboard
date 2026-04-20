-- xhs-news-dashboard schema (Vercel Postgres / Neon / Supabase 任选)
-- 运行方式：psql "$POSTGRES_URL" -f db/schema.sql

create extension if not exists pg_trgm;

-- 候选新闻池
create table if not exists candidates (
  id            bigserial primary key,
  hash          text unique not null,
  source        text not null,
  source_url    text not null,
  title         text not null,
  author        text,
  published_at  timestamptz,
  fetched_at    timestamptz default now(),
  summary       text,
  image_url     text,
  ai_score      smallint default 0,
  score_burst   smallint default 0,
  score_drama   smallint default 0,
  score_fresh   smallint default 0,
  score_sat     smallint default 0,
  score_reason  text,
  angle         text,
  keywords      text[] default '{}',
  hotness       text default '—',
  growth        text default '—',
  trend         text default 'flat',       -- up|flat
  competitor_covered boolean default false,
  dedup_status  text default 'new',        -- new|already_published|hidden|queued|done
  hidden_at     timestamptz
);
create index if not exists idx_candidates_score on candidates (ai_score desc, fetched_at desc);
create index if not exists idx_candidates_status on candidates (dedup_status);
create index if not exists idx_candidates_keywords on candidates using gin (keywords);

-- 发布意图队列（watcher 的工作表）
create table if not exists tasks (
  id            bigserial primary key,
  candidate_id  bigint references candidates(id) on delete set null,
  topic         text not null,
  mode          text default 'create',
  status        text default 'pending',    -- pending|claimed|running|done|failed
  claimed_at    timestamptz,
  claimed_by    text,
  started_at    timestamptz,
  finished_at   timestamptz,
  app_msg_id    text,
  article_html_path text,
  error         text,
  log_tail      text,
  requested_at  timestamptz default now()
);
create unique index if not exists uniq_task_active
  on tasks (candidate_id) where status in ('pending','claimed','running');
create index if not exists idx_tasks_status on tasks (status, requested_at);

-- 已发文章镜像（从 published_articles.jsonl 同步）
create table if not exists published_articles (
  id            bigserial primary key,
  date          date not null,
  title         text not null,
  keywords      text[] default '{}',
  app_msg_id    text unique,
  status        text,
  synced_at     timestamptz default now()
);
create index if not exists idx_pub_keywords on published_articles using gin (keywords);
create index if not exists idx_pub_title_trgm on published_articles using gin (title gin_trgm_ops);

-- 抓取源配置
create table if not exists sources (
  id            bigserial primary key,
  kind          text not null,             -- exa_search|jina_rss|jina_x_profile|rss
  display_name  text not null,
  dot           text default '#c97a3e',
  config        jsonb not null,
  enabled       boolean default true,
  last_run_at   timestamptz,
  last_ok       boolean
);

-- 默认抓取源（AI 方向）
insert into sources (kind, display_name, dot, config) values
  ('exa_search', 'Exa 24h',         '#c97a3e', '{"query":"AI news today Anthropic Claude OpenAI","freshness":"24h","numResults":20}'),
  ('exa_search', 'Exa: 争议话题',   '#d4a373', '{"query":"Anthropic OpenAI controversy layoff","freshness":"24h","numResults":10}'),
  ('rss',        'Anthropic News',  '#d4a373', '{"url":"https://www.anthropic.com/news/rss.xml"}'),
  ('rss',        'OpenAI Blog',     '#4a7856', '{"url":"https://openai.com/blog/rss.xml"}'),
  ('rss',        'Google AI',       '#5b7cbe', '{"url":"https://blog.google/technology/ai/rss/"}'),
  ('jina_x_profile', '@AnthropicAI','#1d1d1f', '{"handle":"AnthropicAI"}'),
  ('jina_x_profile', '@OpenAI',     '#4a7856', '{"handle":"OpenAI"}'),
  ('jina_x_profile', '@sama',       '#6b4e8b', '{"handle":"sama"}'),
  ('jina_x_profile', '@DarioAmodei','#8a4a20', '{"handle":"DarioAmodei"}')
on conflict do nothing;
