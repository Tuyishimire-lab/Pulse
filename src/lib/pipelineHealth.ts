import { cache } from 'react';
import { cachedQuery } from './cachedQuery';
import { executeWithTimeout, isTursoConfigured, rowToObject } from './turso';
import {
  evaluatePipelineFreshness,
  summarizePipelineHealth,
  type PipelineHealthSummary,
} from './pipelineHealthUtils';

interface TimestampRow {
  last_ts?: string | null;
}

async function queryLatestTimestamp(sql: string): Promise<string | null> {
  const rs = await executeWithTimeout(sql, [], 2500);
  if (!rs) return null;
  const row = rowToObject<TimestampRow>(rs);
  return typeof row?.last_ts === 'string' && row.last_ts ? row.last_ts : null;
}

/**
 * Checks freshness across all 8 Pulse Turso data pipelines using indexed 1-row seeks.
 * Avoids full-table row count scans and caches results across requests for 30 minutes.
 */
const getCachedPipelineHealthSummary = cachedQuery(
  async function fetchPipelineHealthSummary(): Promise<PipelineHealthSummary> {
    const nowMs = Date.now();
    const checkedAt = new Date(nowMs).toISOString();

    if (!isTursoConfigured()) {
      const empty = [
        evaluatePipelineFreshness(
          {
            id: 'sites',
            name: 'Engine v3 Rankings',
            cadence: 'Daily',
            lastRunAt: null,
            scaleLabel: '200 flagship',
            maxAgeHours: 36,
            detail: 'Database client unconfigured',
          },
          nowMs
        ),
      ];
      return summarizePipelineHealth(empty, checkedAt);
    }

    const [
      sitesLastRun,
      historyLastRun,
      aiPolicyLastRun,
      edgeStackLastRun,
      moveEventsLastRun,
      globalDomainsLastRun,
      weeklySnapLastRun,
      digestLastRun,
    ] = await Promise.all([
      queryLatestTimestamp('SELECT updated_at AS last_ts FROM sites ORDER BY updated_at DESC LIMIT 1'),
      queryLatestTimestamp(
        'SELECT recorded_at AS last_ts FROM site_history ORDER BY recorded_at DESC LIMIT 1'
      ),
      queryLatestTimestamp(
        'SELECT fetched_at AS last_ts FROM site_ai_policy ORDER BY fetched_at DESC LIMIT 1'
      ),
      queryLatestTimestamp(
        'SELECT fetched_at AS last_ts FROM site_edge_stack ORDER BY fetched_at DESC LIMIT 1'
      ),
      queryLatestTimestamp(
        'SELECT detected_at AS last_ts FROM site_move_events ORDER BY detected_at DESC LIMIT 1'
      ),
      queryLatestTimestamp(
        'SELECT updated_at AS last_ts FROM global_domains ORDER BY updated_at DESC LIMIT 1'
      ),
      queryLatestTimestamp(
        'SELECT snapshot_date AS last_ts FROM weekly_snapshots ORDER BY snapshot_date DESC LIMIT 1'
      ),
      queryLatestTimestamp(
        'SELECT digest_dispatched_at AS last_ts FROM weekly_snapshots WHERE digest_dispatched_at IS NOT NULL ORDER BY digest_dispatched_at DESC LIMIT 1'
      ),
    ]);

    const pipelines = [
      evaluatePipelineFreshness(
        {
          id: 'sites',
          name: 'Engine v3 Rankings',
          cadence: 'Daily 06:00 UTC',
          lastRunAt: sitesLastRun,
          scaleLabel: '200 flagship',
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
          lastRunAt: historyLastRun,
          scaleLabel: '6h snapshots',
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
          lastRunAt: aiPolicyLastRun,
          scaleLabel: '200 policies',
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
          lastRunAt: edgeStackLastRun,
          scaleLabel: '200 edge',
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
          lastRunAt: moveEventsLastRun,
          scaleLabel: '30d events',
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
          lastRunAt: globalDomainsLastRun,
          scaleLabel: '2,500 global',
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
          lastRunAt: weeklySnapLastRun,
          scaleLabel: 'Weekly archive',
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
          lastRunAt: digestLastRun,
          scaleLabel: 'Mon 08:00 UTC',
          maxAgeHours: 192,
          allowPending: true,
          detail: 'Resend subscriber batch dispatch',
        },
        nowMs
      ),
    ];

    return summarizePipelineHealth(pipelines, checkedAt);
  },
  ['pulse-pipeline-health-v1'],
  { revalidate: 1800, tags: ['pulse-health', 'pulse-sites'] }
);

export const getPipelineHealthSummary = cache(async function getPipelineHealthSummary(): Promise<PipelineHealthSummary> {
  return getCachedPipelineHealthSummary();
});
