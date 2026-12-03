import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { executeWithTimeout, isTursoConfigured, parseJsonField, rowToObject } from '../../../../lib/turso';
import {
  formatWebhookPayload,
  validateWebhookTarget,
  type AlertChannelType,
} from '../../../../lib/watchlistAlerts';
import { checkRateLimit, getClientIp, safePublicFetch } from '../../../../lib/safeFetch';
import type { MoveAttributionEvent } from '../../../../lib/moveAttribution';

export async function POST(request: NextRequest) {
  const rl = checkRateLimit(`alerts-test:${getClientIp(request)}`, 5, 5 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: `Too many test pings. Retry in ${rl.retryAfterSec}s.` },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  if (!isTursoConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Turso database is not configured.' },
      { status: 503 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON body.' }, { status: 400 });
  }

  const id = typeof body.id === 'string' ? body.id.trim() : '';
  const token = typeof body.token === 'string' ? body.token.trim() : '';
  if (!id || !token) {
    return NextResponse.json(
      { success: false, error: 'Alert id and token are required.' },
      { status: 400 }
    );
  }

  const rs = await executeWithTimeout(
    `SELECT id, label, channel_type, webhook_url, watched_targets, secret_token
     FROM watchlist_alerts
     WHERE id = ? AND secret_token = ?
     LIMIT 1`,
    [id, token],
    2000
  );
  const rule = rs ? rowToObject<Record<string, unknown>>(rs) : null;
  if (!rule) {
    return NextResponse.json(
      { success: false, error: 'Alert rule not found or invalid token.' },
      { status: 404 }
    );
  }

  const channelType = String(rule.channel_type ?? 'webhook') as AlertChannelType;
  const webhookUrl = String(rule.webhook_url ?? '');
  const validation = validateWebhookTarget(channelType, webhookUrl);
  if (!validation.valid || !validation.normalizedUrl) {
    return NextResponse.json(
      { success: false, error: validation.error ?? 'Stored webhook failed safety validation.' },
      { status: 400 }
    );
  }

  const watched = parseJsonField<string[]>(rule.watched_targets, []);
  const sampleEvent: MoveAttributionEvent = {
    id: `test:${Date.now()}`,
    siteId: watched[0] ?? 'chatgpt',
    siteName: watched[0] ?? 'chatgpt',
    detectedAt: new Date().toISOString(),
    timeframe: '7d',
    direction: 'up',
    rankDelta: 3,
    currentRank: 5,
    categoryTag: 'Mindshare Surge',
    headline: `Test signal for ${watched.slice(0, 3).join(', ') || 'watchlist'}`,
    evidenceSummary: 'Manual test ping from Pulse Watchlist & Webhook Alerts',
    evidenceSignals: ['Watchlist test ping verified'],
    confidence: 'high',
  };

  const payload = formatWebhookPayload(channelType, String(rule.label), [sampleEvent], true);
  const rawPayload = JSON.stringify(payload);
  const signature = crypto
    .createHmac('sha256', String(rule.secret_token))
    .update(rawPayload)
    .digest('hex');

  let httpStatus: number | null = null;
  let deliveryOk = false;
  let errorMsg: string | null = null;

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
    deliveryOk = res.ok;
    if (!res.ok) {
      errorMsg = `Target responded with HTTP ${res.status}`;
    }
  } catch (err) {
    errorMsg = err instanceof Error ? err.message : 'Webhook request timed out or failed';
  }

  await executeWithTimeout(
    `INSERT INTO alert_deliveries (alert_id, event_type, payload_summary, http_status)
     VALUES (?, 'test', ?, ?)`,
    [
      id,
      deliveryOk
        ? `Test ping delivered to ${channelType} (${httpStatus})`
        : `Test ping failed: ${errorMsg ?? 'unknown error'}`,
      httpStatus,
    ],
    2000
  );

  return NextResponse.json(
    {
      success: deliveryOk,
      httpStatus,
      message: deliveryOk
        ? `Test alert delivered (${httpStatus}).`
        : errorMsg ?? 'Webhook delivery failed.',
    },
    { status: deliveryOk ? 200 : 502 }
  );
}

