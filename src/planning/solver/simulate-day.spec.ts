import { describe, expect, it } from 'vitest';
import { simulateDay } from './simulate-day.js';
import type { SolverInput, SolverInstaller, SolverJob } from './types.js';

// Points on a straight road, one kilometre (60 s) apart: 0 is the home base, 10 the warehouse.
const POINTS = 12;
const durations = Array.from({ length: POINTS }, (_, a) => Array.from({ length: POINTS }, (_, b) => Math.abs(a - b) * 60));
const distances = durations.map((row) => row.map((s) => (s / 60) * 1000));
const H = 3600;
const DATE = '2026-12-07';

const installer = (over: Partial<SolverInstaller> = {}): SolverInstaller => ({
  id: 'ann',
  home: 0,
  capacityLiters: 100,
  maxPayloadKg: 100,
  stock: {},
  availability: { [DATE]: { start: 8 * H, end: 10 * H } },
  ...over,
});

const job = (id: string, point: number, over: Partial<SolverJob> = {}): SolverJob => ({
  id,
  projectId: `p${point}`,
  point,
  deadline: '2026-12-31',
  weight: 1,
  serviceSeconds: 45 * 60,
  out: {},
  in: {},
  ...over,
});

const input: SolverInput = {
  days: [DATE],
  installers: [],
  warehouses: [{ id: 'depot', point: 10 }],
  jobs: [],
  items: { block: { volumeLiters: 10, weightKg: 25 } },
  durations,
  distances,
  costs: { lateDaySeconds: 4 * H, unplannedSeconds: H, warehouseStopSeconds: 15 * 60 },
  limits: { timeMs: 1000 },
};

const simulate = (jobs: SolverJob[], who = installer(), lenient = true) =>
  simulateDay(input, new Map(jobs.map((j) => [j.id, j])), who, DATE, jobs.map((j) => j.id), {}, { lenient });

describe('simulateDay', () => {
  const day = [job('a', 1), job('b', 2), job('c', 3)];

  it('refuses a day past the working hours, unless lenient', () => {
    expect(simulate(day, installer(), false)).toBeNull();

    const sim = simulate(day)!;
    // 3 × 45 min work + 6 min driving, from 08:00: home at 10:21, 21 minutes late.
    expect(sim.route.stops.map((s) => (s.type === 'JOB' ? s.jobIds.join('+') : s.type))).toEqual(['START', 'a', 'b', 'c', 'END']);
    expect(sim.route.stops.at(-1)!.arrival).toBe(10 * H + 21 * 60);
    expect(sim.issues).toEqual([{ code: 'DAY_TOO_LONG', minutesLate: 21 }]);
  });

  it('loads what does not fit anyway, and says by how much', () => {
    const heavy = job('heavy', 2, { out: { block: 6 } }); // 60 l, 150 kg in a van for 100 kg
    expect(simulate([heavy], installer({ availability: { [DATE]: { start: 8 * H, end: 18 * H } } }), false)).toBeNull();

    const sim = simulate([heavy], installer({ availability: { [DATE]: { start: 8 * H, end: 18 * H } } }))!;
    expect(sim.route.stops.map((s) => s.type)).toEqual(['START', 'WAREHOUSE', 'JOB', 'END']);
    expect(sim.route.stops[1].loads).toEqual({ block: 6 });
    expect(sim.issues).toEqual([{ code: 'VAN_OVER_CAPACITY', excessLiters: 0, excessKg: 50 }]);
  });

  it('reports nothing for a day that works, as the strict mode plans it', () => {
    const strict = simulate([job('a', 1)], installer(), false)!;
    const lenient = simulate([job('a', 1)])!;
    expect(lenient.route).toEqual(strict.route);
    expect(lenient.issues).toEqual([]);
  });

  it('waits for a restricted job to open, and refuses it when its window has passed unless lenient', () => {
    const long = installer({ availability: { [DATE]: { start: 8 * H, end: 18 * H } } });
    // Monday afternoon only: arrives at 08:01, works from 12:00.
    const afternoon = job('a', 1, { restriction: [{ weekdays: [1], start: 12 * H, end: 24 * H }] });
    const sim = simulate([afternoon], long, false)!;
    expect(sim.route.stops[1].arrival).toBe(12 * H);
    expect(sim.issues).toEqual([]);

    // Mornings until 09:00: the second job can't finish in time.
    const morning = { restriction: [{ weekdays: [1, 2, 3, 4, 5], start: 0, end: 9 * H }] };
    const day = [job('a', 1, morning), job('b', 2, morning)];
    expect(simulate(day, long, false)).toBeNull();
    expect(simulate(day, long)!.issues).toEqual([{ code: 'RESTRICTION', jobId: 'b' }]);

    // Not on Mondays at all.
    expect(simulate([job('c', 3, { restriction: [{ weekdays: [2], start: 0, end: 24 * H }] })], long)!.issues).toEqual([{ code: 'RESTRICTION', jobId: 'c' }]);
  });
});
