import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RESORTS } from '../src/data/resorts';
import { WEATHER_MODELS } from '../src/data/providers';
import { addDays, getTripDates, japanDate, overnightHourEnds, overnightWindow } from '../src/lib/dates';
import {
  buildForecastUrl, clearWeatherCache, refreshWeather, PARTIAL_TTL_MS, fetchLiveSnapshot, parseForecastResponse,
  WEATHER_CACHE_MAX_ENTRIES, WEATHER_CACHE_TTL_MS,
} from '../src/lib/weather';

const NOW = new Date('2026-01-20T12:00:00Z');
const DATE = '2026-01-21';
const RESORT = RESORTS[0];

function providerResponse(date = DATE) {
  const times = [`${addDays(date, -1)}T18:00`, ...overnightHourEnds(date), `${date}T09:00`];
  const hourly: Record<string, unknown[]> = { time: times };
  const hourly_units: Record<string, string> = { time: 'iso8601' };
  for (const model of WEATHER_MODELS) {
    for (const [variable, unit, value] of [
      ['snowfall', 'cm', 2], ['temperature_2m', '°C', -5],
      ['wind_speed_10m', 'km/h', 20], ['rain', 'mm', 0],
    ] as const) {
      const key = `${variable}_${model.id}`;
      hourly[key] = times.map((_, index) => variable === 'snowfall' && (index === 0 || index === 15) ? 999 : value);
      hourly_units[key] = unit;
    }
  }
  return { timezone: 'Asia/Tokyo', utc_offset_seconds: 32400, hourly, hourly_units, generationtime_ms: 2.1 };
}

function sharedWindowResponse(firstSkiDate = DATE) {
  const response = providerResponse(firstSkiDate);
  const today = addDays(firstSkiDate, -1);
  const times = Array.from({ length: 38 }, (_, index) => {
    const hour = 19 + index;
    return `${addDays(today, Math.floor(hour / 24))}T${String(hour % 24).padStart(2, '0')}:00`;
  });
  const secondWindow = new Set(overnightHourEnds(addDays(firstSkiDate, 1)));
  for (const key of Object.keys(response.hourly)) {
    response.hourly[key] = key === 'time' ? times : times.map((time) =>
      key.startsWith('snowfall_') ? secondWindow.has(time) ? 3 : 2
        : key.startsWith('temperature_') ? -5 : key.startsWith('wind_') ? 20 : 0);
  }
  return response;
}

describe('JST trip windows', () => {
  it('uses the Japan date across a UTC day/year boundary', () => {
    const now = new Date('2025-12-31T16:00:00Z');
    expect(japanDate(now)).toBe('2026-01-01');
    expect(getTripDates(now).map((date) => date.date)).toEqual(['2026-01-02', '2026-01-03']);
  });

  it('sums hour ends in (18:00,08:00], crossing midnight and the year boundary', () => {
    expect(overnightWindow('2026-01-01').start).toBe('2025-12-31T18:00:00+09:00');
    const hours = overnightHourEnds('2026-01-01');
    expect(hours).toHaveLength(14);
    expect(hours[0]).toBe('2025-12-31T19:00');
    expect(hours[13]).toBe('2026-01-01T08:00');
  });
});

