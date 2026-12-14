import { useEffect, useState } from 'react';
import type { WeatherSnapshot } from '../types';
import { cm } from '../lib/outlook';

interface Sample { key: string; at: number; value: number; delta?: number }
const storageKey = 'powder-trend:v1:' + import.meta.env.BASE_URL;

// Compare only matched, complete model medians for the exact same ski morning.
export function compareForecast(snapshot: WeatherSnapshot, history: Sample[]) {
  if (snapshot.mode !== 'live' || snapshot.typicalCm === null ||
      snapshot.models.length !== 3 || !snapshot.models.every(m => m.complete)) return;
  const key = [snapshot.resortId, snapshot.elevation, snapshot.elevationM, snapshot.date,
    ...snapshot.models.map(m => m.id)].join(':');
  const at = Date.parse(snapshot.updatedAt);
  const previous = history.find(item => item.key === key);
  if (previous && previous.at >= at) return previous.at === at ? previous : undefined;
  return { key, at, value: snapshot.typicalCm,
    delta: previous ? Number((snapshot.typicalCm - previous.value).toFixed(1)) : undefined };
}

export default function ForecastChange({ snapshot }: { snapshot: WeatherSnapshot }) {
  const [change, setChange] = useState<{ snapshot: WeatherSnapshot; delta?: number }>();
  useEffect(() => {
    if (snapshot.mode !== 'live') return;
    try {
      const raw = localStorage.getItem(storageKey);
      const rows = raw && raw.length < 40000 ? JSON.parse(raw) : [];
      const history: Sample[] = Array.isArray(rows) ? rows.filter(s => s && typeof s.key === 'string'
        && Number.isFinite(s.value) && Number.isFinite(s.at) && s.at <= Date.now()
        && Date.now() - s.at < 72 * 3600000) : [];
      const sample = compareForecast(snapshot, history);
      if (!sample) return;
      setChange({ snapshot, delta: sample.delta });
      if (!history.includes(sample)) localStorage.setItem(storageKey,
        JSON.stringify([sample, ...history.filter(s => s.key !== sample.key)].slice(0, 96)));
    } catch { /* The trend is optional if storage is blocked. */ }
  }, [snapshot]);
  const delta = change?.snapshot === snapshot ? change.delta : undefined;
  if (delta === undefined || !Number.isFinite(delta)) return null;
  return <p className="forecast-change">Median {delta === 0 ? 'unchanged' :
    (delta > 0 ? '↑ ' : '↓ ') + cm(Math.abs(delta)) + ' cm'} since last check</p>;
}
