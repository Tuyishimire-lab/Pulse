import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDigestSubject,
  buildUnsubscribeUrl,
  createUnsubscribeToken,
  formatDigestDate,
  formatMonthlyBaseline,
  renderWeeklyDigestHtml,
  renderWeeklyDigestText,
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

describe('Weekly digest rendering, units, and styling (emailDigest.ts)', () => {
  it('formats dates, subjects, /mo units, mover links, and semantic trend colors cleanly', () => {
    const report = makeMinimalReport();
    report.publishedDate = '2026-11-30T00:00:00.000Z';
    report.trafficChangePercent = 0;
    report.aiSearchConvergence.aiGrowthPercent = -0.1;
    report.regionalSpotlight = {
      region: 'Western Sovereign Transit & Cloud Infrastructure (115 Countries)',
      keyDriver: 'Spotify Sovereign Dominance Across Regional Markets',
      growthRate: '-1.5% WoW',
      detail: 'Regional traffic mix snapshot.',
    };
    report.topMovers = [
      {
        site: {
          id: 'suno',
          name: 'Suno',
          url: 'https://suno.com',
          rank: 173,
          rate: 21,
          baseline: '55.5M / mo',
          category: 'ai',
          color: '#10b981',
          logo: 'S',
        },
        highlight: 'Climbed 4 positions to #173. Traffic up 10.5% at 55.5M / mo/mo.',
        rankChange: 4,
        trafficDelta: 10.5,
        confidence: { tier: 'Modeled', marginPercent: 34, label: 'Modeled Velocity (±34%)' },
      },
    ];
    report.stories = [
      {
        title: 'Suno surges 4 positions',
        summary: 'Current traffic sits at 55.5M / mo monthly visits.',
        tag: 'AI',
        tagColor: '#10b981',
      },
    ];
    report.aiAccessSummary = {
      knownPolicyCount: 190,
      trainingBlockRatePct: 38.4,
      searchAllowRatePct: 84.2,
      llmsTxtCount: 18,
      llmsTxtAdoptionPct: 9.5,
      topBlockedBot: null,
      topCdn: null,
      recentChangesCount: 2,
    };

    assert.equal(formatDigestDate('2026-11-30T00:00:00.000Z'), 'Nov 30, 2026');
    assert.equal(formatMonthlyBaseline('55.5M / mo'), '55.5M / mo');
    assert.equal(formatMonthlyBaseline('55.5M / mo / mo'), '55.5M / mo');
    assert.equal(
      buildDigestSubject(report),
      'Pulse Weekly (Week 49, 2026): Suno Leads Top Movers'
    );

    const html = renderWeeklyDigestHtml(report, 'reader@example.com', 'https://www.pulstraffic.com');
    const text = renderWeeklyDigestText(report, 'reader@example.com', 'https://www.pulstraffic.com');

    assert.ok(html.includes('WEEK 49 &middot; Nov 30, 2026'));
    assert.equal(html.includes('T00:00:00.000Z'), false);
    assert.equal(html.includes('/ mo / mo'), false);
    assert.equal(html.includes('/ mo/mo'), false);
    assert.equal(html.includes('/ mo monthly visits'), false);
    assert.ok(html.includes('https://www.pulstraffic.com/sites/suno'));
    assert.ok(html.includes('color: #475569;'));
    assert.ok(html.includes('>0.0%<') || html.includes('0.0%'));
    assert.ok(html.includes('color: #dc2626; white-space: nowrap;'));
    assert.ok(html.includes('-0.1% AI WoW'));
    assert.ok(html.includes('Pulse Traffic Index (PTI v3.0)'));
    assert.ok(html.includes('AI Crawler Openness Snapshot'));

    assert.ok(text.includes('Week 49, 2026 (Nov 30, 2026)'));
    assert.equal(text.includes('/ mo/mo'), false);
  });
});

