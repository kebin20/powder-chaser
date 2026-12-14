import { lazy, Suspense, useEffect, useMemo, useRef, useState, type RefObject, type MouseEvent } from 'react';
import { ChartNoAxesColumn, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Cloud, CloudRain, CloudSun, ExternalLink, Heart, Info, MapPin, MountainSnow, Search, SlidersHorizontal, Snowflake, Star, Thermometer, WifiOff, Wind, X } from 'lucide-react';
import { STARTERS } from './data/starters';
import { cm, confidenceDetail, feedDelayed, morningAccess, snowRange, withAccess } from './lib/outlook';
import MorningCheck from './components/MorningCheck';
import ForecastChange from './components/ForecastChange';
import cloudImage from './assets/snow-cloud.svg?no-inline';
import treeImage from './assets/snowy-tree.svg?no-inline';
import HistoryBoundary from './components/HistoryBoundary';
import FeatureBoundary from './components/FeatureBoundary';
import DecisionSignals from './components/DecisionSignals';
import ResortSnowCard from './components/ResortSnowCard';
import { DEMO_SCENARIOS, getDemoError, getDemoSnapshot, hasDemoScenario, normalizeDemoScenario, type DemoScenarioId } from './data/demo';
import { evaluatePowder } from './lib/decision';
import { formatJapanTime, japanDate, skiDates, overnightWindow } from './lib/dates';
import { refreshWeather, fetchLiveSnapshot, forecastTTL } from './lib/weather';
import { clearResortReportCache, getResortReportView } from './lib/resort-reports';
import { useReports, resortDepthFor, type ResortDepth } from './lib/use-resort-depth';
import { normalizePreferences, type Preferences } from './lib/preferences';
import type { DataMode, Elevation, PowderDecision, Resort, TripDate, WeatherSnapshot } from './types';
import { version as appVersion } from '../package.json';

