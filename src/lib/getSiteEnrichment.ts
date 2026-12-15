import { cache } from 'react';
import { cachedQuery } from './cachedQuery';
import {
  executeWithTimeout,
  isTursoConfigured,
  parseJsonField,
  rowToObject,
  rowsToObjects,
} from './turso';

export interface SiteEnrichmentData {
  webVitals: Record<string, unknown> | null;
  wikiViews: Record<string, unknown> | null;
  security: Record<string, unknown> | null;
  aiPolicy: Record<string, unknown> | null;
  edgeStack: Record<string, unknown> | null;
}

const getCachedSiteEnrichment = cachedQuery(
  async function fetchSiteEnrichment(siteId: string): Promise<SiteEnrichmentData> {
    if (!isTursoConfigured() || !siteId) {
      return { webVitals: null, wikiViews: null, security: null, aiPolicy: null, edgeStack: null };
    }

    try {
      const [webVitalsRs, wikiRs, securityRs, aiPolicyRs, edgeStackRs] = await Promise.all([
        executeWithTimeout(
          'SELECT * FROM site_webvitals WHERE site_id = ? LIMIT 1',
          [siteId],
          2500
        ),
        executeWithTimeout(
          'SELECT * FROM site_wiki_views WHERE site_id = ? LIMIT 1',
          [siteId],
          2500
        ),
        executeWithTimeout(
          'SELECT * FROM site_security WHERE site_id = ? LIMIT 1',
          [siteId],
          2500
        ),
        executeWithTimeout(
          'SELECT * FROM site_ai_policy WHERE site_id = ? LIMIT 1',
          [siteId],
          2500
        ),
        executeWithTimeout(
          'SELECT * FROM site_edge_stack WHERE site_id = ? LIMIT 1',
          [siteId],
          2500
        ),
      ]);

      const webVitals = webVitalsRs ? rowToObject<Record<string, unknown>>(webVitalsRs) : null;
      if (webVitals) {
        webVitals.form_factors = parseJsonField(webVitals.form_factors, {});
      }

      const wikiViews = wikiRs ? rowToObject<Record<string, unknown>>(wikiRs) : null;
      if (wikiViews) {
        wikiViews.daily_views = parseJsonField(wikiViews.daily_views, []);
      }

      const security = securityRs ? rowToObject<Record<string, unknown>>(securityRs) : null;

      const aiPolicy = aiPolicyRs ? rowToObject<Record<string, unknown>>(aiPolicyRs) : null;
      if (aiPolicy) {
        aiPolicy.bot_rules = parseJsonField<Record<string, string>>(aiPolicy.bot_rules, {});
      }

      const edgeStack = edgeStackRs ? rowToObject<Record<string, unknown>>(edgeStackRs) : null;

      return { webVitals, wikiViews, security, aiPolicy, edgeStack };
    } catch {
      return { webVitals: null, wikiViews: null, security: null, aiPolicy: null, edgeStack: null };
    }
  },
  ['pulse-site-enrichment-v1'],
  { revalidate: 21600, tags: ['pulse-enrichment'] }
);

/**
 * Fetches cached CrUX Web Vitals, Wikipedia pageviews, Security Header grades,
 * AI crawler policies, and Edge stack fingerprints for a site from Turso.
 * Backed by a 6-hour cross-request Data Cache + React.cache() per-request memoization.
 */
export const getSiteEnrichment = cache(async function getSiteEnrichment(
  siteId: string
): Promise<SiteEnrichmentData> {
  return getCachedSiteEnrichment(siteId);
});

const getCachedWebVitalsRows = cachedQuery(
  async function fetchBatchWebVitalsRows(): Promise<[string, SiteEnrichmentData][]> {
    if (!isTursoConfigured()) return [];

    try {
      const rs = await executeWithTimeout('SELECT * FROM site_webvitals', [], 2500);
      if (!rs) return [];

      const rows = rowsToObjects<Record<string, unknown>>(rs);
      if (rows.length === 0) return [];

      const entries: [string, SiteEnrichmentData][] = [];
      for (const row of rows) {
        const rawId = (row.site_id as string) || (row.id as string);
        if (!rawId) continue;
        const siteId = rawId.toLowerCase();

        const parsedFormFactors = parseJsonField<Record<string, unknown>>(row.form_factors, {});
        const parsedMetrics = parseJsonField<Record<string, unknown>>(row.metrics, {});

        const ttfb =
          typeof row.ttfb_p75 === 'number'
            ? row.ttfb_p75
            : typeof row.p75_ttfb === 'number'
            ? row.p75_ttfb
            : typeof (parsedMetrics.ttfb as { p75?: number } | undefined)?.p75 === 'number'
            ? (parsedMetrics.ttfb as { p75?: number }).p75
            : undefined;

        const lcp =
          typeof row.lcp_p75 === 'number'
            ? row.lcp_p75
            : typeof row.p75_lcp === 'number'
            ? row.p75_lcp
            : typeof (parsedMetrics.lcp as { p75?: number } | undefined)?.p75 === 'number'
            ? (parsedMetrics.lcp as { p75?: number }).p75
            : undefined;

        const normalizedWebVitals: Record<string, unknown> = {
          ...row,
          form_factors: parsedFormFactors,
          ttfb_p75: ttfb,
          p75_ttfb: ttfb,
          lcp_p75: lcp,
          p75_lcp: lcp,
          metrics: {
            ...parsedMetrics,
            ttfb: typeof ttfb === 'number' ? { p75: ttfb } : undefined,
            lcp: typeof lcp === 'number' ? { p75: lcp } : undefined,
          },
        };

        entries.push([
          siteId,
          {
            webVitals: normalizedWebVitals,
            wikiViews: parseJsonField<Record<string, unknown> | null>(row.wiki_views, null),
            security: parseJsonField<Record<string, unknown> | null>(row.security, null),
            aiPolicy: null,
            edgeStack: null,
          },
        ]);
      }

      return entries;
    } catch {
      return [];
    }
  },
  ['pulse-webvitals-batch-v1'],
  { revalidate: 21600, tags: ['pulse-enrichment'] }
);

/**
 * Batch-fetches site enrichment telemetry from Turso using a 6-hour cross-request cache.
 * Returns a Map<string, SiteEnrichmentData> keyed by lowercased site ID for O(1) lookups.
 */
export const getBatchSiteEnrichment = cache(async function getBatchSiteEnrichment(): Promise<
  Map<string, SiteEnrichmentData>
> {
  const entries = await getCachedWebVitalsRows();
  return new Map(entries);
});
