import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import type { DayPlan, PlanningRunResult } from '../api/types';
import { MapView } from '../components/MapView';
import { planGeometry } from '../components/map';
import { PlanStops } from '../components/PlanStops';
import { Button, Empty, ErrorMessage, Loading } from '../components/ui';
import { addDays, mondayOf, today } from '../dates';
import { useI18n } from '../i18n/i18n-context';
import type { MessageKey } from '../i18n/messages';

/** The planner's board: plan a week, review the drafts, publish them. */
export function PlanningPage() {
  const { t, date } = useI18n();
  const queryClient = useQueryClient();
  const [from, setFrom] = useState(() => {
    const now = today();
    // From tomorrow; on Friday or in the weekend, the next week.
    const weekday = new Date(`${now}T00:00:00Z`).getUTCDay() || 7;
    return weekday >= 5 ? mondayOf(addDays(now, 7)) : addDays(now, 1);
  });
  const [to, setTo] = useState(() => addDays(mondayOf(from), 4));
  const [selected, setSelected] = useState<string | null>(null);
  const [result, setResult] = useState<PlanningRunResult | null>(null);

  const plans = useQuery({ queryKey: ['day-plans', from, to], queryFn: () => api.get<DayPlan[]>('/day-plans', { from, to }) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['day-plans'] });
  const run = useMutation({
    mutationFn: () => api.post<PlanningRunResult>('/planning/runs', { from, to }),
    onSuccess: (r) => {
      setResult(r);
      setSelected(null);
      refresh();
    },
  });
  const act = useMutation({
    mutationFn: ({ plan, action }: { plan: DayPlan; action: 'publish' | 'unpublish' | 'discard' }) =>
      action === 'discard' ? api.delete(`/day-plans/${plan.id}`) : api.post(`/day-plans/${plan.id}/${action}`),
    onSuccess: refresh,
  });

  const byDate = new Map<string, DayPlan[]>();
  for (const p of plans.data ?? []) byDate.set(p.date, [...(byDate.get(p.date) ?? []), p]);
  const current = plans.data?.find((p) => p.id === selected) ?? plans.data?.[0];
  const drafts = (plans.data ?? []).filter((p) => p.status === 'DRAFT');

  return (
    <section>
      <div className="page-header">
        <h1>{t('plan.title')}</h1>
      </div>
      <div className="toolbar">
        <label className="inline-field">
          {t('plan.from')}
          <input type="date" value={from} min={today()} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="inline-field">
          {t('plan.to')}
          <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </label>
        <Button variant="primary" busy={run.isPending} onClick={() => run.mutate()}>
          {run.isPending ? t('plan.running') : t('plan.run')}
        </Button>
        {drafts.length > 0 && (
          <Button
            busy={act.isPending}
            onClick={async () => {
              for (const plan of drafts) await act.mutateAsync({ plan, action: 'publish' });
            }}
          >
            {t('plan.publishAll', { n: drafts.length })}
          </Button>
        )}
      </div>
      <ErrorMessage error={run.error ?? act.error} />

      {result && (
        <div className={`alert ${result.unplanned.length ? 'alert-warning' : 'alert-info'}`}>
          <p>{t('plan.result', { plans: result.plans.length, jobs: result.plans.reduce((n, p) => n + p.jobCount, 0) })}</p>
          {result.travelTimes === 'STRAIGHT_LINE' && <p>{t('plan.straightLine')}</p>}
          {result.unplanned.length > 0 && (
            <details>
              <summary>{t('plan.unplanned', { n: result.unplanned.length })}</summary>
              <ul className="plain">
                {result.unplanned.map((u) => (
                  <li key={u.jobId}>
                    <Link to={`/jobs/${u.jobId}`}>{t('plan.job')}</Link> – {t(`plan.reason.${u.reason}` as MessageKey)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {plans.isPending ? (
        <Loading />
      ) : (plans.data ?? []).length === 0 ? (
        <Empty>{t('plan.none')}</Empty>
      ) : (
        <div className="planning">
          <div className="plan-list">
            {[...byDate.entries()].map(([day, dayPlans]) => (
              <div key={day}>
                <h3>{date(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
                {dayPlans.map((p) => {
                  const jobs = p.stops.reduce((n, s) => n + s.jobs.length, 0);
                  return (
                    <button key={p.id} type="button" className={`plan-card ${current?.id === p.id ? 'selected' : ''}`} onClick={() => setSelected(p.id)}>
                      <span className="plan-card-title">
                        {p.installerName} <span className={`badge badge-${p.status.toLowerCase()}`}>{t(`plan.status.${p.status}` as MessageKey)}</span>
                      </span>
                      <span className="muted">
                        {t('plan.summary', { jobs, min: Math.round((p.totalDriveSeconds ?? 0) / 60), km: Math.round((p.totalDistanceMeters ?? 0) / 1000) })}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          {current && (
            <div className="plan-detail">
              <div className="section-header">
                <h2>
                  {current.installerName} · {date(current.date, { weekday: 'long', day: 'numeric', month: 'long' })}
                </h2>
                <div className="actions">
                  {current.status === 'DRAFT' && (
                    <>
                      <Button variant="link" onClick={() => act.mutate({ plan: current, action: 'discard' })}>
                        {t('plan.discard')}
                      </Button>
                      <Button variant="primary" busy={act.isPending} onClick={() => act.mutate({ plan: current, action: 'publish' })}>
                        {t('plan.publish')}
                      </Button>
                    </>
                  )}
                  {current.status === 'PUBLISHED' && (
                    <Button busy={act.isPending} onClick={() => act.mutate({ plan: current, action: 'unpublish' })}>
                      {t('plan.unpublish')}
                    </Button>
                  )}
                </div>
              </div>
              <MapView {...planGeometry(current)} />
              <PlanStops plan={current} />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
