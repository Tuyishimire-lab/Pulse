-- Turso (libSQL / SQLite) Schema for Pulse
-- Converted from Supabase PostgreSQL schema (11 active tables)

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

-- 3. Weekly Intelligence Snapshots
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
CREATE INDEX IF NOT EXISTS idx_weekly_snapshots_digest ON weekly_snapshots(digest_dispatched_at DESC);

-- 4. Per-Run Site Rank Audit Trail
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

-- 5. AI Comparison Verdict Cache
CREATE TABLE IF NOT EXISTS compare_cache (
  pair_slug TEXT PRIMARY KEY,
  site_a_id TEXT NOT NULL,
  site_b_id TEXT NOT NULL,
  verdict TEXT NOT NULL,
  context TEXT NOT NULL,
  faq TEXT NOT NULL,
  generated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 6. Cloudflare Radar Country Rankings Cache
CREATE TABLE IF NOT EXISTS country_rankings (
  cf_code TEXT PRIMARY KEY,
  site_ids TEXT NOT NULL DEFAULT '[]',
  source TEXT NOT NULL DEFAULT 'radar',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 7. CrUX Core Web Vitals Enrichment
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

-- 8. Wikipedia Pageviews Mindshare Enrichment
CREATE TABLE IF NOT EXISTS site_wiki_views (
  site_id TEXT PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
  article_title TEXT NOT NULL,
  daily_views TEXT,
  monthly_avg INTEGER,
  trend_pct REAL,
  fetched_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 9. Security Header & SSL Grades Enrichment
CREATE TABLE IF NOT EXISTS site_security (
  site_id TEXT PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
  ssl_grade TEXT,
  ssl_protocol TEXT,
  obs_grade TEXT,
  obs_score INTEGER,
  security_grade TEXT,
  fetched_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 10. Cron Sync Execution Audit Log
CREATE TABLE IF NOT EXISTS sync_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  completed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  sites_count INTEGER,
  status TEXT NOT NULL DEFAULT 'success',
  error_message TEXT
);
CREATE INDEX IF NOT EXISTS idx_sync_log_completed_at ON sync_log(completed_at DESC);

-- 11. Newsletter Digest Subscribers
CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active',
  source TEXT DEFAULT 'landing_page',
  subscribed_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_newsletter_status_created ON newsletter_subscribers(status, created_at ASC);

-- 12. AI Crawler Policy & llms.txt Observatory
CREATE TABLE IF NOT EXISTS site_ai_policy (
  site_id TEXT PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
  robots_status INTEGER,
  robots_url TEXT,
  llms_txt_present INTEGER NOT NULL DEFAULT 0,
  llms_txt_url TEXT,
  llms_full_present INTEGER NOT NULL DEFAULT 0,
  ai_openness_score INTEGER NOT NULL DEFAULT 0,
  policy_tier TEXT NOT NULL DEFAULT 'Unknown',
  bot_rules TEXT NOT NULL DEFAULT '{}',
  rules_hash TEXT,
  fetched_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_site_ai_policy_fetched_at ON site_ai_policy(fetched_at DESC);

-- 13. AI Crawler Policy Changelog (Diff Audit Trail)
CREATE TABLE IF NOT EXISTS site_ai_policy_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  target TEXT NOT NULL,
  previous_status TEXT NOT NULL,
  new_status TEXT NOT NULL,
  summary TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_policy_changes_changed_at ON site_ai_policy_changes(changed_at DESC);

-- 14. Edge / CDN & Protocol Stack Fingerprinting
CREATE TABLE IF NOT EXISTS site_edge_stack (
  site_id TEXT PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
  cdn_provider TEXT NOT NULL DEFAULT 'Unknown',
  server_header TEXT,
  http3_supported INTEGER NOT NULL DEFAULT 0,
  hsts_enabled INTEGER NOT NULL DEFAULT 0,
  ipv6_supported INTEGER NOT NULL DEFAULT 0,
  ttfb_probe_ms INTEGER,
  fetched_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_site_edge_stack_fetched_at ON site_edge_stack(fetched_at DESC);

-- 15. Tier 2 Global Top 2,500 Tranco Domain Directory
CREATE TABLE IF NOT EXISTS global_domains (
  domain TEXT PRIMARY KEY,
  tranco_rank INTEGER NOT NULL,
  estimated_monthly INTEGER NOT NULL,
  estimated_rate INTEGER NOT NULL,
  baseline TEXT NOT NULL,
  catalog_site_id TEXT,
  list_date TEXT NOT NULL,
  updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_global_domains_rank ON global_domains(tranco_rank ASC);
CREATE INDEX IF NOT EXISTS idx_global_domains_updated_at ON global_domains(updated_at DESC);

-- 16. Persistent On-Demand Domain Audit Dossiers (/domain/[hostname])
CREATE TABLE IF NOT EXISTS domain_profiles (
  domain TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'web',
  description TEXT,
  tranco_rank INTEGER,
  opr_rank INTEGER,
  page_rank_score REAL,
  estimated_monthly INTEGER NOT NULL,
  estimated_rate INTEGER NOT NULL,
  baseline TEXT NOT NULL,
  is_unranked INTEGER NOT NULL DEFAULT 0,
  cdn_provider TEXT NOT NULL DEFAULT 'Unknown',
  server_header TEXT,
  http3_supported INTEGER NOT NULL DEFAULT 0,
  hsts_enabled INTEGER NOT NULL DEFAULT 0,
  ttfb_probe_ms INTEGER,
  robots_status INTEGER,
  llms_txt_present INTEGER NOT NULL DEFAULT 0,
  llms_full_present INTEGER NOT NULL DEFAULT 0,
  ai_openness_score INTEGER NOT NULL DEFAULT 0,
  policy_tier TEXT NOT NULL DEFAULT 'Unknown',
  bot_rules TEXT NOT NULL DEFAULT '{}',
  color TEXT NOT NULL DEFAULT '#82c8e5',
  logo TEXT NOT NULL DEFAULT '',
  audit_count INTEGER NOT NULL DEFAULT 1,
  audited_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_domain_profiles_audited_at ON domain_profiles(audited_at DESC);

-- 17. Automated "Why It Moved" Event Attributions
CREATE TABLE IF NOT EXISTS site_move_events (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  detected_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  timeframe TEXT NOT NULL DEFAULT '7d',
  direction TEXT NOT NULL,
  rank_delta INTEGER NOT NULL DEFAULT 0,
  category_tag TEXT NOT NULL,
  headline TEXT NOT NULL,
  evidence_summary TEXT NOT NULL,
  evidence_signals TEXT NOT NULL DEFAULT '[]',
  confidence TEXT NOT NULL DEFAULT 'medium'
);
CREATE INDEX IF NOT EXISTS idx_site_move_events_detected ON site_move_events(detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_site_move_events_site ON site_move_events(site_id, detected_at DESC);

-- 18. User Watchlist Alert Rules (Slack / Discord / Webhook)
CREATE TABLE IF NOT EXISTS watchlist_alerts (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  channel_type TEXT NOT NULL,
  webhook_url TEXT NOT NULL,
  watched_targets TEXT NOT NULL DEFAULT '[]',
  trigger_rank_delta INTEGER NOT NULL DEFAULT 3,
  trigger_ai_policy INTEGER NOT NULL DEFAULT 1,
  trigger_outage INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active',
  secret_token TEXT NOT NULL,
  last_triggered_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_watchlist_alerts_status ON watchlist_alerts(status);

-- 19. Watchlist Webhook Delivery Audit Log
CREATE TABLE IF NOT EXISTS alert_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  alert_id TEXT NOT NULL REFERENCES watchlist_alerts(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  payload_summary TEXT NOT NULL,
  http_status INTEGER,
  delivered_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_alert_deliveries_alert ON alert_deliveries(alert_id, delivered_at DESC);

-- 20. Opt-In "Pulse Verified" Ownership Records
CREATE TABLE IF NOT EXISTS verified_domains (
  domain TEXT PRIMARY KEY,
  site_id TEXT,
  verification_token TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'dns_txt',
  verified INTEGER NOT NULL DEFAULT 0,
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_verified_domains_verified ON verified_domains(verified, verified_at DESC);