describe('provider response normalization', () => {
  it('aligns all three models to the same 14-hour snow window and preserves retrieval provenance', () => {
    const snapshot = parseForecastResponse(providerResponse(), RESORT, DATE, 'upper', NOW.toISOString());
    expect(snapshot.models).toHaveLength(3);
    expect(snapshot.models.map((model) => model.snowfallCm)).toEqual([28, 28, 28]);
    expect(snapshot.models[0].updatedAt).toBe(NOW.toISOString());
    expect(snapshot.models[0].issuedAt).toBeNull();
    expect(snapshot.report.depthCm).toBeNull();
    expect(snapshot.report.snowfall24hCm).toBeNull();
    expect(snapshot.report.fictional).toBe(false);
    expect(snapshot.operations.status).toBe('unknown');
    expect(snapshot.operations.verifiedForDate).toBeNull();
  });

  it('does not turn a null hour, missing model or wrong unit into zero snow', () => {
    const response = providerResponse();
    response.hourly.snowfall_jma_msm[4] = null;
    delete response.hourly.snowfall_ecmwf_ifs025;
    response.hourly_units.snowfall_gfs_global = 'inch';
    const snapshot = parseForecastResponse(response, RESORT, DATE, 'upper');
    expect(snapshot.models.every((model) => !model.complete && model.snowfallCm === null)).toBe(true);
    expect(snapshot.typicalCm).toBeNull();
  });

  it('a missing or duplicate timestamp invalidates totals for the expected window', () => {
    const missing = providerResponse();
    missing.hourly.time[6] = `${DATE}T10:00`;
    expect(parseForecastResponse(missing, RESORT, DATE, 'upper').models[0].snowfallCm).toBeNull();
    const duplicate = providerResponse();
    duplicate.hourly.time.push(duplicate.hourly.time[1]);
    expect(parseForecastResponse(duplicate, RESORT, DATE, 'upper').models[0].complete).toBe(false);
  });

  it('retains a genuine zero forecast and uses maximum overnight temperature/wind', () => {
    const response = providerResponse();
    response.hourly.snowfall_jma_msm = response.hourly.time.map(() => 0);
    response.hourly.temperature_2m_jma_msm[4] = 2;
    response.hourly.wind_speed_10m_jma_msm[4] = 48;
    const model = parseForecastResponse(response, RESORT, DATE, 'base').models[0];
    expect(model.snowfallCm).toBe(0);
    expect(model.complete).toBe(true);
    expect(model.tempC).toBe(2);
    expect(model.windKph).toBe(48);
  });

  it('rejects unusable payloads and an incorrect time zone', () => {
    expect(() => parseForecastResponse({ error: true }, RESORT, DATE, 'upper')).toThrow(/unreadable/);
    const response = providerResponse();
    response.utc_offset_seconds = 0;
    expect(() => parseForecastResponse(response, RESORT, DATE, 'upper')).toThrow(/time zone/);
  });
});

