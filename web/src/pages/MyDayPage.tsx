import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { DayBillboards, DayPlan, DayPlanChangeNotice, DaySuggestion, PlanEditResult, PlanEditWarning, PlanStop } from '../api/types';
import { BillboardPicture } from '../components/Billboard';
import { sizeText } from '../components/billboard-size';
import { RestrictionNote } from '../components/PlanningRestriction';
import { DatePicker } from '../components/DatePicker';
import { loadLine } from '../components/plan';
import { changeLine, hasUnseenChanges, KEEP_FRESH, useUnseenPlans } from '../components/plan-changes';
import { useWarningLines } from '../components/plan-edits';
import { PushCard } from '../components/PushCard';
import { Button, Card, Dialog, Empty, ErrorMessage, Field, Loading, StatusBadge } from '../components/ui';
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
  // The billboards the day needs, per job too; fetched again whenever the plan is.
  const billboards = useQuery({
    queryKey: ['day-plans', 'mine', day, 'billboards', plan?.id, plans.dataUpdatedAt],
    queryFn: () => api.get<DayBillboards>(`/day-plans/${plan!.id}/billboards`),
    enabled: !!plan,
    // Keep showing the day's list while it refreshes; never another day's.
    placeholderData: (previous, query) => (query?.queryKey[2] === day ? previous : undefined),
  });
  const otherDays = useUnseenPlans(true).filter((p) => p.date !== day);
  const [editing, setEditing] = useState(false);
  // The installer changes their own published day from today on, and closes it from that day on.
  const open = !!plan && (plan.status === 'PUBLISHED' || plan.status === 'IN_PROGRESS');
  const editable = open && day >= today();
  const closable = open && day <= today();

  return (
    <section className="my-day">
      <div className="day-nav">
        <Button className="big" onClick={() => setDay(addDays(day, -1))} aria-label={t('plan.previousDay')}>
          ‹
        </Button>
        <div>
          {/* A button can hold no heading: the page heading is for screen readers, the day is the button. */}
          <h1 className="visually-hidden">{t('myDay.title')}</h1>
          {/* The day opens a calendar to jump further than a day; the dots are the days with a published plan. */}
          <DatePicker value={day} onPick={setDay} showPlans className="day-title">
            {date(day, { weekday: 'long', day: 'numeric', month: 'long' })} <span aria-hidden="true">📅</span>
            <span className="visually-hidden">, {t('myDay.pickDay')}</span>
          </DatePicker>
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
          {plan.status === 'DONE' && <ClosedNotice plan={plan} />}
          {(editable || closable) && <DayToolbar plan={plan} editable={editable} closable={closable} editing={editing && editable} onEditing={setEditing} />}
          <VanBillboards billboards={billboards.data} />
          <DayCards plan={plan} editing={editing && editable} billboards={billboards.data} />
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

/** The installer closed this day: when, and that open work went back to the planner. */
function ClosedNotice({ plan }: { plan: DayPlan }) {
  const { t, time } = useI18n();
  return (
    <div className="alert alert-info" role="status">
      ✓ {t('myDay.closedAt', { time: plan.closedAt ? time(plan.closedAt) : '' })}
    </div>
  );
}

/** A change to one's own day, as the API takes it. */
type DayAction =
  | { kind: 'move'; routeStopId: string; position: number }
  | { kind: 'take'; jobIds: string[] }
  | { kind: 'remove'; routeStopId: string }
  | { kind: 'addBreak'; afterStopId: string | null; minutes: number }
  | { kind: 'removeBreak'; breakId: string };

/**
 * Changes to the installer's own day. They are saved straight away (the installer decides); what
 * goes against the rules (too long a day, a full van) is shown afterwards.
 */
function useDayActions(plan: DayPlan) {
  const queryClient = useQueryClient();
  const [warnings, setWarnings] = useState<PlanEditWarning[]>([]);
  const base = `/day-plans/${plan.id}`;
  const mutation = useMutation({
    mutationFn: (a: DayAction): Promise<PlanEditResult> => {
      switch (a.kind) {
        case 'move':
          return api.post(`${base}/moves`, { routeStopId: a.routeStopId, position: a.position, force: true });
        case 'take':
          return api.post(`${base}/moves`, { jobIds: a.jobIds, force: true });
        case 'remove':
          return api.delete(`${base}/stops/${a.routeStopId}`);
        case 'addBreak':
          return api.post(`${base}/breaks`, { afterStopId: a.afterStopId, minutes: a.minutes });
        case 'removeBreak':
          return api.delete(`${base}/breaks/${a.breakId}`);
      }
    },
    onSuccess: (result) => {
      setWarnings(result?.warnings ?? []);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: ['day-plans'] }),
        queryClient.invalidateQueries({ queryKey: ['suggestions', plan.id] }),
      ]);
    },
  });
  return { run: mutation.mutate, busy: mutation.isPending, error: mutation.error, warnings, action: mutation.isPending ? mutation.variables : undefined };
}

