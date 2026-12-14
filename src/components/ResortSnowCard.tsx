import { ExternalLink, Info } from 'lucide-react';
import { JAPAN_TIMEZONE } from '../lib/dates';
import type { ResortDepth } from '../lib/use-resort-depth';

const reportTime = new Intl.DateTimeFormat('en', {
  timeZone: JAPAN_TIMEZONE, month: 'short', day: 'numeric', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const centimeters = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

export default function ResortSnowCard({ depth, forecast, windowLabel, location, confidence, detail, concern, delayed, failed, children }: {
  depth: ResortDepth;
  forecast: string;
  windowLabel: string;
  location: string;
  confidence?: string;
  detail?: string;
  concern?: string;
  delayed: boolean;
  failed: boolean;
  children?: React.ReactNode;
}) {
  const current = depth.valueCm !== null && (depth.status === 'reported' || depth.status === 'demo');
  const time = depth.reportedAt && <time dateTime={depth.reportedAt}>{reportTime.format(new Date(depth.reportedAt))} JST</time>;
  const source = depth.sourceUrl && <a className="snow-summary-source" href={depth.sourceUrl} target="_blank" rel="noreferrer">
    {depth.station ?? 'Resort website'}<ExternalLink size={12} aria-hidden="true" />
  </a>;
  const warning = failed ? 'Report refresh failed' : delayed ? 'Report feed delayed' : '';
  return (
    <section className={'snow-summary-card' + (current ? '' : ' forecast-first')} aria-label="Resort snow depth and overnight forecast">
      {current && <div className="snow-summary-depth">
        <h2>Total snow depth</h2>
        <p className="snow-summary-depth-value">{centimeters.format(depth.valueCm!)}<small> cm</small></p>
        {source}
        <p className="snow-summary-meta">{depth.status === 'demo' ? 'Demo reading' : time}</p>
        {warning && <p className="snow-summary-past">{warning}</p>}
      </div>}
      <div className="snow-summary-forecast">
        <h2>Overnight forecast</h2>
        <p className="snow-summary-forecast-value">{forecast}{forecast !== '—' && <small> cm</small>}</p>
        <p className="snow-summary-meta">{windowLabel}</p>
        <p className="snow-summary-meta">{location}</p>
        {children}
        {confidence && <details className="confidence-popover">
          <summary><Info size={14} />Confidence</summary>
          <div className="confidence-message"><strong>{confidence}</strong><p>{detail}</p>{concern && <p>{concern}</p>}</div>
        </details>}
      </div>
      {!current && <div className="last-report">
        {depth.valueCm !== null ? <span className="snow-summary-past">Past depth · {centimeters.format(depth.valueCm)} cm · {time}</span>
          : <span>{depth.status === 'checking' ? 'Checking report…' : 'No dated depth report'}</span>}
        {source}
        {warning && <span className="snow-summary-past">{warning}</span>}
      </div>}
    </section>
  );
}
