import { useQueries, useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { DayPlan, JobDetail, PlanStop } from '../api/types';
import { today } from '../dates';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';
import type { MessageKey } from '../i18n/messages';
import { RestrictionNote } from './PlanningRestriction';
import { JobLink, ProjectLink } from './DetailLink';
import { MapView } from './MapView';
import { firstOpenPosition, jobStops, minuteOfDay, stopLocked } from './plan';
import { Button, Field, StatusBadge } from './ui';

/** Where a stop goes: the installer, the day and the 0-based place among the visits of that day. */
export type MoveTarget = { installerId: string; date: string; position: number };

/** What the planner can do with the stop: move it elsewhere, or take it out of the plan. */
export type StopEdits = {
  installers: { id: string; name: string }[];
  busy: boolean;
  onMove: (target: MoveTarget) => void;
  onUnplan: () => void;
};

/**
 * A visit of a day plan, on the right of the planner: where, for whom, when, and per job its type,
 * status and materials (from GET /jobs/:id), with a link to the job. With `edits`, also the ways to move it
 * without a mouse, and to take it out; a visit whose work has started says why it stays.
 */
export function StopPanel({ plan, stop, onClose, edits }: { plan: DayPlan; stop: PlanStop; onClose: () => void; edits?: StopEdits }) {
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
              <ProjectLink id={stop.projectId}>{t('plan.stop.openProject')}</ProjectLink>
            </dd>
          </>
        )}
        {stop.project?.planningRestriction?.length ? (
          <>
            <dt>{t('restriction.title')}</dt>
            <dd>
              <RestrictionNote rules={stop.project.planningRestriction} pill />
            </dd>
          </>
        ) : null}
        {stop.project?.accessNotes && (
          <>
            <dt>{t('plan.stop.access')}</dt>
            <dd className="prewrap">{stop.project.accessNotes}</dd>
          </>
        )}
      </dl>

      {edits &&
        (stopLocked(plan, stop) ? (
          <p className="alert alert-warning">🔒 {t(plan.status === 'DONE' ? 'plan.edit.lockedDone' : 'plan.edit.lockedStarted')}</p>
        ) : (
          <>
            <MoveForm plan={plan} stop={stop} edits={edits} />
            <Button variant="danger" busy={edits.busy} onClick={edits.onUnplan}>
              {t('plan.edit.unplan')}
            </Button>
          </>
        ))}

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
              <JobLink id={job.id} className="btn btn-secondary small">
                {t('plan.stop.openJob')}
              </JobLink>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

/**
 * "Move to" without dragging (keyboard, tablet): an installer, a day and a place among the visits of that day.
 * The places come from the plan of that installer on that day; the place stays after the visits whose work has started.
 */
function MoveForm({ plan, stop, edits }: { plan: DayPlan; stop: PlanStop; edits: StopEdits }) {
  const { t } = useI18n();
  const [installerId, setInstallerId] = useState(plan.installerId);
  const [date, setDate] = useState(plan.date);
  const [position, setPosition] = useState<number | null>(null);
  const target = useQuery({
    queryKey: ['day-plans', date, date],
    queryFn: () => api.get<DayPlan[]>('/day-plans', { from: date, to: date }),
    enabled: !!date,
  });
  const targetPlan = target.data?.find((p) => p.installerId === installerId) ?? null;
  const others = jobStops(targetPlan).filter((s) => s.id !== stop.id);
  const first = firstOpenPosition(targetPlan, stop.id);
  const current = installerId === plan.installerId && date === plan.date ? jobStops(plan).findIndex((s) => s.id === stop.id) : -1;
  // By default: where it is now on its own day, at the end of another day.
  const chosen = Math.min(Math.max(position ?? (current >= 0 ? current : others.length), first), others.length);
  const places = Array.from({ length: others.length - first + 1 }, (_, i) => first + i);
  const same = chosen === current;
  const installers = edits.installers.some((i) => i.id === plan.installerId) ? edits.installers : [{ id: plan.installerId, name: plan.installerName }, ...edits.installers];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!same && date) edits.onMove({ installerId, date, position: chosen });
  };
  return (
    <form className="move-form" onSubmit={submit} aria-label={t('plan.edit.moveTo')}>
      <h3>{t('plan.edit.moveTo')}</h3>
      <Field label={t('plan.installer')}>
        <select
          value={installerId}
          onChange={(e) => {
            setInstallerId(e.target.value);
            setPosition(null);
          }}
        >
          {installers.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t('plan.edit.day')}>
        <input
          type="date"
          value={date}
          min={today()}
          required
          onChange={(e) => {
            setDate(e.target.value);
            setPosition(null);
          }}
        />
      </Field>
      <Field label={t('plan.edit.position')}>
        <select value={chosen} disabled={target.isPending} onChange={(e) => setPosition(Number(e.target.value))}>
          {places.map((p) => (
            <option key={p} value={p}>
              {p < others.length ? t('plan.edit.before', { address: others[p].project ? formatAddress(others[p].project) : '' }) : t('plan.edit.last')}
            </option>
          ))}
        </select>
      </Field>
      {same && <p className="muted small-text">{t('plan.edit.samePlace')}</p>}
      <Button type="submit" variant="primary" busy={edits.busy} disabled={same || !date || target.isPending}>
        {t('plan.edit.move')}
      </Button>
    </form>
  );
}
