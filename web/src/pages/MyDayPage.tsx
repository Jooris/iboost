import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { DayPlan, DayPlanChangeNotice, PlanStop } from '../api/types';
import { loadLine } from '../components/plan';
import { changeLine, hasUnseenChanges, KEEP_FRESH, useUnseenPlans } from '../components/plan-changes';
import { PushCard } from '../components/PushCard';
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
  // The day is in the address (?date=), so a push notification can open the day it is about.
  const [params, setParams] = useSearchParams();
  const asked = params.get('date');
  const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today();
  const setDay = (next: string) => setParams(next === today() ? {} : { date: next }, { replace: true });
  // Fresh when the app comes back into view and every few minutes: the planner may change a published plan.
  const plans = useQuery({ queryKey: ['day-plans', 'mine', day], queryFn: () => api.get<DayPlan[]>('/day-plans', { from: day, to: day }), ...KEEP_FRESH });
  // The API already hides drafts from installers; this keeps a draft off the screen whatever happens.
  const plan = plans.data?.find((p) => p.status !== 'DRAFT');
  const jobCount = plan?.stops.reduce((n, s) => n + s.jobs.length, 0) ?? 0;
  const otherDays = useUnseenPlans(true).filter((p) => p.date !== day);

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
      {plan && hasUnseenChanges(plan) && <ChangedNotice plan={plan} />}
      {otherDays.length > 0 && (
        <p className="changed-days small">
          {t('myDay.otherDays')}{' '}
          {otherDays.map((p) => (
            <Button key={p.id} className="small" onClick={() => setDay(p.date)}>
              {date(p.date, { weekday: 'short', day: 'numeric', month: 'short' })}
            </Button>
          ))}
        </p>
      )}
      <PushCard />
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

/** The planner changed this published plan: what changed, until the installer says they saw it. */
function ChangedNotice({ plan }: { plan: DayPlan }) {
  const i18n = useI18n();
  const { t, date } = i18n;
  const queryClient = useQueryClient();
  const seen = useMutation({
    mutationFn: () => api.post<DayPlan>(`/day-plans/${plan.id}/seen`),
    onSuccess: (updated) => {
      // Off the screen straight away; then everything that shows plans catches up (the menu too).
      queryClient.setQueryData<DayPlan[]>(['day-plans', 'mine', plan.date], (old) => old?.map((p) => (p.id === updated.id ? updated : p)));
      return queryClient.invalidateQueries({ queryKey: ['day-plans'] });
    },
  });
  return (
    <div className="alert alert-warning plan-changed" role="alert">
      <strong>⚠ {t('myDay.changed', { day: date(plan.date, { weekday: 'long', day: 'numeric', month: 'long' }) })}</strong>
      <ul>
        {(plan.unseenChanges ?? []).map((c, i) => (
          <li key={c.routeStopId ?? i}>{changeLine(i18n, c)}</li>
        ))}
      </ul>
      <ErrorMessage error={seen.error} />
      <Button variant="primary" className="big" busy={seen.isPending} onClick={() => seen.mutate()}>
        ✓ {t('myDay.seen')}
      </Button>
    </div>
  );
}

/** Stops added or moved since the installer last looked, by stop: they get a tag on the timeline. */
const tagsOf = (changes: DayPlanChangeNotice[] = []) =>
  new Map(changes.flatMap((c) => (c.routeStopId && c.kind !== 'STOP_REMOVED' ? [[c.routeStopId, c.kind === 'STOP_ADDED' ? ('new' as const) : ('changed' as const)]] : [])));

/** The stops as cards, in plan order, with the drives in between. Jobs are numbered 1, 2, 3… */
function DayCards({ plan }: { plan: DayPlan }) {
  const { t, label, time } = useI18n();
  const config = useConfig();
  const number = new Map(plan.stops.flatMap((s) => s.jobs).map((j, i) => [j.id, i + 1]));
  const tags = tagsOf(plan.unseenChanges);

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
        const tag = tags.get(stop.id);
        return [
          drive(stop),
          ...stop.jobs.map((job) => {
            const type = label(config.row('job-types', job.typeId)?.label);
            const state = job.phase === 'IN_PROGRESS' ? 'busy' : job.phase === 'PLANNED' || job.phase === 'REQUESTED' ? 'todo' : 'done';
            return (
              <li key={job.id} className={`day-card ${state}${tag ? ' changed' : ''}`}>
                <Link to={`/jobs/${job.id}`} aria-label={t('myDay.open', { name: `${type}, ${address}` })}>
                  <span className="day-num">{number.get(job.id)}</span>
                  <div className="day-card-body">
                    <span className="day-card-head">
                      {tag && <span className="pill pill-warning">{t(tag === 'new' ? 'myDay.tag.new' : 'myDay.tag.changed')}</span>}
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
