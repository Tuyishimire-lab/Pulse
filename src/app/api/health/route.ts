import { NextResponse } from 'next/server';
import { executeWithTimeout, isTursoConfigured, rowToObject } from '../../../lib/turso';
import { checkRateLimit } from '../../../lib/rateLimit';
import { getPipelineHealthSummary } from '../../../lib/pipelineHealth';

/**
 * /api/health - Sync-job health endpoint.
 *
 * Returns the last successful cron run timestamp so external uptime monitors
 * (e.g. BetterUptime, UptimeRobot) can alert when data goes stale.
 */

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const CRON_INTERVAL_SECONDS = 6 * 60 * 60; // 6 hours
const DEGRADED_MULTIPLIER = 2;             // alert at 2x interval = 12h

export async function GET(req: Request) {
  const rateLimitResponse = checkRateLimit(req, 10);
  if (rateLimitResponse) return rateLimitResponse;

  if (!isTursoConfigured()) {
    return NextResponse.json(
      { ok: false, degraded: true, message: 'Database not configured' },
      { status: 503 }
    );
  }

  try {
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

    let completedAt: Date;
    let sitesCount: number | null = null;
    let status = 'success';
    let source = 'sync_log';

    if (data?.completed_at) {
      completedAt = new Date(data.completed_at);
      sitesCount = data.sites_count ?? null;
      status = data.status ?? 'success';
    } else {
      const siteRs = await executeWithTimeout(
        `SELECT MAX(updated_at) AS updated_at, COUNT(*) AS total_sites FROM sites`,
        [],
        2500
      );
      const siteRow = siteRs
        ? rowToObject<{ updated_at: string | null; total_sites: number | null }>(siteRs)
        : null;

      if (!siteRow?.updated_at) {
        return NextResponse.json(
          { ok: false, degraded: true, message: 'No sync records or site data found' },
          { status: 503 }
        );
      }

      completedAt = new Date(siteRow.updated_at);
      sitesCount = siteRow.total_sites ?? null;
      source = 'sites_table';
    }

    const ageSeconds = Math.floor((Date.now() - completedAt.getTime()) / 1000);
    const degraded = ageSeconds > CRON_INTERVAL_SECONDS * DEGRADED_MULTIPLIER;
    const pipelineHealth = await getPipelineHealthSummary().catch(() => null);

    return NextResponse.json({
      ok: true,
      lastSyncedAt: completedAt.toISOString(),
      ageSeconds,
      degraded,
      sitesCount,
      status,
      source,
      message: degraded
        ? `Data frozen - last sync was ${Math.round(ageSeconds / 3600)}h ago`
        : 'Sync healthy',
      pipelineHealth,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, degraded: true, message },
      { status: 503 }
    );
  }
}
