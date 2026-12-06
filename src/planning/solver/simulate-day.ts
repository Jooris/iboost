import type { ItemSize, PlannedRoute, PlannedStop, Quantities, SolverInput, SolverInstaller, SolverJob } from './types.js';

export interface DaySimulation {
  route: PlannedRoute;
  /** Driving seconds plus lateness penalties. */
  cost: number;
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

/**
 * Drives one installer's day: home → jobs in the given order → home, from the start of the
 * working window. Before a job whose materials aren't in the van, or whose returned materials
 * wouldn't fit, the van visits the warehouse that is least out of the way: it unloads what
 * the rest of the day doesn't need (keeping its standard stock) and loads for as many next
 * jobs as fit. Returns null when the day doesn't work: past the working hours, or a job that
 * doesn't fit even after a warehouse visit.
 */
export function simulateDay(
  input: SolverInput,
  jobsById: Map<string, SolverJob>,
  installer: SolverInstaller,
  date: string,
  jobIds: readonly string[],
  startInventory: Quantities,
): DaySimulation | null {
  const window = installer.availability[date];
  if (!window) return jobIds.length === 0 ? emptyDay(installer, date, startInventory) : null;
  const { durations, distances, items, costs } = input;
  const jobs = jobIds.map((id) => jobsById.get(id)!);

  let inv: Quantities = { ...startInventory };
  let t = window.start;
  let at = installer.home;
  let driveSeconds = 0;
  let distanceMeters = 0;
  let late = 0;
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

  for (let k = 0; k < jobs.length; k++) {
    const job = jobs[k];
    if (!covers(inv, job.out) || !fits(afterJob(inv, job), installer, items)) {
      if (input.warehouses.length === 0) return null;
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
          if (i === k) return null;
          break;
        }
        inv = tryInv;
      }
      for (const [id, n] of Object.entries(inv)) {
        const added = n - (unloaded[id] ?? 0);
        if (added > EPSILON) loads[id] = (loads[id] ?? 0) + added;
      }
      for (const id of Object.keys(loads)) if (Math.abs(loads[id]) < EPSILON) delete loads[id];
      if (!fits(afterJob(inv, job), installer, items)) return null;
      t += costs.warehouseStopSeconds;
      stops.push({ ...stop('WAREHOUSE', at, arrival, t, d, m), warehouseId: warehouse.id, loads });
    }

    const { d, m } = driveTo(job.point);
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
    if (t > window.end) return null;
  }

  const { d, m } = driveTo(installer.home);
  if (t > window.end) return null;
  stops.push(stop('END', at, t, t, d, m));
  return {
    route: { installerId: installer.id, date, jobIds: [...jobIds], stops, driveSeconds, distanceMeters, endInventory: inv },
    cost: driveSeconds + late,
  };
}

function emptyDay(installer: SolverInstaller, date: string, inventory: Quantities): DaySimulation {
  return {
    route: { installerId: installer.id, date, jobIds: [], stops: [], driveSeconds: 0, distanceMeters: 0, endInventory: { ...inventory } },
    cost: 0,
  };
}

function stop(type: PlannedStop['type'], point: number, arrival: number, departure: number, driveSeconds: number, distanceMeters: number): PlannedStop {
  return { type, point, jobIds: [], arrival, departure, driveSeconds, distanceMeters, loads: {} };
}
