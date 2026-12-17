import { allowsDate } from './restriction.js';
import { daysBetween, fits, simulateDay, type DaySimulation } from './simulate-day.js';
import type { PlannedRoute, Quantities, SolverInput, SolverInstaller, SolverJob, SolverResult, UnplannedReason } from './types.js';

/**
 * Plans jobs over installers and days (a vehicle routing problem with time windows, capacities
 * and multiple days). Minimises lateness weighted by urgency, then driving time; jobs that
 * can't be fitted in stay unplanned at a cost.
 *
 * Method: greedy insertion by priority, then large neighbourhood search (remove a few jobs,
 * insert them again at their best place) until the time or iteration budget is spent.
 * Every candidate route is checked by simulating the day, van contents included.
 */
export function solve(input: SolverInput): SolverResult {
  const started = Date.now();
  const ctx = new Context(input);
  const unplanned: SolverResult['unplanned'] = [];

  // Jobs no van can carry, or that may be done on none of the days, and the jobs that wait for them, can't be planned at all.
  const excluded = new Map<string, UnplannedReason>();
  for (const job of input.jobs) {
    if (!input.installers.some((i) => fits(job.out, i, input.items) && fits(job.in, i, input.items))) excluded.set(job.id, 'DOES_NOT_FIT');
    else if (!input.days.some((d) => allowsDate(job.restriction, d))) excluded.set(job.id, 'RESTRICTION');
  }
  for (const job of input.jobs) {
    let dep = job.dependsOn;
    const seen = new Set<string>();
    while (dep && !seen.has(dep)) {
      seen.add(dep);
      if (excluded.has(dep) || !ctx.jobs.has(dep)) {
        excluded.set(job.id, excluded.get(job.id) ?? 'DEPENDENCY');
        break;
      }
      dep = ctx.jobs.get(dep)!.dependsOn;
    }
  }
  const eligible = input.jobs.filter((j) => !excluded.has(j.id));

  let current = ctx.emptyState();
  ctx.recreate(current, eligible, 0);
  let best = current;
  let iterations = 0;
  const budget = input.limits.timeMs;
  while (iterations < (input.limits.iterations ?? Infinity) && current.where.size > 0) {
    const elapsed = Date.now() - started;
    if (elapsed >= budget) break;
    iterations++;
    const candidate = current.clone();
    if (!ctx.ruin(candidate)) continue;
    ctx.recreate(candidate, eligible.filter((j) => !candidate.where.has(j.id)), 1);
    const cost = ctx.cost(candidate, eligible);
    // Accept slightly worse solutions early on, to get out of local optima.
    const tolerance = 0.01 * (1 - elapsed / budget);
    if (cost < ctx.cost(current, eligible) * (1 + tolerance)) current = candidate;
    if (cost < ctx.cost(best, eligible)) best = candidate;
  }

  for (const [jobId, reason] of excluded) unplanned.push({ jobId, reason });
  for (const job of eligible) {
    if (best.where.has(job.id)) continue;
    const depMissing = job.dependsOn !== undefined && !best.where.has(job.dependsOn);
    unplanned.push({ jobId: job.id, reason: depMissing ? 'DEPENDENCY' : 'NO_TIME' });
  }
  const routes: PlannedRoute[] = [];
  for (const installer of input.installers) {
    for (const date of input.days) {
      const sim = best.sims.get(key(installer.id, date))!;
      if (sim.route.jobIds.length > 0) routes.push(sim.route);
    }
  }
  return { routes, unplanned, cost: ctx.cost(best, eligible), iterations };
}

const key = (installerId: string, date: string) => `${installerId}|${date}`;

class State {
  constructor(
    /** Job ids in order, per installer and day. */
    readonly routes: Map<string, string[]>,
    readonly sims: Map<string, DaySimulation>,
    /** Van contents at the start of each installer's day. */
    readonly starts: Map<string, Quantities>,
    readonly where: Map<string, string>,
    readonly installerCost: Map<string, number>,
  ) {}

  clone() {
    return new State(new Map(this.routes), new Map(this.sims), new Map(this.starts), new Map(this.where), new Map(this.installerCost));
  }
}

class Context {
  readonly jobs: Map<string, SolverJob>;
  readonly dependents = new Map<string, string[]>();
  private readonly random: () => number;
  private readonly horizonEnd: string;

  constructor(private readonly input: SolverInput) {
    this.jobs = new Map(input.jobs.map((j) => [j.id, j]));
    for (const job of input.jobs) {
      if (job.dependsOn) this.dependents.set(job.dependsOn, [...(this.dependents.get(job.dependsOn) ?? []), job.id]);
    }
    this.random = mulberry32(input.seed ?? 1);
    const last = new Date(`${input.days.at(-1) ?? '1970-01-01'}T00:00:00Z`);
    last.setUTCDate(last.getUTCDate() + 1);
    this.horizonEnd = last.toISOString().slice(0, 10);
  }

  emptyState(): State {
    const state = new State(new Map(), new Map(), new Map(), new Map(), new Map());
    for (const installer of this.input.installers) {
      for (const date of this.input.days) state.routes.set(key(installer.id, date), []);
      this.simulateInstaller(state, installer);
    }
    return state;
  }

