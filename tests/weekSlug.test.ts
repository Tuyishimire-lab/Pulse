import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getCurrentWeekSlug,
  getISOWeek,
  getISOWeeksInYear,
  getPriorWeekSlug,
  getYoYWeekSlug,
  normalizeReportSlug,
  parseReportSlug,
  weekSlugFromDate,
} from '../src/lib/weekSlug';

describe('ISO week utilities (weekSlug.ts)', () => {
  it('computes 52-week vs 53-week ISO years accurately', () => {
    assert.equal(getISOWeeksInYear(2020), 53);
    assert.equal(getISOWeeksInYear(2021), 52);
    assert.equal(getISOWeeksInYear(2024), 52);
    assert.equal(getISOWeeksInYear(2025), 52);
    assert.equal(getISOWeeksInYear(2026), 53);
    assert.equal(getISOWeeksInYear(2027), 52);
  });

  it('derives ISO week and year cleanly across UTC boundaries', () => {
    assert.deepEqual(getISOWeek(new Date('2026-01-01T00:00:00Z')), { week: 1, year: 2026 });
    assert.equal(weekSlugFromDate(new Date('2026-01-01T00:00:00Z')), '2026-w01');

    assert.deepEqual(getISOWeek(new Date('2026-12-31T23:59:59Z')), { week: 53, year: 2026 });
    assert.equal(weekSlugFromDate(new Date('2026-12-31T23:59:59Z')), '2026-w53');

    // Dec 30, 2024 falls into ISO week 1 of 2025
    assert.deepEqual(getISOWeek(new Date('2024-12-30T12:00:00Z')), { week: 1, year: 2025 });
    assert.equal(weekSlugFromDate(new Date('2024-12-30T12:00:00Z')), '2025-w01');
  });

  it('parses valid slugs to UTC Monday and rejects out-of-range or malformed slugs', () => {
    const monW01 = parseReportSlug('2026-w01');
    assert.ok(monW01 instanceof Date);
    assert.equal(monW01.toISOString(), '2025-12-29T00:00:00.000Z');

    const monW53Upper = parseReportSlug('  2026-W53  ');
    assert.ok(monW53Upper instanceof Date);
    assert.equal(monW53Upper.toISOString(), '2026-12-28T00:00:00.000Z');

    assert.equal(parseReportSlug('2026-w00'), null);
    assert.equal(parseReportSlug('2026-w54'), null);
    assert.equal(parseReportSlug('latest'), null);
    assert.equal(parseReportSlug('2026-01'), null);
    assert.equal(parseReportSlug(''), null);
  });

  it('normalizes Date, slug, date string, and invalid inputs deterministically', () => {
    const current = getCurrentWeekSlug();

    assert.equal(normalizeReportSlug(new Date('2026-11-02T10:00:00Z')), '2026-w45');
    assert.equal(normalizeReportSlug('2026-W5'), '2026-w05');
    assert.equal(normalizeReportSlug(' 2026-w44 '), '2026-w44');
    assert.equal(normalizeReportSlug('2026-11-02T00:00:00Z'), '2026-w45');

    assert.equal(normalizeReportSlug('latest'), current);
    assert.equal(normalizeReportSlug(null), current);
    assert.equal(normalizeReportSlug(undefined), current);
    assert.equal(normalizeReportSlug(''), current);
    assert.equal(normalizeReportSlug('not-a-valid-date'), current);
    assert.equal(normalizeReportSlug(new Date('invalid')), current);
    assert.equal(normalizeReportSlug('2026-w99'), current);
  });

  it('computes Year-over-Year slugs with 53-week leap-year clamping', () => {
    assert.equal(getYoYWeekSlug('2026-w14'), '2025-w14');
    assert.equal(getYoYWeekSlug('2026-w53'), '2025-w52');
    assert.equal(getYoYWeekSlug('2027-w01'), '2026-w01');
    assert.equal(getYoYWeekSlug('2021-w53'), '2020-w53');
    assert.equal(getYoYWeekSlug('bad-slug'), null);
  });

  it('computes prior week slugs across 52-week and 53-week year boundaries', () => {
    assert.equal(getPriorWeekSlug('2026-w10', 1), '2026-w09');
    assert.equal(getPriorWeekSlug('2026-w01', 1), '2025-w52');
    assert.equal(getPriorWeekSlug('2027-w01', 1), '2026-w53');
    assert.equal(getPriorWeekSlug('2026-w02', 4), '2025-w50');
    assert.equal(getPriorWeekSlug('invalid', 1), null);
  });
});

