import { cache } from 'react';
import { cachedQuery } from './cachedQuery';
import { getSites } from './getSites';
import { getTrendingData } from './getTrendingData';
import {
  computeWikiSpikePct,
  synthesizeMoveAttribution,
  type AttributionCategory,
  type AttributionConfidence,
  type MoveAttributionEvent,
} from './moveAttribution';
import { executeWithTimeout, isTursoConfigured, parseJsonField, rowsToObjects } from './turso';

export interface AttributedMoversResult {
  bySiteId: Record<string, MoveAttributionEvent>;
  events: MoveAttributionEvent[];
}

const VALID_CATEGORIES = new Set<AttributionCategory>([
  'AI Policy Shift',
  'Outage / Incident',
  'Mindshare Surge',
  'Multi-Signal Shift',
  'Rank Momentum',
]);

const VALID_CONFIDENCE = new Set<AttributionConfidence>(['high', 'medium', 'low']);

const getCachedAttributedMovers = cachedQuery(
  async function computeAttributedMovers(safeLimit: number): Promise<AttributedMoversResult> {
    const [sites, trending] = await Promise.all([getSites(), getTrendingData()]);

    const siteById = new Map(sites.map((s) => [s.id, s]));
    const primary = trending['7d'].available ? trending['7d'] : trending['24h'];

    const rankDeltaMap = new Map<string, number>();
    for (const item of [...primary.risers, ...primary.fallers]) {
      rankDeltaMap.set(item.id, item.delta);
    }

    const wikiSpikeMap = new Map<string, number>();
    const policyChangeMap = new Map<string, string[]>();
    const persistedEvents: MoveAttributionEvent[] = [];

    if (isTursoConfigured()) {
      const [wikiRs, policyRs, eventsRs] = await Promise.all([
        executeWithTimeout('SELECT site_id, daily_views FROM site_wiki_views', [], 2500),
        executeWithTimeout(
          'SELECT site_id, summary FROM site_ai_policy_changes ORDER BY changed_at DESC LIMIT 100',
          [],
          2500
        ),
        executeWithTimeout(
          `SELECT id, site_id, detected_at, timeframe, direction, rank_delta,
                  category_tag, headline, evidence_summary, evidence_signals, confidence
           FROM site_move_events
           ORDER BY detected_at DESC, ABS(rank_delta) DESC
           LIMIT ?`,
          [safeLimit],
          2500
        ),
      ]);

      if (wikiRs) {
        for (const row of rowsToObjects<{ site_id?: string; daily_views?: unknown }>(wikiRs)) {
          const sid = String(row.site_id ?? '');
          const parsed = parseJsonField<unknown[]>(row.daily_views, []);
          const spike = computeWikiSpikePct(parsed);
          if (sid && spike !== null) {
            wikiSpikeMap.set(sid, spike);
          }
        }
      }

      if (policyRs) {
        for (const row of rowsToObjects<{ site_id?: string; summary?: string }>(policyRs)) {
          const sid = String(row.site_id ?? '');
          const summary = String(row.summary ?? '').trim();
          if (sid && summary) {
            const list = policyChangeMap.get(sid) ?? [];
            list.push(summary);
            policyChangeMap.set(sid, list);
          }
        }
      }

      if (eventsRs) {
        for (const row of rowsToObjects<Record<string, unknown>>(eventsRs)) {
          const sid = String(row.site_id ?? '');
          const site = siteById.get(sid);
          if (!site) continue;

          const rawCategory = String(row.category_tag ?? 'Rank Momentum') as AttributionCategory;
          const categoryTag: AttributionCategory = VALID_CATEGORIES.has(rawCategory)
            ? rawCategory
            : 'Rank Momentum';

          const rawConf = String(row.confidence ?? 'medium') as AttributionConfidence;
          const confidence: AttributionConfidence = VALID_CONFIDENCE.has(rawConf) ? rawConf : 'medium';

          const rawDir = String(row.direction ?? 'attention');
          const direction: MoveAttributionEvent['direction'] =
            rawDir === 'up' ||
            rawDir === 'down' ||
            rawDir === 'policy' ||
            rawDir === 'outage' ||
            rawDir === 'attention'
              ? rawDir
              : 'attention';

          const tfRaw = String(row.timeframe ?? '7d');
          const timeframe: '24h' | '7d' | '30d' =
            tfRaw === '24h' || tfRaw === '7d' || tfRaw === '30d' ? tfRaw : '7d';

          persistedEvents.push({
            id: String(row.id ?? `${sid}:7d`),
            siteId: sid,
            siteName: site.name,
            detectedAt: String(row.detected_at ?? new Date().toISOString()),
            timeframe,
            direction,
            rankDelta: Number(row.rank_delta ?? 0),
            currentRank: site.rank,
            categoryTag,
            headline: String(row.headline ?? ''),
            evidenceSummary: String(row.evidence_summary ?? ''),
            evidenceSignals: parseJsonField<string[]>(row.evidence_signals, []),
            confidence,
          });
        }
      }
    }

    const bySiteMap = new Map<string, MoveAttributionEvent>();

    // Synthesize fresh live attributions for any current mover / wiki spike / policy change
    const candidateIds = new Set<string>([
      ...rankDeltaMap.keys(),
      ...wikiSpikeMap.keys(),
      ...policyChangeMap.keys(),
    ]);

    const detectedAt = primary.snapshotAt ?? new Date().toISOString();
    const tf: '24h' | '7d' = trending['7d'].available ? '7d' : '24h';

    for (const sid of candidateIds) {
      const site = siteById.get(sid);
      if (!site) continue;
      const synthesized = synthesizeMoveAttribution({
        siteId: sid,
        siteName: site.name,
        rankDelta: rankDeltaMap.get(sid) ?? 0,
        currentRank: site.rank,
        timeframe: tf,
        detectedAt,
        wikiSpikePct: wikiSpikeMap.get(sid) ?? null,
        recentPolicyChanges: policyChangeMap.get(sid) ?? [],
      });
      if (synthesized) {
        bySiteMap.set(sid, synthesized);
      }
    }

    // Merge persisted historical events when a site wasn't already covered live
    for (const ev of persistedEvents) {
      if (!bySiteMap.has(ev.siteId)) {
        bySiteMap.set(ev.siteId, ev);
      }
    }

    const events = Array.from(bySiteMap.values())
      .sort((a, b) => {
        const confScore = (c: AttributionConfidence) => (c === 'high' ? 3 : c === 'medium' ? 2 : 1);
        const diff = confScore(b.confidence) - confScore(a.confidence);
        if (diff !== 0) return diff;
        return Math.abs(b.rankDelta) - Math.abs(a.rankDelta);
      })
      .slice(0, safeLimit);

    const bySiteId: Record<string, MoveAttributionEvent> = {};
    for (const ev of bySiteMap.values()) {
      bySiteId[ev.siteId] = ev;
    }

    return { bySiteId, events };
  },
  ['pulse-move-attribution-v1'],
  { revalidate: 21600, tags: ['pulse-history', 'pulse-enrichment'] }
);

/**
 * Combines live recorded rank movers from getTrendingData() with Turso telemetry
 * (`site_wiki_views`, `site_ai_policy_changes`, and persisted `site_move_events`)
 * to explain WHY ranked platforms moved.
 */
export const getAttributedMovers = cache(async function getAttributedMovers(
  limit = 40
): Promise<AttributedMoversResult> {
  const safeLimit = Math.min(Math.max(Math.round(limit), 1), 100);
  return getCachedAttributedMovers(safeLimit);
});

