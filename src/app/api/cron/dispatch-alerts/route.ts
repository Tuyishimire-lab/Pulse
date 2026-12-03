import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { cronAuthError } from '../../../../lib/auth';
import { getAttributedMovers } from '../../../../lib/getMoveAttribution';
import { executeWithTimeout, isTursoConfigured, parseJsonField, rowsToObjects } from '../../../../lib/turso';
import {
  evaluateAlertMatches,
  formatWebhookPayload,
  validateWebhookTarget,
  type AlertChannelType,
} from '../../../../lib/watchlistAlerts';

async function runDispatch(request: Request) {
  const authErr = cronAuthError(request);
  if (authErr) return authErr;

  if (!isTursoConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Turso database is not configured.' },
      { status: 503 }
    );
  }

  const [alertsRs, attributed] = await Promise.all([
    executeWithTimeout(
      `SELECT id, label, channel_type, webhook_url, watched_targets,
              trigger_rank_delta, trigger_ai_policy, trigger_outage, secret_token
       FROM watchlist_alerts
       WHERE status = 'active'`,
      [],
      2500
    ),
    getAttributedMovers(100),
  ]);

  const rules = alertsRs ? rowsToObjects<Record<string, unknown>>(alertsRs) : [];
  let triggeredCount = 0;
  let deliveredCount = 0;

  for (const row of rules) {
    const id = String(row.id ?? '');
    const label = String(row.label ?? '');
    const channelType = String(row.channel_type ?? 'webhook') as AlertChannelType;
    const webhookUrl = String(row.webhook_url ?? '');
    const watchedTargets = parseJsonField<string[]>(row.watched_targets, []);

    const matches = evaluateAlertMatches(
      {
        watchedTargets,
        triggerRankDelta: Number(row.trigger_rank_delta ?? 3),
        triggerAiPolicy: row.trigger_ai_policy === 1,
        triggerOutage: row.trigger_outage === 1,
      },
      attributed.events
    );

    if (matches.length === 0) continue;
    triggeredCount++;

    const validation = validateWebhookTarget(channelType, webhookUrl);
    if (!validation.valid || !validation.normalizedUrl) {
      await executeWithTimeout(
        `INSERT INTO alert_deliveries (alert_id, event_type, payload_summary, http_status)
         VALUES (?, 'blocked', ?, NULL)`,
        [id, `Blocked unsafe target URL: ${validation.error ?? 'invalid'}`,],
        1500
      );
      continue;
    }

    const payload = formatWebhookPayload(channelType, label, matches, false);
    const rawPayload = JSON.stringify(payload);
    const signature = crypto
      .createHmac('sha256', String(row.secret_token ?? ''))
      .update(rawPayload)
      .digest('hex');

    let httpStatus: number | null = null;
    try {
      const res = await fetch(validation.normalizedUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'PulseAlerts/1.0 (+https://www.pulstraffic.com/watchlist)',
          ...(channelType === 'webhook' ? { 'X-Pulse-Signature': `sha256=${signature}` } : {}),
        },
        body: rawPayload,
        signal: AbortSignal.timeout(5000),
      });
      httpStatus = res.status;
      if (res.ok) deliveredCount++;
    } catch {
      httpStatus = null;
    }

    const nowIso = new Date().toISOString();
    await Promise.all([
      executeWithTimeout(
        `INSERT INTO alert_deliveries (alert_id, event_type, payload_summary, http_status, delivered_at)
         VALUES (?, 'scheduled_dispatch', ?, ?, ?)`,
        [id, `${matches.length} matched event(s): ${matches.map((m) => m.siteId).join(', ')}`, httpStatus, nowIso],
        1500
      ),
      executeWithTimeout(
        'UPDATE watchlist_alerts SET last_triggered_at = ? WHERE id = ?',
        [nowIso, id],
        1500
      ),
    ]);
  }

  return NextResponse.json({
    success: true,
    checkedRules: rules.length,
    triggeredCount,
    deliveredCount,
  });
}

export async function GET(request: Request) {
  return runDispatch(request);
}

export async function POST(request: Request) {
  return runDispatch(request);
}

