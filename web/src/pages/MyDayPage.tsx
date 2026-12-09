import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { DayPlan, PlanStop } from '../api/types';
import { loadLine } from '../components/plan';
import { Button, Empty, ErrorMessage, Loading, StatusBadge } from '../components/ui';
import { addDays, today } from '../dates';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';

/** Drives shorter than this are not shown between the cards. */
const MIN_DRIVE_MINUTES = 3;

/**
 * The installer's day on the phone: only the published plan, as a timeline of cards.
 * The warehouse stop with what to load comes first (where the plan puts it), then the jobs with their planned arrival.
 */
export function MyDayPage() {
  const { t, date } = useI18n();
  const [day, setDay] = useState(today);
  const plans = useQuery({ queryKey: ['day-plans', 'mine', day], queryFn: () => api.get<DayPlan[]>('/day-plans', { from: day, to: day }) });
  // The API already hides drafts from installers; this keeps a draft off the screen whatever happens.
  const plan = plans.data?.find((p) => p.status !== 'DRAFT');
  const jobCount = plan?.stops.reduce((n, s) => n + s.jobs.length, 0) ?? 0;

  return (
    <section className="my-day">
      <div className="day-nav">
        <Button className="big" onClick={() => setDay(addDays(day, -1))} aria-label={t('plan.previousDay')}>
          ‹
        </Button>
        <div>
          <h1>{date(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
          <span className="muted small">
            {day === today() && `${t('plan.today')} · `}
            {plan ? t('plan.jobCount', { n: jobCount }) : t('myDay.none')}
          </span>
        </div>
        <Button className="big" onClick={() => setDay(addDays(day, 1))} aria-label={t('plan.nextDay')}>
          ›
        </Button>
      </div>
      <ErrorMessage error={plans.error} />
      {plans.isPending ? (
        <Loading />
      ) : !plan ? (
        <Empty>{t('myDay.none')}</Empty>
      ) : (
        <>
          <p className="muted small my-day-summary">
            {plan.licensePlate} · {t('plan.summary', { jobs: jobCount, min: Math.round((plan.totalDriveSeconds ?? 0) / 60), km: Math.round((plan.totalDistanceMeters ?? 0) / 1000) })}
          </p>
          <DayCards plan={plan} />
        </>
      )}
    </section>
  );
}

/** The stops as cards, in plan order, with the drives in between. Jobs are numbered 1, 2, 3… */
function DayCards({ plan }: { plan: DayPlan }) {
  const { t, label, time } = useI18n();
  const config = useConfig();
  const number = new Map(plan.stops.flatMap((s) => s.jobs).map((j, i) => [j.id, i + 1]));

  const drive = (stop: PlanStop) => {
    const min = Math.round(stop.driveSecondsFromPrevious / 60);
    return min >= MIN_DRIVE_MINUTES ? (
      <li key={`${stop.id}-drive`} className="day-drive">
        🚐 {t('plan.drive', { min, km: (stop.distanceMetersFromPrevious / 1000).toFixed(1) })}
      </li>
    ) : null;
  };

  return (
    <ol className="day-cards">
      {plan.stops.flatMap((stop) => {
        if (stop.type === 'START' || stop.type === 'END') {
          return [
            drive(stop),
            <li key={stop.id} className="day-mark">
              <span>{time(stop.type === 'START' ? stop.plannedDeparture : stop.plannedArrival)}</span> 🏠 {stop.type === 'START' ? t('plan.start') : t('plan.end')}
            </li>,
          ];
        }
        if (stop.type === 'WAREHOUSE') {
          const name = stop.warehouse?.name ?? t('plan.warehouse');
          return [
            drive(stop),
            <li key={stop.id} className="day-card depot">
              <span className="day-num" aria-hidden="true">
                🏭
              </span>
              <div className="day-card-body">
                <span className="muted small">
                  {time(stop.plannedArrival)} – {time(stop.plannedDeparture)}
                </span>
                <strong>{stop.loads.some((l) => l.quantity > 0) ? t('myDay.depot', { name }) : t('myDay.depotBack', { name })}</strong>
                <ul className="loads">
                  {stop.loads.map((l) => (
                    <li key={l.itemId} className={l.quantity < 0 ? 'unload' : 'load'}>
                      {loadLine(t, l)}
                    </li>
                  ))}
                </ul>
              </div>
            </li>,
          ];
        }
        const address = stop.project ? formatAddress(stop.project) : '';
        return [
          drive(stop),
          ...stop.jobs.map((job) => {
            const type = label(config.row('job-types', job.typeId)?.label);
            const state = job.phase === 'IN_PROGRESS' ? 'busy' : job.phase === 'PLANNED' || job.phase === 'REQUESTED' ? 'todo' : 'done';
            return (
              <li key={job.id} className={`day-card ${state}`}>
                <Link to={`/jobs/${job.id}`} aria-label={t('myDay.open', { name: `${type}, ${address}` })}>
                  <span className="day-num">{number.get(job.id)}</span>
                  <div className="day-card-body">
                    <span className="day-card-head">
                      <StatusBadge row={config.row('job-statuses', job.statusId)} />
                      <span className="muted small">
                        {t('job.planned', { time: time(stop.plannedArrival) })} · {t('jobs.minutes', { n: job.estimatedMinutes })}
                      </span>
                    </span>
                    <strong>{type}</strong>
                    <span>{address}</span>
                    {stop.project?.immoCompany && <span className="muted small">{stop.project.immoCompany}</span>}
                  </div>
                  <span className="day-chev" aria-hidden="true">
                    ›
                  </span>
                </Link>
              </li>
            );
          }),
        ];
      })}
    </ol>
  );
}
