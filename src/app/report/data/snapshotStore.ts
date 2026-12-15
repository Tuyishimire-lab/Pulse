import { cachedQuery } from '../../../lib/cachedQuery';
import { getAllCountryRankings } from '../../../lib/getCountrySites';
import {
  executeWithTimeout,
  isTursoConfigured,
  parseJsonField,
  rowsToObjects,
} from '../../../lib/turso';
import {
  getPriorWeekSlug,
  getYoYWeekSlug,
  weekSlugFromDate,
} from '../../../lib/weekSlug';
import type {
  CountryRankingRow,
  MultiHorizonSnapshots,
  SiteSummary,
  SiteWebVitalsRow,
  SiteWikiViewsRow,
  WeeklySnapshot,
} from './types';

/* ── Turso snapshot parsing helpers ─────────────────────────────────────── */

function hydrateSnapshotRow(raw: Record<string, unknown>): WeeklySnapshot | null {
  const sites_data = parseJsonField<SiteSummary[] | null>(raw.sites_data, null);
  if (!Array.isArray(sites_data)) return null;

  const category_totals = parseJsonField<Record<string, { count: number; totalRate: number }>>(
    raw.category_totals,
    {}
  );
  const ai_stories = raw.ai_stories
    ? parseJsonField<{ title: string; summary: string; tag: string; tagColor: string }[] | undefined>(
        raw.ai_stories,
        undefined
      )
    : undefined;
  const intraweek_metrics = raw.intraweek_metrics
    ? parseJsonField<Record<string, unknown> | null>(raw.intraweek_metrics, null)
    : null;

  return {
    ...raw,
    sites_data,
    category_totals,
    ai_stories,
    intraweek_metrics,
  } as WeeklySnapshot;
}

/* ── Fetch snapshots from Turso ─────────────────────────────────────────── */

/**
 * Executes a single batched query protected by a 2500ms timeout guard.
 * Queries snapshots across multi-period horizons: current (T), WoW (T-1), MoM (T-4), QoQ (T-13), and YoY (T-52).
 */
export async function fetchMultiHorizonSnapshots(
  currentSlug: string,
  timeoutMs = 2500
): Promise<MultiHorizonSnapshots> {
  if (!isTursoConfigured()) {
    return { current: null, wow: null, mom: null, qoq: null, yoy: null };
  }

  const wowSlug = getPriorWeekSlug(currentSlug, 1);
  const momSlug = getPriorWeekSlug(currentSlug, 4);
  const qoqSlug = getPriorWeekSlug(currentSlug, 13);
  const yoySlug = getYoYWeekSlug(currentSlug);

  const targetSlugs = Array.from(
    new Set([currentSlug, wowSlug, momSlug, qoqSlug, yoySlug].filter(Boolean) as string[])
  );

  if (targetSlugs.length === 0) {
    return { current: null, wow: null, mom: null, qoq: null, yoy: null };
  }

  try {
    const placeholders = targetSlugs.map(() => '?').join(', ');
    const rs = await executeWithTimeout(
      `SELECT week_slug, snapshot_date, sites_data, category_totals, total_rate, outage_count, ai_stories, intraweek_metrics
       FROM weekly_snapshots
       WHERE week_slug IN (${placeholders})`,
      targetSlugs,
      timeoutMs
    );

    if (!rs) {
      return { current: null, wow: null, mom: null, qoq: null, yoy: null };
    }

    const rows = rowsToObjects<Record<string, unknown>>(rs);
    const map = new Map<string, WeeklySnapshot>();
    for (const raw of rows) {
      const hydrated = hydrateSnapshotRow(raw);
      if (hydrated) {
        map.set(hydrated.week_slug, hydrated);
      }
    }

    return {
      current: map.get(currentSlug) || null,
      wow: wowSlug ? map.get(wowSlug) || null : null,
      mom: momSlug ? map.get(momSlug) || null : null,
      qoq: qoqSlug ? map.get(qoqSlug) || null : null,
      yoy: yoySlug ? map.get(yoySlug) || null : null,
    };
  } catch (err) {
    console.warn('[MultiHorizon] Query error or timeout:', err);
    return { current: null, wow: null, mom: null, qoq: null, yoy: null };
  }
}

