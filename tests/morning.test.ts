import { describe, expect, it } from 'vitest';
import { STARTERS } from '../src/data/starters';
import { getDemoSnapshot } from '../src/data/demo';
import { compareForecast } from '../src/components/ForecastChange';
import { skiDates } from '../src/lib/dates';
import { evaluatePowder } from '../src/lib/decision';
import { bestForecast, confidenceDetail, feedDelayed, morningAccess, snowRange, withAccess } from '../src/lib/outlook';
import { parseResortReports } from '../src/lib/resort-reports';
import { buildForecastUrl } from '../src/lib/weather';
import type { WeatherSnapshot } from '../src/types';

const resort = STARTERS.find(r => r.id === 'rusutsu')!;
const date = '2027-01-01';
const now = new Date('2027-01-01T08:30:00+09:00');
const stamp = now.toISOString();
const snow: WeatherSnapshot = {
  ...getDemoSnapshot(resort, date, 'upper', now, 'powder'), mode: 'live',
  operations: { status: 'unknown', verifiedForDate: null, updatedAt: null, details: 'Unconfirmed' },
};
function feed(status: string, terrainOpen = true, minutes = 0) {
  const sourceUrl = 'https://rusutsu.com/';
  const reportedAt = new Date(+now - minutes * 60000).toISOString();
  return parseResortReports({ version: 1, generatedAt: reportedAt, reports: {
    rusutsu: { sourceName: 'Rusutsu', sourceUrl, operations: { reportedAt, reportDate: date, status, terrainOpen, sourceUrl } },
  } });
}

describe('ski mornings', () => {
  it('adds today at midnight JST and retires it at 11, including across years', () => {
    expect(skiDates(new Date('2026-12-31T14:59:59Z'))).toHaveLength(2);
    expect(skiDates(new Date('2026-12-31T15:00:00Z'))[0]).toMatchObject({ label: 'Today', date });
    expect(skiDates(new Date('2027-01-01T01:59:59Z'))).toHaveLength(3);
    expect(skiDates(new Date('2027-01-01T02:00:00Z'))).toHaveLength(2);
    const url = new URL(buildForecastUrl(resort, date, 'upper', now));
    expect(url.searchParams.get('start_hour')).toBe('2026-12-31T19:00');
    expect(url.searchParams.get('end_hour')).toBe('2027-01-01T08:00');
  });
  it('requires recent same-day lifts and terrain to recommend Go automatically', () => {
    const status = (payload: ReturnType<typeof feed>) => evaluatePowder(withAccess(snow, payload, undefined, now), 20, now).status;
    expect(status(feed('open'))).toBe('go');
    expect(status(feed('partial'))).toBe('maybe');
    expect(status(feed('open', false))).toBe('maybe');
    expect(status(feed('open', true, 121))).toBe('maybe');
    expect(feedDelayed(feed('open', true, 121), now)).toBe(true);
    expect(morningAccess(resort.id, '2027-01-02', feed('open'), +now, now)).toBeNull();
    expect(morningAccess('niseko', date, feed('open'), undefined, now)).toBeNull();
  });
  it('expires personal checks and never overrides a closure or hold', () => {
    expect(morningAccess(resort.id, date, null, +now, now)?.status).toBe('open');
    expect(evaluatePowder(withAccess(snow, null, +now, now), 20, now).access.label).toBe('Confirmed by you');
    expect(morningAccess(resort.id, date, null, +now - 90 * 60000, now)).toBeNull();
    for (const status of ['hold', 'closed']) {
      expect(morningAccess(resort.id, date, feed(status), +now, now)?.status).toBe(status);
    }
  });
  it('prioritizes confirmed open resorts and omits blocked choices', () => {
    const open = withAccess(snow, feed('open'), undefined, now);
    const closed = withAccess(snow, feed('closed'), undefined, now);
    expect(bestForecast([snow, closed, open], 20, now)).toBe(open);
    expect(bestForecast([closed], 20, now)).toBeUndefined();
  });
  it('preserves threshold differences and compares matching model medians only', () => {
    expect(snowRange({ minCm: 19.7, maxCm: 19.9 })).toBe('19.7–19.9');
    expect(confidenceDetail(snow, 20)).toContain('3 of 3');
    const first = compareForecast({ ...snow, updatedAt: stamp }, [])!;
    const next = { ...snow, updatedAt: new Date(+now + 60000).toISOString(), typicalCm: snow.typicalCm! + 2 };
    expect(compareForecast(next, [first])?.delta).toBe(2);
    expect(compareForecast({ ...next, elevation: 'base' }, [first])?.delta).toBeUndefined();
    expect(compareForecast({ ...next, date: '2027-01-02' }, [first])?.delta).toBeUndefined();
    expect(compareForecast({ ...next, mode: 'demo' }, [first])).toBeUndefined();
    expect(compareForecast({ ...next, models: next.models.slice(1) }, [first])).toBeUndefined();
  });
});
