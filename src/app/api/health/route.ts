import { NextResponse } from 'next/server';
import { cronAuthError } from '../../../lib/auth';
import { cachedQuery } from '../../../lib/cachedQuery';
import { executeWithTimeout, isTursoConfigured, rowToObject } from '../../../lib/turso';
import { checkRateLimit } from '../../../lib/rateLimit';
import { getPipelineHealthSummary } from '../../../lib/pipelineHealth';

/**
 * /api/health - Sync-job health endpoint.
 *
 * Returns the last successful cron run timestamp so external uptime monitors
 * (e.g. BetterUptime, UptimeRobot) can alert when data goes stale.
 * Pass `?full=1` with `Authorization: Bearer <CRON_SECRET>` to inspect the internal 8-pipeline diagnostic breakdown.
 */

export const revalidate = 300;

const CRON_INTERVAL_SECONDS = 6 * 60 * 60; // 6 hours
const DEGRADED_MULTIPLIER = 2;             // alert at 2x interval = 12h

interface CachedSyncHealth {
  completedAtIso: string;
  sitesCount: number | null;
  status: string;
  source: string;
}

const getCachedSyncHealth = cachedQuery(
  async function fetchSyncHealth(): Promise<CachedSyncHealth | null> {
    const logRs = await executeWithTimeout(
      `SELECT completed_at, sites_count, status, error_message
       FROM sync_log
       ORDER BY completed_at DESC
       LIMIT 1`,
      [],
      2500
    );
    const data = logRs
      ? rowToObject<{
          completed_at: string;
          sites_count: number | null;
          status: string;
          error_message: string | null;
        }>(logRs)
      : null;

    if (data?.completed_at) {
      return {
        completedAtIso: new Date(data.completed_at).toISOString(),
        sitesCount: data.sites_count ?? null,
        status: data.status ?? 'success',
        source: 'sync_log',
      };
    }

    const siteRs = await executeWithTimeout(
      `SELECT updated_at FROM sites ORDER BY updated_at DESC LIMIT 1`,
      [],
      2500
    );
    const siteRow = siteRs ? rowToObject<{ updated_at: string | null }>(siteRs) : null;

    if (!siteRow?.updated_at) {
      return null;
    }

    return {
      completedAtIso: new Date(siteRow.updated_at).toISOString(),
      sitesCount: null,
      status: 'success',
      source: 'sites_table',
    };
  },
  ['pulse-health-sync-v1'],
  { revalidate: 300, tags: ['pulse-health', 'pulse-sites'] }
);

export async function GET(req: Request) {
  const rateLimitResponse = checkRateLimit(req, 10);
  if (rateLimitResponse) return rateLimitResponse;

  const includeFull = new URL(req.url).searchParams.get('full') === '1';
  if (includeFull) {
    const authErr = cronAuthError(req);
    if (authErr) return authErr;
  }

  if (!isTursoConfigured()) {
    return NextResponse.json(
      { ok: false, degraded: true, message: 'Database not configured' },
      { status: 503 }
    );
  }

  try {
    const syncHealth = await getCachedSyncHealth();
    if (!syncHealth) {
      return NextResponse.json(
        { ok: false, degraded: true, message: 'No sync records or site data found' },
        { status: 503 }
      );
    }

    const completedAt = new Date(syncHealth.completedAtIso);
    const ageSeconds = Math.floor((Date.now() - completedAt.getTime()) / 1000);
    const degraded = ageSeconds > CRON_INTERVAL_SECONDS * DEGRADED_MULTIPLIER;

    const pipelineHealth = includeFull
      ? await getPipelineHealthSummary().catch(() => null)
      : undefined;

    return NextResponse.json(
      {
        ok: true,
        lastSyncedAt: completedAt.toISOString(),
        ageSeconds,
        degraded,
        sitesCount: syncHealth.sitesCount,
        status: syncHealth.status,
        source: syncHealth.source,
        message: degraded
          ? `Data frozen - last sync was ${Math.round(ageSeconds / 3600)}h ago`
          : 'Sync healthy',
        ...(includeFull ? { pipelineHealth } : {}),
      },
      {
        headers: {
          'Cache-Control': includeFull
            ? 'private, no-store'
            : 'public, s-maxage=300, stale-while-revalidate=600',
        },
      }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, degraded: true, message },
      { status: 503 }
    );
  }
}