/** Fetch recent snapshots to compute rolling historical health baselines */
export async function fetchRecentSnapshots(limit = 8, timeoutMs = 2500): Promise<WeeklySnapshot[]> {
  if (!isTursoConfigured()) return [];

  try {
    const rs = await executeWithTimeout(
      `SELECT week_slug, snapshot_date, outage_count, total_rate
       FROM weekly_snapshots
       ORDER BY snapshot_date DESC
       LIMIT ?`,
      [limit],
      timeoutMs
    );
    if (!rs) return [];
    return rowsToObjects<WeeklySnapshot>(rs);
  } catch {
    return [];
  }
}

/**
 * Reads sovereign country rankings from cached `getAllCountryRankings()`.
 */
export async function fetchSovereignCountryRankings(timeoutMs = 2500): Promise<CountryRankingRow[]> {
  void timeoutMs;
  try {
    const rankings = await getAllCountryRankings();
    return Array.from(rankings.values()).map((r) => ({
      cf_code: r.cfCode,
      site_ids: r.siteIds,
      source: r.source,
      updated_at: r.updatedAt,
    }));
  } catch {
    return [];
  }
}

const getCachedWebVitalsTelemetry = cachedQuery(
  async function loadWebVitalsTelemetry(timeoutMs: number): Promise<SiteWebVitalsRow[]> {
    if (!isTursoConfigured()) return [];

    try {
      const rs = await executeWithTimeout(
        'SELECT site_id, lcp_p75, inp_p75, cls_p75, lcp_rating, inp_rating, cls_rating, cwv_grade, fetched_at FROM site_webvitals',
        [],
        timeoutMs
      );
      if (!rs) return [];
      return rowsToObjects<SiteWebVitalsRow>(rs);
    } catch {
      return [];
    }
  },
  ['pulse-report-webvitals-v1'],
  { revalidate: 21600, tags: ['pulse-enrichment'] }
);

/**
 * Queries Core Web Vitals telemetry from site_webvitals protected by timeout guard & 6h cache.
 */
export async function fetchWebVitalsTelemetry(timeoutMs = 2500): Promise<SiteWebVitalsRow[]> {
  return getCachedWebVitalsTelemetry(timeoutMs);
}

const getCachedWikiMindshareTelemetry = cachedQuery(
  async function loadWikiMindshareTelemetry(timeoutMs: number): Promise<SiteWikiViewsRow[]> {
    if (!isTursoConfigured()) return [];

    try {
      const rs = await executeWithTimeout(
        'SELECT site_id, article_title, daily_views, monthly_avg, trend_pct, fetched_at FROM site_wiki_views',
        [],
        timeoutMs
      );
      if (!rs) return [];
      const rows = rowsToObjects<SiteWikiViewsRow & { daily_views: unknown }>(rs);
      return rows.map((r) => ({
        ...r,
        daily_views: parseJsonField<{ date: string; views: number }[]>(r.daily_views, []),
      }));
    } catch {
      return [];
    }
  },
  ['pulse-report-wiki-views-v1'],
  { revalidate: 21600, tags: ['pulse-enrichment'] }
);

/**
 * Queries Wikipedia mindshare telemetry from site_wiki_views protected by timeout guard & 6h cache.
 */
export async function fetchWikiMindshareTelemetry(timeoutMs = 2500): Promise<SiteWikiViewsRow[]> {
  return getCachedWikiMindshareTelemetry(timeoutMs);
}

/** Fallback: generate slugs for current + 3 past weeks */
function getDateBasedSlugs(): string[] {
  const slugs: string[] = [];
  const now = new Date();
  for (let i = 0; i < 4; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() - i * 7);
    slugs.push(weekSlugFromDate(d));
  }
  return [...new Set(slugs)];
}

/** Get available report slugs (from Turso + fallback date generation) */
export async function getReportSlugs(timeoutMs = 2500): Promise<string[]> {
  const dateSlugs = getDateBasedSlugs();

  if (!isTursoConfigured()) return dateSlugs;

  try {
    const rs = await executeWithTimeout(
      `SELECT week_slug
       FROM weekly_snapshots
       ORDER BY snapshot_date DESC
       LIMIT 52`,
      [],
      timeoutMs
    );
    if (!rs) return dateSlugs;

    const rows = rowsToObjects<{ week_slug: string }>(rs);
    if (rows.length === 0) return dateSlugs;

    const dbSlugs = rows.map((d) => d.week_slug);
    const allSlugs = [...new Set([...dbSlugs, ...dateSlugs])];
    allSlugs.sort((a, b) => b.localeCompare(a));
    return allSlugs;
  } catch {
    return dateSlugs;
  }
}