  /** Re-simulates all of an installer's days (van contents carry over). False when a day no longer works. */
  simulateInstaller(state: State, installer: SolverInstaller): boolean {
    let inventory = installer.stock;
    let total = 0;
    for (const date of this.input.days) {
      const k = key(installer.id, date);
      const sim = simulateDay(this.input, this.jobs, installer, date, state.routes.get(k)!, inventory);
      if (!sim) return false;
      state.starts.set(k, inventory);
      state.sims.set(k, sim);
      inventory = sim.route.endInventory;
      total += sim.cost;
    }
    state.installerCost.set(installer.id, total);
    return true;
  }

  unplannedCost(job: SolverJob) {
    const lateAfterPeriod = Math.max(0, daysBetween(this.horizonEnd, job.deadline));
    return this.input.costs.unplannedSeconds + lateAfterPeriod * job.weight * this.input.costs.lateDaySeconds;
  }

  cost(state: State, eligible: SolverJob[]) {
    let total = 0;
    for (const c of state.installerCost.values()) total += c;
    for (const job of eligible) if (!state.where.has(job.id)) total += this.unplannedCost(job);
    return total;
  }

  /** Inserts the jobs, most pressing first, each at its cheapest feasible place. */
  recreate(state: State, jobs: SolverJob[], noise: number) {
    const first = this.input.days[0];
    const priority = new Map(jobs.map((j) => [j.id, daysBetween(j.deadline, first) - j.weight + noise * 3 * this.random()]));
    let pending = [...jobs].sort((a, b) => priority.get(a.id)! - priority.get(b.id)!);
    let progress = true;
    while (pending.length > 0 && progress) {
      progress = false;
      const waiting: SolverJob[] = [];
      for (const job of pending) {
        if (job.dependsOn && !state.where.has(job.dependsOn)) {
          waiting.push(job);
          continue;
        }
        if (this.insert(state, job)) progress = true;
      }
      pending = waiting;
    }
  }

  private insert(state: State, job: SolverJob): boolean {
    const candidates: { installer: SolverInstaller; k: string; route: string[]; delta: number }[] = [];
    const dep = job.dependsOn ? state.where.get(job.dependsOn) : undefined;
    const depDate = dep?.split('|')[1];
    for (const installer of this.input.installers) {
      for (const date of this.input.days) {
        if (!installer.availability[date]) continue;
        if (job.earliestDate && date < job.earliestDate) continue;
        if (!allowsDate(job.restriction, date)) continue;
        if (depDate && depDate > date) continue;
        const k = key(installer.id, date);
        const route = state.routes.get(k)!;
        let from = 0;
        if (depDate === date) {
          if (dep !== k) continue; // same day, other van: no guarantee it's done first
          from = route.indexOf(job.dependsOn!) + 1;
        }
        const before = state.sims.get(k)!.cost;
        for (let pos = from; pos <= route.length; pos++) {
          const next = [...route.slice(0, pos), job.id, ...route.slice(pos)];
          const sim = simulateDay(this.input, this.jobs, installer, date, next, state.starts.get(k)!);
          if (sim) candidates.push({ installer, k, route: next, delta: sim.cost - before });
        }
      }
    }
    candidates.sort((a, b) => a.delta - b.delta);
    const limit = this.unplannedCost(job);
    // The day-only estimate ignores later days; confirm on the installer's whole period.
    for (const c of candidates.slice(0, 5)) {
      if (c.delta >= limit) break;
      const previous = state.routes.get(c.k)!;
      const previousCost = state.installerCost.get(c.installer.id)!;
      state.routes.set(c.k, c.route);
      if (this.simulateInstaller(state, c.installer) && state.installerCost.get(c.installer.id)! - previousCost < limit) {
        state.where.set(job.id, c.k);
        return true;
      }
      state.routes.set(c.k, previous);
      this.simulateInstaller(state, c.installer);
    }
    return false;
  }

  /** Removes a few related jobs (and what depends on them). False if the result doesn't work. */
  ruin(state: State): boolean {
    const assigned = [...state.where.keys()];
    const max = Math.min(assigned.length, Math.max(3, Math.min(20, Math.ceil(assigned.length * 0.15))));
    const count = 1 + Math.floor(this.random() * max);
    let chosen: string[];
    const strategy = this.random();
    if (strategy < 0.4) {
      chosen = shuffle(assigned, this.random).slice(0, count);
    } else if (strategy < 0.8) {
      // Jobs close to a random one: lets the search swap work between vans and days.
      const seed = this.jobs.get(assigned[Math.floor(this.random() * assigned.length)])!;
      const d = this.input.durations;
      chosen = [...assigned].sort((a, b) => d[seed.point][this.jobs.get(a)!.point] - d[seed.point][this.jobs.get(b)!.point]).slice(0, count);
    } else {
      const routes = [...new Set(state.where.values())];
      const k = routes[Math.floor(this.random() * routes.length)];
      chosen = [...state.routes.get(k)!];
    }

    const removed = new Set<string>();
    const remove = (id: string) => {
      if (removed.has(id) || !state.where.has(id)) return;
      removed.add(id);
      for (const dependent of this.dependents.get(id) ?? []) remove(dependent);
    };
    chosen.forEach(remove);
    const touched = new Set<string>();
    for (const id of removed) {
      const k = state.where.get(id)!;
      state.routes.set(k, state.routes.get(k)!.filter((j) => j !== id));
      state.where.delete(id);
      touched.add(k.split('|')[0]);
    }
    return this.input.installers.filter((i) => touched.has(i.id)).every((i) => this.simulateInstaller(state, i));
  }
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Small seeded PRNG, so a run can be reproduced. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
