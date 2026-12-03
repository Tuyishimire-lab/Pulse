import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  executeWithTimeout,
  isTursoConfigured,
  parseJsonField,
  rowToObject,
  rowsToObjects,
} from '../../../lib/turso';
import {
  maskWebhookUrl,
  normalizeWatchedTargets,
  validateWebhookTarget,
  type AlertChannelType,
} from '../../../lib/watchlistAlerts';
import { checkRateLimit, getClientIp } from '../../../lib/safeFetch';

const VALID_CHANNELS = new Set<AlertChannelType>(['slack', 'discord', 'webhook']);

export async function GET(request: NextRequest) {
  const token = (request.nextUrl.searchParams.get('token') ?? '').trim();
  if (!token) {
    return NextResponse.json(
      { success: false, error: 'Missing required management token query parameter.' },
      { status: 400 }
    );
  }

  if (!isTursoConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Turso database is not configured.' },
      { status: 503 }
    );
  }

  const ruleRs = await executeWithTimeout(
    `SELECT id, label, channel_type, webhook_url, watched_targets,
            trigger_rank_delta, trigger_ai_policy, trigger_outage,
            status, last_triggered_at, created_at
     FROM watchlist_alerts
     WHERE secret_token = ?
     LIMIT 1`,
    [token],
    2500
  );
  const rule = ruleRs ? rowToObject<Record<string, unknown>>(ruleRs) : null;

  if (!rule) {
    return NextResponse.json(
      { success: false, error: 'Watchlist alert rule not found for token.' },
      { status: 404 }
    );
  }

  const deliveriesRs = await executeWithTimeout(
    `SELECT id, event_type, payload_summary, http_status, delivered_at
     FROM alert_deliveries
     WHERE alert_id = ?
     ORDER BY delivered_at DESC
     LIMIT 10`,
    [String(rule.id)],
    2000
  );

  const deliveries = deliveriesRs ? rowsToObjects<Record<string, unknown>>(deliveriesRs) : [];

  return NextResponse.json({
    success: true,
    alert: {
      id: String(rule.id),
      label: String(rule.label),
      channelType: String(rule.channel_type),
      maskedWebhookUrl: maskWebhookUrl(String(rule.webhook_url ?? '')),
      watchedTargets: parseJsonField<string[]>(rule.watched_targets, []),
      triggerRankDelta: Number(rule.trigger_rank_delta ?? 3),
      triggerAiPolicy: rule.trigger_ai_policy === 1,
      triggerOutage: rule.trigger_outage === 1,
      status: String(rule.status ?? 'active'),
      lastTriggeredAt: rule.last_triggered_at ? String(rule.last_triggered_at) : null,
      createdAt: String(rule.created_at ?? ''),
    },
    deliveries: deliveries.map((d) => ({
      id: Number(d.id),
      eventType: String(d.event_type),
      payloadSummary: String(d.payload_summary),
      httpStatus: typeof d.http_status === 'number' ? d.http_status : null,
      deliveredAt: String(d.delivered_at),
    })),
  });
}

export async function POST(request: NextRequest) {
  const rl = checkRateLimit(`alerts-create:${getClientIp(request)}`, 10, 10 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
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

  const label = typeof body.label === 'string' ? body.label.trim().slice(0, 80) : '';
  const channelRaw =
    typeof body.channelType === 'string' ? body.channelType.trim().toLowerCase() : 'webhook';
  const channelType: AlertChannelType = VALID_CHANNELS.has(channelRaw as AlertChannelType)
    ? (channelRaw as AlertChannelType)
    : 'webhook';
  const webhookUrl = typeof body.webhookUrl === 'string' ? body.webhookUrl.trim() : '';
  const watchedTargets = normalizeWatchedTargets(body.watchedTargets);

  if (!label) {
    return NextResponse.json({ success: false, error: 'Alert label is required.' }, { status: 400 });
  }
  if (watchedTargets.length === 0) {
    return NextResponse.json(
      { success: false, error: 'Select at least 1 watched site or domain.' },
      { status: 400 }
    );
  }

  const validation = validateWebhookTarget(channelType, webhookUrl);
  if (!validation.valid || !validation.normalizedUrl) {
    return NextResponse.json(
      { success: false, error: validation.error ?? 'Invalid webhook URL.' },
      { status: 400 }
    );
  }

  const rankDeltaRaw = Number(body.triggerRankDelta ?? 3);
  const triggerRankDelta = Number.isFinite(rankDeltaRaw)
    ? Math.min(Math.max(Math.round(rankDeltaRaw), 1), 50)
    : 3;
  const triggerAiPolicy = body.triggerAiPolicy === false ? 0 : 1;
  const triggerOutage = body.triggerOutage === false ? 0 : 1;

  const id = crypto.randomUUID();
  const secretToken = crypto.randomBytes(24).toString('hex');
  const createdAt = new Date().toISOString();

  const rs = await executeWithTimeout(
    `INSERT INTO watchlist_alerts (
      id, label, channel_type, webhook_url, watched_targets,
      trigger_rank_delta, trigger_ai_policy, trigger_outage,
      status, secret_token, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    [
      id,
      label,
      channelType,
      validation.normalizedUrl,
      JSON.stringify(watchedTargets),
      triggerRankDelta,
      triggerAiPolicy,
      triggerOutage,
      secretToken,
      createdAt,
    ],
    2500
  );

  if (!rs) {
    return NextResponse.json(
      { success: false, error: 'Failed to persist watchlist alert rule.' },
      { status: 500 }
    );
  }

  return NextResponse.json({
    success: true,
    id,
    managementToken: secretToken,
    maskedWebhookUrl: maskWebhookUrl(validation.normalizedUrl),
    alert: {
      id,
      label,
      channelType,
      maskedWebhookUrl: maskWebhookUrl(validation.normalizedUrl),
      watchedTargets,
      triggerRankDelta,
      triggerAiPolicy: triggerAiPolicy === 1,
      triggerOutage: triggerOutage === 1,
      status: 'active',
      createdAt,
    },
  });
}

export async function DELETE(request: NextRequest) {
  if (!isTursoConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Turso database is not configured.' },
      { status: 503 }
    );
  }

  const id = (request.nextUrl.searchParams.get('id') ?? '').trim();
  const token = (request.nextUrl.searchParams.get('token') ?? '').trim();
  if (!id || !token) {
    return NextResponse.json(
      { success: false, error: 'Both id and token query parameters are required.' },
      { status: 400 }
    );
  }

  const existing = await executeWithTimeout(
    'SELECT id FROM watchlist_alerts WHERE id = ? AND secret_token = ? LIMIT 1',
    [id, token],
    2000
  );
  if (!existing || !rowToObject(existing)) {
    return NextResponse.json(
      { success: false, error: 'Alert rule not found or invalid token.' },
      { status: 404 }
    );
  }

  await executeWithTimeout(
    'DELETE FROM watchlist_alerts WHERE id = ? AND secret_token = ?',
    [id, token],
    2500
  );

  return NextResponse.json({ success: true, deletedId: id });
}

