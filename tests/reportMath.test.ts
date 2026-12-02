import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeTopMovers } from '../src/app/report/data/moversAndStories';
import { calculateWIHI as directCalculateWIHI } from '../src/app/report/data/telemetryCalculators';
import {
  assignConfidenceBand,
  calculateIntraweekMetrics,
  calculateWIHI,
  computeBreakoutRadar,
  computeHealthScore,
  computeRunRateImpact,
  type SiteSummary,
} from '../src/app/report/data/reportGenerator';

function makeSiteSummary(overrides: Partial<SiteSummary> & Pick<SiteSummary, 'id' | 'rank' | 'rate'>): SiteSummary {
  return {
    name: overrides.id,
    url: `https://${overrides.id}.com`,
    baseline: '100.0M / mo',
    category: 'dev',
    color: '#ffffff',
    logo: 'TS',
    ...overrides,
  };
}

describe('Weekly Report intelligence calculators (reportGenerator.ts)', () => {
  it('assigns confidence bands across rank tiers #1-15, #16-50, and #51-200', () => {
    assert.equal(assignConfidenceBand(1).tier, 'High');
    assert.equal(assignConfidenceBand(15).marginPercent, 9);
    assert.equal(assignConfidenceBand(16).tier, 'Moderate');
    assert.equal(assignConfidenceBand(50).marginPercent, 21);
    assert.equal(assignConfidenceBand(51).tier, 'Modeled');
    assert.equal(assignConfidenceBand(200).marginPercent, 34);
  });

  it('computes WIHI and health scores with strict [0, 100] clamping', () => {
    assert.equal(
      calculateWIHI({
        criticalOutages: 0,
        regionalOutages: 0,
        latencyDeltaMs: 0,
        dnsDegradationPct: 0,
      }),
      100
    );

    // 100 - (1*15 + 2*5 + 10*0.5 + 5*0.8) = 100 - 34 = 66
    assert.equal(
      calculateWIHI({
        criticalOutages: 1,
        regionalOutages: 2,
        latencyDeltaMs: 10,
        dnsDegradationPct: 5,
      }),
      66
    );

    // Negative latency improvement should not push score > 100
    assert.equal(
      calculateWIHI({
        criticalOutages: 0,
        regionalOutages: 0,
        latencyDeltaMs: -25,
        dnsDegradationPct: 0,
      }),
      100
    );

    // Extreme multi-outage penalties clamp at 0
    assert.equal(
      calculateWIHI({
        criticalOutages: 10,
        regionalOutages: 10,
        latencyDeltaMs: 200,
        dnsDegradationPct: 50,
      }),
      0
    );

    // Numeric outageCount overload: 3 -> floor(3/3)=1 critical, 2 regional -> 100 - 25 = 75
    assert.equal(computeHealthScore(0), 100);
    assert.equal(computeHealthScore(3), 75);
    assert.equal(computeHealthScore(50), 0);
  });

  it('computes 30-day monthly run-rate impact from req/s delta', () => {
    assert.equal(computeRunRateImpact(110, 100), 25_920_000);
    assert.equal(computeRunRateImpact(90, 100), -25_920_000);
    assert.equal(computeRunRateImpact(100, 100), 0);
  });

  it('calculates intraweek volatility using Bessel (N-1) correction and peak/trough metadata', () => {
    const empty = calculateIntraweekMetrics([]);
    assert.equal(empty.samplePointsCount, 0);
    assert.equal(empty.macroMeanRate, 0);
    assert.equal(empty.macroSigma, 0);
    assert.equal(empty.macroCvPercent, 0);
    assert.equal(empty.peakDayFormatted, 'N/A');

    // N = 1 must guard against N - 1 = 0 division
    const single = calculateIntraweekMetrics([
      { timestamp: '2026-10-21T12:00:00Z', rate: 500 },
    ]);
    assert.equal(single.samplePointsCount, 1);
    assert.equal(single.macroMeanRate, 500);
    assert.equal(single.macroSigma, 0);
    assert.equal(single.macroCvPercent, 0);
    assert.equal(single.peakRate, 500);
    assert.equal(single.troughRate, 500);
    assert.equal(single.peakDayFormatted, 'Wednesday 12:00 UTC');

    // N = 4: rates [100, 120, 140, 160], mean=130, sumSq=2000, var=2000/3, sigma=25.8199 -> 26, cv=19.86%
    const multi = calculateIntraweekMetrics([
      { timestamp: '2026-10-19T06:00:00Z', rate: 100 },
      { timestamp: '2026-10-20T09:00:00Z', rate: 120 },
      { timestamp: '2026-10-21T14:00:00Z', rate: 160 },
      { timestamp: '2026-10-22T18:00:00Z', rate: 140 },
    ]);
    assert.equal(multi.samplePointsCount, 4);
    assert.equal(multi.macroMeanRate, 130);
    assert.equal(multi.macroSigma, 26);
    assert.equal(multi.macroCvPercent, 19.86);
    assert.equal(multi.peakRate, 160);
    assert.equal(multi.peakTimestamp, '2026-10-21T14:00:00Z');
    assert.equal(multi.peakDayFormatted, 'Wednesday 14:00 UTC');
    assert.equal(multi.troughRate, 100);
    assert.equal(multi.troughTimestamp, '2026-10-19T06:00:00Z');
  });

  it('identifies Breakout Radar candidates in ranks #31-#200 with >= +15% growth', () => {
    assert.deepEqual(computeBreakoutRadar([], null), []);

    const prev: SiteSummary[] = [
      makeSiteSummary({ id: 'top10', rank: 10, rate: 1000 }),
      makeSiteSummary({ id: 'mid-slow', rank: 45, rate: 1000 }),
      makeSiteSummary({ id: 'edge31', rank: 31, rate: 100 }),
      makeSiteSummary({ id: 'edge200', rank: 200, rate: 100 }),
    ];

    const curr: SiteSummary[] = [
      // Excluded: rank <= 30 despite +50% growth
      makeSiteSummary({ id: 'top10', rank: 10, rate: 1500 }),
      // Excluded: +14.9% growth < 15.0%
      makeSiteSummary({ id: 'mid-slow', rank: 45, rate: 1149 }),
      // Included: exactly +15.0% at rank 31
      makeSiteSummary({ id: 'edge31', rank: 31, rate: 115 }),
      // Included: +40.0% at rank 200 (checks SITE_COUNT = 200 upper bound)
      makeSiteSummary({ id: 'edge200', rank: 200, rate: 140 }),
    ];

    const breakouts = computeBreakoutRadar(curr, prev);
    assert.equal(breakouts.length, 2);
    assert.equal(breakouts[0].site.id, 'edge200');
    assert.equal(breakouts[0].velocityGrowthPct, 40);
    assert.equal(breakouts[0].runRateImpact, computeRunRateImpact(140, 100));
    assert.equal(breakouts[1].site.id, 'edge31');
    assert.equal(breakouts[1].velocityGrowthPct, 15);
  });

  it('re-exports calculator functions cleanly and enforces |rankChange| >= 2 in computeTopMovers', () => {
    assert.equal(calculateWIHI, directCalculateWIHI);

    const baseSites: SiteSummary[] = [
      makeSiteSummary({ id: 'google', rank: 1, rate: 32000 }),
      makeSiteSummary({ id: 'youtube', rank: 2, rate: 13000 }),
      makeSiteSummary({ id: 'chatgpt', rank: 5, rate: 2000 }),
      makeSiteSummary({ id: 'claude', rank: 12, rate: 500 }),
      makeSiteSummary({ id: 'perplexity', rank: 15, rate: 400 }),
      makeSiteSummary({ id: 'cursor', rank: 20, rate: 300 }),
    ];

    // No prior snapshot -> hasRealMovers is false and returns top 5
    const initial = computeTopMovers(baseSites, null);
    assert.equal(initial.hasRealMovers, false);
    assert.equal(initial.movers.length, 5);
    assert.equal(initial.movers[0].site.id, 'google');

    // Slight +/- 1 rank shift -> below threshold (|rankChange| < 2)
    const slightShift: SiteSummary[] = [
      makeSiteSummary({ id: 'google', rank: 1, rate: 32000 }),
      makeSiteSummary({ id: 'youtube', rank: 2, rate: 13000 }),
      makeSiteSummary({ id: 'chatgpt', rank: 4, rate: 2100 }),
      makeSiteSummary({ id: 'claude', rank: 13, rate: 490 }),
      makeSiteSummary({ id: 'perplexity', rank: 15, rate: 400 }),
      makeSiteSummary({ id: 'cursor', rank: 20, rate: 300 }),
    ];
    assert.equal(computeTopMovers(slightShift, baseSites).hasRealMovers, false);

    // Meaningful +/- 3 rank shift -> qualifies with hasRealMovers = true
    const realShift: SiteSummary[] = [
      makeSiteSummary({ id: 'google', rank: 1, rate: 32000 }),
      makeSiteSummary({ id: 'youtube', rank: 2, rate: 13000 }),
      makeSiteSummary({ id: 'chatgpt', rank: 5, rate: 2000 }),
      makeSiteSummary({ id: 'claude', rank: 9, rate: 650 }),
      makeSiteSummary({ id: 'perplexity', rank: 15, rate: 400 }),
      makeSiteSummary({ id: 'cursor', rank: 20, rate: 300 }),
    ];
    const qualified = computeTopMovers(realShift, baseSites);
    assert.equal(qualified.hasRealMovers, true);
    assert.equal(qualified.movers[0].site.id, 'claude');
    assert.equal(qualified.movers[0].rankChange, 3);
  });
});

