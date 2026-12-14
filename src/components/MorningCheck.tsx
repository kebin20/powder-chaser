import { ExternalLink } from 'lucide-react';
import { RESORT_WEBCAMS } from '../data/resort-webcams';
import { formatJapanTime } from '../lib/dates';
import { cm } from '../lib/outlook';
import type { ResortReportView } from '../lib/resort-reports';
import type { Resort } from '../types';
import './MorningCheck.css';

export default function MorningCheck({ resort, view, confirmed, onCheck, automated, blocked }: {
  resort: Resort; view: ResortReportView; confirmed: boolean; onCheck: (checked: boolean) => void;
  automated: boolean; blocked: boolean;
}) {
  const { operations, report, snowfall24h } = view;
  const official = operations.sourceUrl ?? report?.sourceUrl ?? resort.officialReportUrl ?? resort.officialUrl;
  const camera = report?.webcamUrl ?? RESORT_WEBCAMS[resort.id];
  const labels = { open: 'Operating', closed: 'Closed', partial: 'Partial', hold: 'On hold', unknown: 'Unverified' };
  const dated = operations.appliesToTripDate && operations.reportedAt &&
    (blocked || Date.now() - Date.parse(operations.reportedAt) <= 7200000);
  return <section className="morning-check" aria-label="Morning check">
    <div className="morning-check-heading">
      <strong>Morning check</strong>
      <span>Lifts · {dated ? labels[operations.status] + ' · ' + formatJapanTime(operations.reportedAt) : 'Unverified'}</span>
    </div>
    {snowfall24h.status === 'fresh' && <p className="morning-check-note">Resort snowfall · {cm(snowfall24h.valueCm)} cm in 24 h · {formatJapanTime(report?.reportedAt ?? null)}</p>}
    <div className="morning-check-links">
      <a className="text-link" href={official ?? resort.sourceUrl} target="_blank" rel="noreferrer">{official ? 'Check resort' : 'Resort listing'}<ExternalLink size={12}/></a>
      {camera && <a className="text-link" href={camera} target="_blank" rel="noreferrer">Webcam<ExternalLink size={12}/></a>}
    </div>
    {!blocked && !automated && <label className="confirm-access">
      <input type="checkbox" checked={confirmed} onChange={e => onCheck(e.target.checked)} />
      I verified my lifts and terrain are open today
    </label>}
    {confirmed && !blocked && !automated && <small>Personal check · valid for up to 90 minutes</small>}
  </section>;
}
