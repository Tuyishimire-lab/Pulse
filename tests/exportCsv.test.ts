import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { compareMetric, parseTrafficMetric } from '../src/lib/metrics';
import type { SiteSummary, WeeklyReport } from '../src/app/report/data/reportGenerator';
import { exportWeeklyReportToCsv, sanitizeCsvCell } from '../src/utils/exportCsv';

function makeMinimalReport(sites: SiteSummary[]): WeeklyReport {
  return {
    weekNumber: 44,
    year: 2026,
    slug: '2026-w44',
    publishedDate: '2026-10-26',
    headline: 'Test Weekly Report',
    subheadline: 'Unit test fixture',
    internetHealthScore: 98,
    healthContext: {
      score: 98,
      statusBand: 'Nominal',
      statusColor: '#10b981',
      historicalAverage: 97,
      varianceVsAverage: 1,
      incidentBreakdown: 'Nominal traffic',
    },
    aiSearchConvergence: {
      aiTotalRate: 3000,
      searchTotalRate: 35000,
      ratioPercent: 8.57,
      aiGrowthPercent: 4.2,
      searchGrowthPercent: 0.8,
      convergenceNarrative: 'Steady AI growth.',
    },
    regionalSpotlight: {
      region: 'Global',
      keyDriver: 'Search',
      growthRate: '+1.2%',
      detail: 'Test regional detail.',
    },
    trajectory: [],
    totalTopSitesVisitsPerSec: 100000,
    trafficChangePercent: 1.5,
    outageCount: 0,
    topMovers: [],
    sites,
    categoryBreakdown: [],
    stories: [],
    quickStats: [],
    isLive: false,
    hasRealMovers: false,
  };
}

describe('OWASP CSV formula injection sanitization (exportCsv.ts)', () => {
  it('escapes all 6 CWE-1236 formula trigger characters at start of cell', () => {
    assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), `"'=SUM(A1:A2)"`);
    assert.equal(sanitizeCsvCell('+1+1'), `"'+1+1"`);
    assert.equal(sanitizeCsvCell('-2+3'), `"'-2+3"`);
    assert.equal(sanitizeCsvCell('@SUM(1,2)'), `"'@SUM(1,2)"`);
    assert.equal(sanitizeCsvCell('\t=cmd'), `"'\t=cmd"`);
    assert.equal(sanitizeCsvCell('\r=cmd'), `"'\r=cmd"`);
  });

  it('catches leading space-padded formula triggers', () => {
    assert.equal(
      sanitizeCsvCell('   =HYPERLINK("http://evil")'),
      `"'   =HYPERLINK(""http://evil"")"`
    );
    assert.equal(sanitizeCsvCell('  \t+1'), `"'  \t+1"`);
  });

  it('doubles internal double quotes and preserves benign values untouched', () => {
    assert.equal(sanitizeCsvCell('He said "hi"'), '"He said ""hi"""');
    assert.equal(sanitizeCsvCell('Google'), '"Google"');
    assert.equal(sanitizeCsvCell(42), '"42"');
    assert.equal(sanitizeCsvCell('85.0B / mo'), '"85.0B / mo"');
    assert.equal(sanitizeCsvCell(null), '""');
    assert.equal(sanitizeCsvCell(undefined), '""');
  });

  it('sanitizes full WeeklyReport CSV export rows in Node without DOM', () => {
    const report = makeMinimalReport([
      {
        id: 'evil-site',
        name: '=CMD("calc")',
        url: 'https://example.com',
        rank: 5,
        rate: 1200,
        baseline: '1.2B / mo',
        category: 'dev',
        color: '#ffffff',
        logo: 'EV',
        confidence: {
          tier: 'High',
          marginPercent: 9,
          label: 'High Confidence (±9%)',
        },
      },
    ]);

    const csv = exportWeeklyReportToCsv(report);
    const lines = csv.split('\r\n');
    assert.equal(lines.length, 2);
    assert.equal(lines[0].split(',').length, 10);
    assert.ok(lines[1].includes(`"'=CMD(""calc"")"`));
    assert.ok(lines[1].includes('"High Confidence (±9%)"'));
  });
});

describe('Traffic metric parsing & comparison (metrics.ts)', () => {
  it('parses human-formatted T/B/M/K traffic strings and raw numbers', () => {
    assert.equal(parseTrafficMetric('85.0B / mo'), 85_000_000_000);
    assert.equal(parseTrafficMetric('920.0M / mo'), 920_000_000);
    assert.equal(parseTrafficMetric('12.5K'), 12_500);
    assert.equal(parseTrafficMetric('1.2T'), 1_200_000_000_000);
    assert.equal(parseTrafficMetric('1,250'), 1250);
    assert.equal(parseTrafficMetric(456.7), 457);
    assert.equal(parseTrafficMetric('', 99), 99);
    assert.equal(parseTrafficMetric(null, -1), -1);
    assert.equal(parseTrafficMetric('n/a', 0), 0);
  });

  it('compares metrics accurately for higherIsBetter and rank ordering', () => {
    assert.equal(compareMetric(100, 50, true), 'a');
    assert.equal(compareMetric(50, 100, true), 'b');
    assert.equal(compareMetric(100, 100, true), null);

    // Lower rank is better when higherIsBetter = false
    assert.equal(compareMetric(3, 12, false), 'a');
    assert.equal(compareMetric(12, 3, false), 'b');
    assert.equal(compareMetric(5, 5, false), null);
  });
});

