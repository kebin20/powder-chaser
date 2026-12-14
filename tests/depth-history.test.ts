import { afterEach, expect, it, vi } from 'vitest';
import { STARTERS } from '../src/data/starters';
import { getCompletedSeasonWindows } from '../src/lib/history';
import { fetchSnowDepthHistory, parseSnowDepthHistoryResponse } from '../src/lib/snow-depth-history';

const now = new Date('2026-12-14T00:00:00Z');
const winters = getCompletedSeasonWindows(10, now);
const resort = STARTERS[0];
function archive(time: number[], values = time.map(() => 1.25)) {
  return { timezone: 'Asia/Tokyo', utc_offset_seconds: 32400,
    hourly_units: { snow_depth: 'm' }, hourly: { time, snow_depth: values } };
}
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('uses 09 JST, including zero snow, and leaves gaps for duplicates', () => {
  const start = Date.parse(winters[0].startDate) / 1000;
  const series = archive([start - 3600, start, start + 3600, start + 86400, start + 86400], [1, 0, 2, 1, 1]);
  const data = parseSnowDepthHistoryResponse(series, resort, 'upper', 10, now.toISOString(), now);
  expect(data.seasons[0].days.slice(0, 3).map(d => d.depthCm)).toEqual([0, null, null]);
});

it('adds only the five earlier winters and reuses the result on return', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  const network = vi.fn(async (url: string) => {
    const query = new URL(url).searchParams;
    const times = [];
    for (let t = Date.parse(query.get('start_date')!); t <= Date.parse(query.get('end_date')!); t += 86400000) times.push(t / 1000);
    return Response.json(archive(times));
  });
  vi.stubGlobal('fetch', network);
  const recent = await fetchSnowDepthHistory(resort, 'upper', 5);
  const full = await fetchSnowDepthHistory(resort, 'upper', 10);
  expect(new URL(network.mock.calls[1][0]).searchParams.get('end_date')).toBe(winters[4].endDate);
  expect(full.seasons.slice(5)).toEqual(recent.seasons);
  expect(full.seasons.every(s => s.expectedDays === s.availableDays)).toBe(true);
  expect((await fetchSnowDepthHistory(resort, 'upper', 5)).seasons).toEqual(recent.seasons);
  expect(network).toHaveBeenCalledTimes(2);
});
