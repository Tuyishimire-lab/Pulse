import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateTrafficFromRank,
  cleanDomain,
  computeAiOpennessScoreTs,
  computeCalibrationAccuracy,
  computeOutOfSampleZipfValidation,
  detectEdgeStackFromHeadersTs,
  DEV_DNS_DAMPENING_FACTOR,
  formatBaseline,
  isValidLlmsTxtTs,
  isValidPublicHostname,
  MODEL_CALIBRATION_BENCHMARKS,
  OUT_OF_SAMPLE_ZIPF_BENCHMARKS,
  parseRobotsTxtTs,
} from '../src/lib/domainAudit';

describe('Hostname validation & SSRF protection (domainAudit.ts)', () => {
  it('cleans URLs, ports, paths, queries, and www prefixes', () => {
    assert.equal(cleanDomain('https://www.Stripe.com/docs?ref=1#top'), 'stripe.com');
    assert.equal(cleanDomain('HTTP://localhost:3000/admin'), 'localhost');
    assert.equal(cleanDomain('news.ycombinator.com.'), 'news.ycombinator.com');
  });

  it('rejects localhost, private IPv4/IPv6, link-local, metadata, and internal hostnames', () => {
    const blocked = [
      '',
      'localhost',
      'http://localhost:3000',
      '127.0.0.1',
      'http://169.254.169.254/latest/meta-data/',
      '10.0.0.5',
      '192.168.1.10',
      'http://[::1]:8080/',
      'db.internal',
      'printer.local',
      'server.localhost',
      'user:pass@evil.com',
      'singlelabel',
      '-badlabel.com',
      '2130706433',
    ];

    for (const candidate of blocked) {
      assert.equal(
        isValidPublicHostname(candidate),
        false,
        `Expected '${candidate}' to be rejected`
      );
    }
  });

  it('accepts legitimate public hostnames and subdomains', () => {
    const allowed = [
      'stripe.com',
      'https://www.bbc.co.uk/news',
      'news.ycombinator.com',
      'linear.app',
      'mistral.ai',
    ];

    for (const candidate of allowed) {
      assert.equal(
        isValidPublicHostname(candidate),
        true,
        `Expected '${candidate}' to be accepted`
      );
    }
  });
});

describe('Traffic curve & RFC 9309 / Edge header parsers (domainAudit.ts)', () => {
  it('produces strictly monotonically decaying Zipf traffic estimates and applies 0.40x dev DNS dampening', () => {
    const ranks = [1, 10, 100, 500, 1000, 2500];
    const estimates = ranks.map((r) => calculateTrafficFromRank(r));
    for (let i = 0; i < estimates.length - 1; i++) {
      assert.ok(estimates[i] > estimates[i + 1], `rank ${ranks[i]} should exceed ${ranks[i + 1]}`);
    }
    const raw100 = calculateTrafficFromRank(100);
    const dev100 = calculateTrafficFromRank(100, 'dev');
    assert.ok(Math.abs(dev100 / raw100 - DEV_DNS_DAMPENING_FACTOR) < 0.01);
    assert.equal(formatBaseline(85_000_000_000), '85.0B / mo');
    assert.equal(formatBaseline(1200, true), '< 2.5K / mo');
  });

  it('parses RFC 9309 robots.txt rules including specific overrides and Allow: / precedence', () => {
    const robots = [
      'User-agent: *',
      'Disallow: /',
      'Allow: /',
      '',
      'User-agent: ClaudeBot',
      'Disallow: /',
      '',
      'User-agent: GPTBot',
      'Disallow: /private/',
    ].join('\n');

    const rules = parseRobotsTxtTs(robots);
    assert.equal(rules['ClaudeBot'], 'blocked');
    assert.equal(rules['GPTBot'], 'partial');
    assert.equal(rules['OAI-SearchBot'], 'allowed');
    assert.equal(rules['PerplexityBot'], 'allowed');

    const scoreRes = computeAiOpennessScoreTs(rules, 200, true);
    assert.ok(scoreRes.score >= 70 && scoreRes.score <= 95);
    assert.equal(scoreRes.tier, 'Open');

    const wafRes = computeAiOpennessScoreTs(rules, 403, false);
    assert.equal(wafRes.tier, 'Unknown');
    assert.equal(wafRes.score, 0);
  });

  it('validates /llms.txt responses and rejects HTML soft-404s', () => {
    assert.equal(isValidLlmsTxtTs(200, 'text/plain', '# Pulse\n- https://www.pulstraffic.com/'), true);
    assert.equal(isValidLlmsTxtTs(200, 'text/html', '<!doctype html><html><body>Not found</body></html>'), false);
    assert.equal(isValidLlmsTxtTs(404, 'text/plain', '# Stub'), false);
  });

  it('detects CDN providers, HTTP/3, and HSTS from HTTP response headers', () => {
    const cf = detectEdgeStackFromHeadersTs(
      {
        server: 'cloudflare',
        'cf-ray': '8f12345-IAD',
        'alt-svc': 'h3=":443"; ma=86400',
        'strict-transport-security': 'max-age=31536000',
      },
      28
    );
    assert.equal(cf.cdn_provider, 'Cloudflare');
    assert.equal(cf.http3_supported, true);
    assert.equal(cf.hsts_enabled, true);
    assert.equal(cf.ttfb_probe_ms, 28);

    const fastly = detectEdgeStackFromHeadersTs(
      { 'x-served-by': 'cache-iad-kiad7000042-IAD', via: '1.1 varnish' },
      45
    );
    assert.equal(fastly.cdn_provider, 'Fastly');

    const vercel = detectEdgeStackFromHeadersTs({ 'x-vercel-id': 'iad1::abc123' }, 31);
    assert.equal(vercel.cdn_provider, 'Vercel');
  });
});

describe('Empirical model calibration backtest & out-of-sample Zipf validation (domainAudit.ts)', () => {
  it('computes deterministic accuracy & confidence-band hit rate across benchmark anchors', () => {
    const summary = computeCalibrationAccuracy(MODEL_CALIBRATION_BENCHMARKS);
    assert.equal(summary.sampleSize, MODEL_CALIBRATION_BENCHMARKS.length);
    assert.ok(summary.sampleSize >= 8);
    assert.ok(summary.medianAbsPctError > 0 && summary.medianAbsPctError < 15);
    assert.ok(summary.bandHitRatePct >= 85 && summary.bandHitRatePct <= 100);
    for (const row of summary.rows) {
      assert.equal(typeof row.withinConfidenceBand, 'boolean');
      assert.ok(row.absPctError >= 0);
    }
  });

  it('computes out-of-sample rank-only Zipf error metrics cleanly across 12 Tranco domains', () => {
    const oos = computeOutOfSampleZipfValidation(OUT_OF_SAMPLE_ZIPF_BENCHMARKS);
    assert.equal(oos.sampleSize, 12);
    assert.ok(oos.medianLog10Dex > 0 && oos.medianLog10Dex < 0.35);
    assert.ok(oos.within2xPct >= 50);
    for (const row of oos.rows) {
      assert.ok(row.predictedMonthly >= 1_000);
      assert.equal(typeof row.within2x, 'boolean');
    }
  });
});

