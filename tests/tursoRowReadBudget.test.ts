import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { evaluatePipelineFreshness } from '../src/lib/pipelineHealthUtils';

const ROOT = path.resolve(process.cwd());

function readSrc(relPath: string): string {
  return readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Turso row-read budget safeguards', () => {
  it('avoids full-table COUNT(*) scans in pipelineHealth.ts', () => {
    const src = readSrc('src/lib/pipelineHealth.ts');
    assert.equal(/\bCOUNT\s*\(/i.test(src), false, 'pipelineHealth.ts must use indexed ORDER BY ... LIMIT 1 instead of COUNT(*)');
    assert.equal(src.includes('cachedQuery('), true, 'pipelineHealth.ts should use shared cachedQuery');
  });

  it('eliminates quadratic OFFSET loops in getTrendingData.ts', () => {
    const src = readSrc('src/lib/getTrendingData.ts');
    assert.equal(/\bOFFSET\b/i.test(src), false, 'getTrendingData.ts must not scan site_history with OFFSET pagination');
    assert.equal(src.includes('cachedQuery('), true, 'getTrendingData.ts should use shared cachedQuery');
  });

  it('replaces json_each country_rankings scans with cached map lookups', () => {
    const countryLib = readSrc('src/lib/getCountrySites.ts');
    const radarRoute = readSrc('src/app/api/radar-site/route.ts');
    assert.equal(/json_each/i.test(countryLib), false, 'getCountrySites.ts must not run json_each full scans');
    assert.equal(/json_each/i.test(radarRoute), false, 'api/radar-site/route.ts must not run json_each full scans');
  });

  it('removes client mount /api/health polling from HomeClient.tsx', () => {
    const homeClient = readSrc('src/app/HomeClient.tsx');
    assert.equal(homeClient.includes("fetch('/api/health')"), false, 'HomeClient.tsx should receive initialLastSynced via SSR instead of calling /api/health on mount');
  });

  it('bounds traffic_history 7d queries with timestamp >= ?', () => {
    const historyRoute = readSrc('src/app/api/sites/[id]/history/route.ts');
    assert.equal(historyRoute.includes('site_id = ? AND timestamp >= ?'), true, '7d history query must bound scan window with timestamp >= ?');
    assert.equal(historyRoute.includes('cachedQuery('), true, 'history route should use shared cachedQuery');
  });

  it('supports scaleLabel when rowCount is omitted in evaluatePipelineFreshness', () => {
    const item = evaluatePipelineFreshness(
      {
        id: 'global_domains',
        name: 'Tier-2 Global Index',
        cadence: 'Monthly',
        lastRunAt: '2026-12-04T10:00:00.000Z',
        scaleLabel: '2,500 global',
        maxAgeHours: 840,
      },
      Date.parse('2026-12-04T12:00:00.000Z')
    );
    assert.equal(item.state, 'healthy');
    assert.equal(item.rowCount, 0);
    assert.equal(item.scaleLabel, '2,500 global');
  });
});

