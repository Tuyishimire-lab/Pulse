import { cache } from 'react';
import { executeWithTimeout, isTursoConfigured, rowToObject } from './turso';
import {
  evaluatePipelineFreshness,
  summarizePipelineHealth,
  type PipelineHealthSummary,
} from './pipelineHealthUtils';

interface AggregateRow {
  last_ts?: string | null;
  cnt?: number | null;
}

async function queryLatestAggregate(sql: string): Promise<{ lastRunAt: string | null; rowCount: number }> {
  const rs = await executeWithTimeout(sql, [], 2500);
  if (!rs) return { lastRunAt: null, rowCount: 0 };
  const row = rowToObject<AggregateRow>(rs);
  return {
    lastRunAt: typeof row?.last_ts === 'string' && row.last_ts ? row.last_ts : null,
    rowCount: typeof row?.cnt === 'number' ? row.cnt : Number(row?.cnt ?? 0) || 0,
  };
}

/**
 * Checks freshness and row counts across all 8 Pulse Turso data pipelines in parallel.
 */
export const getPipelineHealthSummary = cache(async function getPipelineHealthSummary(): Promise<PipelineHealthSummary> {
  const nowMs = Date.now();
  const checkedAt = new Date(nowMs).toISOString();

  if (!isTursoConfigured()) {
    const empty = [
      evaluatePipelineFreshness({
        id: 'sites',
        name: 'Engine v3 Rankings',
        cadence: 'Daily',
        lastRunAt: null,
        rowCount: 0,
        maxAgeHours: 36,
        detail: 'Database client unconfigured',
      }, nowMs),
    ];
    return summarizePipelineHealth(empty, checkedAt);
  }

  const [
    sitesAgg,
    historyAgg,
    aiPolicyAgg,
    edgeStackAgg,
    moveEventsAgg,
    globalDomainsAgg,
    weeklySnapAgg,
    digestAgg,
  ] = await Promise.all([
    queryLatestAggregate('SELECT MAX(updated_at) AS last_ts, COUNT(*) AS cnt FROM sites'),
    queryLatestAggregate('SELECT MAX(recorded_at) AS last_ts, COUNT(*) AS cnt FROM site_history'),
    queryLatestAggregate('SELECT MAX(fetched_at) AS last_ts, COUNT(*) AS cnt FROM site_ai_policy'),
    queryLatestAggregate('SELECT MAX(fetched_at) AS last_ts, COUNT(*) AS cnt FROM site_edge_stack'),
    queryLatestAggregate('SELECT MAX(detected_at) AS last_ts, COUNT(*) AS cnt FROM site_move_events'),
    queryLatestAggregate('SELECT MAX(updated_at) AS last_ts, COUNT(*) AS cnt FROM global_domains'),
    queryLatestAggregate('SELECT MAX(snapshot_date) AS last_ts, COUNT(*) AS cnt FROM weekly_snapshots'),
    queryLatestAggregate(
      'SELECT MAX(digest_dispatched_at) AS last_ts, COUNT(digest_dispatched_at) AS cnt FROM weekly_snapshots WHERE digest_dispatched_at IS NOT NULL'
    ),
  ]);

  const pipelines = [
    evaluatePipelineFreshness(
      {
        id: 'sites',
        name: 'Engine v3 Rankings',
        cadence: 'Daily 06:00 UTC',
        lastRunAt: sitesAgg.lastRunAt,
        rowCount: sitesAgg.rowCount,
        maxAgeHours: 36,
        detail: 'Tranco self-relative rank elasticity',
      },
      nowMs
    ),
    evaluatePipelineFreshness(
      {
        id: 'site_history',
        name: '6h Rank History',
        cadence: 'Every 6h',
        lastRunAt: historyAgg.lastRunAt,
        rowCount: historyAgg.rowCount,
        maxAgeHours: 14,
        detail: 'Vercel /api/cron/daily-job',
      },
      nowMs
    ),
    evaluatePipelineFreshness(
      {
        id: 'site_ai_policy',
        name: 'AI Crawler Audit',
        cadence: 'Daily',
        lastRunAt: aiPolicyAgg.lastRunAt,
        rowCount: aiPolicyAgg.rowCount,
        maxAgeHours: 36,
        detail: 'RFC 9309 + /llms.txt scanner',
      },
      nowMs
    ),
    evaluatePipelineFreshness(
      {
        id: 'site_edge_stack',
        name: 'Edge Stack Fingerprint',
        cadence: 'Daily',
        lastRunAt: edgeStackAgg.lastRunAt,
        rowCount: edgeStackAgg.rowCount,
        maxAgeHours: 36,
        detail: 'CDN, HTTP/3 Alt-Svc, HSTS, IPv6',
      },
      nowMs
    ),
    evaluatePipelineFreshness(
      {
        id: 'site_move_events',
        name: 'Movement Attribution',
        cadence: 'Daily',
        lastRunAt: moveEventsAgg.lastRunAt,
        rowCount: moveEventsAgg.rowCount,
        maxAgeHours: 36,
        detail: 'Why It Moved multi-signal synthesis',
      },
      nowMs
    ),
    evaluatePipelineFreshness(
      {
        id: 'global_domains',
        name: 'Tier-2 Global Index',
        cadence: 'Monthly',
        lastRunAt: globalDomainsAgg.lastRunAt,
        rowCount: globalDomainsAgg.rowCount,
        maxAgeHours: 840,
        detail: 'Top 2,500 Tranco Zipf index',
      },
      nowMs
    ),
    evaluatePipelineFreshness(
      {
        id: 'weekly_snapshots',
        name: 'Weekly Report Snapshots',
        cadence: 'Weekly',
        lastRunAt: weeklySnapAgg.lastRunAt,
        rowCount: weeklySnapAgg.rowCount,
        maxAgeHours: 192,
        detail: 'Report archive & baseline store',
      },
      nowMs
    ),
    evaluatePipelineFreshness(
      {
        id: 'weekly_digest',
        name: 'Weekly Email Digest',
        cadence: 'Mondays 08:00 UTC',
        lastRunAt: digestAgg.lastRunAt,
        rowCount: digestAgg.rowCount,
        maxAgeHours: 192,
        allowPending: true,
        detail: 'Resend subscriber batch dispatch',
      },
      nowMs
    ),
  ];

  return summarizePipelineHealth(pipelines, checkedAt);
});

