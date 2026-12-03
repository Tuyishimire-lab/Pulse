import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { cronAuthError } from '../../../../lib/auth';
import { getAttributedMovers } from '../../../../lib/getMoveAttribution';
import { safePublicFetch } from '../../../../lib/safeFetch';
import {
  executeWithTimeout,
  isTursoConfigured,
  parseJsonField,
  rowsToObjects,
} from '../../../../lib/turso';
import {
  evaluateAlertMatches,
  extractDeliveredEventKeys,
  filterUnsentEvents,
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

  const [alertsRs, attributed, recentDeliveriesRs] = await Promise.all([
    executeWithTimeout(
      `SELECT id, label, channel_type, webhook_url, watched_targets,
              trigger_rank_delta, trigger_ai_policy, trigger_outage, secret_token
       FROM watchlist_alerts
       WHERE status = 'active'`,
      [],
      2500
    ),
    getAttributedMovers(100),
    executeWithTimeout(
      `SELECT alert_id, payload_summary
       FROM alert_deliveries
       WHERE event_type = 'scheduled_dispatch'
         AND delivered_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 day')`,
      [],
      2500
    ),
  ]);

  const deliveredByAlert = new Map<string, string[]>();
  if (recentDeliveriesRs) {
    for (const d of rowsToObjects<{ alert_id?: string; payload_summary?: string }>(recentDeliveriesRs)) {
      const aid = String(d.alert_id ?? '');
      const sum = String(d.payload_summary ?? '');
      if (aid && sum) {
        const list = deliveredByAlert.get(aid) ?? [];
        list.push(sum);
        deliveredByAlert.set(aid, list);
      }
    }
  }

  const rules = alertsRs ? rowsToObjects<Record<string, unknown>>(alertsRs) : [];
  let triggeredCount = 0;
  let deliveredCount = 0;
  let dedupedSkippedCount = 0;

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

    const alreadySentKeys = extractDeliveredEventKeys(deliveredByAlert.get(id) ?? []);
    const unsentMatches = filterUnsentEvents(matches, alreadySentKeys);
    if (unsentMatches.length === 0) {
      dedupedSkippedCount++;
      continue;
    }

    triggeredCount++;

    const validation = validateWebhookTarget(channelType, webhookUrl);
    if (!validation.valid || !validation.normalizedUrl) {
      await executeWithTimeout(
        `INSERT INTO alert_deliveries (alert_id, event_type, payload_summary, http_status)
         VALUES (?, 'blocked', ?, NULL)`,
        [id, `Blocked unsafe target URL: ${validation.error ?? 'invalid'}`],
        1500
      );
      continue;
    }

    const payload = formatWebhookPayload(channelType, label, unsentMatches, false);
    const rawPayload = JSON.stringify(payload);
    const signature = crypto
      .createHmac('sha256', String(row.secret_token ?? ''))
      .update(rawPayload)
      .digest('hex');

    let httpStatus: number | null = null;
    try {
      const res = await safePublicFetch(
        validation.normalizedUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'PulseAlerts/1.0 (+https://www.pulstraffic.com/watchlist)',
            ...(channelType === 'webhook' ? { 'X-Pulse-Signature': `sha256=${signature}` } : {}),
          },
          body: rawPayload,
        },
        { maxRedirects: 0, httpsOnly: true, timeoutMs: 5000 }
      );
      httpStatus = res.status;
      if (res.ok) deliveredCount++;
    } catch {
      httpStatus = null;
    }

    const nowIso = new Date().toISOString();
    const eventKeysTag = unsentMatches.map((m) => m.id).join(',');
    const summary = `[events:${eventKeysTag}] ${unsentMatches.length} event(s): ${unsentMatches
      .map((m) => m.siteId)
      .join(', ')}`;

    await Promise.all([
      executeWithTimeout(
        `INSERT INTO alert_deliveries (alert_id, event_type, payload_summary, http_status, delivered_at)
         VALUES (?, 'scheduled_dispatch', ?, ?, ?)`,
        [id, summary, httpStatus, nowIso],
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
    dedupedSkippedCount,
  });
}

export async function GET(request: Request) {
  return runDispatch(request);
}

export async function POST(request: Request) {
  return runDispatch(request);
}
