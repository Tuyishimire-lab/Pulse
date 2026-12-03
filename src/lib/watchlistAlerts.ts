import { isValidPublicHostname } from './domainAudit';
import type { MoveAttributionEvent } from './moveAttribution';

export type AlertChannelType = 'slack' | 'discord' | 'webhook';

export interface WatchlistAlertRule {
  id: string;
  label: string;
  channelType: AlertChannelType;
  webhookUrl: string;
  watchedTargets: string[];
  triggerRankDelta: number;
  triggerAiPolicy: boolean;
  triggerOutage: boolean;
  status: string;
  secretToken?: string;
}

export interface WebhookValidationResult {
  valid: boolean;
  error?: string;
  normalizedUrl?: string;
}

const SLACK_HOSTS = new Set(['hooks.slack.com', 'hooks.slack-gov.com']);
const DISCORD_HOSTS = new Set(['discord.com', 'discordapp.com']);

/**
 * Validates Slack, Discord, and generic Webhook URLs with strict SSRF controls:
 *   - HTTPS only, no credentials, default port only
 *   - Public hostname validated by isValidPublicHostname (blocks localhost, loopback, link-local, RFC1918, IPv6)
 *   - Official domain & path enforcement for Slack & Discord channels
 */
export function validateWebhookTarget(
  channelType: AlertChannelType,
  rawUrl: string
): WebhookValidationResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Webhook URL is required.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Invalid webhook URL syntax.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Only HTTPS webhook endpoints are permitted.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Webhook URLs must not contain embedded credentials.' };
  }

  if (parsed.port && parsed.port !== '443') {
    return { valid: false, error: 'Non-standard ports are blocked for webhook delivery.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!isValidPublicHostname(host)) {
    return { valid: false, error: 'Webhook host must be a valid public domain name.' };
  }

  if (channelType === 'slack') {
    if (!SLACK_HOSTS.has(host) || !parsed.pathname.startsWith('/services/')) {
      return {
        valid: false,
        error: 'Slack webhooks must use https://hooks.slack.com/services/...',
      };
    }
  } else if (channelType === 'discord') {
    if (!DISCORD_HOSTS.has(host) || !parsed.pathname.startsWith('/api/webhooks/')) {
      return {
        valid: false,
        error: 'Discord webhooks must use https://discord.com/api/webhooks/...',
      };
    }
  }

  return { valid: true, normalizedUrl: parsed.toString() };
}

/**
 * Redacts the secret path token from stored webhook URLs before returning to clients.
 */
export function maskWebhookUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length <= 1) {
      return `${parsed.origin}/***`;
    }
    const visiblePrefix = segments.slice(0, Math.min(2, segments.length - 1)).join('/');
    return `${parsed.origin}/${visiblePrefix}/***`;
  } catch {
    return '***';
  }
}

export function normalizeWatchedTargets(targets: unknown): string[] {
  if (!Array.isArray(targets)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of targets) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim().toLowerCase();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= 20) break;
  }
  return out;
}

export function formatWebhookPayload(
  channelType: AlertChannelType,
  alertLabel: string,
  events: MoveAttributionEvent[],
  isTest = false
): Record<string, unknown> {
  const titlePrefix = isTest ? '[Pulse Test Ping]' : '[Pulse Watchlist Alert]';
  const summaryLines =
    events.length > 0
      ? events.map(
          (e) =>
            `• ${e.siteName} (#${e.currentRank}): ${e.headline}${
              e.evidenceSummary ? ` — ${e.evidenceSummary}` : ''
            }`
        )
      : [`• Test webhook verification succeeded for "${alertLabel}".`];

  if (channelType === 'slack') {
    return {
      text: `${titlePrefix} ${alertLabel} (${events.length} signal${events.length === 1 ? '' : 's'})`,
      blocks: [
        {
          type: 'header',
          text: {
            type: 'plain_text',
            text: `${titlePrefix} ${alertLabel}`,
          },
        },
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: summaryLines.join('\n'),
          },
        },
        {
          type: 'context',
          elements: [
            {
              type: 'mrkdwn',
              text: '<https://www.pulstraffic.com/watchlist|Manage Watchlist> · <https://www.pulstraffic.com/trending|View Rank Movers>',
            },
          ],
        },
      ],
    };
  }

  if (channelType === 'discord') {
    return {
      content: `${titlePrefix} **${alertLabel}**`,
      embeds: [
        {
          title: `${alertLabel} — Telemetry Signals`,
          description: summaryLines.join('\n').slice(0, 3800),
          url: 'https://www.pulstraffic.com/watchlist',
          color: 8571109,
          timestamp: new Date().toISOString(),
        },
      ],
    };
  }

  return {
    source: 'pulse',
    event: isTest ? 'watchlist.test' : 'watchlist.triggered',
    alertLabel,
    triggeredAt: new Date().toISOString(),
    events,
  };
}

/**
 * Matches a rule's watched sites & threshold configuration against attributed movement events.
 */
export function evaluateAlertMatches(
  rule: Pick<
    WatchlistAlertRule,
    'watchedTargets' | 'triggerRankDelta' | 'triggerAiPolicy' | 'triggerOutage'
  >,
  events: MoveAttributionEvent[]
): MoveAttributionEvent[] {
  const watched = new Set(rule.watchedTargets.map((t) => t.toLowerCase()));
  if (watched.size === 0) return [];

  const minDelta = Math.max(1, rule.triggerRankDelta || 1);
  return events.filter((ev) => {
    if (!watched.has(ev.siteId.toLowerCase())) return false;

    if (ev.categoryTag === 'Outage / Incident') {
      return rule.triggerOutage;
    }
    if (ev.categoryTag === 'AI Policy Shift' || ev.categoryTag === 'Multi-Signal Shift') {
      if (rule.triggerAiPolicy) return true;
    }
    return Math.abs(ev.rankDelta) >= minDelta;
  });
}

/**
 * Extracts already-dispatched event IDs from prior 24h `payload_summary` records
 * tagged with `[events:id1,id2]`.
 */
export function extractDeliveredEventKeys(payloadSummaries: string[]): Set<string> {
  const keys = new Set<string>();
  for (const summary of payloadSummaries) {
    const match = summary.match(/^\[events:([^\]]+)\]/);
    if (!match?.[1]) continue;
    for (const part of match[1].split(',')) {
      const cleaned = part.trim();
      if (cleaned) keys.add(cleaned);
    }
  }
  return keys;
}

/**
 * Filters matched movement events down to those not already sent within the cooldown window.
 */
export function filterUnsentEvents(
  events: MoveAttributionEvent[],
  deliveredEventKeys: Set<string>
): MoveAttributionEvent[] {
  return events.filter((ev) => !deliveredEventKeys.has(ev.id));
}

