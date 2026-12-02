/**
 * getSites.ts - Unified Site Data Fetcher (Turso / libSQL)
 *
 * Single source of truth for site data across all surfaces:
 *   - Live Dashboard    (page.tsx → HomeClient.tsx)
 *   - Weekly Report     (reportGenerator.ts)
 *   - Compare Pages     (compare/[pair]/page.tsx)
 *   - Top Sites         (top-sites/[country]/page.tsx)
 *   - Site Detail Pages (sites/[id]/page.tsx)
 *
 * Strategy:
 *   1. Fetch live rank/rate/baseline from Turso `sites` table (ordered by rank)
 *   2. Merge with SITE_META from sites.ts for static metadata (color, logo, glow, asn)
 *   3. Fall back to full SITES array from sites.ts if Turso is unavailable
 */

import { cache } from 'react';
import { SITES, SITE_META, type SiteConfig } from '../app/data/sites';
import type { SiteDbRow } from '../types/radar';
import { parseTrafficMetric } from './metrics';
import {
  executeWithTimeout,
  isTursoConfigured,
  parseJsonField,
  rowToObject,
  rowsToObjects,
} from './turso';

function rowToSiteConfig(
  row: SiteDbRow,
  history?: { rank: number; date: string }[]
): SiteConfig {
  const meta = SITE_META[row.id] ?? {};
  const parsedBaseline = parseTrafficMetric(row.baseline);
  const baselineRaw =
    parsedBaseline > 0 ? parsedBaseline : (row.baseline_raw ?? row.baselineRaw ?? 0);
  const keywords = parseJsonField<string[] | undefined>(row.keywords, undefined);
  const parsedRowHistory = parseJsonField<{ rank: number; date: string }[] | undefined>(
    row.rank_history,
    undefined
  );
  const rank_history =
    history && history.length > 0 ? history : parsedRowHistory;

  return {
    ...meta,
    ...row,
    keywords,
    baselineRaw,
    rank_history,
  } as SiteConfig;
}

/**
 * Fetch all sites from Turso, merged with static metadata and weekly snapshot rank history.
 * Falls back to SITES from sites.ts if Turso is unreachable.
 * Wrapped in React.cache() to deduplicate multiple calls during the same render pass.
 */
export const getSites = cache(async function getSites(_revalidate = 60): Promise<SiteConfig[]> {
  void _revalidate;

  if (isTursoConfigured()) {
    try {
      const [sitesRs, snapsRs] = await Promise.all([
        executeWithTimeout(
          `SELECT id, name, url, rank, category, baseline, baseline_raw, rate, progress, keywords, rank_history, updated_at
           FROM sites
           ORDER BY rank ASC`,
          [],
          2500
        ),
        executeWithTimeout(
          `SELECT snapshot_date, sites_data
           FROM weekly_snapshots
           ORDER BY snapshot_date ASC`,
          [],
          2500
        ),
      ]);

      const rankHistoryMap: Record<string, { rank: number; date: string }[]> = {};
      if (snapsRs) {
        const snapshots = rowsToObjects<{
          snapshot_date: string | null;
          sites_data: unknown;
        }>(snapsRs);

        for (const snap of snapshots) {
          const dateStr = snap.snapshot_date ? String(snap.snapshot_date).split('T')[0] : '';
          const parsedSites = parseJsonField<{ id: string; rank: number }[]>(
            snap.sites_data,
            []
          );
          for (const item of parsedSites) {
            if (item && item.id && typeof item.rank === 'number') {
              if (!rankHistoryMap[item.id]) rankHistoryMap[item.id] = [];
              rankHistoryMap[item.id].push({ rank: item.rank, date: dateStr });
            }
          }
        }
      }

      if (sitesRs) {
        const rows = rowsToObjects<SiteDbRow>(sitesRs);
        if (rows.length > 0) {
          const dbSites = rows.map((row) => rowToSiteConfig(row, rankHistoryMap[row.id]));
          const dbSiteIds = new Set(dbSites.map((s) => s.id));
          const missingFromDb = SITES.filter((s) => !dbSiteIds.has(s.id));
          return [...dbSites, ...missingFromDb];
        }
      }
    } catch (err) {
      console.warn('[getSites] Turso unreachable:', err);
    }
  }

  return SITES;
});

/**
 * Fetch a single site by ID.
 * Tries Turso first, falls back to SITES static lookup.
 * Wrapped in React.cache() to deduplicate calls between generateMetadata and Page.
 */
export const getSiteById = cache(async function getSiteById(id: string): Promise<SiteConfig | null> {
  if (isTursoConfigured()) {
    try {
      const [siteRs, snapsRs] = await Promise.all([
        executeWithTimeout(
          `SELECT id, name, url, rank, category, baseline, baseline_raw, rate, progress, keywords, rank_history, updated_at
           FROM sites
           WHERE id = ?
           LIMIT 1`,
          [id],
          2500
        ),
        executeWithTimeout(
          `SELECT snapshot_date, sites_data
           FROM weekly_snapshots
           ORDER BY snapshot_date ASC`,
          [],
          2500
        ),
      ]);

      let siteHistory: { rank: number; date: string }[] | undefined = undefined;
      if (snapsRs) {
        const snapshots = rowsToObjects<{
          snapshot_date: string | null;
          sites_data: unknown;
        }>(snapsRs);
        const hist: { rank: number; date: string }[] = [];
        for (const snap of snapshots) {
          const dateStr = snap.snapshot_date ? String(snap.snapshot_date).split('T')[0] : '';
          const parsedSites = parseJsonField<{ id: string; rank: number }[]>(
            snap.sites_data,
            []
          );
          const item = parsedSites.find((s) => s && s.id === id);
          if (item && typeof item.rank === 'number') {
            hist.push({ rank: item.rank, date: dateStr });
          }
        }
        if (hist.length > 0) siteHistory = hist;
      }

      if (siteRs) {
        const row = rowToObject<SiteDbRow>(siteRs);
        if (row) {
          return rowToSiteConfig(row, siteHistory);
        }
      }
    } catch {
      // Fallback to static lookup
    }
  }

  return SITES.find((s) => s.id === id) ?? null;
});
