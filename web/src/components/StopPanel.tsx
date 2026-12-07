import { useQueries } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { DayPlan, JobDetail, PlanStop } from '../api/types';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';
import type { MessageKey } from '../i18n/messages';
import { MapView } from './MapView';
import { minuteOfDay } from './plan';
import { Button, StatusBadge } from './ui';

/**
 * A visit of a day plan, on the right of the planner: where, for whom, when, and per job its type,
 * status and materials (from GET /jobs/:id), with a link to the job.
 */
export function StopPanel({ plan, stop, onClose }: { plan: DayPlan; stop: PlanStop; onClose: () => void }) {
  const { t, label, date, time } = useI18n();
  const config = useConfig();
  const details = useQueries({
    queries: stop.jobs.map((j) => ({ queryKey: ['job', j.id], queryFn: () => api.get<JobDetail>(`/jobs/${j.id}`), staleTime: 60_000 })),
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const address = stop.project ? formatAddress(stop.project) : '';
  const location = stop.project?.location;
  const minutes = minuteOfDay(stop.plannedDeparture) - minuteOfDay(stop.plannedArrival);

  return (
    <aside className="stop-panel" aria-label={t('plan.stop.details')}>
      <div className="stop-panel-head">
        <div>
          <span className="muted small-text">{t('plan.stop.details')}</span>
          <h2>{address}</h2>
          {stop.project?.immoCompany && <div className="muted">{stop.project.immoCompany}</div>}
        </div>
        <Button variant="ghost" className="small" onClick={onClose} aria-label={t('plan.close')}>
          ✕
        </Button>
      </div>

      {location ? <MapView markers={[{ position: location, kind: 'job' }]} className="stop-panel-map" /> : <p className="muted small-text">{t('plan.stop.noLocation')}</p>}

      <dl className="stop-facts">
        <dt>{t('plan.stop.planned')}</dt>
        <dd>
          {date(plan.date, { weekday: 'long', day: 'numeric', month: 'long' })}
          <br />
          {t('plan.stop.timeRange', { from: time(stop.plannedArrival), to: time(stop.plannedDeparture), min: minutes })}
        </dd>
        <dt>{t('plan.installer')}</dt>
        <dd>
          {plan.installerName} · {t(`plan.status.${plan.status}` as MessageKey)}
        </dd>
        {stop.projectId && (
          <>
            <dt>{t('plan.stop.project')}</dt>
            <dd>
              <Link to={`/projects/${stop.projectId}`}>{t('plan.stop.openProject')}</Link>
            </dd>
          </>
        )}
        {stop.project?.accessNotes && (
          <>
            <dt>{t('plan.stop.access')}</dt>
            <dd className="prewrap">{stop.project.accessNotes}</dd>
          </>
        )}
      </dl>

      <h3>{t('plan.stop.jobs')}</h3>
      <ul className="plain stop-jobs">
        {stop.jobs.map((job, i) => {
          const detail = details[i]?.data;
          return (
            <li key={job.id} className="stop-job">
              <div className="stop-job-top">
                <strong>{label(config.row('job-types', job.typeId)?.label)}</strong>
                <StatusBadge row={config.row('job-statuses', job.statusId)} />
              </div>
              <div className="muted small-text">
                {t('plan.stop.deadline')}: {date(job.deadline)} · ⏱ {t('jobs.minutes', { n: job.estimatedMinutes })}
              </div>
              {job.description && <p className="muted small-text">“{job.description}”</p>}
              <div className="small-text">
                <strong>{t('plan.stop.materials')}</strong>
                {detail ? (
                  detail.items.length ? (
                    <ul className="stop-items">
                      {detail.items.map((item) => (
                        <li key={`${item.itemId}-${item.direction}`}>
                          {t(item.direction === 'OUT' ? 'plan.stop.itemOut' : 'plan.stop.itemIn', { n: item.quantity, name: item.name })}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">{t('plan.stop.noMaterials')}</p>
                  )
                ) : (
                  <p className="muted">…</p>
                )}
              </div>
              <Link to={`/jobs/${job.id}`} className="btn btn-secondary small">
                {t('plan.stop.openJob')}
              </Link>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
