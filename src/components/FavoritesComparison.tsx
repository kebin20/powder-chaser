import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, MapPin, RefreshCw, Star } from 'lucide-react';
import { DEMO_SCENARIOS, hasDemoScenario, type DemoScenarioId } from '../data/demo';
import { bestForecast, snowRange } from '../lib/outlook';
import { japanDate } from '../lib/dates';
import ForecastChange from './ForecastChange';
import DecisionSignals from './DecisionSignals';
import { COMPARISON_PAGE_SIZE, runComparisonBatch } from '../lib/comparison';
import { evaluatePowder } from '../lib/decision';
import { getWeatherSnapshot, forecastTTL } from '../lib/weather';
import type { DataMode, Elevation, Resort, TripDate, WeatherSnapshot } from '../types';
import './FavoritesComparison.css';

interface Props {
  /** Saved order, rather than catalogue or forecast order. */
  resorts: Resort[];
  date: TripDate;
  elevation: Elevation;
  mode: DataMode;
  demoScenario: DemoScenarioId;
  threshold: number;
  onSelect: (id: string) => void;
  onFavorite: (id: string) => void;
  decorateSnapshot?: (snapshot: WeatherSnapshot, resort: Resort) => WeatherSnapshot;
}
type Entry = { status: 'loading' } | { status: 'unavailable' } | { status: 'error'; message: string } | { status: 'ready'; snapshot: WeatherSnapshot; refreshing?: boolean };
type Entries = Record<string, Entry>;
/** Only mounted on the Favorites screen; the current six resorts share the provider cache. */
export default function FavoritesComparison({ resorts, date, elevation, mode, demoScenario, threshold, onSelect, onFavorite, decorateSnapshot }: Props) {
  const savedIds = resorts.map(resort => resort.id).join(':');
  const [paging, setPaging] = useState({ key: '', page: 0 });
  const page = paging.key === savedIds ? Math.min(paging.page, Math.max(0, Math.ceil(resorts.length / COMPARISON_PAGE_SIZE) - 1)) : 0;
  // Catalogue metadata is immutable; keep this page stable when only callbacks change.
  const visible = useMemo(() => resorts.slice(page * COMPARISON_PAGE_SIZE, (page + 1) * COMPARISON_PAGE_SIZE), [savedIds, page]);
  const [allFor, setAllFor] = useState('');
  const compareAll = allFor === savedIds && resorts.length > COMPARISON_PAGE_SIZE;
  const batch = compareAll ? resorts : visible;
  const key = `${japanDate()}:${date.date}:${elevation}:${mode}:${mode === 'demo' ? demoScenario : ''}:${batch.map(resort => resort.id).join(':')}`;
  const [attempt, setAttempt] = useState({ id: 0, errorsOnly: false });
  const [state, setState] = useState<{ key: string; entries: Entries }>({ key: '', entries: {} });
  const latest = useRef(state);
  const reconnectGeneration = useRef(0);
  const generationAtAttemptStart = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    generationAtAttemptStart.current = reconnectGeneration.current;
    const previous = latest.current.key === key ? latest.current.entries : {};
    const entries: Entries = {};
    const pending = batch.filter(resort => {
      const old = previous[resort.id];
      if (mode === 'demo' && !hasDemoScenario(resort, demoScenario)) {
        entries[resort.id] = { status: 'unavailable' };
        return false;
      }
      if (old?.status === 'ready' && !old.refreshing && (attempt.errorsOnly ||
          Date.now() - Date.parse(old.snapshot.updatedAt) < forecastTTL(old.snapshot))) {
        entries[resort.id] = old;
        return false;
      }
      entries[resort.id] = old?.status === 'ready' ? { ...old, refreshing: true } : { status: 'loading' };
      return true;
    });
    latest.current = { key, entries };
    setState(latest.current);
    void runComparisonBatch(pending,
      (resort, signal) => getWeatherSnapshot(resort, date.date, elevation, mode, signal, demoScenario),
      (resort, result) => {
        if (controller.signal.aborted) return;
        const entry: Entry = result.data ? { status: 'ready', snapshot: result.data }
          : { status: 'error', message: result.error instanceof Error ? result.error.message : 'Forecasts could not be loaded. Check your connection and retry.' };
        latest.current = { key, entries: { ...latest.current.entries, [resort.id]: entry } };
        setState(latest.current);
      }, controller.signal);
    return () => controller.abort();
  }, [key, attempt, batch, date.date, elevation, mode, demoScenario]);

  useEffect(() => {
    if (mode !== 'live') return;
    let requested = false;
    const check = () => {
      if (requested || state.key !== key || document.visibilityState === 'hidden' || !navigator.onLine) return;
      const entries = Object.values(state.entries);
      // Finish the visible batch before retrying failures, preserving siblings
      // that were already downloading when the connection returned.
      if (entries.some(entry => entry.status === 'loading' || (entry.status === 'ready' && entry.refreshing))) return;
      const recovered = entries.some(entry => entry.status === 'error')
        && reconnectGeneration.current > generationAtAttemptStart.current;
      const stale = entries.some(entry => entry.status === 'ready' && Date.now() - new Date(entry.snapshot.updatedAt).getTime() >= forecastTTL(entry.snapshot));
      if (recovered || stale) {
        requested = true;
        setAttempt(current => ({ id: current.id + 1, errorsOnly: !stale }));
      }
    };
    const reconnect = () => { reconnectGeneration.current += 1; check(); };
    check();
    const timer = window.setInterval(check, 60_000);
    window.addEventListener('online', reconnect);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [key, mode, state]);

  if (!resorts.length) return <p className="comparison-empty">Save a mountain to compare its next snow window here.</p>;
  const entries = state.key === key ? state.entries : {};
  const loading = batch.some(resort => {
    const entry = entries[resort.id];
    return !entry || entry.status === 'loading' || (entry.status === 'ready' && entry.refreshing);
  });
  // Only evaluate the whole shortlist once its background requests have settled.
  const snapshots = (loading ? visible : batch).flatMap(resort => {
    const entry = entries[resort.id];
    return entry?.status === 'ready' ? [decorateSnapshot?.(entry.snapshot, resort) ?? entry.snapshot] : [];
  });
  const best = !loading && snapshots.length > 1 ? bestForecast(snapshots, threshold) : null;
  const winner = best && batch.find(r => r.id === best.resortId);
  const pageOnly = batch.length < resorts.length;
  const first = page * COMPARISON_PAGE_SIZE + 1, last = Math.min((page + 1) * COMPARISON_PAGE_SIZE, resorts.length);
  const retry = () => setAttempt(current => ({ id: current.id + 1, errorsOnly: true }));
  const setPage = (next: number) => { setPaging({ key: savedIds, page: next }); };

  return <div className="favorites-comparison">
    <p className="comparison-context">{mode === 'demo' ? `Fictional test · ${DEMO_SCENARIOS.find(scenario => scenario.id === demoScenario)?.label}` : 'Live model forecasts'} · {elevation === 'upper' ? 'Upper mountain' : 'Base area'} · {threshold} cm minimum</p>
    <p className="sr-only" role="status">{loading ? `Checking forecasts for ${batch.length} saved resorts.` : `Forecast comparison ready for ${date.shortLabel}.`}</p>
    {pageOnly && <button className="text-button compare-all" onClick={() => setAllFor(savedIds)}>Compare all {resorts.length} saved resorts</button>}
    {compareAll && <button className="text-button compare-all" onClick={() => setAllFor('')}>
      {loading ? 'Comparing saved resorts… Cancel' : 'Compare this page only'}
    </button>}
    {best && winner && <button className="comparison-best" onClick={() => onSelect(winner.id)}>
      <span>{pageOnly ? 'Best on this page' : 'Best available outlook'} · {winner.name}</span>
      <strong>{snowRange(best)} cm <ChevronRight size={15}/></strong>
    </button>}
    {compareAll && Object.values(entries).some(e => e.status === 'error') && <button className="text-button compare-all" onClick={retry}>Some forecasts unavailable · Retry</button>}
    <div className="comparison-grid" aria-label={`Saved resort forecasts for ${date.shortLabel}`}>
      {visible.map(resort => {
        const entry = entries[resort.id] ?? { status: 'loading' };
        const snapshot = snapshots.find(s => s.resortId === resort.id);
        const decision = snapshot ? evaluatePowder(snapshot, threshold) : null;
        const height = elevation === 'upper' ? resort.upperElevationM : resort.baseElevationM;
        return <article className="comparison-card" key={resort.id} aria-label={resort.name}>
          <div className="comparison-card-heading">
            <button className="comparison-resort" onClick={() => onSelect(resort.id)} aria-label={`View forecast for ${resort.name}`}><span>{resort.name}</span><small><MapPin size={11} aria-hidden="true" />{resort.region} · {height === null ? 'Resort area' : `${height.toLocaleString()} m`}</small></button>
            <button className="comparison-remove icon-button favorite-button saved" onClick={() => onFavorite(resort.id)} aria-label={`Remove ${resort.name} from favorites`}><Star size={17} fill="currentColor" aria-hidden="true" /></button>
          </div>
          {snapshot && decision ? <>
            <div className="comparison-summary"><p className="comparison-snow">{snowRange(snapshot)} cm</p><span className={`comparison-verdict ${decision.status}`}>{decision.status === 'go' && <Check size={12} aria-hidden="true" />}{decision.status.toUpperCase()}</span></div>
            <details className="comparison-details">
              <summary>{decision.access.label} · Details</summary>
              {entry.status === 'ready' && <ForecastChange snapshot={entry.snapshot} />}
              <DecisionSignals decision={decision} compact />
            </details>
          </> : entry.status === 'unavailable' ? <div className="comparison-message"><p>No resort example for this mountain.</p><small>Choose a Winter Demo test scenario or live forecasts in Preferences.</small></div>
            : entry.status === 'error' ? <div className="comparison-message comparison-error"><p>Forecast unavailable.</p><small>{entry.message}</small><button className="comparison-retry text-button" onClick={retry} aria-label={`Retry forecasts for ${resort.name}`}><RefreshCw size={12} aria-hidden="true" />Retry failed forecasts</button></div>
              : <div className="comparison-message"><p>Checking three forecasts…</p><small>For {date.shortLabel}, {height === null ? 'the resort area' : `${elevation} mountain`}.</small></div>}
        </article>;
      })}
    </div>
    {resorts.length > COMPARISON_PAGE_SIZE && <nav className="comparison-pagination" aria-label="Saved resort comparison pages"><button className="comparison-page-button" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Previous saved resorts"><ChevronLeft size={16} aria-hidden="true" /></button><span>{first}–{last} of {resorts.length} saved resorts</span><button className="comparison-page-button" disabled={last === resorts.length} onClick={() => setPage(page + 1)} aria-label="Next saved resorts"><ChevronRight size={16} aria-hidden="true" /></button></nav>}
  </div>;
}