describe('live request and cache behavior', () => {
  let storage: Map<string, string>;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    storage = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    clearWeatherCache();
  });
  afterEach(() => {
    clearWeatherCache();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });
  const successfulFetch = () => vi.fn().mockImplementation(async () => ({
    ok: true, json: async () => sharedWindowResponse(),
  }));

  it('does not cache an empty weather response', async () => {
    const empty = sharedWindowResponse();
    for (const key of Object.keys(empty.hourly)) if (key.startsWith('snowfall_')) empty.hourly[key].fill(null);
    const fetchMock = successfulFetch().mockResolvedValueOnce(Response.json(empty));
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchLiveSnapshot(RESORT, DATE, 'upper')).rejects.toThrow(/No complete/);
    expect((await fetchLiveSnapshot(RESORT, DATE, 'upper')).minCm).toBe(28);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('expires partial data early and leaves other resorts cached on explicit refresh', async () => {
    const partial = sharedWindowResponse();
    partial.hourly['snowfall_' + WEATHER_MODELS[1].id].fill(null);
    const fetchMock = successfulFetch().mockResolvedValueOnce(Response.json(partial));
    vi.stubGlobal('fetch', fetchMock);
    await fetchLiveSnapshot(RESORT, DATE, 'upper');
    await fetchLiveSnapshot(RESORTS[1], DATE, 'upper');
    vi.advanceTimersByTime(PARTIAL_TTL_MS);
    await fetchLiveSnapshot(RESORT, DATE, 'upper');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    refreshWeather(RESORT, DATE, 'upper');
    await fetchLiveSnapshot(RESORTS[1], DATE, 'upper');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await fetchLiveSnapshot(RESORT, DATE, 'upper');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('requests explicit models, Japan time and the selected reference elevation', () => {
    const url = new URL(buildForecastUrl(RESORT, DATE, 'upper', NOW));
    expect(url.searchParams.get('models')).toBe('jma_msm,ecmwf_ifs025,gfs_global');
    expect(url.searchParams.get('timezone')).toBe('Asia/Tokyo');
    expect(url.searchParams.get('elevation')).toBe(String(RESORT.upperElevationM));
    expect(url.searchParams.get('start_hour')).toBe('2026-01-20T19:00');
    expect(url.searchParams.get('end_hour')).toBe('2026-01-22T08:00');
    expect(url.searchParams.has('forecast_days')).toBe(false);
    expect(() => buildForecastUrl(RESORT, '2026-01-30', 'upper', NOW)).toThrow(/next two/);
  });

  it('shares exactly 38 samples covering both overnight windows across the Japan year boundary', () => {
    const now = new Date('2025-12-31T16:00:00Z');
    const dates = getTripDates(now).map((trip) => trip.date);
    const firstUrl = new URL(buildForecastUrl(RESORT, dates[0], 'upper', now));
    expect(buildForecastUrl(RESORT, dates[1], 'upper', now)).toBe(firstUrl.href);
    const start = firstUrl.searchParams.get('start_hour')!;
    const end = firstUrl.searchParams.get('end_hour')!;
    expect(start).toBe('2026-01-01T19:00');
    expect(end).toBe('2026-01-03T08:00');
    expect((Date.parse(`${end}+09:00`) - Date.parse(`${start}+09:00`)) / 3_600_000 + 1).toBe(38);
    for (const date of dates) {
      for (const hour of overnightHourEnds(date)) {
        expect(hour >= start && hour <= end).toBe(true);
      }
    }
  });

  it('uses provider location elevation when map heights are unknown, without labelling it as a measured station', async () => {
    const area = { ...RESORT, id: 'unmapped-test-area', upperElevationM: null, baseElevationM: null, officialReportUrl: null, elevationSource: 'unknown' as const };
    expect(new URL(buildForecastUrl(area, DATE, 'upper', NOW)).searchParams.has('elevation')).toBe(false);
    const fetchMock = successfulFetch();
    vi.stubGlobal('fetch', fetchMock);
    const upper = await fetchLiveSnapshot(area, DATE, 'upper');
    const base = await fetchLiveSnapshot(area, DATE, 'base');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(upper.elevationM).toBeNull();
    expect(base.elevationM).toBeNull();
    expect(upper.report.sourceUrl).toBeNull();
    expect(upper.warnings.join(' ')).toMatch(/resort-area grid/);
  });

  it('rejects invalid known map heights rather than sending them to the provider', () => {
    expect(() => buildForecastUrl({ ...RESORT, upperElevationM: -10 }, DATE, 'upper', NOW)).toThrow(/elevation/);
  });

  it('reuses one payload for both mornings, distinguishes elevation, and expires after 45 minutes', async () => {
    const fetchMock = successfulFetch();
    vi.stubGlobal('fetch', fetchMock);
    const initial = await fetchLiveSnapshot(RESORT, DATE, 'upper');
    await fetchLiveSnapshot(RESORT, DATE, 'upper');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await fetchLiveSnapshot(RESORT, DATE, 'base');
    const secondMorning = await fetchLiveSnapshot(RESORT, '2026-01-22', 'upper');
    expect(secondMorning.date).toBe('2026-01-22');
    expect(secondMorning.typicalCm).toBe(42);
    expect(initial.typicalCm).toBe(28);
    expect(secondMorning.updatedAt).toBe(initial.updatedAt);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.setSystemTime(new Date(NOW.getTime() + WEATHER_CACHE_TTL_MS));
    const refreshed = await fetchLiveSnapshot(RESORT, DATE, 'upper');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(refreshed.updatedAt).not.toBe(initial.updatedAt);
  });

  it('shares a concurrent provider query while normalizing each date independently', async () => {
    const fetchMock = successfulFetch();
    vi.stubGlobal('fetch', fetchMock);
    const [first, second] = await Promise.all([
      fetchLiveSnapshot(RESORT, DATE, 'upper'),
      fetchLiveSnapshot(RESORT, addDays(DATE, 1), 'upper'),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first.typicalCm).toBe(28);
    expect(second.typicalCm).toBe(42);
    expect(first.window.end).not.toBe(second.window.end);
  });

  it('does not reuse yesterday’s query after Japan midnight even within the cache TTL', async () => {
    vi.setSystemTime(new Date('2026-01-20T14:59:00Z'));
    const fetchMock = successfulFetch();
    vi.stubGlobal('fetch', fetchMock);
    await fetchLiveSnapshot(RESORT, addDays(DATE, 1), 'upper');
    vi.setSystemTime(new Date('2026-01-20T15:01:00Z'));
    fetchMock.mockImplementation(async () => ({ ok: true, json: async () => sharedWindowResponse(addDays(DATE, 1)) }));
    const nextDay = await fetchLiveSnapshot(RESORT, addDays(DATE, 1), 'upper');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(nextDay.typicalCm).toBe(28);
    // Today is now selectable until 11 JST and requires a separate overnight request.
    await expect(fetchLiveSnapshot(RESORT, DATE, 'upper')).rejects.toThrow(/No complete/);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('discards a provider query that crosses Japan midnight before completing', async () => {
    vi.setSystemTime(new Date('2026-01-20T14:59:59Z'));
    let finish!: (value: unknown) => void;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => new Promise(resolve => { finish = resolve; })));
    const request = fetchLiveSnapshot(RESORT, DATE, 'upper');
    vi.setSystemTime(new Date('2026-01-20T15:00:01Z'));
    finish({ ok: true, json: async () => sharedWindowResponse() });
    await expect(request).rejects.toThrow(/date changed in Japan/);
    expect(storage.size).toBe(0);
  });

  it('keeps browser cache bounded', async () => {
    vi.stubGlobal('fetch', successfulFetch());
    for (let index = 0; index < WEATHER_CACHE_MAX_ENTRIES + 3; index++) {
      await fetchLiveSnapshot({ ...RESORT, id: `test-resort-${index}` }, DATE, 'upper');
    }
    const entries = JSON.parse([...storage.values()][0]) as unknown[];
    expect(entries).toHaveLength(WEATHER_CACHE_MAX_ENTRIES);
  });

  it('rejects a pre-cancelled request even when a cache entry exists', async () => {
    const fetchMock = successfulFetch();
    vi.stubGlobal('fetch', fetchMock);
    await fetchLiveSnapshot(RESORT, DATE, 'upper');
    const controller = new AbortController();
    controller.abort();
    await expect(fetchLiveSnapshot(RESORT, DATE, 'upper', controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('aborts the underlying fetch and never caches cancelled work', async () => {
    const fetchMock = vi.fn().mockImplementation((_url, options: { signal: AbortSignal }) => new Promise((_, reject) => {
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const request = fetchLiveSnapshot(RESORT, DATE, 'upper', controller.signal);
    controller.abort();
    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    expect(storage.size).toBe(0);
  });

  it('cancels one consumer without cancelling a shared request or the other morning', async () => {
    let finish!: (value: unknown) => void;
    let providerSignal!: AbortSignal;
    const fetchMock = vi.fn().mockImplementation((_url, options: { signal: AbortSignal }) => {
      providerSignal = options.signal;
      return new Promise(resolve => { finish = resolve; });
    });
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const first = fetchLiveSnapshot(RESORT, DATE, 'upper', controller.signal);
    const second = fetchLiveSnapshot(RESORT, addDays(DATE, 1), 'upper');
    controller.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(providerSignal.aborted).toBe(false);
    finish({ ok: true, json: async () => sharedWindowResponse() });
    expect((await second).typicalCm).toBe(42);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(storage.size).toBe(1);
  });

  it('aborts only after the final consumer leaves, then permits a fresh request', async () => {
    let providerSignal!: AbortSignal;
    const fetchMock = vi.fn().mockImplementation((_url, options: { signal: AbortSignal }) => {
      providerSignal = options.signal;
      return new Promise((_, reject) => {
        providerSignal.addEventListener('abort', () => reject(providerSignal.reason), { once: true });
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const firstController = new AbortController();
    const secondController = new AbortController();
    const first = fetchLiveSnapshot(RESORT, DATE, 'upper', firstController.signal);
    const second = fetchLiveSnapshot(RESORT, addDays(DATE, 1), 'upper', secondController.signal);
    firstController.abort();
    expect(providerSignal.aborted).toBe(false);
    secondController.abort();
    expect(providerSignal.aborted).toBe(true);
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    fetchMock.mockImplementation(async () => ({ ok: true, json: async () => sharedWindowResponse() }));
    expect((await fetchLiveSnapshot(RESORT, DATE, 'upper')).typicalCm).toBe(28);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('a manual refresh bypasses pending work without letting the old result repopulate cache', async () => {
    let finishOld!: (value: unknown) => void;
    const fetchMock = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
      .mockImplementation(async () => ({ ok: true, json: async () => sharedWindowResponse() }));
    vi.stubGlobal('fetch', fetchMock);
    const oldRequest = fetchLiveSnapshot(RESORT, DATE, 'upper');
    clearWeatherCache();
    const fresh = await fetchLiveSnapshot(RESORT, DATE, 'upper');
    const oldResponse = sharedWindowResponse();
    oldResponse.hourly.snowfall_jma_msm = oldResponse.hourly.time.map(() => 99);
    finishOld({ ok: true, json: async () => oldResponse });
    await oldRequest;
    const cached = await fetchLiveSnapshot(RESORT, DATE, 'upper');
    expect(cached.models[0].snowfallCm).toBe(fresh.models[0].snowfallCm);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not substitute fictional conditions after a live failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    await expect(fetchLiveSnapshot(RESORT, DATE, 'upper')).rejects.toThrow(/HTTP 503/);
    expect(storage.size).toBe(0);
  });

  it('expires a slow request and never stores a late result', async () => {
    const fetchMock = vi.fn().mockImplementation((_url, options: { signal: AbortSignal }) => new Promise((_, reject) => {
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    }));
    vi.stubGlobal('fetch', fetchMock);
    const request = fetchLiveSnapshot(RESORT, DATE, 'upper');
    const assertion = expect(request).rejects.toThrow(/too long/);
    await vi.advanceTimersByTimeAsync(15_000);
    await assertion;
    expect(storage.size).toBe(0);
  });

  const reloadWeatherModule = async () => {
    vi.resetModules();
    return import('../src/lib/weather');
  };

  it('restores both mornings after a cold reload without changing retrieval time', async () => {
    const fetchMock = successfulFetch();
    vi.stubGlobal('fetch', fetchMock);
    const original = await fetchLiveSnapshot(RESORT, DATE, 'upper');
    vi.setSystemTime(new Date(NOW.getTime() + 10 * 60_000));
    const reloaded = await reloadWeatherModule();
    const first = await reloaded.fetchLiveSnapshot(RESORT, DATE, 'upper');
    const second = await reloaded.fetchLiveSnapshot(RESORT, addDays(DATE, 1), 'upper');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first.typicalCm).toBe(28);
    expect(second.typicalCm).toBe(42);
    expect(first.updatedAt).toBe(original.updatedAt);
    expect(second.models.every((model) => model.updatedAt === original.updatedAt)).toBe(true);
  });

  it('reads browser storage once rather than reparsing it on every uncached resort', async () => {
    const fetchMock = successfulFetch();
    vi.stubGlobal('fetch', fetchMock);
    const getItem = vi.spyOn(localStorage, 'getItem');
    const reloaded = await reloadWeatherModule();
    await reloaded.fetchLiveSnapshot(RESORT, DATE, 'upper');
    await reloaded.fetchLiveSnapshot({ ...RESORT, id: 'other-area' }, DATE, 'upper');
    await reloaded.fetchLiveSnapshot(RESORT, DATE, 'base');
    expect(getItem).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['expired', (entry: Record<string, unknown>) => { entry.storedAt = NOW.getTime() - WEATHER_CACHE_TTL_MS; }],
    ['future timestamp', (entry: Record<string, unknown>) => { entry.storedAt = NOW.getTime() + 1; }],
    ['invalid timestamp', (entry: Record<string, unknown>) => { entry.storedAt = 'recent'; }],
    ['previous Japan query day', (entry: Record<string, unknown>) => { entry.queryDay = '2026-01-19'; }],
    ['different coordinate', (entry: Record<string, unknown>) => {
      const key = JSON.parse(entry.key as string); key[1] += 0.01; entry.key = JSON.stringify(key);
    }],
    ['different sampling height', (entry: Record<string, unknown>) => {
      const key = JSON.parse(entry.key as string); key[4] += 10; entry.key = JSON.stringify(key);
    }],
    ['different weather models', (entry: Record<string, unknown>) => {
      const key = JSON.parse(entry.key as string); key[5] = 'era5'; entry.key = JSON.stringify(key);
    }],
    ['wrong units', (entry: Record<string, unknown>) => {
      (entry.response as ReturnType<typeof sharedWindowResponse>).hourly_units.snowfall_jma_msm = 'inch';
    }],
    ['incomplete second morning', (entry: Record<string, unknown>) => {
      (entry.response as ReturnType<typeof sharedWindowResponse>).hourly.snowfall_jma_msm[37] = null;
    }],
    ['missing second-morning quality data', (entry: Record<string, unknown>) => {
      (entry.response as ReturnType<typeof sharedWindowResponse>).hourly.wind_speed_10m_gfs_global[37] = null;
    }],
  ])('does not reuse a persisted forecast with %s', async (_label, tamper) => {
    const fetchMock = successfulFetch();
    vi.stubGlobal('fetch', fetchMock);
    await fetchLiveSnapshot(RESORT, DATE, 'upper');
    const [key, raw] = [...storage.entries()][0];
    const entries = JSON.parse(raw) as Record<string, unknown>[];
    tamper(entries[0]);
    storage.set(key, JSON.stringify(entries));
    const reloaded = await reloadWeatherModule();
    expect((await reloaded.fetchLiveSnapshot(RESORT, DATE, 'upper')).typicalCm).toBe(28);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not persist partial live payloads, even when the selected morning is complete', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => providerResponse() });
    vi.stubGlobal('fetch', fetchMock);
    expect((await fetchLiveSnapshot(RESORT, DATE, 'upper')).typicalCm).toBe(28);
    await fetchLiveSnapshot(RESORT, DATE, 'upper');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(storage.size).toBe(0);
    const reloaded = await reloadWeatherModule();
    await reloaded.fetchLiveSnapshot(RESORT, DATE, 'upper');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('separates live and staging cache storage and clearing', async () => {
    const fetchMock = successfulFetch();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('BASE_URL', '/powder-chaser/');
    const production = await reloadWeatherModule();
    await production.fetchLiveSnapshot(RESORT, DATE, 'upper');
    vi.stubEnv('BASE_URL', '/powder-chaser/staging/');
    const staging = await reloadWeatherModule();
    await staging.fetchLiveSnapshot(RESORT, DATE, 'upper');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect([...storage.keys()].sort()).toEqual([
      'powder-weather-v4:/powder-chaser/', 'powder-weather-v4:/powder-chaser/staging/',
    ]);
    staging.clearWeatherCache();
    expect([...storage.keys()]).toEqual(['powder-weather-v4:/powder-chaser/']);
    expect((await production.fetchLiveSnapshot(RESORT, DATE, 'upper')).typicalCm).toBe(28);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('ignores malformed JSON and continues when storage reads and writes throw', async () => {
    const fetchMock = successfulFetch();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('localStorage', {
      getItem: () => '{broken',
      setItem: () => { throw new DOMException('Full', 'QuotaExceededError'); },
      removeItem: () => { throw new DOMException('Denied', 'SecurityError'); },
    });
    const reloaded = await reloadWeatherModule();
    expect((await reloaded.fetchLiveSnapshot(RESORT, DATE, 'upper')).typicalCm).toBe(28);
    await reloaded.fetchLiveSnapshot(RESORT, addDays(DATE, 1), 'upper');
    reloaded.clearWeatherCache();
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new DOMException('Denied', 'SecurityError'); },
      setItem: () => { throw new DOMException('Denied', 'SecurityError'); },
      removeItem: () => { throw new DOMException('Denied', 'SecurityError'); },
    });
    const denied = await reloadWeatherModule();
    expect((await denied.fetchLiveSnapshot(RESORT, DATE, 'upper')).typicalCm).toBe(28);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('drops yesterday’s persisted query on a cold reload immediately after Japan midnight', async () => {
    vi.setSystemTime(new Date('2026-01-20T14:59:00Z'));
    const fetchMock = successfulFetch();
    vi.stubGlobal('fetch', fetchMock);
    await fetchLiveSnapshot(RESORT, addDays(DATE, 1), 'upper');
    vi.setSystemTime(new Date('2026-01-20T15:01:00Z'));
    fetchMock.mockImplementation(async () => ({ ok: true, json: async () => sharedWindowResponse(addDays(DATE, 1)) }));
    const reloaded = await reloadWeatherModule();
    expect((await reloaded.fetchLiveSnapshot(RESORT, addDays(DATE, 1), 'upper')).typicalCm).toBe(28);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((JSON.parse([...storage.values()][0]) as { queryDay: string }[]).every((entry) => entry.queryDay === '2026-01-21')).toBe(true);
  });

  it('retains working memory cache when browser storage does not exist', async () => {
    const fetchMock = successfulFetch();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('localStorage', undefined);
    const reloaded = await reloadWeatherModule();
    expect((await reloaded.fetchLiveSnapshot(RESORT, DATE, 'upper')).typicalCm).toBe(28);
    expect((await reloaded.fetchLiveSnapshot(RESORT, addDays(DATE, 1), 'upper')).typicalCm).toBe(42);
    reloaded.clearWeatherCache();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps reloads uncached after clearing pending work, even if the old request finishes', async () => {
    let finishOld!: (value: unknown) => void;
    const fetchMock = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
      .mockImplementation(async () => ({ ok: true, json: async () => sharedWindowResponse() }));
    vi.stubGlobal('fetch', fetchMock);
    const original = await reloadWeatherModule();
    const oldRequest = original.fetchLiveSnapshot(RESORT, DATE, 'upper');
    original.clearWeatherCache();
    finishOld({ ok: true, json: async () => sharedWindowResponse() });
    await oldRequest;
    expect(storage.size).toBe(0);
    const reloaded = await reloadWeatherModule();
    await reloaded.fetchLiveSnapshot(RESORT, DATE, 'upper');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

});
