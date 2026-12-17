import { earliestStart } from './restriction.js';
import type { ItemSize, PlannedRoute, PlannedStop, Quantities, SolverInput, SolverInstaller, SolverJob } from './types.js';

export interface DaySimulation {
  route: PlannedRoute;
  /** Driving seconds plus lateness penalties. */
  cost: number;
  /** What is wrong with the day; only ever filled in lenient mode. */
  issues: DayIssue[];
}

/** A problem with a day driven in lenient mode. */
export type DayIssue =
  /** Back home after the end of the working window. */
  | { code: 'DAY_TOO_LONG'; minutesLate: number }
  /** At its fullest, the van holds this much more than it can carry. */
  | { code: 'VAN_OVER_CAPACITY'; excessLiters: number; excessKg: number }
  /** The job is done outside its project's planning restriction (wrong day, or not in its hours). */
  | { code: 'RESTRICTION'; jobId: string };

export interface SimulateOptions {
  /**
   * Drive the whole day in the given order whatever happens: past the working hours, and with
   * more in the van than fits (what the next job needs is loaded regardless). The problems come
   * back as `issues` instead of a null result. Needs a working window for the date.
   */
  lenient?: boolean;
  /**
   * Breaks to take where the van is, before the job at `beforeJob` (an index in the job order;
   * the number of jobs = after the last one, before driving home).
   */
  breaks?: readonly DayBreak[];
}

export interface DayBreak {
  id: string;
  beforeJob: number;
  seconds: number;
}

const DAY_MS = 86_400_000;

/** Calendar days from `b` to `a` (positive when `a` is later). */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / DAY_MS);

export const lateCost = (job: SolverJob, date: string, lateDaySeconds: number) =>
  Math.max(0, daysBetween(date, job.deadline)) * job.weight * lateDaySeconds;

export function load(q: Quantities, items: Record<string, ItemSize>) {
  let volume = 0;
  let weight = 0;
  for (const [id, n] of Object.entries(q)) {
    const size = items[id];
    if (size && n > 0) {
      volume += n * size.volumeLiters;
      weight += n * size.weightKg;
    }
  }
  return { volume, weight };
}

const EPSILON = 1e-9;

export function fits(q: Quantities, installer: SolverInstaller, items: Record<string, ItemSize>) {
  const { volume, weight } = load(q, items);
  return volume <= installer.capacityLiters + EPSILON && weight <= installer.maxPayloadKg + EPSILON;
}

const covers = (inv: Quantities, need: Quantities) => Object.entries(need).every(([id, n]) => (inv[id] ?? 0) >= n - EPSILON);

