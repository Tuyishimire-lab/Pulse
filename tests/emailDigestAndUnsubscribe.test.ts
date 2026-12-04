import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnsubscribeUrl,
  createUnsubscribeToken,
  sendWeeklyDigestBatch,
  verifyUnsubscribeToken,
} from '../src/lib/emailDigest';
import type { WeeklyReport } from '../src/app/report/data/types';

function makeMinimalReport(): WeeklyReport {
  return {
    weekNumber: 49,
    year: 2026,
    slug: '2026-w49',
    publishedDate: '2026-12-07',
    headline: 'Test Weekly Digest',
    subheadline: 'Test subheadline',
    internetHealthScore: 88,
    healthContext: {
      score: 88,
      statusBand: 'Nominal',
      statusColor: '#10b981',
      historicalAverage: 85,
      varianceVsAverage: 3,
      incidentBreakdown: '0 outages',
    },
    aiSearchConvergence: {
      aiTotalRate: 1000,
      searchTotalRate: 10000,
      ratioPercent: 10,
      aiGrowthPercent: 4.2,
      searchGrowthPercent: 0.8,
      convergenceNarrative: 'Steady parity.',
    },
    regionalSpotlight: {
      region: 'Global',
      keyDriver: 'Search',
      growthRate: '+1.0%',
      detail: 'Normal traffic.',
    },
    trajectory: [],
    totalTopSitesVisitsPerSec: 120000,
    trafficChangePercent: 1.5,
    outageCount: 0,
    topMovers: [],
    sites: [],
    categoryBreakdown: [],
    stories: [],
    quickStats: [],
    isLive: true,
    hasRealMovers: false,
  };
}

describe('Signed unsubscribe tokens & URL builder (emailDigest.ts)', () => {
  it('generates and verifies constant-time HMAC unsubscribe tokens', () => {
    const secret = 'unit-test-secret-key';
    const token = createUnsubscribeToken('  User@Example.COM ', secret);

    assert.equal(token.length, 64);
    assert.equal(verifyUnsubscribeToken('user@example.com', token, secret), true);
    assert.equal(verifyUnsubscribeToken('USER@EXAMPLE.COM', token.toUpperCase(), secret), true);
    assert.equal(verifyUnsubscribeToken('other@example.com', token, secret), false);
    assert.equal(verifyUnsubscribeToken('user@example.com', `${token.slice(0, -1)}0`, secret), false);
    assert.equal(verifyUnsubscribeToken('user@example.com', '', secret), false);
    assert.equal(verifyUnsubscribeToken('user@example.com', 'not-hex', secret), false);
  });

  it('embeds normalized email and a valid token in buildUnsubscribeUrl', () => {
    const urlStr = buildUnsubscribeUrl('Analyst@Company.COM', 'https://www.pulstraffic.com/');
    const parsed = new URL(urlStr);

    assert.equal(parsed.origin, 'https://www.pulstraffic.com');
    assert.equal(parsed.pathname, '/api/newsletter/subscribe');
    assert.equal(parsed.searchParams.get('email'), 'analyst@company.com');

    const token = parsed.searchParams.get('token') ?? '';
    assert.equal(verifyUnsubscribeToken('analyst@company.com', token), true);
  });
});

describe('Weekly digest Resend guardrails (emailDigest.ts)', () => {
  it('fails closed in production when RESEND_API_KEY is missing and uses dry-run outside production', async () => {
    const env = process.env as Record<string, string | undefined>;
    const prevNodeEnv = env.NODE_ENV;
    const prevApiKey = env.RESEND_API_KEY;
    const report = makeMinimalReport();

    try {
      delete env.RESEND_API_KEY;

      env.NODE_ENV = 'production';
      const prodRes = await sendWeeklyDigestBatch(
        ['alice@example.com', 'bob@example.com'],
        report,
        'https://www.pulstraffic.com'
      );
      assert.equal(prodRes.isDryRun, false);
      assert.equal(prodRes.dispatched, 0);
      assert.equal(prodRes.failed, 2);
      assert.equal(prodRes.errors?.[0]?.error, 'RESEND_API_KEY is not configured');

      env.NODE_ENV = 'test';
      const devRes = await sendWeeklyDigestBatch(
        ['alice@example.com', 'bob@example.com'],
        report,
        'https://www.pulstraffic.com'
      );
      assert.equal(devRes.isDryRun, true);
      assert.equal(devRes.dispatched, 2);
      assert.equal(devRes.failed, 0);
    } finally {
      if (prevNodeEnv === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = prevNodeEnv;
      if (prevApiKey === undefined) delete env.RESEND_API_KEY;
      else env.RESEND_API_KEY = prevApiKey;
    }
  });
});

