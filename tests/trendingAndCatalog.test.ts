import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import catalog from '../data/catalog.json' with { type: 'json' };
import { CATEGORIES, SITE_META, SITES } from '../src/app/data/sites';
import { SITE_COUNT } from '../src/app/data/siteCount';
import { buildDataset, groupHistory, pickBaseline } from '../src/lib/getTrendingData';

describe('Trending snapshot processing (getTrendingData.ts)', () => {
  it('groups rows chronologically and drops partial (<50% size) or invalid snapshots', () => {
    const snaps = groupHistory([
      // Snapshot B (4 sites, newer)
      { recorded_at: '2026-10-20T12:00:00Z', site_id: 'google', rank: 1 },
      { recorded_at: '2026-10-20T12:00:00Z', site_id: 'youtube', rank: 2 },
      { recorded_at: '2026-10-20T12:00:00Z', site_id: 'chatgpt', rank: 4 },
      { recorded_at: '2026-10-20T12:00:00Z', site_id: 'reddit', rank: 9 },
      // Snapshot A (4 sites, older)
      { recorded_at: '2026-10-19T12:00:00Z', site_id: 'google', rank: 1 },
      { recorded_at: '2026-10-19T12:00:00Z', site_id: 'youtube', rank: 2 },
      { recorded_at: '2026-10-19T12:00:00Z', site_id: 'chatgpt', rank: 6 },
      { recorded_at: '2026-10-19T12:00:00Z', site_id: 'reddit', rank: 8 },
      // Partial snapshot (1 site < 50% of 4)
      { recorded_at: '2026-10-20T06:00:00Z', site_id: 'google', rank: 1 },
      // Invalid timestamp
      { recorded_at: 'not-a-date', site_id: 'google', rank: 1 },
    ]);

    assert.equal(snaps.length, 2);
    assert.equal(snaps[0].at, '2026-10-19T12:00:00Z');
    assert.equal(snaps[1].at, '2026-10-20T12:00:00Z');
  });

  it('picks closest baseline honoring minCoverage threshold', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const tCurrent = Date.parse('2026-10-20T12:00:00Z');
    const snaps = [
      { at: '2026-10-18T00:00:00Z', time: tCurrent - 2.5 * DAY, ranks: new Map([['google', 1]]) },
      { at: '2026-10-19T10:00:00Z', time: tCurrent - 1.08 * DAY, ranks: new Map([['google', 1]]) },
      { at: '2026-10-20T06:00:00Z', time: tCurrent - 0.25 * DAY, ranks: new Map([['google', 1]]) },
      { at: '2026-10-20T12:00:00Z', time: tCurrent, ranks: new Map([['google', 1]]) },
    ];
    const current = snaps[3];

    const baseline24h = pickBaseline(snaps, current, DAY, 0.5);
    assert.equal(baseline24h?.at, '2026-10-19T10:00:00Z');

    // No snapshot is >= 50% of 7d old
    const baseline7d = pickBaseline(snaps, current, 7 * DAY, 0.5);
    assert.equal(baseline7d, null);
  });

  it('builds risers, fallers, volatility, steadyCount, and categoryMomentum', () => {
    const t0 = Date.parse('2026-10-19T00:00:00Z');
    const t1 = Date.parse('2026-10-19T12:00:00Z');
    const t2 = Date.parse('2026-10-20T00:00:00Z');

    const s0 = {
      at: '2026-10-19T00:00:00Z',
      time: t0,
      ranks: new Map([
        ['google', 1],
        ['chatgpt', 8],
        ['reddit', 9],
      ]),
    };
    const s1 = {
      at: '2026-10-19T12:00:00Z',
      time: t1,
      ranks: new Map([
        ['google', 1],
        ['chatgpt', 5],
        ['reddit', 11],
      ]),
    };
    const s2 = {
      at: '2026-10-20T00:00:00Z',
      time: t2,
      ranks: new Map([
        ['google', 1],
        ['chatgpt', 4],
        ['reddit', 12],
      ]),
    };

    const unavailable = buildDataset('7d', s2, null, [s0, s1, s2], new Map());
    assert.equal(unavailable.available, false);
    assert.equal(unavailable.risers.length, 0);

    const dataset = buildDataset('24h', s2, s0, [s0, s1, s2], new Map());
    assert.equal(dataset.available, true);
    assert.equal(dataset.steadyCount, 1); // google stayed rank 1
    assert.equal(dataset.risers.length, 1);
    assert.equal(dataset.risers[0].id, 'chatgpt');
    assert.equal(dataset.risers[0].delta, 4); // 8 -> 4 (+4 places)
    assert.deepEqual(dataset.risers[0].sparkline, [8, 5, 4]);
    assert.ok(typeof dataset.risers[0].volatility === 'number' && dataset.risers[0].volatility > 0);
    assert.equal(dataset.biggestClimber?.id, 'chatgpt');

    assert.equal(dataset.fallers.length, 1);
    assert.equal(dataset.fallers[0].id, 'reddit');
    assert.equal(dataset.fallers[0].delta, -3); // 9 -> 12 (-3 places)

    assert.equal(dataset.categoryMomentum[0].category, 'ai');
    assert.equal(dataset.categoryMomentum[0].netPlaces, 4);
  });
});

