-- Turso (libSQL / SQLite) Schema for Pulse
-- Converted from Supabase PostgreSQL schema (all 12 active tables)

PRAGMA foreign_keys = ON;

-- 1. Sites Catalog & Live Rankings
CREATE TABLE IF NOT EXISTS sites (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  rank INTEGER NOT NULL,
  category TEXT NOT NULL,
  baseline TEXT NOT NULL,
  baseline_raw INTEGER,
  rate INTEGER NOT NULL,
  logo TEXT,
  color TEXT NOT NULL,
  glow TEXT NOT NULL,
  progress REAL NOT NULL,
  volatility REAL DEFAULT 0,
  keywords TEXT,
  rank_history TEXT,
  updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_sites_rank ON sites(rank);
CREATE INDEX IF NOT EXISTS idx_sites_updated_at ON sites(updated_at DESC);

-- 2. Hourly Circadian Traffic History
CREATE TABLE IF NOT EXISTS traffic_history (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  timestamp TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  visits_percentage REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_traffic_history_site_ts ON traffic_history(site_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_history_ts ON traffic_history(timestamp);

-- 3. Daily Traffic Aggregations
CREATE TABLE IF NOT EXISTS traffic_daily_aggregation (
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  avg_visits_percentage REAL NOT NULL,
  max_visits_percentage REAL NOT NULL,
  min_visits_percentage REAL NOT NULL,
  record_count INTEGER DEFAULT 1,
  PRIMARY KEY (site_id, date)
);

-- 4. Weekly Intelligence Snapshots
CREATE TABLE IF NOT EXISTS weekly_snapshots (
  week_slug TEXT PRIMARY KEY,
  snapshot_date TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  sites_data TEXT NOT NULL,
  category_totals TEXT NOT NULL,
  total_rate INTEGER NOT NULL,
  outage_count INTEGER DEFAULT 0,
  ai_stories TEXT,
  intraweek_metrics TEXT,
  digest_dispatched_at TEXT,
  digest_recipient_count INTEGER
);
CREATE INDEX IF NOT EXISTS idx_weekly_snapshots_date ON weekly_snapshots(snapshot_date DESC);

-- 5. Per-Run Site Rank Audit Trail
CREATE TABLE IF NOT EXISTS site_history (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  recorded_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  rank INTEGER,
  rate INTEGER,
  volatility REAL,
  pti_score REAL
);
CREATE INDEX IF NOT EXISTS idx_site_history_recorded_at ON site_history(recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_site_history_site_recorded ON site_history(site_id, recorded_at DESC);

-- 6. AI Comparison Verdict Cache
CREATE TABLE IF NOT EXISTS compare_cache (
  pair_slug TEXT PRIMARY KEY,
  site_a_id TEXT NOT NULL,
  site_b_id TEXT NOT NULL,
  verdict TEXT NOT NULL,
  context TEXT NOT NULL,
  faq TEXT NOT NULL,
  generated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 7. Cloudflare Radar Country Rankings Cache
CREATE TABLE IF NOT EXISTS country_rankings (
  cf_code TEXT PRIMARY KEY,
  site_ids TEXT NOT NULL DEFAULT '[]',
  source TEXT NOT NULL DEFAULT 'radar',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 8. CrUX Core Web Vitals Enrichment
CREATE TABLE IF NOT EXISTS site_webvitals (
  site_id TEXT PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
  lcp_p75 REAL,
  inp_p75 REAL,
  cls_p75 REAL,
  ttfb_p75 REAL,
  lcp_rating TEXT,
  inp_rating TEXT,
  cls_rating TEXT,
  form_factors TEXT,
  cwv_grade TEXT,
  fetched_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 9. Wikipedia Pageviews Mindshare Enrichment
CREATE TABLE IF NOT EXISTS site_wiki_views (
  site_id TEXT PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
  article_title TEXT NOT NULL,
  daily_views TEXT,
  monthly_avg INTEGER,
  trend_pct REAL,
  fetched_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 10. Security Header & SSL Grades Enrichment
CREATE TABLE IF NOT EXISTS site_security (
  site_id TEXT PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
  ssl_grade TEXT,
  ssl_protocol TEXT,
  obs_grade TEXT,
  obs_score INTEGER,
  security_grade TEXT,
  fetched_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 11. Cron Sync Execution Audit Log
CREATE TABLE IF NOT EXISTS sync_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  completed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  sites_count INTEGER,
  status TEXT NOT NULL DEFAULT 'success',
  error_message TEXT
);
CREATE INDEX IF NOT EXISTS idx_sync_log_completed_at ON sync_log(completed_at DESC);

-- 12. Newsletter Digest Subscribers
CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active',
  source TEXT DEFAULT 'landing_page',
  subscribed_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_newsletter_status_created ON newsletter_subscribers(status, created_at ASC);

