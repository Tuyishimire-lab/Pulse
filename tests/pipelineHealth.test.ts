import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePipelineFreshness,
  summarizePipelineHealth,
} from '../src/lib/pipelineHealthUtils';

describe('Pipeline freshness evaluator & aggregator (pipelineHealthUtils.ts)', () => {
  const NOW_MS = Date.parse('2026-12-04T12:00:00.000Z');

  it('classifies healthy, stale, pending, missing, and invalid timestamps accurately', () => {
    const healthy = evaluatePipelineFreshness(
      {
        id: 'sites',
        name: 'Engine v3 Rankings',
        cadence: 'Daily',
        lastRunAt: '2026-12-04T10:00:00.000Z',
        rowCount: 200,
        maxAgeHours: 36,
      },
      NOW_MS
    );
    assert.equal(healthy.state, 'healthy');
    assert.equal(healthy.ageHours, 2);
    assert.equal(healthy.ageLabel, '2h ago');
    assert.equal(healthy.rowCount, 200);

    const stale = evaluatePipelineFreshness(
      {
        id: 'site_history',
        name: '6h Rank History',
        cadence: 'Every 6h',
        lastRunAt: '2026-12-03T18:00:00.000Z',
        rowCount: 12400,
        maxAgeHours: 14,
      },
      NOW_MS
    );
    assert.equal(stale.state, 'stale');
    assert.equal(stale.ageHours, 18);

    const pending = evaluatePipelineFreshness(
      {
        id: 'weekly_digest',
        name: 'Weekly Email Digest',
        cadence: 'Mondays 08:00 UTC',
        lastRunAt: null,
        rowCount: 0,
        maxAgeHours: 192,
        allowPending: true,
      },
      NOW_MS
    );
    assert.equal(pending.state, 'pending');
    assert.equal(pending.ageLabel, 'Awaiting first run');

    const missingRequired = evaluatePipelineFreshness(
      {
        id: 'ai_policy',
        name: 'AI Crawler Audit',
        cadence: 'Daily',
        lastRunAt: null,
        rowCount: 0,
        maxAgeHours: 36,
      },
      NOW_MS
    );
    assert.equal(missingRequired.state, 'stale');
    assert.equal(missingRequired.ageLabel, 'No timestamp');

    const invalid = evaluatePipelineFreshness(
      {
        id: 'bad_ts',
        name: 'Bad Timestamp Pipeline',
        cadence: 'Daily',
        lastRunAt: 'not-a-date',
        rowCount: 10,
        maxAgeHours: 24,
      },
      NOW_MS
    );
    assert.equal(invalid.state, 'degraded');
    assert.equal(invalid.ageLabel, 'Invalid timestamp');
  });

  it('aggregates pipeline counts and marks overall degraded only when stale or degraded exist', () => {
    const healthyItem = evaluatePipelineFreshness(
      {
        id: 'sites',
        name: 'Engine v3 Rankings',
        cadence: 'Daily',
        lastRunAt: '2026-12-04T11:00:00.000Z',
        rowCount: 200,
        maxAgeHours: 36,
      },
      NOW_MS
    );
    const pendingItem = evaluatePipelineFreshness(
      {
        id: 'weekly_digest',
        name: 'Weekly Email Digest',
        cadence: 'Mondays 08:00 UTC',
        lastRunAt: null,
        rowCount: 0,
        maxAgeHours: 192,
        allowPending: true,
      },
      NOW_MS
    );
    const staleItem = evaluatePipelineFreshness(
      {
        id: 'global_domains',
        name: 'Tier-2 Global Index',
        cadence: 'Monthly',
        lastRunAt: '2026-09-01T00:00:00.000Z',
        rowCount: 2500,
        maxAgeHours: 840,
      },
      NOW_MS
    );

    const healthySummary = summarizePipelineHealth(
      [healthyItem, pendingItem],
      '2026-12-04T12:00:00.000Z'
    );
    assert.equal(healthySummary.overall, 'healthy');
    assert.equal(healthySummary.healthyCount, 1);
    assert.equal(healthySummary.pendingCount, 1);
    assert.equal(healthySummary.staleCount, 0);
    assert.equal(healthySummary.totalCount, 2);

    const degradedSummary = summarizePipelineHealth(
      [healthyItem, pendingItem, staleItem],
      '2026-12-04T12:00:00.000Z'
    );
    assert.equal(degradedSummary.overall, 'degraded');
    assert.equal(degradedSummary.healthyCount, 1);
    assert.equal(degradedSummary.pendingCount, 1);
    assert.equal(degradedSummary.staleCount, 1);
    assert.equal(degradedSummary.totalCount, 3);
  });
});