describe('200-site catalog integrity invariants (sites.ts)', () => {
  it('maintains authoritative count, unique IDs, contiguous 1..200 ranks, and valid metadata', () => {
    assert.equal(SITE_COUNT, 200);
    assert.equal(SITES.length, SITE_COUNT);

    const validCategories = new Set(
      CATEGORIES.filter((c) => c.id !== 'all').map((c) => c.id)
    );
    const seenIds = new Set<string>();
    const seenRanks = new Set<number>();

    for (const site of SITES) {
      assert.ok(site.id.trim().length > 0, `Empty site id at rank ${site.rank}`);
      assert.ok(!seenIds.has(site.id), `Duplicate site id: ${site.id}`);
      seenIds.add(site.id);

      assert.ok(!seenRanks.has(site.rank), `Duplicate rank: ${site.rank}`);
      assert.ok(
        Number.isInteger(site.rank) && site.rank >= 1 && site.rank <= SITE_COUNT,
        `Out-of-range rank ${site.rank} for ${site.id}`
      );
      seenRanks.add(site.rank);

      assert.ok(site.url.startsWith('https://'), `Expected https:// URL for ${site.id}: ${site.url}`);
      assert.ok(Number.isFinite(site.rate) && site.rate > 0, `Invalid rate for ${site.id}`);
      assert.ok(Number.isFinite(site.baselineRaw) && site.baselineRaw > 0, `Invalid baselineRaw for ${site.id}`);
      assert.ok(validCategories.has(site.category), `Unknown category "${site.category}" for ${site.id}`);

      const meta = SITE_META[site.id];
      assert.ok(meta, `Missing SITE_META entry for ${site.id}`);
      assert.equal(meta.url, site.url);
      assert.equal(meta.category, site.category);
    }

    assert.equal(seenRanks.size, SITE_COUNT);
    assert.equal(Object.keys(SITE_META).length, SITE_COUNT);

    // Regression guard: tracked supabase.com website must remain in catalog
    const supabaseSite = SITES.find((s) => s.id === 'supabase');
    assert.ok(supabaseSite, 'Tracked website supabase must remain in SITES catalog');
    assert.equal(supabaseSite.url, 'https://supabase.com');
  });

  it('matches shared data/catalog.json with deterministic descending baselineRaw ranking', () => {
    assert.match(catalog.anchorDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(catalog.sites.length, SITE_COUNT);
    assert.deepEqual(CATEGORIES, catalog.categories);

    const catalogById = new Map(catalog.sites.map((entry) => [entry.id, entry]));
    assert.equal(catalogById.size, SITE_COUNT);

    for (let idx = 0; idx < SITES.length; idx++) {
      const site = SITES[idx];
      assert.equal(site.rank, idx + 1);
      if (idx > 0) {
        assert.ok(
          SITES[idx - 1].baselineRaw >= site.baselineRaw,
          `Expected non-increasing baselineRaw at rank ${site.rank}`
        );
      }

      const raw = catalogById.get(site.id);
      assert.ok(raw, `Missing data/catalog.json record for ${site.id}`);
      assert.equal(site.name, raw.name);
      assert.equal(site.url, raw.url);
      assert.equal(site.category, raw.category);
      assert.equal(site.baselineRaw, raw.baselineRaw);
      assert.equal(site.logo, raw.logo);
      assert.equal(site.color, raw.color);
      assert.equal(site.glow, raw.glow);
    }
  });
});

