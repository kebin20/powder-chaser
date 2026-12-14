import type { WeatherSnapshot } from '../types';
import { japanDate, isSkiMorning } from './dates';
import { evaluatePowder } from './decision';
import { getResortReportView, type ResortReports } from './resort-reports';

const snowNumber = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
export const cm = (value: number | null) => value === null ? '—' : snowNumber.format(value);
export function snowRange({ minCm, maxCm }: Pick<WeatherSnapshot, 'minCm' | 'maxCm'>) {
  if (minCm === null || maxCm === null) return '—';
  return cm(minCm) === cm(maxCm) ? cm(minCm) : cm(minCm) + '–' + cm(maxCm);
}

export function confidenceDetail(snapshot: WeatherSnapshot, minimum: number) {
  const valid = snapshot.models.filter(m => m.complete && m.snowfallCm !== null);
  const above = valid.filter(m => m.snowfallCm! >= minimum).length;
  const coverage = valid.length < 3 ? ' · ' + valid.length + ' available' : '';
  return above + ' of 3 models meet ' + minimum + ' cm' + coverage;
}

export function feedDelayed(payload: ResortReports | null, now = new Date()) {
  if (!payload) return false;
  const hours = (now.getTime() - Date.parse(payload.generatedAt)) / 3600000;
  const month = Number(japanDate(now).slice(5, 7));
  return !Number.isFinite(hours) || hours < -0.1 || hours > (month >= 6 && month <= 10 ? 30 : 2);
}

// Operations and snow observations have independent timestamps. A lift-only
// update never confirms skiable terrain. A manual check stays in this tab.
export function withAccess(snapshot: WeatherSnapshot, payload: ResortReports | null,
  checkedAt?: number, now = new Date()): WeatherSnapshot {
  if (snapshot.mode !== 'live') return snapshot;
  const operations = morningAccess(snapshot.resortId, snapshot.date, payload, checkedAt, now);
  return operations ? { ...snapshot, operations } : snapshot;
}

export function morningAccess(resortId: string, date: string, payload: ResortReports | null,
  checkedAt?: number, now = new Date()) {
  if (date !== japanDate(now) || !isSkiMorning(now)) return null;
  const view = getResortReportView(payload, resortId, date, now);
  const op = view.operations;
  const fresh = op.appliesToTripDate && op.reportedAt && japanDate(new Date(op.reportedAt)) === date
    && now.getTime() - Date.parse(op.reportedAt) <= 2 * 3600000 && !feedDelayed(payload, now);
  const manual = checkedAt !== undefined && checkedAt <= now.getTime() &&
    now.getTime() - checkedAt < 90 * 60000 && japanDate(new Date(checkedAt)) === date;
  const blocked = op.appliesToTripDate && (op.status === 'hold' || op.status === 'closed');
  const automatic = resortId === 'rusutsu' && fresh && op.status === 'open' && view.report?.operations?.terrainOpen;
  if (!blocked && !automatic && !manual) return null;
  const userCheck = manual && !blocked && !automatic;
  return {
    status: blocked ? op.status === 'closed' ? 'closed' : 'hold' : 'open',
    verifiedBy: userCheck ? 'user' : 'resort',
    verifiedForDate: date,
    updatedAt: userCheck ? new Date(checkedAt!).toISOString() : op.reportedAt,
    details: userCheck ? 'Confirmed by you' : op.details ?? 'Official resort update',
  } as const;
}

export function bestForecast(snapshots: WeatherSnapshot[], minimum: number, now = new Date()) {
  return snapshots.map(snapshot => ({ snapshot, decision: evaluatePowder(snapshot, minimum, now) }))
    .filter(({ decision }) => decision.outlook.status === 'promising' &&
      decision.access.status !== 'hold' && decision.access.status !== 'closed')
    .sort((a, b) => Number(b.decision.status === 'go') - Number(a.decision.status === 'go')
      || b.decision.typicalCm! - a.decision.typicalCm! || b.decision.minCm! - a.decision.minCm!)[0]?.snapshot;
}
