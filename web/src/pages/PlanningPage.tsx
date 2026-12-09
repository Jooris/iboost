import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { CatalogItem, DayPlan, Job, JobDetail, Page, PlanningRunResult, ScheduleRow } from '../api/types';
import { PlanStops } from '../components/PlanStops';
import { StopPanel } from '../components/StopPanel';
import { jobsOf, lateJobs, minuteOfDay, overrun, stones, timeWindow } from '../components/plan';
import { Button, Card, Dialog, Empty, ErrorMessage, Field, Loading, Tile } from '../components/ui';
import { addDays, isoWeek, mondayOf, today } from '../dates';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';
import type { MessageKey } from '../i18n/messages';

/** Pixels per minute on the day's timeline. */
const SCALE = 1.3;

/** The item category whose items count as stones (feet for the boards). */
const STONE_CATEGORY = 'FOUNDATION';

const EFFECT_ICON: Record<string, string> = { INSTALL: '🪧', REMOVE: '🧹', STICKER: '🏷️', SERVICE: '🔧' };

const isWeekend = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() || 7) >= 6;
const nextWorkday = (date: string) => {
  let d = addDays(date, 1);
  while (isWeekend(d)) d = addDays(d, 1);
  return d;
};
const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The planner's day: the work still to plan on the left, a timeline per installer, publish when it is right. */
export function PlanningPage() {
  const { t, date } = useI18n();
  const config = useConfig();
  const queryClient = useQueryClient();
  const [day, setDay] = useState(today);
  const [view, setView] = useState<'day' | 'week'>('day');
  const [selected, setSelected] = useState<{ planId: string; stopId: string } | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PlanningRunResult | null>(null);

  const week = view === 'week';
  const monday = mondayOf(day);
  const from = week ? monday : day;
  const to = week ? addDays(monday, 6) : day;
  const plans = useQuery({ queryKey: ['day-plans', from, to], queryFn: () => api.get<DayPlan[]>('/day-plans', { from, to }) });
  const openDay = (date: string) => {
    setDay(date);
    setView('day');
    setSelected(null);
  };
  const closePanel = useCallback(() => setSelected(null), []);
  const move = (days: number) => {
    setDay(addDays(day, days));
    setSelected(null);
  };
  const requested = useQuery({
    queryKey: ['jobs', 'REQUESTED', 'all'],
    queryFn: () => api.get<Page<Job>>('/jobs', { phases: 'REQUESTED', limit: 500 }),
  });

  // Stones per day: the materials of each planned job, filtered on the foundation category.
  const stoneCategory = config.list('item-categories').find((c) => c.code === STONE_CATEGORY);
  const stoneItems = useQuery({
    queryKey: ['items', 'category', stoneCategory?.id],
    queryFn: () => api.get<CatalogItem[]>('/items', { categoryId: stoneCategory?.id }),
    enabled: !!stoneCategory,
    staleTime: 10 * 60_000,
  });
  const stoneItemIds = useMemo(() => new Set((stoneItems.data ?? []).map((i) => i.id)), [stoneItems.data]);
  const dayPlans = useMemo(() => [...(plans.data ?? [])].sort((a, b) => a.installerName.localeCompare(b.installerName)), [plans.data]);
  const jobIds = [...new Set(dayPlans.flatMap((p) => jobsOf(p).map((j) => j.id)))];
  const jobDetails = useQueries({
    queries: jobIds.map((id) => ({ queryKey: ['job', id], queryFn: () => api.get<JobDetail>(`/jobs/${id}`), staleTime: 60_000 })),
  });
  const details = new Map<string, JobDetail>();
  for (const q of jobDetails) if (q.data) details.set(q.data.id, q.data);

  // Too long a day: the return home against the installer's working hours.
  const installerIds = [...new Set(dayPlans.map((p) => p.installerId))];
  const schedules = useQueries({
    queries: installerIds.map((id) => ({
      queryKey: ['schedule', id],
      queryFn: () => api.get<ScheduleRow[]>(`/installers/${id}/work-schedule`),
      staleTime: 10 * 60_000,
    })),
  });
  const scheduleOf = (installerId: string) => schedules[installerIds.indexOf(installerId)]?.data;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['day-plans'] });
    queryClient.invalidateQueries({ queryKey: ['jobs'] });
  };
  const act = useMutation({
    mutationFn: ({ plan, action }: { plan: DayPlan; action: 'publish' | 'unpublish' | 'discard' }) =>
      action === 'discard' ? api.delete(`/day-plans/${plan.id}`) : api.post(`/day-plans/${plan.id}/${action}`),
    onSuccess: refresh,
  });

  const toPlan = requested.data?.items ?? [];
  const now = today();
  const warningsOf = (plan: DayPlan) => {
    const lines = lateJobs(plan).map(({ stop, job }) =>
      t('plan.warnLate', { address: stop.project ? `${stop.project.street} ${stop.project.houseNumber}, ${stop.project.city}` : '', date: date(job.deadline) }),
    );
    const over = overrun(plan, scheduleOf(plan.installerId));
    if (over > 0) {
      const end = plan.stops.find((s) => s.type === 'END');
      lines.unshift(t('plan.warnLong', { minutes: over, end: end ? hhmm(minuteOfDay(end.plannedArrival)) : '' }));
    }
    return lines;
  };
  const warningCount = dayPlans.reduce((n, p) => n + warningsOf(p).length, 0);
  const hours = timeWindow(dayPlans);
  const stonesOf = (plan: DayPlan) => (stoneCategory ? stones(plan, details, stoneItemIds) : null);
  const selectedPlan = selected && dayPlans.find((p) => p.id === selected.planId);
  const selectedStop = selectedPlan && selectedPlan.stops.find((s) => s.id === selected.stopId);
  const thisWeek = mondayOf(now);

  return (
    <section className="planner">
      <div className="page-header">
        <div>
          <h1>{t('plan.title')}</h1>
          <p className="muted">{t('plan.subtitle')}</p>
        </div>
        <div className="toolbar">
          <div className="segmented" role="group" aria-label={t('plan.view')}>
            {(['day', 'week'] as const).map((v) => (
              <button
                key={v}
                type="button"
                className={view === v ? 'active' : ''}
                aria-pressed={view === v}
                onClick={() => {
                  setView(v);
                  setSelected(null);
                }}
              >
                {t(`plan.view.${v}`)}
              </button>
            ))}
          </div>
          <div className="date-nav">
            <Button variant="ghost" onClick={() => move(week ? -7 : -1)} aria-label={week ? t('plan.previousWeek') : t('plan.previousDay')}>
              ‹
            </Button>
            <span className="date-nav-label">
              📅{' '}
              {week
                ? `${t('plan.weekLabel', { n: isoWeek(monday) })} · ${date(monday, { day: 'numeric', month: 'short' })} – ${date(addDays(monday, 6), { day: 'numeric', month: 'short' })}`
                : date(day, { weekday: 'long', day: 'numeric', month: 'long' })}
            </span>
            <Button variant="ghost" onClick={() => move(week ? 7 : 1)} aria-label={week ? t('plan.nextWeek') : t('plan.nextDay')}>
              ›
            </Button>
          </div>
          {week
            ? monday !== thisWeek && <Button onClick={() => setDay(now)}>{t('plan.thisWeek')}</Button>
            : day !== now && <Button onClick={() => openDay(now)}>{t('plan.today')}</Button>}
          <Button variant="primary" onClick={() => setRunning(true)}>
            ⚙️ {t('plan.run')}
          </Button>
        </div>
      </div>

      <div className="tiles">
        <Tile icon="🗂️" label={t('plan.tile.toPlan')} value={toPlan.length} />
        <Tile icon="⏰" label={t('plan.tile.late')} value={toPlan.filter((j) => j.deadline < now).length} attention={toPlan.some((j) => j.deadline < now)} />
        <Tile icon="📝" label={week ? t('plan.tile.draftsWeek') : t('plan.tile.drafts')} value={dayPlans.filter((p) => p.status === 'DRAFT').length} />
        <Tile icon="⚠️" label={week ? t('plan.tile.warningsWeek') : t('plan.tile.warnings')} value={warningCount} attention={warningCount > 0} />
      </div>

      {result && <RunResult result={result} jobs={toPlan} onClose={() => setResult(null)} />}
      <ErrorMessage error={act.error} />

      <div className="plan-board">
        <ToPlan jobs={toPlan} loading={requested.isPending} error={requested.error} />

        <Card className="day-card" aria-label={week ? t('plan.weekPlan') : t('plan.dayPlan')}>
          <ErrorMessage error={plans.error} />
          {plans.isPending ? (
            <Loading />
          ) : week ? (
            dayPlans.length === 0 ? (
              <Empty>{t('plan.noPlansWeek')}</Empty>
            ) : (
              <WeekGrid monday={monday} plans={dayPlans} stonesOf={stonesOf} warningsOf={warningsOf} onOpen={openDay} />
            )
          ) : dayPlans.length === 0 ? (
            <Empty>{isWeekend(day) ? t('plan.weekend') : t('plan.noPlans')}</Empty>
          ) : (
            <div className="day-grid" style={{ gridTemplateColumns: `3.25rem repeat(${dayPlans.length}, minmax(15rem, 1fr))` }}>
              <div className="day-corner" />
              {dayPlans.map((plan) => (
                <ColumnHeader
                  key={plan.id}
                  plan={plan}
                  stoneCount={stonesOf(plan)}
                  warnings={warningsOf(plan)}
                  busy={act.isPending}
                  onAction={(action) => act.mutate({ plan, action })}
                />
              ))}
              <div className="day-axis" style={{ height: (hours.end - hours.start) * SCALE + 12 }}>
                {Array.from({ length: (hours.end - hours.start) / 60 + 1 }, (_, i) => (
                  <span key={i} style={{ top: i * 60 * SCALE }}>
                    {hhmm(hours.start + i * 60)}
                  </span>
                ))}
              </div>
              {dayPlans.map((plan) => (
                <div key={plan.id} className="day-col" style={{ backgroundSize: `100% ${60 * SCALE}px` }}>
                  <PlanStops
                    plan={plan}
                    start={hours.start}
                    end={hours.end}
                    scale={SCALE}
                    selectedId={selected?.planId === plan.id ? selected.stopId : null}
                    onSelect={(stop) => setSelected({ planId: plan.id, stopId: stop.id })}
                  />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {!week && selectedPlan && selectedStop && <StopPanel key={selectedStop.id} plan={selectedPlan} stop={selectedStop} onClose={closePanel} />}

      {running && (
        <RunDialog
          open
          day={day}
          onClose={() => setRunning(false)}
          onDone={(r, from) => {
            setRunning(false);
            setResult(r);
            setDay(from);
            refresh();
          }}
        />
      )}
    </section>
  );
}

/** The work still to plan, by deadline: the late ones in red, today's and tomorrow's highlighted. */
function ToPlan({ jobs, loading, error }: { jobs: Job[]; loading: boolean; error: unknown }) {
  const { t, label, date } = useI18n();
  const config = useConfig();
  const [q, setQ] = useState('');
  const now = today();
  const tomorrow = nextWorkday(now);
  const needle = q.trim().toLowerCase();
  const shown = jobs.filter((j) => !needle || `${formatAddress(j.address)} ${label(config.row('job-types', j.typeId)?.label)}`.toLowerCase().includes(needle));

  const due = (deadline: string) =>
    deadline < now
      ? { kind: 'late', text: t('plan.late') }
      : deadline === now
        ? { kind: 'late', text: t('plan.today') }
        : deadline <= tomorrow
          ? { kind: 'soon', text: t('plan.tomorrow') }
          : { kind: 'later', text: date(deadline) };

  return (
    <Card className="to-plan" title={t('plan.toPlan')} actions={<span className="count">{jobs.length}</span>}>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('plan.searchJobs')} aria-label={t('plan.searchJobs')} />
      <p className="muted small-text">{t('plan.toPlanHint')}</p>
      <ErrorMessage error={error} />
      {loading ? (
        <Loading />
      ) : shown.length === 0 ? (
        <Empty>{jobs.length ? t('plan.noMatch') : t('plan.allPlanned')}</Empty>
      ) : (
        <ul className="plain job-cards">
          {shown.map((j) => {
            const d = due(j.deadline);
            return (
              <li key={j.id} className={`job-card due-${d.kind}`}>
                <span className="job-card-icon" aria-hidden="true">
                  {EFFECT_ICON[j.effect] ?? '•'}
                </span>
                <span className="job-card-body">
                  <span className="job-card-top">
                    <Link to={`/jobs/${j.id}`}>{label(config.row('job-types', j.typeId)?.label)}</Link>
                    <span className={`due due-${d.kind}`}>{d.text}</span>
                  </span>
                  <span className="muted">{formatAddress(j.address)}</span>
                  <span className="pills">
                    <span className="pill">{label(config.row('urgencies', j.urgencyId)?.label)}</span>
                    <span className="pill">⏱ {t('jobs.minutes', { n: j.estimatedMinutes })}</span>
                    {!j.location && <span className="pill pill-warning">{t('jobs.noLocation')}</span>}
                  </span>
                  {j.description && <span className="muted">“{j.description}”</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

const STATUS_COLOR: Record<DayPlan['status'], string> = { DRAFT: '#d9a400', PUBLISHED: '#16a34a', IN_PROGRESS: '#d97706', DONE: '#8a8f94' };

type StoneCount = { out: number; back: number; complete: boolean } | null;

/**
 * The week: a row per installer, a column per day (Monday to Friday, and the weekend days that have a plan),
 * with the visits, the stones and the state of each day plan. A click on a day opens its timeline.
 */
function WeekGrid({
  monday,
  plans,
  stonesOf,
  warningsOf,
  onOpen,
}: {
  monday: string;
  plans: DayPlan[];
  stonesOf: (plan: DayPlan) => StoneCount;
  warningsOf: (plan: DayPlan) => string[];
  onOpen: (date: string) => void;
}) {
  const { t, date, time } = useI18n();
  const now = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) => !isWeekend(d) || plans.some((p) => p.date === d));
  const installers = [...new Map(plans.map((p) => [p.installerId, { id: p.installerId, name: p.installerName, plate: p.licensePlate }])).values()];
  const planOf = new Map(plans.map((p) => [`${p.installerId}|${p.date}`, p]));

  return (
    <div className="week-grid" role="table" aria-label={t('plan.weekPlan')} style={{ gridTemplateColumns: `11rem repeat(${days.length}, minmax(8.5rem, 1fr))` }}>
      <div role="row" className="week-row">
        <div role="columnheader" className="week-hd week-corner">
          {t('plan.installer')}
        </div>
        {days.map((d) => (
          <div role="columnheader" key={d} className={`week-hd${d === now ? ' today' : ''}`}>
            <button type="button" className="week-day-link" onClick={() => onOpen(d)} aria-label={t('plan.openDayAll', { date: date(d, { weekday: 'long', day: 'numeric', month: 'long' }) })}>
              <span className="week-dayname">{date(d, { weekday: 'short' })}</span>
              <small>{date(d, { day: 'numeric', month: 'short' })}</small>
            </button>
          </div>
        ))}
      </div>
      {installers.map((installer) => (
        <div role="row" className="week-row" key={installer.id}>
          <div role="rowheader" className="week-inst">
            <div className="avatar" aria-hidden="true">
              {installer.name.charAt(0)}
            </div>
            <div>
              <strong>{installer.name}</strong>
              <div className="muted small-text">{installer.plate}</div>
            </div>
          </div>
          {days.map((d) => {
            const plan = planOf.get(`${installer.id}|${d}`);
            if (!plan) {
              return (
                <div role="cell" key={d} className={`week-cell empty${d === now ? ' today' : ''}`}>
                  <span className="muted">–</span>
                </div>
              );
            }
            const visits = plan.stops.filter((s) => s.type === 'JOB').length;
            const stoneCount = stonesOf(plan);
            const warnings = warningsOf(plan).length;
            const first = plan.stops[0];
            const last = plan.stops[plan.stops.length - 1];
            return (
              <div role="cell" key={d} className={`week-cell${d === now ? ' today' : ''}`}>
                <button
                  type="button"
                  className={`week-plan${plan.status === 'DRAFT' ? ' draft' : ''}`}
                  onClick={() => onOpen(d)}
                  aria-label={t('plan.openDay', { name: plan.installerName, date: date(d, { weekday: 'long', day: 'numeric', month: 'long' }) })}
                >
                  <span className="badge" style={{ ['--badge' as string]: STATUS_COLOR[plan.status] }}>
                    <i className="badge-dot" aria-hidden="true" />
                    {t(`plan.status.${plan.status}` as MessageKey)}
                  </span>
                  <strong>📍 {t('plan.stopCount', { n: visits })}</strong>
                  {stoneCount && (
                    <span>
                      🧱 {t('plan.stones', { n: stoneCount.out })}
                      {!stoneCount.complete && '…'}
                    </span>
                  )}
                  {first && last && (
                    <span className="muted small-text">
                      {time(first.plannedDeparture)} – {time(last.plannedArrival)}
                    </span>
                  )}
                  {warnings > 0 && <span className="week-warn">⚠ {t('plan.warningCount', { n: warnings })}</span>}
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** An installer's column head: who, the status of the plan, the stones, the buttons and the warnings. */
function ColumnHeader({
  plan,
  stoneCount,
  warnings,
  busy,
  onAction,
}: {
  plan: DayPlan;
  stoneCount: { out: number; back: number; complete: boolean } | null;
  warnings: string[];
  busy: boolean;
  onAction: (action: 'publish' | 'unpublish' | 'discard') => void;
}) {
  const { t, time } = useI18n();
  const jobs = jobsOf(plan);
  const first = plan.stops[0];
  const last = plan.stops[plan.stops.length - 1];
  const canUnpublish = jobs.every((j) => j.phase === 'PLANNED' || j.phase === 'REQUESTED');
  return (
    <div className={`day-head${plan.status === 'DRAFT' ? ' draft' : ''}`}>
      <div className="day-head-top">
        <div className="avatar" aria-hidden="true">
          {plan.installerName.charAt(0)}
        </div>
        <div className="day-head-name">
          <strong>{plan.installerName}</strong>{' '}
          <span className="badge" style={{ ['--badge' as string]: STATUS_COLOR[plan.status] }}>
            <i className="badge-dot" aria-hidden="true" />
            {t(`plan.status.${plan.status}` as MessageKey)}
          </span>
          <div className="muted small-text">
            {plan.licensePlate} · {t('plan.jobCount', { n: jobs.length })}
            {first && last && ` · ${time(first.plannedDeparture)} – ${time(last.plannedArrival)}`} · {Math.round((plan.totalDistanceMeters ?? 0) / 1000)} km
          </div>
        </div>
        {stoneCount && (
          <div className="stones" title={t('plan.stonesHint')}>
            <strong>
              🧱 {t('plan.stones', { n: stoneCount.out })}
              {!stoneCount.complete && '…'}
            </strong>
            {stoneCount.back > 0 && <span className="muted small-text">{t('plan.stonesBack', { n: stoneCount.back })}</span>}
          </div>
        )}
      </div>
      <div className="day-head-actions">
        {plan.status === 'DRAFT' && (
          <>
            <Button variant="primary" className="small" busy={busy} onClick={() => onAction('publish')}>
              {t('plan.publish')}
            </Button>
            <Button variant="danger" className="small" busy={busy} onClick={() => onAction('discard')}>
              {t('plan.discard')}
            </Button>
          </>
        )}
        {plan.status === 'PUBLISHED' && canUnpublish && (
          <Button className="small" busy={busy} onClick={() => onAction('unpublish')}>
            {t('plan.unpublish')}
          </Button>
        )}
        <Button className="small" disabled title={t('plan.later')}>
          {t('plan.optimize')} ●
        </Button>
      </div>
      {warnings.length > 0 && (
        <ul className="plain day-warnings">
          {warnings.map((w) => (
            <li key={w}>⚠ {w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Ask for a period and let the server plan it in drafts (POST /planning/runs). */
function RunDialog({ open, day, onClose, onDone }: { open: boolean; day: string; onClose: () => void; onDone: (result: PlanningRunResult, from: string) => void }) {
  const { t } = useI18n();
  const initialFrom = isWeekend(day) ? nextWorkday(day) : day;
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(() => addDays(mondayOf(initialFrom), 4));
  const run = useMutation({
    mutationFn: () => api.post<PlanningRunResult>('/planning/runs', { from, to }),
    onSuccess: (r) => onDone(r, from),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run.mutate();
  };
  return (
    <Dialog title={t('plan.run')} open={open} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <p className="muted">{t('plan.runIntro')}</p>
        <div className="row">
          <Field label={t('plan.from')}>
            <input type="date" value={from} min={today()} required onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label={t('plan.to')} hint={t('plan.toHint')}>
            <input type="date" value={to} min={from} max={addDays(from, 30)} required onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        <ErrorMessage error={run.error} />
        <div className="actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={run.isPending}>
            {run.isPending ? t('plan.running') : t('plan.run')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** What the last planning run did, with the jobs it could not plan and why. */
function RunResult({ result, jobs, onClose }: { result: PlanningRunResult; jobs: Job[]; onClose: () => void }) {
  const { t, label } = useI18n();
  const config = useConfig();
  const byId = new Map(jobs.map((j) => [j.id, j]));
  return (
    <Card
      className={`run-result${result.unplanned.length ? ' has-unplanned' : ''}`}
      title={t('plan.result', { plans: result.plans.length, jobs: result.plans.reduce((n, p) => n + p.jobCount, 0) })}
      subtitle={result.travelTimes === 'STRAIGHT_LINE' ? t('plan.straightLine') : undefined}
      actions={
        <Button variant="ghost" className="small" onClick={onClose}>
          {t('plan.close')}
        </Button>
      }
    >
      {result.unplanned.length > 0 && (
        <>
          <h4>{t('plan.unplanned', { n: result.unplanned.length })}</h4>
          <ul className="plain">
            {result.unplanned.map((u) => {
              const job = byId.get(u.jobId);
              return (
                <li key={u.jobId}>
                  <Link to={`/jobs/${u.jobId}`}>{job ? label(config.row('job-types', job.typeId)?.label) : t('plan.job')}</Link>
                  {job && <span className="muted"> · {formatAddress(job.address)}</span>} – {t(`plan.reason.${u.reason}` as MessageKey)}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Card>
  );
}
