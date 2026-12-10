import type { DayPlan, JobDetail, PlanStop, ScheduleRow } from '../api/types';
import type { MessageKey } from '../i18n/messages';

/** Minutes since midnight of a moment, in the browser's time zone (as useI18n().time shows it). */
export function minuteOfDay(iso: string): number {
  const d = new Date(iso);
  return d.getHours() * 60 + d.getMinutes();
}

/** "HH:MM" → minutes since midnight. */
export function clockMinutes(clock: string): number {
  const [h, m] = clock.split(':').map(Number);
  return h * 60 + (m || 0);
}

export const jobsOf = (plan: DayPlan): PlanStop['jobs'] => plan.stops.flatMap((s) => s.jobs);

/** The visits of a plan, in order (the stops a move's `position` counts). */
export const jobStops = (plan: DayPlan | null | undefined): PlanStop[] => (plan ? plan.stops.filter((s) => s.type === 'JOB') : []);

/** Work at the stop has started (or is done): it stays where it is. */
export const stopStarted = (stop: PlanStop): boolean => stop.jobs.some((j) => j.phase !== 'REQUESTED' && j.phase !== 'PLANNED');

/** A stop that can't be moved or taken out: its work has started, or its plan is done. */
export const stopLocked = (plan: DayPlan, stop: PlanStop): boolean => plan.status === 'DONE' || stopStarted(stop);

/**
 * The first place a stop can go in a plan: after every visit whose work has started.
 * `without` is the stop being moved, which doesn't count.
 */
export function firstOpenPosition(plan: DayPlan | null | undefined, without?: string): number {
  const stops = jobStops(plan).filter((s) => s.id !== without);
  let first = 0;
  stops.forEach((s, i) => {
    if (stopStarted(s)) first = i + 1;
  });
  return first;
}

/** The hours a set of day plans covers, whole hours, at least 07:00 to 17:00. */
export function timeWindow(plans: DayPlan[]): { start: number; end: number } {
  let start = 7 * 60;
  let end = 17 * 60;
  for (const plan of plans) {
    for (const stop of plan.stops) {
      const from = minuteOfDay(stop.plannedArrival) - Math.round(stop.driveSecondsFromPrevious / 60);
      start = Math.min(start, Math.floor(from / 60) * 60);
      end = Math.max(end, Math.ceil(minuteOfDay(stop.plannedDeparture) / 60) * 60);
    }
  }
  return { start: Math.max(0, start), end: Math.min(24 * 60, end) };
}

/** Jobs still to do that the plan puts after their deadline. */
export function lateJobs(plan: DayPlan): { stop: PlanStop; job: PlanStop['jobs'][number] }[] {
  return plan.stops.flatMap((stop) =>
    stop.jobs.filter((job) => job.deadline < plan.date && (job.phase === 'REQUESTED' || job.phase === 'PLANNED')).map((job) => ({ stop, job })),
  );
}

/** When the installer is back: the END stop, or else the last departure. */
export function dayEnd(plan: DayPlan): number | null {
  const end = plan.stops.find((s) => s.type === 'END') ?? plan.stops[plan.stops.length - 1];
  if (!end) return null;
  return minuteOfDay(end.type === 'END' ? end.plannedArrival : end.plannedDeparture);
}

/** The end of the working day on a date, from the installer's weekly schedule; null when they don't work that day. */
export function scheduleEnd(rows: ScheduleRow[], date: string): number | null {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
  const ends = rows.filter((r) => r.weekday === weekday).map((r) => clockMinutes(r.endTime));
  return ends.length ? Math.max(...ends) : null;
}

/** Minutes the plan runs past the working day (0 when it fits or the schedule is unknown). */
export function overrun(plan: DayPlan, rows: ScheduleRow[] | undefined): number {
  if (!rows) return 0;
  const end = dayEnd(plan);
  const limit = scheduleEnd(rows, plan.date);
  return end !== null && limit !== null && end > limit ? end - limit : 0;
}

/**
 * Stones (items of the foundation category) the jobs of a plan take out of the van and bring back,
 * counted from the materials of each job. complete is false while some job's materials are not loaded yet.
 */
export function stones(plan: DayPlan, details: Map<string, JobDetail>, stoneItemIds: Set<string>): { out: number; back: number; complete: boolean } {
  let out = 0;
  let back = 0;
  let complete = true;
  for (const job of jobsOf(plan)) {
    const detail = details.get(job.id);
    if (!detail) {
      complete = false;
      continue;
    }
    for (const line of detail.items) {
      if (!stoneItemIds.has(line.itemId)) continue;
      if (line.direction === 'OUT') out += line.quantity;
      else back += line.quantity;
    }
  }
  return { out, back, complete };
}

/** One line of a warehouse stop: "Load 4 st Concrete block" or "Unload 1 st Panel". */
export function loadLine(t: (key: MessageKey) => string, l: PlanStop['loads'][number]): string {
  return `${l.quantity > 0 ? t('plan.load') : t('plan.unload')} ${Math.abs(l.quantity)} ${l.unit} ${l.name}`;
}
