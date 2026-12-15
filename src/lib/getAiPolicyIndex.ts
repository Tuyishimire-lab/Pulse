import { cache } from 'react';
import { cachedQuery } from './cachedQuery';
import { getSites } from './getSites';
import {
  executeWithTimeout,
  isTursoConfigured,
  parseJsonField,
  rowsToObjects,
} from './turso';
import {
  computeAiIndexSummary,
  normalizeBotStatus,
  normalizePolicyTier,
  type AiIndexSiteRow,
  type AiIndexSummary,
  type AiPolicyChangeRecord,
  type BotStatus,
  type SiteAiPolicyRecord,
  type SiteEdgeStackRecord,
} from './aiPolicyMetrics';

export interface AiPolicyIndexData {
  rows: AiIndexSiteRow[];
  changes: AiPolicyChangeRecord[];
  summary: AiIndexSummary;
  updatedAt: string | null;
}

function toBool(v: unknown): boolean {
  return v === 1 || v === true || v === '1';
}

const getCachedAiPolicyIndex = cachedQuery(
  async function fetchAiPolicyIndex(): Promise<AiPolicyIndexData> {
    const sites = await getSites();
    const siteById = new Map(sites.map((s) => [s.id, s]));

    const policyMap = new Map<string, SiteAiPolicyRecord>();
    const edgeMap = new Map<string, SiteEdgeStackRecord>();
    let changes: AiPolicyChangeRecord[] = [];
    let latestFetchedAt: string | null = null;

    if (isTursoConfigured()) {
      try {
        const [policyRs, edgeRs, changesRs] = await Promise.all([
          executeWithTimeout(
            `SELECT site_id, robots_status, robots_url, llms_txt_present, llms_txt_url,
                    llms_full_present, ai_openness_score, policy_tier, bot_rules, rules_hash, fetched_at
             FROM site_ai_policy`,
            [],
            2500
          ),
          executeWithTimeout(
            `SELECT site_id, cdn_provider, server_header, http3_supported, hsts_enabled,
                    ipv6_supported, ttfb_probe_ms, fetched_at
             FROM site_edge_stack`,
            [],
            2500
          ),
          executeWithTimeout(
            `SELECT id, site_id, changed_at, target, previous_status, new_status, summary
             FROM site_ai_policy_changes
             ORDER BY changed_at DESC, id DESC
             LIMIT 30`,
            [],
            2500
          ),
        ]);

        if (policyRs) {
          const pRows = rowsToObjects<Record<string, unknown>>(policyRs);
          for (const r of pRows) {
            const siteId = String(r.site_id || '');
            if (!siteId) continue;
            const rawRules = parseJsonField<Record<string, unknown>>(r.bot_rules, {});
            const normalizedRules: Record<string, BotStatus> = {};
            for (const [k, v] of Object.entries(rawRules)) {
              normalizedRules[k] = normalizeBotStatus(v);
            }
            const fetchedAt = typeof r.fetched_at === 'string' ? r.fetched_at : null;
            if (fetchedAt && (!latestFetchedAt || fetchedAt > latestFetchedAt)) {
              latestFetchedAt = fetchedAt;
            }
            policyMap.set(siteId, {
              site_id: siteId,
              robots_status: typeof r.robots_status === 'number' ? r.robots_status : null,
              robots_url: typeof r.robots_url === 'string' ? r.robots_url : null,
              llms_txt_present: toBool(r.llms_txt_present),
              llms_txt_url: typeof r.llms_txt_url === 'string' ? r.llms_txt_url : null,
              llms_full_present: toBool(r.llms_full_present),
              ai_openness_score: typeof r.ai_openness_score === 'number' ? r.ai_openness_score : 0,
              policy_tier: normalizePolicyTier(r.policy_tier),
              bot_rules: normalizedRules,
              rules_hash: typeof r.rules_hash === 'string' ? r.rules_hash : null,
              fetched_at: fetchedAt,
            });
          }
        }

        if (edgeRs) {
          const eRows = rowsToObjects<Record<string, unknown>>(edgeRs);
          for (const r of eRows) {
            const siteId = String(r.site_id || '');
            if (!siteId) continue;
            const fetchedAt = typeof r.fetched_at === 'string' ? r.fetched_at : null;
            if (fetchedAt && (!latestFetchedAt || fetchedAt > latestFetchedAt)) {
              latestFetchedAt = fetchedAt;
            }
            edgeMap.set(siteId, {
              site_id: siteId,
              cdn_provider: typeof r.cdn_provider === 'string' ? r.cdn_provider : 'Unknown',
              server_header: typeof r.server_header === 'string' ? r.server_header : null,
              http3_supported: toBool(r.http3_supported),
              hsts_enabled: toBool(r.hsts_enabled),
              ipv6_supported: toBool(r.ipv6_supported),
              ttfb_probe_ms: typeof r.ttfb_probe_ms === 'number' ? r.ttfb_probe_ms : null,
              fetched_at: fetchedAt,
            });
          }
        }

        if (changesRs) {
          const cRows = rowsToObjects<Record<string, unknown>>(changesRs);
          changes = cRows.map((c) => {
            const siteId = String(c.site_id || '');
            const site = siteById.get(siteId);
            return {
              id: typeof c.id === 'number' ? c.id : 0,
              site_id: siteId,
              site_name: site?.name ?? siteId,
              site_rank: site?.rank ?? null,
              changed_at: String(c.changed_at || ''),
              target: String(c.target || ''),
              previous_status: String(c.previous_status || ''),
              new_status: String(c.new_status || ''),
              summary: String(c.summary || ''),
            };
          });
        }
      } catch (err) {
        console.warn('[AiPolicyIndex] Failed querying Turso:', err);
      }
    }

    const rows: AiIndexSiteRow[] = sites.map((s) => ({
      id: s.id,
      name: s.name,
      url: s.url,
      rank: s.rank,
      category: s.category,
      logo: s.logo,
      color: s.color,
      baseline: s.baseline,
      rate: s.rate,
      aiPolicy: policyMap.get(s.id) ?? null,
      edgeStack: edgeMap.get(s.id) ?? null,
    }));

    const summary = computeAiIndexSummary(rows);

    return {
      rows,
      changes,
      summary,
      updatedAt: latestFetchedAt,
    };
  },
  ['pulse-ai-index-v1'],
  { revalidate: 21600, tags: ['pulse-enrichment', 'pulse-sites'] }
);

export const getAiPolicyIndex = cache(async function getAiPolicyIndex(): Promise<AiPolicyIndexData> {
  return getCachedAiPolicyIndex();
});

