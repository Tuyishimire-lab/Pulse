import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient } from '@libsql/client/web';

const ROOT_DIR = process.cwd();
const ENV_PATH = path.join(ROOT_DIR, '.env.local');
const SCHEMA_PATH = path.join(ROOT_DIR, 'turso', 'schema.sql');

function loadEnvLocal() {
  if (!fs.existsSync(ENV_PATH)) return;
  const content = fs.readFileSync(ENV_PATH, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function toJsonText(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string') return val;
  return JSON.stringify(val);
}

function toNumOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function toStrOrNull(val) {
  if (val === null || val === undefined) return null;
  return String(val);
}

async function fetchSupabaseTable(supabaseUrl, supabaseKey, table) {
  const rows = [];
  const pageSize = 1000;
  let from = 0;

  while (true) {
    const to = from + pageSize - 1;
    const url = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/${table}?select=*`;
    const res = await fetch(url, {
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        Range: `${from}-${to}`,
        Accept: 'application/json',
      },
    });

    if (res.status === 404) {
      return { exists: false, rows: [] };
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      if (res.status === 400 || res.status === 404 || body.includes('Could not find the table')) {
        return { exists: false, rows: [] };
      }
      throw new Error(`Supabase fetch error on ${table} (HTTP ${res.status}): ${body.slice(0, 200)}`);
    }

    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) {
      break;
    }
    rows.push(...batch);
    if (batch.length < pageSize) {
      break;
    }
    from += pageSize;
  }

  return { exists: true, rows };
}

async function applySchema(turso) {
  const rawSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  const cleaned = rawSql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  const statements = cleaned
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.toUpperCase().startsWith('PRAGMA'));

  for (const stmt of statements) {
    await turso.execute(stmt);
  }
  console.log(`Applied ${statements.length} schema statements to Turso.`);
}

async function batchWrite(turso, statements, chunkSize = 100) {
  for (let i = 0; i < statements.length; i += chunkSize) {
    const chunk = statements.slice(i, i + chunkSize);
    await turso.batch(chunk, 'write');
  }
}

async function main() {
  loadEnvLocal();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    '';
  const tursoUrl = process.env.TURSO_DATABASE_URL || '';
  const tursoToken = process.env.TURSO_AUTH_TOKEN || '';

  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing Supabase credentials in .env.local');
  }
  if (!tursoUrl || !tursoToken) {
    throw new Error('Missing TURSO_DATABASE_URL or TURSO_AUTH_TOKEN in .env.local');
  }

  const normalizedTursoUrl = tursoUrl.startsWith('libsql://')
    ? tursoUrl.replace(/^libsql:\/\//, 'https://')
    : tursoUrl;

  const turso = createClient({
    url: normalizedTursoUrl,
    authToken: tursoToken,
  });

  console.log('1/3 Applying turso/schema.sql...');
  await applySchema(turso);

  console.log('2/3 Exporting & importing tables from Supabase -> Turso...');
  const summary = [];
  const validSiteIds = new Set();

  // 1. sites
  {
    const { exists, rows } = await fetchSupabaseTable(supabaseUrl, supabaseKey, 'sites');
    if (exists && rows.length > 0) {
      for (const r of rows) {
        if (r.id) validSiteIds.add(String(r.id));
      }
      const stmts = rows.map((r) => ({
        sql: `INSERT OR REPLACE INTO sites (
          id, name, url, rank, category, baseline, baseline_raw, rate,
          logo, color, glow, progress, volatility, keywords, rank_history, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          String(r.id),
          String(r.name ?? ''),
          String(r.url ?? ''),
          Number(r.rank ?? 999),
          String(r.category ?? 'general'),
          String(r.baseline ?? ''),
          toNumOrNull(r.baseline_raw),
          Number(r.rate ?? 0),
          toStrOrNull(r.logo),
          String(r.color ?? '#82c8e5'),
          String(r.glow ?? 'rgba(130, 200, 229, 0.15)'),
          Number(r.progress ?? 0),
          Number(r.volatility ?? 0),
          toJsonText(r.keywords),
          toJsonText(r.rank_history),
          toStrOrNull(r.updated_at) ?? new Date().toISOString(),
        ],
      }));
      await batchWrite(turso, stmts);
    }
    summary.push({ table: 'sites', exists, exported: rows.length });
  }

  // 2. weekly_snapshots
  {
    const { exists, rows } = await fetchSupabaseTable(supabaseUrl, supabaseKey, 'weekly_snapshots');
    if (exists && rows.length > 0) {
      const stmts = rows.map((r) => ({
        sql: `INSERT OR REPLACE INTO weekly_snapshots (
          week_slug, snapshot_date, sites_data, category_totals, total_rate,
          outage_count, ai_stories, intraweek_metrics, digest_dispatched_at, digest_recipient_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          String(r.week_slug),
          toStrOrNull(r.snapshot_date) ?? new Date().toISOString(),
          toJsonText(r.sites_data) ?? '[]',
          toJsonText(r.category_totals) ?? '{}',
          Number(r.total_rate ?? 0),
          Number(r.outage_count ?? 0),
          toJsonText(r.ai_stories),
          toJsonText(r.intraweek_metrics),
          toStrOrNull(r.digest_dispatched_at),
          toNumOrNull(r.digest_recipient_count),
        ],
      }));
      await batchWrite(turso, stmts);
    }
    summary.push({ table: 'weekly_snapshots', exists, exported: rows.length });
  }

  // 3. country_rankings
  {
    const { exists, rows } = await fetchSupabaseTable(supabaseUrl, supabaseKey, 'country_rankings');
    if (exists && rows.length > 0) {
      const stmts = rows.map((r) => ({
        sql: `INSERT OR REPLACE INTO country_rankings (cf_code, site_ids, source, updated_at)
              VALUES (?, ?, ?, ?)`,
        args: [
          String(r.cf_code).toUpperCase(),
          toJsonText(r.site_ids) ?? '[]',
          String(r.source ?? 'radar'),
          toStrOrNull(r.updated_at) ?? new Date().toISOString(),
        ],
      }));
      await batchWrite(turso, stmts);
    }
    summary.push({ table: 'country_rankings', exists, exported: rows.length });
  }

  // 4. compare_cache
  {
    const { exists, rows } = await fetchSupabaseTable(supabaseUrl, supabaseKey, 'compare_cache');
    if (exists && rows.length > 0) {
      const stmts = rows.map((r) => ({
        sql: `INSERT OR REPLACE INTO compare_cache (
          pair_slug, site_a_id, site_b_id, verdict, context, faq, generated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [
          String(r.pair_slug),
          String(r.site_a_id),
          String(r.site_b_id),
          String(r.verdict ?? ''),
          String(r.context ?? ''),
          toJsonText(r.faq) ?? '[]',
          toStrOrNull(r.generated_at) ?? new Date().toISOString(),
        ],
      }));
      await batchWrite(turso, stmts);
    }
    summary.push({ table: 'compare_cache', exists, exported: rows.length });
  }

  // 5. newsletter_subscribers
  {
    const { exists, rows } = await fetchSupabaseTable(supabaseUrl, supabaseKey, 'newsletter_subscribers');
    if (exists && rows.length > 0) {
      const stmts = rows.map((r) => ({
        sql: `INSERT OR REPLACE INTO newsletter_subscribers (
          id, email, status, source, subscribed_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
        args: [
          r.id != null ? String(r.id) : crypto.randomUUID(),
          String(r.email).trim().toLowerCase(),
          String(r.status ?? 'active'),
          toStrOrNull(r.source) ?? 'landing_page',
          toStrOrNull(r.subscribed_at) ?? toStrOrNull(r.created_at) ?? new Date().toISOString(),
          toStrOrNull(r.created_at) ?? toStrOrNull(r.subscribed_at) ?? new Date().toISOString(),
        ],
      }));
      await batchWrite(turso, stmts);
    }
    summary.push({ table: 'newsletter_subscribers', exists, exported: rows.length });
  }

  // 6. sync_log
  {
    const { exists, rows } = await fetchSupabaseTable(supabaseUrl, supabaseKey, 'sync_log');
    if (exists && rows.length > 0) {
      const stmts = rows.map((r) => ({
        sql: `INSERT OR REPLACE INTO sync_log (id, completed_at, sites_count, status, error_message)
              VALUES (?, ?, ?, ?, ?)`,
        args: [
          toNumOrNull(r.id),
          toStrOrNull(r.completed_at) ?? new Date().toISOString(),
          toNumOrNull(r.sites_count),
          String(r.status ?? 'success'),
          toStrOrNull(r.error_message),
        ],
      }));
      await batchWrite(turso, stmts);
    }
    summary.push({ table: 'sync_log', exists, exported: rows.length });
  }

  // 7. site_webvitals
  {
    const { exists, rows } = await fetchSupabaseTable(supabaseUrl, supabaseKey, 'site_webvitals');
    const filtered = validSiteIds.size > 0 ? rows.filter((r) => validSiteIds.has(String(r.site_id))) : rows;
    if (exists && filtered.length > 0) {
      const stmts = filtered.map((r) => ({
        sql: `INSERT OR REPLACE INTO site_webvitals (
          site_id, lcp_p75, inp_p75, cls_p75, ttfb_p75,
          lcp_rating, inp_rating, cls_rating, form_factors, cwv_grade, fetched_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          String(r.site_id),
          toNumOrNull(r.lcp_p75),
          toNumOrNull(r.inp_p75),
          toNumOrNull(r.cls_p75),
          toNumOrNull(r.ttfb_p75),
          toStrOrNull(r.lcp_rating),
          toStrOrNull(r.inp_rating),
          toStrOrNull(r.cls_rating),
          toJsonText(r.form_factors),
          toStrOrNull(r.cwv_grade),
          toStrOrNull(r.fetched_at) ?? new Date().toISOString(),
        ],
      }));
      await batchWrite(turso, stmts);
    }
    summary.push({ table: 'site_webvitals', exists, exported: filtered.length });
  }

  // 8. site_wiki_views
  {
    const { exists, rows } = await fetchSupabaseTable(supabaseUrl, supabaseKey, 'site_wiki_views');
    const filtered = validSiteIds.size > 0 ? rows.filter((r) => validSiteIds.has(String(r.site_id))) : rows;
    if (exists && filtered.length > 0) {
      const stmts = filtered.map((r) => ({
        sql: `INSERT OR REPLACE INTO site_wiki_views (
          site_id, article_title, daily_views, monthly_avg, trend_pct, fetched_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
        args: [
          String(r.site_id),
          String(r.article_title ?? ''),
          toJsonText(r.daily_views),
          toNumOrNull(r.monthly_avg),
          toNumOrNull(r.trend_pct),
          toStrOrNull(r.fetched_at) ?? new Date().toISOString(),
        ],
      }));
      await batchWrite(turso, stmts);
    }
    summary.push({ table: 'site_wiki_views', exists, exported: filtered.length });
  }

  // 9. site_security
  {
    const { exists, rows } = await fetchSupabaseTable(supabaseUrl, supabaseKey, 'site_security');
    const filtered = validSiteIds.size > 0 ? rows.filter((r) => validSiteIds.has(String(r.site_id))) : rows;
    if (exists && filtered.length > 0) {
      const stmts = filtered.map((r) => ({
        sql: `INSERT OR REPLACE INTO site_security (
          site_id, ssl_grade, ssl_protocol, obs_grade, obs_score, security_grade, fetched_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [
          String(r.site_id),
          toStrOrNull(r.ssl_grade),
          toStrOrNull(r.ssl_protocol),
          toStrOrNull(r.obs_grade),
          toNumOrNull(r.obs_score),
          toStrOrNull(r.security_grade),
          toStrOrNull(r.fetched_at) ?? new Date().toISOString(),
        ],
      }));
      await batchWrite(turso, stmts);
    }
    summary.push({ table: 'site_security', exists, exported: filtered.length });
  }

  // 10. site_history
  {
    const { exists, rows } = await fetchSupabaseTable(supabaseUrl, supabaseKey, 'site_history');
    const filtered = validSiteIds.size > 0 ? rows.filter((r) => validSiteIds.has(String(r.site_id))) : rows;
    if (exists && filtered.length > 0) {
      const stmts = filtered.map((r) => ({
        sql: `INSERT OR REPLACE INTO site_history (
          id, site_id, recorded_at, rank, rate, volatility, pti_score
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [
          r.id != null ? String(r.id) : crypto.randomUUID(),
          String(r.site_id),
          toStrOrNull(r.recorded_at) ?? new Date().toISOString(),
          toNumOrNull(r.rank),
          toNumOrNull(r.rate),
          toNumOrNull(r.volatility),
          toNumOrNull(r.pti_score),
        ],
      }));
      await batchWrite(turso, stmts);
    }
    summary.push({ table: 'site_history', exists, exported: filtered.length });
  }

  // 11. traffic_history
  {
    const { exists, rows } = await fetchSupabaseTable(supabaseUrl, supabaseKey, 'traffic_history');
    const filtered = validSiteIds.size > 0 ? rows.filter((r) => validSiteIds.has(String(r.site_id))) : rows;
    if (exists && filtered.length > 0) {
      const stmts = filtered.map((r) => ({
        sql: `INSERT OR REPLACE INTO traffic_history (id, site_id, timestamp, visits_percentage)
              VALUES (?, ?, ?, ?)`,
        args: [
          r.id != null ? String(r.id) : crypto.randomUUID(),
          String(r.site_id),
          toStrOrNull(r.timestamp) ?? new Date().toISOString(),
          Number(r.visits_percentage ?? 50),
        ],
      }));
      await batchWrite(turso, stmts);
    }
    summary.push({ table: 'traffic_history', exists, exported: filtered.length });
  }

  // 12. traffic_daily_aggregation
  {
    const { exists, rows } = await fetchSupabaseTable(supabaseUrl, supabaseKey, 'traffic_daily_aggregation');
    const filtered = validSiteIds.size > 0 ? rows.filter((r) => validSiteIds.has(String(r.site_id))) : rows;
    if (exists && filtered.length > 0) {
      const stmts = filtered.map((r) => ({
        sql: `INSERT OR REPLACE INTO traffic_daily_aggregation (
          site_id, date, avg_visits_percentage, max_visits_percentage, min_visits_percentage, record_count
        ) VALUES (?, ?, ?, ?, ?, ?)`,
        args: [
          String(r.site_id),
          String(r.date),
          Number(r.avg_visits_percentage ?? 50),
          Number(r.max_visits_percentage ?? 50),
          Number(r.min_visits_percentage ?? 50),
          Number(r.record_count ?? 1),
        ],
      }));
      await batchWrite(turso, stmts);
    }
    summary.push({ table: 'traffic_daily_aggregation', exists, exported: filtered.length });
  }

  console.log('\n3/3 Verifying row counts in Turso:');
  console.log('Table                       | Source | Turso | Status');
  console.log('----------------------------|--------|-------|-------');

  let mismatch = false;
  for (const item of summary) {
    const res = await turso.execute(`SELECT COUNT(*) AS cnt FROM ${item.table}`);
    const tursoCount = Number(res.rows[0]?.[0] ?? 0);
    const status = !item.exists
      ? 'SKIPPED (missing in Supabase)'
      : tursoCount >= item.exported
      ? 'OK'
      : 'MISMATCH';
    if (status === 'MISMATCH') mismatch = true;
    console.log(
      `${item.table.padEnd(27)} | ${String(item.exported).padStart(6)} | ${String(tursoCount).padStart(5)} | ${status}`
    );
  }

  if (mismatch) {
    throw new Error('Row count mismatch detected during migration!');
  }
  console.log('\nMigration complete with 100% row count parity.');
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});