type DayActions = ReturnType<typeof useDayActions>;

/** Above the day: change it (order, take out, breaks), take new work in, close the day. */
function DayToolbar({ plan, editable, closable, editing, onEditing }: { plan: DayPlan; editable: boolean; closable: boolean; editing: boolean; onEditing: (on: boolean) => void }) {
  const { t } = useI18n();
  const [dialog, setDialog] = useState<'pull' | 'close' | null>(null);
  return (
    <>
      <div className="my-day-tools">
        {editable && (
          <Button className={editing ? 'active' : ''} aria-pressed={editing} onClick={() => onEditing(!editing)}>
            ✏️ {editing ? t('myDay.edit.done') : t('myDay.edit')}
          </Button>
        )}
        {editable && <Button onClick={() => setDialog('pull')}>➕ {t('myDay.pull')}</Button>}
        {closable && (
          <Button variant="primary" onClick={() => setDialog('close')}>
            🏁 {t('myDay.close')}
          </Button>
        )}
      </div>
      {dialog === 'pull' && <PullDialog plan={plan} onClose={() => setDialog(null)} />}
      {dialog === 'close' && <CloseDialog plan={plan} onClose={() => setDialog(null)} />}
    </>
  );
}

/** Open work near today's route, the most urgent and closest first; "Add" puts it where it fits best. */
function PullDialog({ plan, onClose }: { plan: DayPlan; onClose: () => void }) {
  const { t, label, date } = useI18n();
  const config = useConfig();
  const suggestions = useQuery({ queryKey: ['suggestions', plan.id], queryFn: () => api.get<DaySuggestion[]>(`/day-plans/${plan.id}/suggestions`) });
  const actions = useDayActions(plan);
  const [added, setAdded] = useState<string[]>([]);
  const lines = useActionWarnings(plan, actions);
  return (
    <Dialog title={t('myDay.pull.title')} open onClose={onClose}>
      <p className="muted small">{t('myDay.pull.intro')}</p>
      <ErrorMessage error={suggestions.error ?? actions.error} />
      {lines.length > 0 && (
        <ul className="alert alert-warning plain">
          {lines.map((l) => (
            <li key={l}>⚠ {l}</li>
          ))}
        </ul>
      )}
      {suggestions.isPending ? (
        <Loading />
      ) : (suggestions.data ?? []).length === 0 ? (
        <Empty>{t('myDay.pull.none')}</Empty>
      ) : (
        <ul className="plain suggestions">
          {suggestions.data!.map((s) => {
            const late = s.deadline < plan.date;
            return (
              <li key={s.projectId} className="suggestion">
                <div className="suggestion-body">
                  <strong>{s.jobs.map((j) => label(config.row('job-types', j.typeId)?.label)).join(', ')}</strong>
                  <span>{formatAddress(s.address)}</span>
                  <span className="pills">
                    <span className="pill">📍 {t('myDay.pull.km', { km: s.distanceKm.toFixed(1) })}</span>
                    <span className={`pill${late ? ' pill-danger' : ''}`}>
                      {t('jobs.deadline')} {date(s.deadline)}
                    </span>
                    <span className="pill">{label(config.row('urgencies', s.jobs[0].urgencyId)?.label)}</span>
                    <span className="pill">⏱ {t('jobs.minutes', { n: s.estimatedMinutes })}</span>
                    {s.jobs.some((j) => j.returnedFromDate) && <span className="pill pill-returned">↩ {t('plan.returned')}</span>}
                    <RestrictionNote rules={s.planningRestriction} pill />
                  </span>
                </div>
                <Button
                  variant="primary"
                  disabled={added.includes(s.projectId)}
                  busy={actions.action?.kind === 'take' && actions.action.jobIds[0] === s.jobs[0].id}
                  onClick={() => {
                    setAdded((a) => [...a, s.projectId]);
                    actions.run({ kind: 'take', jobIds: s.jobs.map((j) => j.id) });
                  }}
                >
                  {added.includes(s.projectId) ? `✓ ${t('myDay.pull.added')}` : t('myDay.pull.add')}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="actions">
        <Button onClick={onClose}>{t('common.close')}</Button>
      </div>
    </Dialog>
  );
}

/** Close the working day: what is still open goes back to the planner, with a remark. */
function CloseDialog({ plan, onClose }: { plan: DayPlan; onClose: () => void }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const open = plan.stops.flatMap((s) => s.jobs).filter((j) => j.phase === 'PLANNED' || j.phase === 'IN_PROGRESS');
  const close = useMutation({
    mutationFn: () => api.post(`/day-plans/${plan.id}/close`, { note: note.trim() || null }),
    onSuccess: () => {
      onClose();
      return queryClient.invalidateQueries({ queryKey: ['day-plans'] });
    },
  });
  return (
    <Dialog title={t('myDay.close')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          close.mutate();
        }}
      >
        <p>{open.length > 0 ? t('myDay.close.open', { n: open.length }) : t('myDay.close.allDone')}</p>
        {open.length > 0 && (
          <Field label={t('myDay.close.note')} hint={t('myDay.close.noteHint')}>
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        )}
        <p className="muted small">{t('myDay.close.planner')}</p>
        <ErrorMessage error={close.error} />
        <div className="actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={close.isPending}>
            🏁 {t('myDay.close.confirm')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** The warnings of the last change, as text. */
function useActionWarnings(plan: DayPlan, actions: DayActions) {
  const lines = useWarningLines(
    () => plan.installerName,
    (jobId) => {
      const stop = plan.stops.find((s) => s.jobs.some((j) => j.id === jobId));
      return stop?.project ? formatAddress(stop.project) : '';
    },
  );
  return actions.warnings.flatMap(lines);
}

/** Pick how long a break is. */
function BreakDialog({ onPick, onClose }: { onPick: (minutes: number) => void; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog title={t('myDay.break.add')} open onClose={onClose}>
      <div className="break-choices">
        {[15, 30, 45, 60].map((m) => (
          <Button key={m} className="big" onClick={() => onPick(m)}>
            {t('jobs.minutes', { n: m })}
          </Button>
        ))}
      </div>
    </Dialog>
  );
}

/** The stops as cards, in plan order, with the drives in between. Jobs are numbered 1, 2, 3… */
/**
 * The billboards to have in the van for the day's work, with what the van holds now, and the ones
 * coming back from removals.
 */
function VanBillboards({ billboards }: { billboards: DayBillboards | undefined }) {
  const { t } = useI18n();
  if (!billboards || (billboards.bring.length === 0 && billboards.bringBack.length === 0)) return null;
  const short = billboards.bring.filter((b) => b.inVan < b.quantity);
  return (
    <Card title={t('myDay.billboards.title')} className="van-billboards" aria-label={t('myDay.billboards.title')}>
      {billboards.bring.length > 0 && (
        <ul className="billboard-list">
          {billboards.bring.map((b) => (
            <li key={b.id} className={b.inVan < b.quantity ? 'short' : ''}>
              <BillboardPicture billboard={b} />
              <div>
                <strong>
                  {b.quantity}× {b.name}
                </strong>
                <span className="muted small">
                  {[b.immoCompanyName, sizeText(b)].filter(Boolean).join(' · ')}
                </span>
                <span className="small">{t(b.inVan < b.quantity ? 'myDay.billboards.short' : 'myDay.billboards.inVan', { n: b.inVan, missing: b.quantity - b.inVan })}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {short.length > 0 && <p className="alert alert-warning small">⚠ {t('myDay.billboards.load')}</p>}
      {billboards.bringBack.length > 0 && (
        <>
          <h3 className="small">{t('myDay.billboards.back')}</h3>
          <ul className="billboard-list">
            {billboards.bringBack.map((b) => (
              <li key={b.id}>
                <BillboardPicture billboard={b} />
                <div>
                  <strong>
                    {b.quantity}× {b.name}
                  </strong>
                  <span className="muted small">{[b.immoCompanyName, sizeText(b)].filter(Boolean).join(' · ')}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function DayCards({ plan, editing = false, billboards }: { plan: DayPlan; editing?: boolean; billboards?: DayBillboards }) {
  const { t, label, time } = useI18n();
  const config = useConfig();
  const actions = useDayActions(plan);
  const warnings = useActionWarnings(plan, actions);
  const [breakAfter, setBreakAfter] = useState<string | null | undefined>(undefined);
  const visits = plan.stops.filter((s) => s.type === 'JOB');
  // Work under way stays where it is: nothing moves before it.
  const firstOpen = visits.reduce((n, s, i) => (s.jobs.some((j) => j.phase !== 'PLANNED' && j.phase !== 'REQUESTED') ? i + 1 : n), 0);

  /** Up, down, out, and a break after it: for one visit while changing the day. */
  const editBar = (stop: PlanStop) => {
    const i = visits.indexOf(stop);
    const locked = i < firstOpen;
    const where = stop.project ? formatAddress(stop.project) : '';
    return (
      <li key={`${stop.id}-edit`} className="day-edit-bar">
        <Button className="small" disabled={locked || i <= firstOpen || actions.busy} aria-label={t('myDay.edit.up', { address: where })} onClick={() => actions.run({ kind: 'move', routeStopId: stop.id, position: i - 1 })}>
          ↑
        </Button>
        <Button className="small" disabled={locked || i === visits.length - 1 || actions.busy} aria-label={t('myDay.edit.down', { address: where })} onClick={() => actions.run({ kind: 'move', routeStopId: stop.id, position: i + 1 })}>
          ↓
        </Button>
        <Button className="small" disabled={actions.busy} onClick={() => setBreakAfter(stop.id)}>
          ☕ {t('myDay.break.add')}
        </Button>
        <Button variant="danger" className="small" disabled={locked || actions.busy} aria-label={t('myDay.edit.remove', { address: where })} onClick={() => actions.run({ kind: 'remove', routeStopId: stop.id })}>
          ✕ {t('myDay.edit.removeShort')}
        </Button>
      </li>
    );
  };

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
    <>
      <ErrorMessage error={actions.error} />
      {warnings.length > 0 && (
        <ul className="alert alert-warning plain">
          {warnings.map((l) => (
            <li key={l}>⚠ {l}</li>
          ))}
        </ul>
      )}
      {breakAfter !== undefined && (
        <BreakDialog
          onClose={() => setBreakAfter(undefined)}
          onPick={(minutes) => {
            actions.run({ kind: 'addBreak', afterStopId: breakAfter, minutes });
            setBreakAfter(undefined);
          }}
        />
      )}
    <ol className={`day-cards${actions.busy ? ' saving' : ''}`} aria-busy={actions.busy || undefined}>
      {plan.stops.flatMap((stop) => {
        if (stop.type === 'BREAK') {
          const minutes = Math.round((Date.parse(stop.plannedDeparture) - Date.parse(stop.plannedArrival)) / 60_000);
          return [
            <li key={stop.id} className="day-card break">
              <span className="day-num" aria-hidden="true">
                ☕
              </span>
              <div className="day-card-body">
                <span className="muted small">
                  {time(stop.plannedArrival)} – {time(stop.plannedDeparture)}
                </span>
                <strong>{t('myDay.break', { min: minutes })}</strong>
              </div>
              {editing && stop.breakId && (
                <Button className="small" disabled={actions.busy} onClick={() => actions.run({ kind: 'removeBreak', breakId: stop.breakId! })}>
                  ✕ {t('myDay.edit.removeShort')}
                </Button>
              )}
            </li>,
          ];
        }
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
                    {(billboards?.jobs[job.id] ?? []).map((l) => (
                      <span key={`${l.billboard.id}-${l.direction}`} className="job-billboard">
                        <BillboardPicture billboard={l.billboard} />
                        <span className="small">
                          {t(l.direction === 'OUT' ? 'myDay.billboards.place' : 'myDay.billboards.takeBack', { n: l.quantity, name: l.billboard.name })}
                        </span>
                      </span>
                    ))}
                  </div>
                  <span className="day-chev" aria-hidden="true">
                    ›
                  </span>
                </Link>
              </li>
            );
          }),
          editing ? editBar(stop) : null,
        ];
      })}
    </ol>
    </>
  );
}