const SnowfallHistory = lazy(() => import('./components/SnowfallHistory'));
const SnowDepthHistory = lazy(() => import('./components/SnowDepthHistory'));
const FavoritesComparison = lazy(() => import('./components/FavoritesComparison'));
const BASE = import.meta.env.BASE_URL;
const storeKey = `powder-chaser:v1:${BASE}`;
type View = 'forecast' | 'favorites' | 'plan';
function readPreferences(): Preferences {
  try { return normalizePreferences(JSON.parse(localStorage.getItem(storeKey) || '{}')); }
  catch { return normalizePreferences(null); }
}
function peak(snapshot: WeatherSnapshot, metric: 'windKph' | 'tempC') {
  const values = snapshot.models.filter(m => m.complete).map(m => m[metric]);
  return values.length && !values.includes(null) ? Math.max(...values as number[]) : null;
}
function useSnapshot(resort: Resort, date: string, elevation: Elevation, mode: DataMode, enabled = true, refresh = 0, scenario: DemoScenarioId = 'resort-default') {
  const [routineRefresh, setRoutineRefresh] = useState(0);
  const reconnectGeneration = useRef(0);
  const generationAtAttemptStart = useRef(0);
  const key = `${japanDate()}:${resort.id}:${date}:${elevation}:${mode}:${mode === 'demo' ? scenario : ''}`;
  const [state, setState] = useState<{ key: string; data: WeatherSnapshot | null; error: string | null; pending?: boolean }>({ key: '', data: null, error: null });
  const demoError = mode === 'demo' ? getDemoError(scenario) : null;
  const demo = useMemo(() => mode === 'demo' && !getDemoError(scenario) && hasDemoScenario(resort, scenario) ? getDemoSnapshot(resort, date, elevation, new Date(), scenario) : null, [resort, date, elevation, mode, scenario, refresh]);
  useEffect(() => {
    if (mode !== 'live' || !enabled) return;
    const controller = new AbortController();
    generationAtAttemptStart.current = reconnectGeneration.current;
    setState(old => ({ key, data: old.key === key ? old.data : null, error: null, pending: true }));
    fetchLiveSnapshot(resort, date, elevation, controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ key, data, error: null });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setState(old => ({ key, data: old.key === key ? old.data : null, error: error instanceof Error ? error.message : 'Unable to fetch forecasts. Please try again.' }));
    });
    return () => controller.abort();
  }, [key, mode, enabled, resort, date, elevation, refresh, routineRefresh]);
  useEffect(() => {
    if (mode !== 'live' || !enabled) return;
    const retrievedAt = state.data ? new Date(state.data.updatedAt).getTime() : null;
    let requested = false;
    const checkFreshness = () => {
      if (requested || state.pending || state.key !== key || document.visibilityState === 'hidden' || !navigator.onLine) return;
      if ((state.error && reconnectGeneration.current > generationAtAttemptStart.current) || (!state.error && retrievedAt !== null && state.data && Date.now() - retrievedAt >= forecastTTL(state.data))) {
        requested = true;
        // Re-read through the provider cache; only explicit Refresh clears it.
        // Once this advances, the loaded-key guard blocks further checks while loading.
        setRoutineRefresh(current => current + 1);
      }
    };
    const restoreConnection = () => { reconnectGeneration.current += 1; checkFreshness(); };
    // Keep reconnects that arrive while a request is pending or the app is hidden.
    checkFreshness();
    // Failed loads retry after a connection returns, not on every focus/timer.
    const timer = state.data ? window.setInterval(checkFreshness, 60_000) : null;
    window.addEventListener('focus', checkFreshness);
    window.addEventListener('online', restoreConnection);
    document.addEventListener('visibilitychange', checkFreshness);
    return () => {
      if (timer !== null) window.clearInterval(timer);
      window.removeEventListener('focus', checkFreshness);
      window.removeEventListener('online', restoreConnection);
      document.removeEventListener('visibilitychange', checkFreshness);
    };
  }, [mode, enabled, key, state]);
  return { refreshing: !!state.pending && !!state.data && state.key === key && mode === 'live', snapshot: mode === 'demo' ? demo : state.key === key ? state.data : null, error: mode === 'demo' ? demoError ?? (!hasDemoScenario(resort, scenario) ? 'Choose a test scenario in Preferences for this resort, or return to live forecasts.' : null) : state.key === key ? state.error : null, loading: mode === 'live' && enabled && (state.key !== key || (!state.data && !state.error)) };
}
/** Match the CSS breakpoint so phones do not build a hidden desktop catalogue. */
function useDesktopLayout() {
  const [desktop, setDesktop] = useState(() => window.matchMedia('(min-width: 851px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 851px)');
    const update = () => setDesktop(query.matches);
    update(); query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return desktop;
}
function closeOnBackdrop(event: MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return;
  const bounds = event.currentTarget.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close();
}
function Status({ decision }: { decision: PowderDecision }) {
  return <span className={`status ${decision.status}`} aria-label={`Overall trip recommendation: ${decision.status}`}>{decision.status === 'go' && <Check size={14} aria-hidden="true" />}{decision.status.toUpperCase()}</span>;
}
function Hero({ snapshot, resort, elevation, loading, resortDepth, decision }: {
  decision: PowderDecision | null;
  snapshot: WeatherSnapshot | null; resort: Resort; elevation: Elevation; loading: boolean; resortDepth: ResortDepth;
}) {
  const [slide, setSlide] = useState(0);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const rain = snapshot && (snapshot.rainMm ?? 0) >= 2;
  const quiet = snapshot && snapshot.maxCm !== null && snapshot.maxCm <= 1;
  const label = loading ? 'Looking to the mountains' : !snapshot ? 'Forecast unavailable' : snapshot.maxCm === null ? 'Forecast still unclear' : rain ? 'A mixed weather window' : quiet ? 'A quieter snow window' : 'Snow on the horizon';
  const depth = resortDepth.valueCm;
  const depthLabel = {
    checking: 'Checking report…', unavailable: 'Report unavailable',
    reported: 'Resort reported', past: 'Past report', demo: 'Illustrative resort report',
  }[resortDepth.status];
  const depthText = depth?.toLocaleString(undefined, { maximumFractionDigits: 1 }) ?? '—';
  const rulerMax = Math.max(300, Math.ceil((depth ?? 0) / 100) * 100);
  return <>
    <section className="hero" aria-roledescription="carousel" aria-label="Weather and snow depth" onPointerDown={event => {
      if (event.pointerType === 'touch') touch.current = { x: event.clientX, y: event.clientY };
    }} onPointerUp={event => {
      if (!touch.current) return;
      const dx = event.clientX - touch.current.x, dy = event.clientY - touch.current.y;
      touch.current = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) setSlide(current => 1 - current);
    }} onPointerCancel={() => { touch.current = null; }}>
      {slide === 0 ? <div className="hero-slide weather-slide" role="group" aria-label="Weather, slide 1 of 2">
        {decision ? <Status decision={decision} /> : <span className="hero-eyebrow">YOUR NEXT SNOW DAY</span>}
        {loading || !snapshot || snapshot.maxCm === null ? <Cloud className="alternate-weather" size={104} strokeWidth={1.25} aria-hidden="true" /> : rain ? <CloudRain className="alternate-weather" size={108} strokeWidth={1.25} aria-hidden="true" /> : quiet ? <CloudSun className="alternate-weather" size={104} strokeWidth={1.25} aria-hidden="true" /> : <img className="weather-illustration" src={cloudImage} width={480} height={371} decoding="async" fetchPriority="high" alt="" />}
        <div className="hero-caption">
          <h2>{decision ? decision.outlook.status === 'promising' ? 'Promising powder'
            : decision.outlook.status === 'low' ? 'Low powder potential'
            : decision.outlook.status === 'unknown' ? 'Forecast uncertain' : 'Mixed outlook' : label}</h2>
          <p>{decision ? snapshot?.operations.verifiedBy === 'user' ? 'Access confirmed by you'
            : decision.access.status === 'unconfirmed' ? 'Access unconfirmed' : decision.access.label : resort.region}</p>
        </div>
      </div> : <div className="hero-slide depth-slide" role="group" aria-label="Total snow depth, slide 2 of 2">
        <div className="depth-scene"><img className="tree-illustration" src={treeImage} width={640} height={425} decoding="async" alt="" />
        <div className="depth-label"><span className="hero-eyebrow">TOTAL SNOW DEPTH</span><div className="depth-value">{depthText}{depth !== null && <span>cm</span>}</div><p>{depthLabel}</p></div>
        {depth !== null && <div className="ruler" aria-label={`${depthText} centimeters, on a scale of zero to ${rulerMax}`}><div className="ruler-fill" style={{ height: `${Math.min(depth / rulerMax * 100, 100)}%` }} />{[0, 1, 2, 3].map(tick => <span key={tick} style={{ bottom: `${tick / 3 * 100}%` }}>{Math.round(rulerMax * tick / 3)}</span>)}<i style={{ bottom: `${Math.min(depth / rulerMax * 100, 100)}%` }} /></div>}
        </div><div className="depth-footnote"><p>{depth === null ? 'Snow depth is separate from fresh powder.' : 'Total depth of the snowpack.'}</p>{depth !== null && resortDepth.station && <p className="depth-location">{resortDepth.station}</p>}</div>
      </div>}
    </section>
    <nav className="hero-navigation" aria-label="Hero slides" onKeyDown={event => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); setSlide(current => 1 - current); }
    }}>
      <button className="icon-button hero-arrow" onClick={() => setSlide(current => 1 - current)} aria-label="Previous hero slide"><ChevronLeft size={15} /></button>
      <button className={`hero-tab ${slide === 0 ? 'active' : ''}`} aria-pressed={slide === 0} onClick={() => setSlide(0)}><i />Weather</button>
      <button className={`hero-tab ${slide === 1 ? 'active' : ''}`} aria-pressed={slide === 1} onClick={() => setSlide(1)}><i />Snow depth</button>
      <button className="icon-button hero-arrow" onClick={() => setSlide(current => 1 - current)} aria-label="Next hero slide"><ChevronRight size={15} /></button>
    </nav>
  </>;
}
function Evidence({ snapshot, resort, elevation, setElevation, refresh }: {
  snapshot: WeatherSnapshot | null; resort: Resort; elevation: Elevation; setElevation: (value: Elevation) => void; refresh: () => void;
}) {
  const top = Math.max(30, ...(snapshot?.models ?? []).map(m => m.snowfallCm ?? 0));
  return <details className="evidence">
    <summary><span><Info size={15} />Forecast details</span><ChevronDown size={16} /></summary>
    <div className="evidence-content">
      <div className="elevation-switch" role="group" aria-label="Forecast elevation">{(['upper', 'base'] as const).map(value => <button key={value} aria-pressed={elevation === value} onClick={() => setElevation(value)}>{value === 'upper' ? 'Upper' : 'Base'} · {(value === 'upper' ? resort.upperElevationM : resort.baseElevationM)?.toLocaleString() ?? 'Not mapped'}{(value === 'upper' ? resort.upperElevationM : resort.baseElevationM) !== null && ' m'}</button>)}</div>
      <details className="model-details" open>
        <summary><span>Model breakdown & conditions</span><ChevronDown size={14} /></summary>
        {snapshot ? <>
          <h3>Overnight snowfall by model</h3>
          <p className="small muted">{snapshot.window.start.slice(0, 10)} 18:00 → {snapshot.date} 08:00 JST</p>
          <div className="model-comparison">{snapshot.models.map(model => <div className="model-row" key={model.id}><a href={model.sourceUrl} target="_blank" rel="noreferrer">{model.label}<ExternalLink size={10} /></a><div className="model-track"><i style={{ width: `${Math.min((model.snowfallCm ?? 0) / top * 100, 100)}%` }} /></div><strong>{model.complete ? `${cm(model.snowfallCm)} cm` : 'Unavailable'}</strong></div>)}</div>
          <div className="evidence-facts"><div><Thermometer size={15} /><span>Highest temperature<strong>{cm(peak(snapshot, 'tempC'))}°C</strong></span></div><div><Wind size={15} /><span>Peak wind<strong>{cm(peak(snapshot, 'windKph'))} km/h</strong></span></div></div>
        </> : <p className="small muted">Model details are unavailable until a complete forecast loads.</p>}
        {snapshot && <div className="retrieval"><span>{snapshot.mode === 'demo' ? snapshot.updatedLabel : `Retrieved ${formatJapanTime(snapshot.updatedAt)}`}</span>{snapshot.mode === 'live' && <button className="text-button" onClick={refresh}>Refresh</button>}</div>}
      </details>
    </div>
  </details>;
}
function ResortList({ items, favorites, onSelect, onFavorite, selectedId, empty, listRef }: { items: Resort[]; favorites: string[]; onSelect: (id: string) => void; onFavorite: (id: string) => void; selectedId?: string; empty: string; listRef?: RefObject<HTMLDivElement | null> }) {
  const listKey = useMemo(() => items.map(item => item.id).join(':'), [items]);
  const [paging, setPaging] = useState({ key: '', limit: 24 });
  const limit = paging.key === listKey ? paging.limit : 24;
  const displayed = items.slice(0, limit);
  return <div className="resort-list" ref={listRef}>
    {displayed.length ? displayed.map(resort => <div className={`resort-row ${selectedId === resort.id ? 'selected' : ''}`} key={resort.id}>
      <button className="resort-select" onClick={() => onSelect(resort.id)}><span>{resort.name}</span><small><MapPin size={11} />{resort.region}{resort.upperElevationM !== null && ` · ${resort.upperElevationM.toLocaleString()} m`}{resort.catalogueStatus === 'unknown' && ' · Status unknown'}</small></button>
      <button className={`icon-button favorite-button ${favorites.includes(resort.id) ? 'saved' : ''}`} aria-label={`${favorites.includes(resort.id) ? 'Remove' : 'Save'} ${resort.name} ${favorites.includes(resort.id) ? 'from' : 'to'} favorites`} aria-pressed={favorites.includes(resort.id)} onClick={() => onFavorite(resort.id)}><Star size={17} fill={favorites.includes(resort.id) ? 'currentColor' : 'none'} /></button>
    </div>) : <p className="empty-copy">{empty}</p>}
    {items.length > displayed.length && <div className="catalogue-pagination"><p>{displayed.length} of {items.length} resorts</p><button className="text-button" onClick={() => setPaging({ key: listKey, limit: limit + 24 })}>Show {Math.min(24, items.length - limit)} more<ChevronDown size={14} /></button></div>}
  </div>;
}
export default function App() {
  const desktop = useDesktopLayout();
  const [preferences, setPreferences] = useState(readPreferences);
  const [view, setView] = useState<View>('forecast');
  const [dates, setDates] = useState(skiDates);
  const [selectedDate, setSelectedDate] = useState('');
  const dateIndex = Math.max(0, dates.findIndex(item => item.date === selectedDate));
  const setDateIndex = (index: number) => setSelectedDate(dates[index].date);
  const [checks, setChecks] = useState<Record<string, number>>({});
  const [sessionOnly, setSessionOnly] = useState(() => {
    try { localStorage.getItem(storeKey); return false; }
    catch { return true; }
  });
  const savedState = useRef({ preferences, sessionOnly });
  const [catalogue, setCatalogue] = useState<typeof import('./data/resorts')>();
  const [catalogueFailed, setCatalogueFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [region, setRegion] = useState('All');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [depthHistoryOpen, setDepthHistoryOpen] = useState(false);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [online, setOnline] = useState(navigator.onLine);
  const [resortListOverflows, setResortListOverflows] = useState(false);
  const sidebarList = useRef<HTMLDivElement>(null);
  const settings = useRef<HTMLDialogElement>(null);
  const explorer = useRef<HTMLDialogElement>(null);
  const needsCatalogue = desktop || explorerOpen || !STARTERS.some(r => r.id === preferences.resortId)
    || (view === 'favorites' && preferences.favorites.some(id => !STARTERS.some(r => r.id === id)));
  useEffect(() => {
    if (needsCatalogue && !catalogue) import('./data/resorts').then(setCatalogue).catch(() => setCatalogueFailed(true));
  }, [needsCatalogue, catalogue]);
  const RESORTS = catalogue?.RESORTS ?? STARTERS;
  const RESORT_REGIONS = catalogue?.RESORT_REGIONS ?? [];
  const byId = useMemo(() => new Map(RESORTS.map(r => [r.id, r])), [RESORTS]);
  const resort = byId.get(preferences.resortId) ?? RESORTS[0];
  const date = dates[dateIndex];
  const reports = useReports(preferences.mode, refresh);
  const report = getResortReportView(reports.payload, resort.id, date.date);
  const live = preferences.mode === 'live';
  const morning = live && date.date === japanDate();
  const checkKey = (id: string) => id + ':' + preferences.elevation;
  const decorate = (snapshot: WeatherSnapshot) => withAccess(snapshot, reports.payload, checks[checkKey(snapshot.resortId)]);
  const data = useSnapshot(resort, date.date, preferences.elevation, preferences.mode, view !== 'favorites' && (!!catalogue || resort.id === preferences.resortId), refresh, preferences.demoScenario);
  const resortDepth = resortDepthFor(reports, resort, date.date, preferences.mode, data.snapshot);
  const others = dates.filter(item => item !== date);
  const alternate = useSnapshot(resort, others[0].date, preferences.elevation, preferences.mode, view === 'plan', refresh, preferences.demoScenario);
  const third = useSnapshot(resort, others[1]?.date ?? date.date, preferences.elevation, preferences.mode, view === 'plan' && !!others[1], refresh, preferences.demoScenario);
  const active = data.snapshot && decorate(data.snapshot);
  const demoScenario = DEMO_SCENARIOS.find(scenario => scenario.id === preferences.demoScenario)!;
  const decision = active && !data.error ? evaluatePowder(active, preferences.threshold) : null;
  const access = morning ? morningAccess(resort.id, date.date, reports.payload, checks[checkKey(resort.id)]) : null;
  const personal = access?.verifiedBy === 'user';
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (!savedState.current.sessionOnly && (event.key === storeKey || event.key === null)) {
        const latest = readPreferences();
        savedState.current.preferences = latest;
        setPreferences(latest);
      }
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== 'hidden') setDates(skiDates());
    };
    const timer = window.setInterval(tick, 60_000);
    window.addEventListener('focus', tick);
    window.addEventListener('online', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
      window.removeEventListener('online', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update); window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  const patch = (change: Partial<Preferences> | ((latest: Preferences) => Partial<Preferences>)) => {
    // Read-modify-write under one origin lock to preserve simultaneous edits in other tabs.
    const save = () => {
      const previous = savedState.current;
      let latest = previous.preferences;
      try {
        if (!previous.sessionOnly) latest = normalizePreferences(JSON.parse(localStorage.getItem(storeKey) ?? '{}'));
      } catch { /* Keep the current session's settings. */ }
      const next = { ...latest, ...(typeof change === 'function' ? change(latest) : change) };
      let sessionOnly = false;
      try { localStorage.setItem(storeKey, JSON.stringify(next)); }
      catch { sessionOnly = true; }
      savedState.current = { preferences: next, sessionOnly };
      setPreferences(next);
      setSessionOnly(sessionOnly);
    };
    if (navigator.locks) void navigator.locks.request(storeKey, save).catch(save);
    else save();
  };
  const openExplorer = () => { setExplorerOpen(true); explorer.current?.showModal(); };
  const toggleFavorite = (id: string) => patch(current => ({
    favorites: current.favorites.includes(id) ? current.favorites.filter(item => item !== id) : [...current.favorites, id],
  }));
  const selectResort = (id: string) => {
    const selected = byId.get(id);
    patch(current => ({ resortId: id, ...(selected && !hasDemoScenario(selected, current.demoScenario) ? { mode: 'live' as const } : {}) }));
    setHistoryOpen(false); setDepthHistoryOpen(false);
    explorer.current?.close();
    navigate('forecast');
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.resort-heading')?.focus({ preventScroll: true }));
  };
  const filtered = useMemo(() => catalogue?.searchResorts(query, region) ?? [], [catalogue, query, region]);
  const saved = useMemo(() => preferences.favorites.flatMap(id => byId.get(id) ?? []), [preferences.favorites, byId]);
  useEffect(() => {
    const list = sidebarList.current;
    if (!list) return;
    const measure = () => setResortListOverflows(list.clientHeight > 0 && list.scrollHeight > list.clientHeight + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    measure();
    return () => observer.disconnect();
  }, [filtered.length, desktop]);
  const reload = () => {
    refreshWeather(resort, date.date, preferences.elevation);
    clearResortReportCache();
    setRefresh(value => value + 1);
  };
  const forecastHeight = preferences.elevation === 'upper' ? resort.upperElevationM : resort.baseElevationM;
  const forecastLocation = forecastHeight === null ? 'Resort area'
    : `${preferences.elevation === 'upper' ? 'Upper' : 'Base'} · ${forecastHeight.toLocaleString()} m`;
  const filterControls = <><label className="search-field"><Search size={15} /><input placeholder="Resort name · English or 日本語" aria-label="Search resorts" value={query} onChange={event => setQuery(event.target.value)} /></label><label className="prefecture-filter"><span>Prefecture</span><select aria-label="Filter by prefecture" value={region} onChange={event => setRegion(event.target.value)}><option value="All">All Japan · {RESORTS.length}</option>{RESORT_REGIONS.map(item => <option key={item} value={item}>{item}</option>)}</select></label></>;
  const navigate = (newView: View) => { setView(newView); window.scrollTo({ top: 0 }); };
  const nav = <nav className="app-navigation" aria-label="Main navigation">{([{ id: 'forecast', label: 'Forecast', Icon: Snowflake }, { id: 'favorites', label: 'Favorites', Icon: Star }, { id: 'plan', label: 'Plan a trip', Icon: CalendarDays }] as const).map(item => <button key={item.id} className={view === item.id ? 'active' : ''} aria-current={view === item.id ? 'page' : undefined} onClick={() => navigate(item.id)}><item.Icon size={19} /><span>{item.label}</span></button>)}</nav>;
  if (!byId.has(preferences.resortId) && !catalogue) return <p className="loading-card" role="status">
    {catalogueFailed ? 'Could not load your saved mountain.' : 'Loading your mountain…'}
    {catalogueFailed && <button className="text-button" onClick={() => location.reload()}>Retry</button>}
  </p>;
  const catalogueStatus = catalogue ? '' : catalogueFailed ? 'Catalogue unavailable. Reload to retry.' : 'Loading resorts…';
  return <div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    {desktop && <aside className="desktop-sidebar">
      <a className="brand" href={BASE} aria-label="Powder Chaser home"><MountainSnow size={25} strokeWidth={1.5} /><span>Powder Chaser</span></a>
      {nav}
      <div className="sidebar-discover"><div className="section-heading"><h2>Find your mountain</h2><span>{catalogue?.RESORTS.length ?? "…"} resorts</span></div>{filterControls}<ResortList items={filtered} favorites={preferences.favorites} onSelect={selectResort} onFavorite={toggleFavorite} selectedId={resort.id} listRef={sidebarList} empty={catalogueStatus || "No resorts match. Try another name or region."} />{resortListOverflows && <p className="resort-scroll-hint"><ChevronDown size={12} aria-hidden="true" />Scroll for more resorts</p>}</div>
      <div className="sidebar-bottom"><span><MapPin size={12} />Made for Japan</span><button className="text-button" onClick={() => settings.current?.showModal()}><SlidersHorizontal size={13} />Preferences</button></div>
    </aside>}
    <div className="main-column">
      <header className="mobile-header"><a className="brand" href={BASE}><MountainSnow size={22} strokeWidth={1.5} /><span>Powder Chaser</span></a><div className="header-actions">{import.meta.env.VITE_APP_ENV === 'staging' && <span className="environment-badge">STAGING</span>}<button className="icon-button settings-button" onClick={() => settings.current?.showModal()} aria-label="Open preferences"><SlidersHorizontal size={18} /></button></div></header>
      <div className="desktop-topline"><span>Japan · Ski mornings</span><div className="header-actions">{import.meta.env.VITE_APP_ENV === 'staging' && <span className="environment-badge">STAGING</span>}<button className="icon-button" onClick={() => settings.current?.showModal()} aria-label="Open preferences"><SlidersHorizontal size={17} /></button></div></div>
      {catalogue && !byId.has(preferences.resortId) && <p className="offline-banner" role="status">Saved resort unavailable. Showing {resort.name}.</p>}
      {sessionOnly && <p role="status" className="offline-banner">Storage unavailable. Changes last for this session.</p>}
      {!online && <div className="offline-banner" role="status"><WifiOff size={14} />Offline · cached pages are available; forecasts need a connection.</div>}
      {preferences.mode === 'demo' && <div className="demo-banner" role="status"><div><span>WINTER DEMO · FICTIONAL</span><button className="text-button" onClick={() => settings.current?.showModal()} aria-label="Change winter test scenario">{demoScenario.label}<ChevronDown size={12} aria-hidden="true" /></button></div><button className="demo-exit" onClick={() => patch({ mode: 'live' })}>Return to live</button></div>}
      <main id="main-content" tabIndex={-1}>
      {view === 'forecast' ? <>
        <div className="forecast-heading"><div><div className="location-line"><MapPin size={11} />{resort.region}, Japan<span className={`mode-label ${preferences.mode}`}>{preferences.mode === 'demo' ? 'DEMO' : 'LIVE MODELS'}</span></div><button className="resort-heading" onClick={openExplorer} aria-label={`Choose resort, currently ${resort.name}`}><h1>{resort.name}</h1><ChevronDown size={19} /></button><a className="resort-homepage" href={resort.officialUrl ?? resort.sourceUrl} target="_blank" rel="noreferrer">{resort.officialUrl ? 'Resort website' : 'Resort map listing'}<ExternalLink size={11} aria-hidden="true" /></a></div><button className={`icon-button favorite-button ${preferences.favorites.includes(resort.id) ? 'saved' : ''}`} onClick={() => toggleFavorite(resort.id)} aria-label={`${preferences.favorites.includes(resort.id) ? 'Remove from' : 'Add to'} favorites`} aria-pressed={preferences.favorites.includes(resort.id)}><Star size={20} fill={preferences.favorites.includes(resort.id) ? 'currentColor' : 'none'} /></button></div>
        <div className="date-selector" role="group" aria-label="Ski morning">{dates.map((item, index) => <button key={item.id} className={dateIndex === index ? 'active' : ''} aria-pressed={dateIndex === index} onClick={() => setDateIndex(index)}><span>{item.label}</span><small>{item.shortLabel}</small></button>)}<span className="date-timezone">JST</span></div>
        <div className="forecast-layout">
          <div className="forecast-visual">
            <Hero key={resort.id} decision={decision} snapshot={data.error ? null : active} resort={resort} elevation={preferences.elevation} loading={data.loading} resortDepth={resortDepth} />
          </div>
          <div className="forecast-summary">
            <ResortSnowCard
              depth={resortDepth}
              forecast={data.snapshot ? snowRange(data.snapshot) : '—'}
              windowLabel={overnightWindow(date.date).label}
              location={forecastLocation}
              confidence={decision?.confidenceLabel}
              detail={active ? confidenceDetail(active, preferences.threshold) : undefined}
              concern={decision && ['borderline', 'unknown'].includes(decision.outlook.status) ? decision.outlook.reason : undefined}
              delayed={live && !!report.report && feedDelayed(reports.payload)}
              failed={live && !!reports.failed}
            >{data.snapshot && <ForecastChange snapshot={data.snapshot} />}</ResortSnowCard>
            {data.refreshing && <p className="forecast-loading" role="status">Updating forecast…</p>}
            {morning && <MorningCheck resort={resort} view={report} confirmed={!!personal}
              blocked={['closed', 'hold'].includes(access?.status ?? '')}
              automated={access?.status === 'open' && !personal}
              onCheck={checked => setChecks(old => ({ ...old, [checkKey(resort.id)]: checked ? Date.now() : 0 }))} />}
            {live && report.report?.undated && <details className="undated"><summary>Station report · year missing</summary>
              {report.report.station} · {report.report.undated.label} JST · Depth {cm(report.report.undated.depthCm)} cm · 24 h snowfall {cm(report.report.undated.snowfall24hCm)} cm
            </details>}
            {data.loading && <p className="forecast-loading" role="status">Checking three forecasts…</p>}
            {data.error && <div className="error-card forecast-error" role="alert"><h2>{preferences.mode === 'demo' ? 'Winter test scenario.' : data.snapshot ? 'Refresh failed · showing last forecast' : 'Forecasts couldn’t be loaded.'}</h2><p>{data.error}</p><div className="error-actions"><button className="primary-button" onClick={preferences.mode === 'demo' ? () => settings.current?.showModal() : reload}>{preferences.mode === 'demo' ? 'Change test scenario' : 'Try again'}</button><button className="text-button" onClick={() => patch(preferences.mode === 'demo' ? { mode: 'live' } : { mode: 'demo', demoScenario: 'powder' })}>{preferences.mode === 'demo' ? 'Load live forecasts' : 'Explore the demo'}</button></div></div>}
          </div>
        </div>
        <div className="forecast-tools"><button className="history-button" onClick={() => setHistoryOpen(true)}><ChartNoAxesColumn size={17} aria-hidden="true" /><span>Snowfall history</span><ChevronRight size={15} aria-hidden="true" /></button><button className="history-button" onClick={() => setDepthHistoryOpen(true)}><MountainSnow size={17} aria-hidden="true" /><span>Snow depth history</span><ChevronRight size={15} aria-hidden="true" /></button></div>
        <Evidence snapshot={data.snapshot} resort={resort} elevation={preferences.elevation} setElevation={value => patch({ elevation: value })} refresh={reload} />
      </> : view === 'favorites' ? <div className="collection-view"><span className="eyebrow">YOUR MOUNTAINS</span><h1>A personal shortlist.</h1><p className="view-intro">Compare your mountains for the same overnight window.</p><div className="date-selector" role="group" aria-label="Favorite ski morning">{dates.map((item, index) => <button key={item.id} className={dateIndex === index ? 'active' : ''} aria-pressed={dateIndex === index} onClick={() => setDateIndex(index)}><span>{item.label}</span><small>{item.shortLabel}</small></button>)}<span className="date-timezone">JST</span></div><FeatureBoundary name="Favorites comparison"><Suspense fallback={<p className="small muted" role="status">Opening your mountain comparison…</p>}>{!catalogue && needsCatalogue ? <p role="status">{catalogueStatus}</p> : <FavoritesComparison decorateSnapshot={decorate} resorts={saved} date={date} elevation={preferences.elevation} mode={preferences.mode} demoScenario={preferences.demoScenario} threshold={preferences.threshold} onSelect={selectResort} onFavorite={toggleFavorite} />}</Suspense></FeatureBoundary><button className="primary-button browse-button" onClick={openExplorer}><Search size={15} />Find a resort</button><div className="collection-note"><Heart size={17} /><p>Your favorites stay in this browser, ready for your next snow day.</p></div></div> : <div className="plan-view"><span className="eyebrow">MAKE ROOM FOR A SNOW DAY</span><h1>Pick your powder window.</h1><p className="view-intro">Compare ski mornings at <button className="inline-resort" onClick={openExplorer}>{resort.name}<ChevronDown size={13} /></button></p><div className="plan-preferences"><span>{(preferences.elevation === 'upper' ? resort.upperElevationM : resort.baseElevationM) === null ? 'Resort area' : preferences.elevation === 'upper' ? 'Upper mountain' : 'Base area'} · {preferences.threshold} cm minimum</span><button className="text-button" onClick={() => settings.current?.showModal()}>Adjust</button></div><div className="plan-grid">{dates.map((item, index) => {
          const itemData = item === date ? data : item === others[0] ? alternate : third;
          return <PlanCard key={item.id} date={item} snapshot={itemData.snapshot && decorate(itemData.snapshot)} loading={itemData.loading} error={itemData.error} threshold={preferences.threshold} onSelect={() => { if (itemData.error && live) setRefresh(n => n + 1); setDateIndex(index); navigate('forecast'); }} />;
        })}</div><p className="demo-note">{preferences.mode === 'demo' ? 'Illustrative winter data · actual dates, fictional conditions' : 'Model forecasts · check access for your date.'}</p><div className="plan-checklist"><h2>Before you set off</h2><a href={resort.officialReportUrl ?? resort.sourceUrl} target="_blank" rel="noreferrer"><MountainSnow size={17} /><span>Check fresh snow and lift access<small>{resort.officialReportUrl ? 'Official resort report' : 'Resort map listing · confirm with the operator'}</small></span><ExternalLink size={14} /></a><p>These cards compare snowfall potential with your preferences. Travel time and road conditions aren’t included yet.</p></div></div>}
      </main>
    </div>
    <div className="mobile-navigation">{nav}</div>
    {historyOpen && <HistoryBoundary onClose={() => setHistoryOpen(false)}><Suspense fallback={<div className="history-chunk-loading" role="status">Opening snowfall history…<button className="text-button" onClick={() => setHistoryOpen(false)}>Cancel</button></div>}><SnowfallHistory resort={resort} elevation={preferences.elevation} onClose={() => setHistoryOpen(false)} /></Suspense></HistoryBoundary>}
    {depthHistoryOpen && <HistoryBoundary onClose={() => setDepthHistoryOpen(false)}><Suspense fallback={<div className="history-chunk-loading" role="status">Opening snow depth history…<button className="text-button" onClick={() => setDepthHistoryOpen(false)}>Cancel</button></div>}><SnowDepthHistory resort={resort} elevation={preferences.elevation} onClose={() => setDepthHistoryOpen(false)} /></Suspense></HistoryBoundary>}
    <dialog className="app-dialog explorer-dialog" ref={explorer} aria-labelledby="resort-search-title" onClose={() => setExplorerOpen(false)} onClick={closeOnBackdrop}><div className="dialog-header"><div><span className="eyebrow">JAPAN</span><h2 id="resort-search-title">Find your mountain.</h2></div><button className="icon-button" onClick={() => explorer.current?.close()} aria-label="Close resort search"><X size={20} /></button></div>{filterControls}{explorerOpen && <ResortList items={filtered} favorites={preferences.favorites} onSelect={selectResort} onFavorite={toggleFavorite} selectedId={resort.id} empty={catalogueStatus || "No resorts match. Try another name or prefecture."} />}{catalogue && <p className="catalogue-note">{RESORTS.length} Japan downhill areas · source build {catalogue.CATALOGUE_METADATA.sourceBuildAt.slice(0, 10)}. Map coverage and operating status can vary; verify with the resort. Resort examples cover eight starter resorts. Select a fictional test scenario in Preferences to explore other areas, or use live forecasts.</p>}<p className="catalogue-attribution">Data: <a href="https://openskidata.org/" target="_blank" rel="noreferrer">OpenSkiData</a> / <a href="https://openskimap.org/" target="_blank" rel="noreferrer">OpenSkiMap</a>, <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> (<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">ODbL</a>), <a href="https://skimap.org/" target="_blank" rel="noreferrer">Skimap.org</a>, <a href="https://whosonfirst.org/docs/licenses/" target="_blank" rel="noreferrer">Who's On First</a>, <a href="https://mapterhorn.com/" target="_blank" rel="noreferrer">© Mapterhorn</a>. {catalogue && <a href={catalogue.CATALOGUE_METADATA.downloadUrl} target="_blank" rel="noreferrer">Download catalogue</a>}.</p></dialog>
    <dialog className="app-dialog settings-dialog" ref={settings} aria-labelledby="preferences-title" onClick={closeOnBackdrop}><div className="dialog-header"><div><span className="eyebrow">MAKE IT YOURS</span><h2 id="preferences-title">Your snow day.</h2></div><button className="icon-button" onClick={() => settings.current?.close()} aria-label="Close preferences"><X size={20} /></button></div>
      <fieldset className="preference-group"><legend>Forecast source</legend><label className={`source-choice ${preferences.mode === 'demo' ? 'selected' : ''}`}><input type="radio" name="source" value="demo" checked={preferences.mode === 'demo'} onChange={() => patch({ mode: 'demo' })} /><span><strong>Winter demo</strong><small>Fictional scenarios for testing powder decisions before winter.</small></span></label><label className={`source-choice ${preferences.mode === 'live' ? 'selected' : ''}`}><input type="radio" name="source" value="live" checked={preferences.mode === 'live'} onChange={() => patch({ mode: 'live' })} /><span><strong>Live model forecasts</strong><small>JMA, ECMWF & GFS via Open-Meteo. Official resort reports require checking.</small></span></label><p className="small muted">Yahoo, tenki.jp and Weathernews feeds aren’t connected yet. Live data requires internet access.</p></fieldset>
      {preferences.mode === 'demo' && <fieldset className="preference-group scenario-settings"><legend>Winter test scenario</legend><label className="sr-only" htmlFor="demo-scenario">Winter test scenario</label><select id="demo-scenario" value={preferences.demoScenario} onChange={event => patch({ demoScenario: normalizeDemoScenario(event.target.value) })}>{DEMO_SCENARIOS.map(scenario => <option key={scenario.id} value={scenario.id}>{scenario.label}</option>)}</select><p className="scenario-description">{demoScenario.description}</p>{preferences.demoScenario === 'rain' && <div className="elevation-switch" role="group" aria-label="Rain scenario elevation">{(['upper', 'base'] as const).map(value => <button key={value} aria-pressed={preferences.elevation === value} onClick={() => patch({ elevation: value })}>{value === 'upper' ? 'Upper · snow' : 'Base · rain'}</button>)}</div>}<p className="small muted">These fictional tests check app behaviour. They do not measure forecast accuracy.</p></fieldset>}
      <fieldset className="preference-group"><legend>Your worthwhile snowfall</legend><div className="threshold-display"><span>Minimum fresh snow</span><strong>{preferences.threshold}<small> cm</small></strong></div><label className="sr-only" htmlFor="snow-threshold">Minimum worthwhile fresh snowfall in centimeters</label><input id="snow-threshold" className="threshold-slider" type="range" min="5" max="50" step="5" value={preferences.threshold} onChange={event => patch({ threshold: Number(event.target.value) })} /><div className="range-labels"><span>5 cm · a little refresh</span><span>50 cm · deep day</span></div></fieldset>
      <fieldset className="preference-group"><legend>Mountain elevation</legend><div className="elevation-switch" role="group" aria-label="Preferred forecast elevation">{(['upper', 'base'] as const).map(value => <button key={value} aria-pressed={preferences.elevation === value} onClick={() => patch({ elevation: value })}>{value === 'upper' ? 'Upper mountain' : 'Base area'}</button>)}</div></fieldset>
      <button className="primary-button full-width" onClick={() => settings.current?.close()}>Back to the mountains<ChevronRight size={15} /></button><p className="settings-note">{sessionOnly ? 'Changes last for this session.' : 'Preferences save automatically in this browser.'}</p>
      <p className="settings-note weather-credits">Weather data by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></p>
      <p className="version-note">Version {appVersion}</p>
    </dialog>
  </div>;
}
function PlanCard({ date, snapshot, loading, error, threshold, onSelect }: { date: TripDate; snapshot: WeatherSnapshot | null; loading: boolean; error: string | null; threshold: number; onSelect: () => void }) {
  const decision = snapshot && !error ? evaluatePowder(snapshot, threshold) : null;
  return <button className="plan-card" onClick={onSelect}><div className="plan-card-top"><div><span className="small muted">{date.shortLabel}</span><h2>{date.label}</h2></div>{decision && <Status decision={decision} />}</div>{loading ? <p className="small muted">Checking model forecasts…</p> : error ? <p className="plan-error">Forecast unavailable. Open this date to retry.</p> : snapshot && decision ? <><div className="plan-snow">{snowRange(snapshot)}<small>cm</small><Snowflake size={24} strokeWidth={1.2} /></div><DecisionSignals decision={decision} compact /></> : <p className="small muted">Select this morning to view forecasts.</p>}<div className="plan-card-footer"><span>Overnight · 18:00–08:00 JST</span><ChevronRight size={15} /></div></button>;
}
