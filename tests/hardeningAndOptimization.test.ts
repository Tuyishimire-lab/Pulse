import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkRateLimit, isSafeRedirectTarget } from '../src/lib/safeFetch';
import {
  extractDeliveredEventKeys,
  filterUnsentEvents,
} from '../src/lib/watchlistAlerts';
import { synthesizeMoveAttribution } from '../src/lib/moveAttribution';

describe('P1 Hardening: Redirect SSRF guard & rate limiting (safeFetch.ts)', () => {
  it('blocks redirect hops to loopback, metadata IPs, localhost, credentials, or odd ports', () => {
    const origin = 'https://public-site.example.com/robots.txt';
    assert.equal(isSafeRedirectTarget('http://169.254.169.254/latest/meta-data', origin), null);
    assert.equal(isSafeRedirectTarget('http://127.0.0.1/admin', origin), null);
    assert.equal(isSafeRedirectTarget('https://localhost/secret', origin), null);
    assert.equal(isSafeRedirectTarget('https://[::1]/', origin), null);
    assert.equal(isSafeRedirectTarget('https://user:pass@stripe.com/docs', origin), null);
    assert.equal(isSafeRedirectTarget('https://stripe.com:8443/docs', origin), null);
    assert.equal(
      isSafeRedirectTarget('http://stripe.com/docs', origin, { httpsOnly: true }),
      null
    );

    assert.equal(
      isSafeRedirectTarget('/v2/robots.txt', origin),
      'https://public-site.example.com/v2/robots.txt'
    );
    assert.equal(
      isSafeRedirectTarget('https://www.stripe.com/robots.txt', origin),
      'https://www.stripe.com/robots.txt'
    );
  });

  it('enforces sliding-window rate limits deterministically', () => {
    const key = `test-rl-${Date.now()}`;
    const r1 = checkRateLimit(key, 2, 10_000, 1000);
    const r2 = checkRateLimit(key, 2, 10_000, 2000);
    const r3 = checkRateLimit(key, 2, 10_000, 3000);

    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 1);
    assert.equal(r2.allowed, true);
    assert.equal(r2.remaining, 0);
    assert.equal(r3.allowed, false);
    assert.ok(r3.retryAfterSec >= 1);

    // After window slides past 11_000ms, slot frees up
    const r4 = checkRateLimit(key, 2, 10_000, 11_500);
    assert.equal(r4.allowed, true);
  });
});

describe('P0 Alert Deduplication (watchlistAlerts.ts)', () => {
  it('extracts previously dispatched event IDs and filters duplicate events', () => {
    const ev1 = synthesizeMoveAttribution({
      siteId: 'chatgpt',
      siteName: 'ChatGPT',
      rankDelta: 4,
      currentRank: 4,
      detectedAt: '2026-12-03T12:00:00Z',
    })!;
    const ev2 = synthesizeMoveAttribution({
      siteId: 'claude',
      siteName: 'Claude',
      rankDelta: 3,
      currentRank: 44,
      detectedAt: '2026-12-03T12:00:00Z',
    })!;

    const sentKeys = extractDeliveredEventKeys([
      `[events:${ev1.id}] 1 event(s): chatgpt`,
      'Manual test ping delivered to slack (200)',
    ]);

    assert.equal(sentKeys.has(ev1.id), true);
    assert.equal(sentKeys.has(ev2.id), false);

    const unsent = filterUnsentEvents([ev1, ev2], sentKeys);
    assert.deepEqual(
      unsent.map((e) => e.siteId),
      ['claude']
    );
  });
});

