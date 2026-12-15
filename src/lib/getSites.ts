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
import { cachedQuery } from './cachedQuery';
import { parseTrafficMetric } from './metrics';
import {
  executeWithTimeout,
  isTursoConfigured,
  parseJsonField,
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

const getCachedSites = cachedQuery(
  async function fetchSitesFromTurso(): Promise<SiteConfig[]> {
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
  },
  ['pulse-sites-v1'],
  { revalidate: 21600, tags: ['pulse-sites'] }
);

/**
 * Fetch all sites from Turso, merged with static metadata and weekly snapshot rank history.
 * Falls back to SITES from sites.ts if Turso is unreachable.
 * Backed by a 6-hour cross-request Data Cache + React.cache() per-request memoization.
 */
export const getSites = cache(async function getSites(_revalidate = 21600): Promise<SiteConfig[]> {
  void _revalidate;
  return getCachedSites();
});

/**
 * Fetch a single site by ID from the cached sites list.
 * Avoids extra Turso `weekly_snapshots` and `sites` reads on every `/sites/[id]` render.
 */
export const getSiteById = cache(async function getSiteById(id: string): Promise<SiteConfig | null> {
  const sites = await getSites();
  return sites.find((s) => s.id === id) ?? null;
});
