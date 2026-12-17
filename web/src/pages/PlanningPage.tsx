import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type DragEvent, type FormEvent, type HTMLAttributes, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { Absence, AdminUser, CatalogItem, DayPlan, Job, JobDetail, Page, PlanEditWarning, PlanningChange, PlanningRunResult, PlanStop, ScheduleRow } from '../api/types';
import { DetailLinksContext, type DetailLinks } from '../components/detail-links';
import { JobLink } from '../components/DetailLink';
import { DatePicker } from '../components/DatePicker';
import { DetailPanel } from '../components/DetailPanel';
import { Checkbox } from '../components/form';
import { InstallerFilter } from '../components/InstallerFilter';
import { availability, useHiddenInstallers, type Availability, type InstallerRow } from '../components/installers';
import { WarningDialog } from '../components/PlanEdits';
import { usePlanEdits, useWarningLines } from '../components/plan-edits';
import { PlanLegend } from '../components/PlanLegend';
import { PlanStops } from '../components/PlanStops';
import { RestrictionNote } from '../components/PlanningRestriction';
import { RouteMinimap } from '../components/RouteMinimap';
import { StopPanel } from '../components/StopPanel';
import { firstOpenPosition, jobsOf, jobStops, lateJobs, minuteOfDay, overrun, stones, stopLocked, timeWindow } from '../components/plan';
import { Button, Card, Chip, Dialog, Empty, ErrorMessage, Field, Loading, Tile } from '../components/ui';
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

/** What is being dragged: a stop of a plan, or a job from "To plan". */
type DragItem = { kind: 'stop'; stopId: string; planId: string } | { kind: 'jobs'; jobIds: string[] };

/** Where it would land: the drop target, the place among its visits, and (in a timeline) where to draw the marker. */
type DropSlot = { key: string; position: number; y: number | null };

/** The state of a planner entry in the history: closing its panel is a step back; the job was opened from the project panel. */
type PanelEntry = { closeBack?: boolean; fromProject?: boolean };

/** The handlers of a drop target, or none. */
type DropProps = Partial<Pick<HTMLAttributes<HTMLElement>, 'onDragOver' | 'onDragLeave' | 'onDrop'>>;

