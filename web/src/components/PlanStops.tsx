import { Link } from 'react-router';
import { useConfig } from '../api/config';
import type { DayPlan } from '../api/types';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';
import { navigationUrl } from './map';
import { StatusBadge } from './ui';

/** A day plan's stops as a timeline: when, where, what to do, what to load. */
export function PlanStops({ plan, showNavigation }: { plan: DayPlan; showNavigation?: boolean }) {
  const { t, label, time } = useI18n();
  const config = useConfig();
  const jobStops = plan.stops.filter((s) => s.type === 'JOB');
  return (
    <ol className="stops">
      {plan.stops.map((stop) => {
        const jobNumber = jobStops.indexOf(stop) + 1;
        const where = stop.project?.location ?? stop.warehouse?.location;
        return (
          <li key={stop.id} className={`stop stop-${stop.type.toLowerCase()}`}>
            <div className="stop-time">{time(stop.plannedArrival)}</div>
            <div className="stop-body">
              {stop.type === 'START' && <strong>{t('plan.start')}</strong>}
              {stop.type === 'END' && <strong>{t('plan.end')}</strong>}
              {stop.type === 'WAREHOUSE' && (
                <>
                  <strong>
                    {t('plan.warehouse')}: {stop.warehouse?.name}
                  </strong>
                  <ul className="loads">
                    {stop.loads.map((l) => (
                      <li key={l.itemId} className={l.quantity < 0 ? 'unload' : 'load'}>
                        {l.quantity > 0 ? t('plan.load') : t('plan.unload')} {Math.abs(l.quantity)} {l.unit} {l.name}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {stop.type === 'JOB' && stop.project && (
                <>
                  <strong>
                    <span className="stop-number">{jobNumber}</span> {formatAddress(stop.project)}
                  </strong>
                  {stop.project.immoCompany && <span className="muted"> · {stop.project.immoCompany}</span>}
                  <ul className="plain">
                    {stop.jobs.map((j) => (
                      <li key={j.id}>
                        <Link to={`/jobs/${j.id}`}>{label(config.row('job-types', j.typeId)?.label)}</Link> <StatusBadge row={config.row('job-statuses', j.statusId)} />{' '}
                        <span className="muted">{t('jobs.minutes', { n: j.estimatedMinutes })}</span>
                      </li>
                    ))}
                  </ul>
                  {stop.project.accessNotes && <p className="muted prewrap">{stop.project.accessNotes}</p>}
                </>
              )}
              {stop.driveSecondsFromPrevious > 0 && (
                <div className="drive">{t('plan.drive', { min: Math.round(stop.driveSecondsFromPrevious / 60), km: (stop.distanceMetersFromPrevious / 1000).toFixed(1) })}</div>
              )}
              {showNavigation && where && stop.type !== 'START' && stop.type !== 'END' && (
                <a href={navigationUrl(where)} target="_blank" rel="noreferrer" className="btn btn-secondary small">
                  {t('jobs.navigate')}
                </a>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