function afterJob(inv: Quantities, job: SolverJob): Quantities {
  const next = { ...inv };
  for (const [id, n] of Object.entries(job.out)) next[id] = (next[id] ?? 0) - n;
  for (const [id, n] of Object.entries(job.in)) next[id] = (next[id] ?? 0) + n;
  for (const id of Object.keys(next)) if (Math.abs(next[id]) < EPSILON) delete next[id];
  return next;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Drives one installer's day: home → jobs in the given order → home, from the start of the
 * working window. Before a job whose materials aren't in the van, or whose returned materials
 * wouldn't fit, the van visits the warehouse that is least out of the way: it unloads what
 * the rest of the day doesn't need (keeping its standard stock) and loads for as many next
 * jobs as fit. Returns null when the day doesn't work: past the working hours, or a job that
 * doesn't fit even after a warehouse visit. In lenient mode it drives the day anyway and
 * reports those problems as issues.
 */
export function simulateDay(
  input: SolverInput,
  jobsById: Map<string, SolverJob>,
  installer: SolverInstaller,
  date: string,
  jobIds: readonly string[],
  startInventory: Quantities,
  options: SimulateOptions = {},
): DaySimulation | null {
  const lenient = options.lenient === true;
  const window = installer.availability[date];
  if (!window) {
    if (jobIds.length === 0) return emptyDay(installer, date, startInventory);
    if (lenient) throw new Error(`No working window for installer ${installer.id} on ${date}`);
    return null;
  }
  const { durations, distances, items, costs } = input;
  const jobs = jobIds.map((id) => jobsById.get(id)!);

  let inv: Quantities = { ...startInventory };
  let t = window.start;
  let at = installer.home;
  let driveSeconds = 0;
  let distanceMeters = 0;
  let late = 0;
  let excessLiters = 0;
  let excessKg = 0;
  const restricted: string[] = [];
  const stops: PlannedStop[] = [stop('START', at, t, t, 0, 0)];

  const driveTo = (point: number) => {
    const d = durations[at][point];
    const m = distances[at][point];
    t += d;
    driveSeconds += d;
    distanceMeters += m;
    at = point;
    return { d, m };
  };
  /** Lenient mode: notes how far this load goes over the van's capacity. */
  const overload = (q: Quantities) => {
    const { volume, weight } = load(q, items);
    excessLiters = Math.max(excessLiters, volume - installer.capacityLiters);
    excessKg = Math.max(excessKg, weight - installer.maxPayloadKg);
  };
  /**
   * Drives to the job and works there: a new stop, or the previous one at the same project. With
   * a planning restriction it waits for the job's window to open; false when no window is left
   * (lenient mode: it works at once and notes the restriction).
   */
  const work = (job: SolverJob): boolean => {
    const { d, m } = driveTo(job.point);
    if (job.restriction) {
      const start = earliestStart(job.restriction, date, t, job.serviceSeconds);
      if (start === null) {
        if (!lenient) return false;
        restricted.push(job.id);
      } else {
        t = start;
      }
    }
    const previous = stops.at(-1)!;
    if (previous.type === 'JOB' && previous.projectId === job.projectId && d === 0) {
      t += job.serviceSeconds;
      previous.jobIds.push(job.id);
      previous.departure = t;
    } else {
      const arrival = t;
      t += job.serviceSeconds;
      stops.push({ ...stop('JOB', at, arrival, t, d, m), projectId: job.projectId, jobIds: [job.id] });
    }
    inv = afterJob(inv, job);
    late += lateCost(job, date, costs.lateDaySeconds);
    return true;
  };

  /** The breaks planned before job k: a BREAK stop where the van is now. */
  const takeBreaks = (k: number) => {
    for (const b of options.breaks ?? []) {
      if (b.beforeJob !== k) continue;
      const arrival = t;
      t += b.seconds;
      stops.push({ ...stop('BREAK', at, arrival, t, 0, 0), breakId: b.id });
    }
  };

  for (let k = 0; k < jobs.length; k++) {
    const job = jobs[k];
    takeBreaks(k);
    if (!covers(inv, job.out) || !fits(afterJob(inv, job), installer, items)) {
      if (input.warehouses.length === 0) {
        if (!lenient) return null;
        // Nowhere to load or unload: go on with what is (or isn't) in the van.
        overload(afterJob(inv, job));
        work(job);
        continue;
      }
      const warehouse = input.warehouses.reduce((best, w) =>
        durations[at][w.point] + durations[w.point][job.point] < durations[at][best.point] + durations[best.point][job.point]
          ? w
          : best,
      );
      const { d, m } = driveTo(warehouse.point);
      const arrival = t;
      const loads: Quantities = {};

      // Unload what the rest of the day doesn't need, down to the van's standard stock.
      const rest: Quantities = {};
      for (let i = k; i < jobs.length; i++) for (const [id, n] of Object.entries(jobs[i].out)) rest[id] = (rest[id] ?? 0) + n;
      for (const [id, n] of Object.entries(inv)) {
        const keep = Math.max(rest[id] ?? 0, installer.stock[id] ?? 0);
        if (n > keep + EPSILON) {
          loads[id] = keep - n;
          inv[id] = keep;
        }
      }
      // Load for the next jobs, as many as fit; at least the next one.
      const unloaded = { ...inv };
      const cumulative: Quantities = {};
      for (let i = k; i < jobs.length; i++) {
        for (const [id, n] of Object.entries(jobs[i].out)) cumulative[id] = (cumulative[id] ?? 0) + n;
        const tryInv = { ...inv };
        for (const [id, n] of Object.entries(cumulative)) tryInv[id] = Math.max(tryInv[id] ?? 0, n);
        if (!fits(tryInv, installer, items)) {
          if (i > k) break;
          if (!lenient) return null;
          overload(tryInv); // even the next job alone doesn't fit: load it anyway
        }
        inv = tryInv;
      }
      for (const [id, n] of Object.entries(inv)) {
        const added = n - (unloaded[id] ?? 0);
        if (added > EPSILON) loads[id] = (loads[id] ?? 0) + added;
      }
      for (const id of Object.keys(loads)) if (Math.abs(loads[id]) < EPSILON) delete loads[id];
      if (!fits(afterJob(inv, job), installer, items)) {
        if (!lenient) return null;
        overload(afterJob(inv, job));
      }
      t += costs.warehouseStopSeconds;
      stops.push({ ...stop('WAREHOUSE', at, arrival, t, d, m), warehouseId: warehouse.id, loads });
    }

    if (!work(job)) return null;
    if (t > window.end && !lenient) return null;
  }

  takeBreaks(jobs.length);
  const { d, m } = driveTo(installer.home);
  if (t > window.end && !lenient) return null;
  stops.push(stop('END', at, t, t, d, m));

  const issues: DayIssue[] = [];
  if (t > window.end) issues.push({ code: 'DAY_TOO_LONG', minutesLate: Math.ceil((t - window.end) / 60) });
  if (excessLiters > EPSILON || excessKg > EPSILON) {
    issues.push({ code: 'VAN_OVER_CAPACITY', excessLiters: round1(Math.max(0, excessLiters)), excessKg: round1(Math.max(0, excessKg)) });
  }
  for (const jobId of restricted) issues.push({ code: 'RESTRICTION', jobId });
  return {
    route: { installerId: installer.id, date, jobIds: [...jobIds], stops, driveSeconds, distanceMeters, endInventory: inv },
    cost: driveSeconds + late,
    issues,
  };
}

function emptyDay(installer: SolverInstaller, date: string, inventory: Quantities): DaySimulation {
  return {
    route: { installerId: installer.id, date, jobIds: [], stops: [], driveSeconds: 0, distanceMeters: 0, endInventory: { ...inventory } },
    cost: 0,
    issues: [],
  };
}

function stop(type: PlannedStop['type'], point: number, arrival: number, departure: number, driveSeconds: number, distanceMeters: number): PlannedStop {
  return { type, point, jobIds: [], arrival, departure, driveSeconds, distanceMeters, loads: {} };
}