/** The planner's day: the work still to plan on the left, a timeline per installer, publish when it is right. */
export function PlanningPage() {
  const { t, date } = useI18n();
  const config = useConfig();
  const queryClient = useQueryClient();
  // Where the planner is, in the address, so that the back button, a reload and a shared link keep it:
  // the day (?date=), the week view (?view=week), the chosen visit (?stop=) and an open job or project (?job=, ?project=).
  // A notification opens a day with the planning changes in view (?date=…&changes=1); that stays in the address too.
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const asked = params.get('date');
  const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today();
  const view: 'day' | 'week' = params.get('view') === 'week' ? 'week' : 'day';
  const stopId = params.get('stop');
  const panelJob = params.get('job');
  const panelProject = params.get('project');
  const panelOpen = !!(panelJob || panelProject);
  /** What the current entry of the history knows: closing its panel is a step back, it came from the project panel. */
  const entry = (location.state ?? {}) as PanelEntry;
  /** Changes the address: a new step in the history (back undoes it), or in place with `replace`. */
  const go = (changes: Record<string, string | null>, options?: { replace?: boolean; state?: PanelEntry }) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) next.delete(key);
        else next.set(key, value);
      }
      return next;
    }, options);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PlanningRunResult | null>(null);

  const week = view === 'week';
  const monday = mondayOf(day);
  const from = week ? monday : day;
  const to = week ? addDays(monday, 6) : day;
  const plans = useQuery({ queryKey: ['day-plans', from, to], queryFn: () => api.get<DayPlan[]>('/day-plans', { from, to }) });
  const setDay = (date: string) => go({ date, stop: null });
  const setView = (v: 'day' | 'week') => go({ view: v === 'week' ? 'week' : null, stop: null });
  const openDay = (date: string) => go({ date, view: null, stop: null, job: null, project: null });
  const move = (days: number) => setDay(addDays(day, days));
  const selectStop = (id: string) => go({ stop: id }, { replace: !!stopId, state: { closeBack: stopId ? entry.closeBack : true } });
  const closeStop = () => (entry.closeBack && !panelOpen ? navigate(-1) : go({ stop: null }, { replace: true }));
  // The job and project panel: a link opens it on a plain click; closing it goes back when opening it was the last step.
  const links: DetailLinks = {
    openJob: (id) => go({ job: id, project: null }, { state: { closeBack: !panelOpen } }),
    openProject: (id) => go({ project: id, job: null }, { state: { closeBack: !panelOpen } }),
  };
  const openJobFromProject = (id: string) => go({ job: id }, { state: { fromProject: true } });
  const closeDetail = () => (entry.closeBack ? navigate(-1) : go({ job: null, project: null }, { replace: true }));
  const backToProject = () => (entry.fromProject ? navigate(-1) : go({ job: null }, { replace: true }));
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

  // Every active installer, with or without a plan, and anyone else who has a plan in view (an inactive installer, say).
  const activeInstallers = useQuery({
    queryKey: ['users', 'INSTALLER', 'active'],
    queryFn: () => api.get<AdminUser[]>('/users', { role: 'INSTALLER', active: true }),
    staleTime: 5 * 60_000,
  });
  const roster = useMemo(() => {
    const rows = new Map<string, InstallerRow>();
    for (const u of activeInstallers.data ?? []) rows.set(u.id, { id: u.id, name: `${u.firstName} ${u.lastName}`, plate: null, listed: true });
    for (const p of plans.data ?? []) {
      const row = rows.get(p.installerId);
      if (row) row.plate ??= p.licensePlate;
      else rows.set(p.installerId, { id: p.installerId, name: p.installerName, plate: p.licensePlate, listed: false });
    }
    return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [activeInstallers.data, plans.data]);
  const [hidden, setHidden] = useHiddenInstallers();
  const shownRows = roster.filter((r) => !hidden.has(r.id));
  const filtered = shownRows.length < roster.length;
  const dayPlans = useMemo(
    () => [...(plans.data ?? [])].filter((p) => !hidden.has(p.installerId)).sort((a, b) => a.installerName.localeCompare(b.installerName)),
    [plans.data, hidden],
  );
  const jobIds = [...new Set(dayPlans.flatMap((p) => jobsOf(p).map((j) => j.id)))];
  const jobDetails = useQueries({
    queries: jobIds.map((id) => ({ queryKey: ['job', id], queryFn: () => api.get<JobDetail>(`/jobs/${id}`), staleTime: 60_000 })),
  });
  const details = new Map<string, JobDetail>();
  for (const q of jobDetails) if (q.data) details.set(q.data.id, q.data);

  // Too long a day: the return home against the installer's working hours. With the days off: who is away.
  const installerIds = shownRows.map((r) => r.id);
  const schedules = useQueries({
    queries: installerIds.map((id) => ({
      queryKey: ['schedule', id],
      queryFn: () => api.get<ScheduleRow[]>(`/installers/${id}/work-schedule`),
      staleTime: 10 * 60_000,
    })),
  });
  const absences = useQueries({
    queries: installerIds.map((id) => ({
      queryKey: ['absences', id, from],
      queryFn: () => api.get<Absence[]>(`/installers/${id}/absences`, { from }),
      staleTime: 5 * 60_000,
    })),
  });
  const scheduleOf = (installerId: string) => schedules[installerIds.indexOf(installerId)]?.data;
  const availabilityOf = (installerId: string, date: string) =>
    availability(date, scheduleOf(installerId), absences[installerIds.indexOf(installerId)]?.data);

  // "Make planning" for the chosen installers only, when some are left out; for all of them otherwise (the server's default).
  const runIds = filtered ? shownRows.filter((r) => r.listed || !activeInstallers.data).map((r) => r.id) : undefined;
  const runLabel = runIds ? t('plan.runFor', { n: runIds.length }) : t('plan.run');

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
  const changes = useQuery({ queryKey: ['planning-changes'], queryFn: () => api.get<PlanningChange[]>('/planning/changes'), refetchInterval: 120_000, refetchOnWindowFocus: true });
  /** Opens the day planning a change asks to review, with that installer in view. */
  const review = (change: PlanningChange) => {
    openDay(change.review.date);
    if (hidden.has(change.review.installerId)) setHidden(new Set([...hidden].filter((id) => id !== change.review.installerId)));
  };

  // Changes by hand: drag a stop or a job, or use the side panel. Warnings ask first; "Move anyway" sends force.
  const nameOf = (installerId: string) => roster.find((r) => r.id === installerId)?.name ?? t('plan.installer');
  const jobName = (jobId: string) => {
    for (const p of plans.data ?? []) for (const s of p.stops) if (s.project && s.jobs.some((j) => j.id === jobId)) return formatAddress(s.project);
    const open = toPlan.find((j) => j.id === jobId);
    return open ? formatAddress(open.address) : t('plan.job');
  };
  const warningLines = useWarningLines(nameOf, jobName);
  const edits = usePlanEdits((edit, saved) => {
    if (edit.kind === 'unplan') {
      if (stopId === edit.routeStopId) go({ stop: null }, { replace: true });
    } else if ('routeStopId' in edit.move && edit.move.routeStopId === stopId) {
      // The panel follows the stop when it stays on the day in view.
      const plan = saved.dayPlans.find((p) => p.stops.some((s) => s.id === stopId));
      if (!plan || plan.date !== day) go({ stop: null }, { replace: true });
    }
  });

  const [drag, setDrag] = useState<DragItem | null>(null);
  const [over, setOver] = useState<DropSlot | null>(null);
  const endDrag = () => {
    setDrag(null);
    setOver(null);
  };
  const draggedStop = drag?.kind === 'stop' ? drag.stopId : undefined;
  /** Sends the dragged stop or job to a place; dropping a stop where it already is does nothing. */
  const dropTo = (installerId: string, toDate: string, position: number) => {
    const item = drag;
    endDrag();
    if (!item) return;
    if (item.kind === 'jobs') {
      edits.run({ kind: 'move', move: { jobIds: item.jobIds, toInstallerId: installerId, toDate, position } });
      return;
    }
    const from = plans.data?.find((p) => p.id === item.planId);
    if (from && from.installerId === installerId && from.date === toDate && jobStops(from).findIndex((s) => s.id === item.stopId) === position) return;
    edits.run({ kind: 'move', move: { routeStopId: item.stopId, toInstallerId: installerId, toDate, position } });
  };
  /** Drop handlers for a day of an installer (not for days gone by); `locate` says where in it the pointer is. */
  const dropTarget = (key: string, installerId: string, toDate: string, locate: (e: DragEvent<HTMLElement>) => { position: number; y: number | null }): DropProps =>
    drag && toDate >= now
      ? {
          onDragOver: (e) => {
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            const slot = locate(e);
            if (over?.key !== key || over.position !== slot.position || over.y !== slot.y) setOver({ key, ...slot });
          },
          onDragLeave: (e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o?.key === key ? null : o));
          },
          onDrop: (e) => {
            e.preventDefault();
            dropTo(installerId, toDate, locate(e).position);
          },
        }
      : {};
  /** In a timeline: the place before the first visit whose middle is below the pointer, after any started work. */
  const slotAt = (plan: DayPlan | null, y: number) => {
    const stops = jobStops(plan).filter((s) => s.id !== draggedStop);
    const px = (iso: string) => (minuteOfDay(iso) - hours.start) * SCALE;
    const position = Math.max(
      stops.filter((s) => (px(s.plannedArrival) + px(s.plannedDeparture)) / 2 < y).length,
      firstOpenPosition(plan, draggedStop),
    );
    const markerY = position < stops.length ? px(stops[position].plannedArrival) - 3 : stops.length ? px(stops[stops.length - 1].plannedDeparture) + 3 : y;
    return { position, y: markerY };
  };
  /** At the end of a day (the week view). */
  const lastSlot = (plan: DayPlan | undefined) => ({ position: jobStops(plan).filter((s) => s.id !== draggedStop).length, y: null });
  const unplanTarget: DropProps =
    drag?.kind === 'stop'
      ? {
          onDragOver: (e) => {
            e.preventDefault();
            if (over?.key !== 'to-plan') setOver({ key: 'to-plan', position: 0, y: null });
          },
          onDragLeave: (e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o?.key === 'to-plan' ? null : o));
          },
          onDrop: (e) => {
            e.preventDefault();
            endDrag();
            edits.run({ kind: 'unplan', routeStopId: drag.stopId });
          },
        }
      : {};

  const warningsOf = (plan: DayPlan) => {
    // The problems the planner accepted when changing the plan by hand, in place of the same ones counted here.
    const accepted = plan.warnings ?? [];
    const lines = lateJobs(plan)
      .filter(({ job }) => !accepted.some((w) => w.code === 'DEADLINE' && w.jobId === job.id))
      .map(({ stop, job }) =>
        t('plan.warnLate', { address: stop.project ? `${stop.project.street} ${stop.project.houseNumber}, ${stop.project.city}` : '', date: date(job.deadline) }),
      );
    const over = accepted.some((w) => w.code === 'DAY_TOO_LONG') ? 0 : overrun(plan, scheduleOf(plan.installerId));
    if (over > 0) {
      const end = plan.stops.find((s) => s.type === 'END');
      lines.unshift(t('plan.warnLong', { minutes: over, end: end ? hhmm(minuteOfDay(end.plannedArrival)) : '' }));
    }
    for (const w of accepted) lines.push(...warningLines({ ...w, installerId: plan.installerId, date: plan.date, dayPlanId: plan.id } as PlanEditWarning));
    return lines;
  };
  const warningCount = dayPlans.reduce((n, p) => n + warningsOf(p).length, 0);
  const stopCount = dayPlans.reduce((n, p) => n + p.stops.filter((s) => s.type === 'JOB').length, 0);
  const hours = timeWindow(dayPlans);
  const stonesOf = (plan: DayPlan) => (stoneCategory ? stones(plan, details, stoneItemIds) : null);
  const stoneTotal = stoneCategory
    ? dayPlans.reduce((sum, p) => {
        const s = stones(p, details, stoneItemIds);
        return { out: sum.out + s.out, complete: sum.complete && s.complete };
      }, { out: 0, complete: true })
    : null;
  // A column per plan of the day, and an empty one for a chosen installer without a plan.
  const dayColumns = shownRows.flatMap((row): { row: InstallerRow; plan: DayPlan | null }[] => {
    const own = dayPlans.filter((p) => p.installerId === row.id);
    return own.length ? own.map((plan) => ({ row, plan })) : [{ row, plan: null }];
  });
  const selectedPlan = stopId ? dayPlans.find((p) => p.date === day && p.stops.some((s) => s.id === stopId)) : undefined;
  const selectedStop = selectedPlan?.stops.find((s) => s.id === stopId);
  const thisWeek = mondayOf(now);

  return (
    <DetailLinksContext.Provider value={links}>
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
                onClick={() => setView(v)}
              >
                {t(`plan.view.${v}`)}
              </button>
            ))}
          </div>
          <div className="date-nav">
            <Button variant="ghost" onClick={() => move(week ? -7 : -1)} aria-label={week ? t('plan.previousWeek') : t('plan.previousDay')}>
              ‹
            </Button>
            <DatePicker value={day} mode={view} onPick={setDay} showPlans className="date-nav-label">
              📅{' '}
              {week
                ? `${t('plan.weekLabel', { n: isoWeek(monday) })} · ${date(monday, { day: 'numeric', month: 'short' })} – ${date(addDays(monday, 6), { day: 'numeric', month: 'short' })}`
                : date(day, { weekday: 'long', day: 'numeric', month: 'long' })}
            </DatePicker>
            <Button variant="ghost" onClick={() => move(week ? 7 : 1)} aria-label={week ? t('plan.nextWeek') : t('plan.nextDay')}>
              ›
            </Button>
          </div>
          {week
            ? monday !== thisWeek && <Button onClick={() => setDay(now)}>{t('plan.thisWeek')}</Button>
            : day !== now && <Button onClick={() => openDay(now)}>{t('plan.today')}</Button>}
          <InstallerFilter rows={roster} hidden={hidden} onChange={setHidden} />
          <Button variant="primary" disabled={runIds?.length === 0} onClick={() => setRunning(true)}>
            ⚙️ {runLabel}
          </Button>
        </div>
      </div>

      <div className="tiles">
        <Tile icon="🗂️" label={t('plan.tile.toPlan')} value={toPlan.length} />
        <Tile icon="⏰" label={t('plan.tile.late')} value={toPlan.filter((j) => j.deadline < now).length} attention={toPlan.some((j) => j.deadline < now)} />
        <Tile icon="📝" label={week ? t('plan.tile.draftsWeek') : t('plan.tile.drafts')} value={dayPlans.filter((p) => p.status === 'DRAFT').length} />
        <Tile icon="📍" label={week ? t('plan.tile.stopsWeek') : t('plan.tile.stops')} value={stopCount} />
        {stoneTotal && (
          <Tile
            icon="🧱"
            label={week ? t('plan.tile.stonesWeek') : t('plan.tile.stones')}
            value={`${stoneTotal.out}${stoneTotal.complete ? '' : '…'}`}
            title={t('plan.stonesHint')}
          />
        )}
        <Tile icon="⚠️" label={week ? t('plan.tile.warningsWeek') : t('plan.tile.warnings')} value={warningCount} attention={warningCount > 0} />
        <Tile icon="🔁" label={t('plan.tile.changes')} value={changes.data?.length ?? 0} attention={(changes.data?.length ?? 0) > 0} />
      </div>

      <PlanningChanges changes={changes.data ?? []} error={changes.error} onReview={review} />

      {result && <RunResult result={result} jobs={toPlan} onClose={() => setResult(null)} />}
      <ErrorMessage error={act.error} />
      <ErrorMessage error={edits.error} />
      {edits.busy && (
        <div className="alert alert-info" role="status">
          {t('plan.edit.saving')}
        </div>
      )}

      <PlanLegend week={week} />

      <div className={`plan-board${edits.busy ? ' saving' : ''}`}>
        <ToPlan
          jobs={toPlan}
          loading={requested.isPending}
          error={requested.error}
          draggingId={drag?.kind === 'jobs' ? drag.jobIds[0] : null}
          onDragJob={(job) => setDrag({ kind: 'jobs', jobIds: [job.id] })}
          onDragEnd={endDrag}
          unplan={drag?.kind === 'stop' ? { over: over?.key === 'to-plan', ...unplanTarget } : null}
        />

        <Card className="day-card" aria-label={week ? t('plan.weekPlan') : t('plan.dayPlan')} aria-busy={edits.busy || undefined}>
          <ErrorMessage error={plans.error} />
          {plans.isPending ? (
            <Loading />
          ) : roster.length === 0 ? (
            <Empty>{week ? t('plan.noPlansWeek') : isWeekend(day) ? t('plan.weekend') : t('plan.noPlans')}</Empty>
          ) : shownRows.length === 0 ? (
            <Empty>{t('plan.filter.noneChosen')}</Empty>
          ) : week ? (
            <WeekGrid
              monday={monday}
              rows={shownRows}
              plans={dayPlans}
              stonesOf={stonesOf}
              warningsOf={warningsOf}
              availabilityOf={availabilityOf}
              onOpen={openDay}
              overKey={over?.key ?? null}
              dropTarget={(installerId, d, plan) => dropTarget(`${installerId}|${d}`, installerId, d, () => lastSlot(plan))}
              draggingId={draggedStop ?? null}
              onDragStop={(plan, stop) => setDrag({ kind: 'stop', stopId: stop.id, planId: plan.id })}
              onDragEnd={endDrag}
            />
          ) : dayPlans.length === 0 && isWeekend(day) ? (
            <Empty>{t('plan.weekend')}</Empty>
          ) : (
            <div className="day-grid" style={{ gridTemplateColumns: `3.25rem repeat(${dayColumns.length}, minmax(15rem, 1fr))` }}>
              <div className="day-corner" />
              {dayColumns.map(({ row, plan }) =>
                plan ? (
                  <ColumnHeader
                    key={plan.id}
                    plan={plan}
                    stoneCount={stonesOf(plan)}
                    warnings={warningsOf(plan)}
                    busy={act.isPending}
                    onAction={(action) => act.mutate({ plan, action })}
                  />
                ) : (
                  <EmptyColumnHeader key={row.id} row={row} availability={availabilityOf(row.id, day)} />
                ),
              )}
              <div className="day-axis" style={{ height: (hours.end - hours.start) * SCALE + 12 }}>
                {Array.from({ length: (hours.end - hours.start) / 60 + 1 }, (_, i) => (
                  <span key={i} style={{ top: i * 60 * SCALE }}>
                    {hhmm(hours.start + i * 60)}
                  </span>
                ))}
              </div>
              {dayColumns.map(({ row, plan }) => {
                const key = plan ? plan.id : row.id;
                const drop = dropTarget(key, row.id, day, (e) => slotAt(plan, e.clientY - e.currentTarget.getBoundingClientRect().top));
                const marker = over?.key === key && over.y !== null && <div className="drop-marker" style={{ top: over.y }} aria-hidden="true" />;
                return plan ? (
                  <div key={key} className={`day-col${over?.key === key ? ' drop-over' : ''}`} style={{ backgroundSize: `100% ${60 * SCALE}px` }} {...drop}>
                    <PlanStops
                      plan={plan}
                      start={hours.start}
                      end={hours.end}
                      scale={SCALE}
                      selectedId={selectedPlan?.id === plan.id ? stopId : null}
                      onSelect={(stop) => selectStop(stop.id)}
                      onDragStart={(stop) => setDrag({ kind: 'stop', stopId: stop.id, planId: plan.id })}
                      onDragEnd={endDrag}
                      draggingId={draggedStop}
                    />
                    {marker}
                  </div>
                ) : (
                  <div
                    key={key}
                    className={`day-col${availabilityOf(row.id, day) === 'free' ? '' : ' unavailable'}${over?.key === key ? ' drop-over' : ''}`}
                    style={{ backgroundSize: `100% ${60 * SCALE}px` }}
                    {...drop}
                  >
                    {marker}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {panelOpen ? (
        <DetailPanel jobId={panelJob} projectId={panelProject} onClose={closeDetail} onBackToProject={backToProject} onOpenJobFromProject={openJobFromProject} />
      ) : !week && selectedPlan && selectedStop && (
        <StopPanel
          key={`${selectedPlan.id}-${selectedStop.id}`}
          plan={selectedPlan}
          stop={selectedStop}
          onClose={closeStop}
          edits={{
            installers: roster.filter((r) => r.listed),
            busy: edits.busy,
            onMove: (target) =>
              edits.run({ kind: 'move', move: { routeStopId: selectedStop.id, toInstallerId: target.installerId, toDate: target.date, position: target.position } }),
            onUnplan: () => edits.run({ kind: 'unplan', routeStopId: selectedStop.id }),
          }}
        />
      )}

      {edits.confirm && (
        <WarningDialog
          edit={edits.confirm.edit}
          lines={edits.confirm.warnings.flatMap(warningLines)}
          busy={edits.busy}
          error={edits.confirmError}
          onForce={edits.force}
          onCancel={edits.cancel}
        />
      )}

      {running && (
        <RunDialog
          open
          day={day}
          installerIds={runIds}
          label={runLabel}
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
    </DetailLinksContext.Provider>
  );
}

/**
 * The work still to plan, by deadline: the late ones in red, today's and tomorrow's highlighted.
 * A job can be dragged to a place in a day; while a stop is dragged, the list takes it back out of its plan.
 */
function ToPlan({
  jobs,
  loading,
  error,
  draggingId,
  onDragJob,
  onDragEnd,
  unplan,
}: {
  jobs: Job[];
  loading: boolean;
  error: unknown;
  draggingId: string | null;
  onDragJob: (job: Job) => void;
  onDragEnd: () => void;
  /** Set while a stop is dragged: the drop handlers, and whether it is above the list. */
  unplan: (DropProps & { over: boolean }) | null;
}) {
  const { t, label, date } = useI18n();
  const config = useConfig();
  const [q, setQ] = useState('');
  // By default only the jobs no concept (draft plan) holds yet; the planner can untick it to see all.
  const [hideInDraft, setHideInDraft] = useState(true);
  const now = today();
  const tomorrow = nextWorkday(now);
  const needle = q.trim().toLowerCase();
  const open = hideInDraft ? jobs.filter((j) => !j.draftDate) : jobs;
  const shown = open.filter((j) => !needle || `${formatAddress(j.address)} ${label(config.row('job-types', j.typeId)?.label)}`.toLowerCase().includes(needle));

  const due = (deadline: string) =>
    deadline < now
      ? { kind: 'late', text: t('plan.late') }
      : deadline === now
        ? { kind: 'late', text: t('plan.today') }
        : deadline <= tomorrow
          ? { kind: 'soon', text: t('plan.tomorrow') }
          : { kind: 'later', text: date(deadline) };

  const { over, ...drop } = unplan ?? { over: false };
  return (
    <Card className={`to-plan${over ? ' drop-over' : ''}`} title={t('plan.toPlan')} actions={<span className="count">{open.length}</span>} {...drop}>
      {unplan && <div className="drop-unplan">↩ {t('plan.edit.dropToUnplan')}</div>}
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('plan.searchJobs')} aria-label={t('plan.searchJobs')} />
      <Checkbox label={t('plan.hideInDraft')} checked={hideInDraft} onChange={setHideInDraft} />
      <p className="muted small-text">{t('plan.toPlanHint')}</p>
      <ErrorMessage error={error} />
      {loading ? (
        <Loading />
      ) : shown.length === 0 ? (
        <Empty>{open.length ? t('plan.noMatch') : jobs.length ? t('plan.allInDraft') : t('plan.allPlanned')}</Empty>
      ) : (
        <ul className="plain job-cards">
          {shown.map((j) => {
            const d = due(j.deadline);
            return (
              <li
                key={j.id}
                className={`job-card due-${d.kind}${j.returnedFromDate ? ' returned' : ''}${draggingId === j.id ? ' dragging' : ''}`}
                draggable
                title={t('plan.edit.dragJob')}
                onDragStart={(e) => {
                  e.dataTransfer?.setData('text/plain', j.id);
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
                  onDragJob(j);
                }}
                onDragEnd={onDragEnd}
              >
                <span className="job-card-icon" aria-hidden="true">
                  {EFFECT_ICON[j.effect] ?? '•'}
                </span>
                <span className="job-card-body">
                  <span className="job-card-top">
                    <JobLink id={j.id}>{label(config.row('job-types', j.typeId)?.label)}</JobLink>
                    <span className={`due due-${d.kind}`}>{d.text}</span>
                  </span>
                  <span className="muted">{formatAddress(j.address)}</span>
                  <span className="pills">
                    <span className="pill">{label(config.row('urgencies', j.urgencyId)?.label)}</span>
                    <span className="pill">⏱ {t('jobs.minutes', { n: j.estimatedMinutes })}</span>
                    {!j.location && <span className="pill pill-warning">{t('jobs.noLocation')}</span>}
                    <RestrictionNote rules={j.planningRestriction} pill />
                    {j.draftDate && (
                      <span className="pill pill-draft" title={t('plan.inDraftHint')}>
                        📝 {t('plan.inDraft', { date: date(j.draftDate) })}
                      </span>
                    )}
                    {j.returnedFromDate && (
                      <span className="pill pill-returned" title={t('plan.returnedHint')}>
                        ↩ {t('plan.returnedFrom', { date: date(j.returnedFromDate) })}
                      </span>
                    )}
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
 * A visit or a job dropped on a day goes to the end of that day.
 */
function WeekGrid({
  monday,
  rows,
  plans,
  stonesOf,
  warningsOf,
  availabilityOf,
  onOpen,
  overKey,
  dropTarget,
  draggingId,
  onDragStop,
  onDragEnd,
}: {
  monday: string;
  rows: InstallerRow[];
  plans: DayPlan[];
  stonesOf: (plan: DayPlan) => StoneCount;
  warningsOf: (plan: DayPlan) => string[];
  availabilityOf: (installerId: string, date: string) => Availability;
  onOpen: (date: string) => void;
  /** The cell (`installerId|date`) something is dragged over. */
  overKey: string | null;
  dropTarget: (installerId: string, date: string, plan: DayPlan | undefined) => DropProps;
  draggingId: string | null;
  onDragStop: (plan: DayPlan, stop: PlanStop) => void;
  onDragEnd: () => void;
}) {
  const { t, date, time } = useI18n();
  const now = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) => !isWeekend(d) || plans.some((p) => p.date === d));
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
      {rows.map((installer) => (
        <div role="row" className="week-row" key={installer.id}>
          <div role="rowheader" className="week-inst">
            <div className="avatar" aria-hidden="true">
              {installer.name.charAt(0)}
            </div>
            <div>
              <strong>{installer.name}</strong>
              {installer.plate && <div className="muted small-text">{installer.plate}</div>}
            </div>
          </div>
          {days.map((d) => {
            const plan = planOf.get(`${installer.id}|${d}`);
            const drop = dropTarget(installer.id, d, plan);
            const overCell = overKey === `${installer.id}|${d}` ? ' drop-over' : '';
            if (!plan) {
              const away = availabilityOf(installer.id, d);
              return (
                <div role="cell" key={d} className={`week-cell empty${away === 'free' ? '' : ' unavailable'}${d === now ? ' today' : ''}${overCell}`} {...drop}>
                  <span className="muted small-text">{t(AVAILABILITY_TEXT[away])}</span>
                </div>
              );
            }
            const visits = plan.stops.filter((s) => s.type === 'JOB').length;
            const stoneCount = stonesOf(plan);
            const warnings = warningsOf(plan).length;
            const first = plan.stops[0];
            const last = plan.stops[plan.stops.length - 1];
            return (
              <div role="cell" key={d} className={`week-cell${d === now ? ' today' : ''}${overCell}`} {...drop}>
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
                <ol className="plain week-stops">
                  {jobStops(plan).map((stop) => {
                    const locked = stopLocked(plan, stop);
                    return (
                      <li
                        key={stop.id}
                        className={`week-stop${locked ? ' locked' : ''}${draggingId === stop.id ? ' dragging' : ''}`}
                        draggable={!locked}
                        title={locked ? t(plan.status === 'DONE' ? 'plan.edit.lockedDone' : 'plan.edit.lockedStarted') : t('plan.edit.dragStop')}
                        onDragStart={
                          locked
                            ? undefined
                            : (e) => {
                                e.dataTransfer?.setData('text/plain', stop.id);
                                if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
                                onDragStop(plan, stop);
                              }
                        }
                        onDragEnd={onDragEnd}
                      >
                        {locked && '🔒 '}
                        {time(stop.plannedArrival)} {stop.project ? `${stop.project.street} ${stop.project.houseNumber}` : ''}
                      </li>
                    );
                  })}
                </ol>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const AVAILABILITY_TEXT: Record<Availability, MessageKey> = { free: 'plan.nothingPlanned', absent: 'plan.absent', off: 'plan.notWorking' };

/** The column head of an installer without a plan that day: who, and nothing planned, absent or not working. */
function EmptyColumnHeader({ row, availability }: { row: InstallerRow; availability: Availability }) {
  const { t } = useI18n();
  return (
    <div className="day-head empty">
      <div className="day-head-top">
        <div className="avatar" aria-hidden="true">
          {row.name.charAt(0)}
        </div>
        <div className="day-head-name">
          <strong>{row.name}</strong>{' '}
          {availability === 'free' ? <div className="muted small-text">{t(AVAILABILITY_TEXT[availability])}</div> : <Chip tone="off">{t(AVAILABILITY_TEXT[availability])}</Chip>}
        </div>
      </div>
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
          <SeenState plan={plan} />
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
      <RouteMinimap plan={plan} />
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

/**
 * After a change to a published plan: has the installer seen it yet? Nothing for a plan that
 * was never changed after publishing.
 */
export function SeenState({ plan }: { plan: DayPlan }) {
  const { t, time, date } = useI18n();
  if (plan.status === 'DRAFT' || !plan.changedAt) return null;
  if ((plan.unseenChanges?.length ?? 0) > 0 || !plan.installerSeenAt) {
    return (
      <div className="seen-state" title={t('plan.notSeenHint')}>
        <Chip tone="wait">{t('plan.notSeen')}</Chip>
      </div>
    );
  }
  const seenAt = plan.installerSeenAt;
  const seen = new Date(seenAt);
  const sameDay = `${seen.getFullYear()}-${String(seen.getMonth() + 1).padStart(2, '0')}-${String(seen.getDate()).padStart(2, '0')}` === today();
  const when = sameDay ? time(seenAt) : `${date(seenAt, { day: 'numeric', month: 'short' })} ${time(seenAt)}`;
  return (
    <div className="seen-state">
      <Chip tone="on">{t('plan.seenBy', { name: plan.installerName.split(' ')[0], time: when })}</Chip>
    </div>
  );
}

const CHANGE_ICON: Record<PlanningChange['kind'], string> = { NOT_COMPLETED: '⏳', TAKEN_FROM_BACKLOG: '📥', REMOVED_BY_INSTALLER: '↩' };

/**
 * What installers changed in their own day or left open when closing it. Each change leads to
 * the day planning to review because of it; "Reviewed" takes it off the list.
 */
function PlanningChanges({ changes, error, onReview }: { changes: PlanningChange[]; error: unknown; onReview: (change: PlanningChange) => void }) {
  const { t, label, date, time } = useI18n();
  const config = useConfig();
  const queryClient = useQueryClient();
  const reviewed = useMutation({
    mutationFn: (id: string) => api.post(`/planning/changes/${id}/reviewed`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['planning-changes'] }),
  });
  if (changes.length === 0 && !error) return null;
  const short = (d: string) => date(d, { weekday: 'short', day: 'numeric', month: 'numeric' });
  return (
    <Card className="planning-changes" title={`🔁 ${t('plan.changes.title')}`} subtitle={t('plan.changes.intro')} actions={<span className="count">{changes.length}</span>}>
      <ErrorMessage error={error ?? reviewed.error} />
      <ul className="plain planning-change-list">
        {changes.map((c) => (
          <li key={c.id} className={`planning-change kind-${c.kind.toLowerCase()}`}>
            <span className="planning-change-icon" aria-hidden="true">
              {CHANGE_ICON[c.kind]}
            </span>
            <div className="planning-change-body">
              <strong>
                {t(`plan.changes.${c.kind}` as MessageKey, { name: c.installerName, date: short(c.date) })}
              </strong>
              <span>
                {c.jobs.map((j) => (
                  <JobLink key={j.id} id={j.id}>
                    {label(config.row('job-types', j.typeId)?.label)}
                  </JobLink>
                )).reduce<ReactNode[]>((all, link, i) => (i ? [...all, ', ', link] : [link]), [])}
                {c.project && ` · ${formatAddress(c.project)}`}
              </span>
              {c.note && <span className="muted prewrap">“{c.note}”</span>}
              <span className="muted small-text">
                {date(c.createdAt, { day: 'numeric', month: 'short' })} {time(c.createdAt)}
              </span>
            </div>
            <div className="planning-change-actions">
              <Button variant="primary" className="small" onClick={() => onReview(c)}>
                📅 {t('plan.changes.review', { date: short(c.review.date) })}
              </Button>
              <Button className="small" busy={reviewed.isPending && reviewed.variables === c.id} onClick={() => reviewed.mutate(c.id)}>
                ✓ {t('plan.changes.reviewed')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Ask for a period and let the server plan it in drafts (POST /planning/runs). */
function RunDialog({
  open,
  day,
  installerIds,
  label,
  onClose,
  onDone,
}: {
  open: boolean;
  day: string;
  /** Only these installers; all of them when left out. */
  installerIds?: string[];
  label: string;
  onClose: () => void;
  onDone: (result: PlanningRunResult, from: string) => void;
}) {
  const { t } = useI18n();
  const initialFrom = isWeekend(day) ? nextWorkday(day) : day;
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(() => addDays(mondayOf(initialFrom), 4));
  const run = useMutation({
    mutationFn: () => api.post<PlanningRunResult>('/planning/runs', installerIds ? { from, to, installerIds } : { from, to }),
    onSuccess: (r) => onDone(r, from),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run.mutate();
  };
  return (
    <Dialog title={label} open={open} onClose={onClose}>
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
          <Button type="submit" variant="primary" busy={run.isPending} disabled={installerIds?.length === 0}>
            {run.isPending ? t('plan.running') : label}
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
                  <JobLink id={u.jobId}>{job ? label(config.row('job-types', job.typeId)?.label) : t('plan.job')}</JobLink>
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
