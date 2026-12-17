import { describe, expect, it } from 'vitest';
import { solve } from './solver.js';
import type { SolverInput, SolverInstaller, SolverJob } from './types.js';

// Points on a straight road, one kilometre (60 s) apart: 0 is the home base, 10 the warehouse.
const POINTS = 12;
const durations = Array.from({ length: POINTS }, (_, a) => Array.from({ length: POINTS }, (_, b) => Math.abs(a - b) * 60));
const distances = durations.map((row) => row.map((s) => (s / 60) * 1000));
const HOME = 0;
const WAREHOUSE = 10;
const H = 3600;

const installer = (over: Partial<SolverInstaller> = {}): SolverInstaller => ({
  id: 'ann',
  home: HOME,
  capacityLiters: 1000,
  maxPayloadKg: 1000,
  stock: {},
  availability: { '2026-12-07': { start: 8 * H, end: 16 * H }, '2026-12-08': { start: 8 * H, end: 16 * H } },
  ...over,
});

const job = (id: string, point: number, over: Partial<SolverJob> = {}): SolverJob => ({
  id,
  projectId: `p${point}`,
  point,
  deadline: '2026-12-31',
  weight: 2,
  serviceSeconds: 30 * 60,
  out: {},
  in: {},
  ...over,
});

const run = (over: Partial<SolverInput>) =>
  solve({
    days: ['2026-12-07', '2026-12-08'],
    installers: [installer()],
    warehouses: [{ id: 'depot', point: WAREHOUSE }],
    jobs: [],
    items: { panel: { volumeLiters: 30, weightKg: 4 }, block: { volumeLiters: 10, weightKg: 25 } },
    durations,
    distances,
    costs: { lateDaySeconds: 4 * H, unplannedSeconds: H, warehouseStopSeconds: 15 * 60 },
    limits: { timeMs: 2000, iterations: 300 },
    seed: 7,
    ...over,
  });

const summary = (r: ReturnType<typeof solve>) =>
  r.routes.map((route) => `${route.installerId} ${route.date}: ${route.stops.map((s) => (s.type === 'JOB' ? s.jobIds.join('+') : s.type)).join(' ')}`);

describe('solve', () => {
  it('visits the jobs in driving order and comes back home', () => {
    const result = run({ jobs: [job('c', 3), job('a', 1), job('b', 2)] });
    expect(summary(result)).toEqual(['ann 2026-12-07: START a b c END']);
    const [route] = result.routes;
    expect(route.driveSeconds).toBe(6 * 60);
    expect(route.distanceMeters).toBe(6000);
    expect(route.stops.map((s) => [s.arrival / 60, s.departure / 60])).toEqual([
      [480, 480],
      [481, 511],
      [512, 542],
      [543, 573],
      [576, 576],
    ]);
    expect(result.unplanned).toEqual([]);
  });

  it('makes one stop for jobs at the same project', () => {
    const result = run({ jobs: [job('a', 2), job('b', 2), job('c', 4)] });
    expect(result.routes[0].stops.filter((s) => s.type === 'JOB').map((s) => s.jobIds.sort().join('+')).sort()).toEqual(['a+b', 'c']);
  });

  it('respects working hours and does the most urgent work first', () => {
    // 3 hours of work per job: two fit in a day.
    const long = { serviceSeconds: 3 * H };
    const result = run({
      jobs: [
        job('later', 1, { ...long, deadline: '2026-12-20' }),
        job('soon', 2, { ...long, deadline: '2026-12-07' }),
        job('also-soon', 3, { ...long, deadline: '2026-12-07', weight: 4 }),
      ],
    });
    const byDay = Object.fromEntries(result.routes.map((r) => [r.date, r.jobIds.sort()]));
    expect(byDay).toEqual({ '2026-12-07': ['also-soon', 'soon'], '2026-12-08': ['later'] });
  });

  it('leaves work out when there is no time, and says why', () => {
    const result = run({
      days: ['2026-12-07'],
      jobs: [job('a', 1, { serviceSeconds: 7 * H }), job('b', 2, { serviceSeconds: 7 * H }), job('huge', 3, { out: { panel: 100 } })],
    });
    expect(result.routes.flatMap((r) => r.jobIds)).toHaveLength(1);
    expect(result.unplanned).toContainEqual({ jobId: 'huge', reason: 'DOES_NOT_FIT' });
    expect(result.unplanned.filter((u) => u.reason === 'NO_TIME')).toHaveLength(1);
  });

  it('loads at the warehouse when the van lacks materials, and reloads when it is full', () => {
    // Room for two panels at a time (70 l); three installs.
    const result = run({
      days: ['2026-12-07'],
      installers: [installer({ capacityLiters: 70 })],
      jobs: [job('a', 7, { out: { panel: 1 } }), job('b', 8, { out: { panel: 1 } }), job('c', 9, { out: { panel: 1 } })],
    });
    const stops = result.routes[0].stops;
    expect(stops.filter((s) => s.type === 'WAREHOUSE').map((s) => s.loads)).toEqual([{ panel: 2 }, { panel: 1 }]);
    expect(stops[1].type).toBe('WAREHOUSE'); // nothing in the van to start with
    expect(result.routes[0].endInventory).toEqual({});
  });

  it('uses what is already in the van', () => {
    const result = run({ installers: [installer({ stock: { block: 4 } })], jobs: [job('a', 2, { out: { block: 4 } })] });
    expect(summary(result)).toEqual(['ann 2026-12-07: START a END']);
  });

  it('brings materials back and unloads them when the van gets full', () => {
    // Each removal brings back 4 blocks (40 l); the van holds 60 l.
    const result = run({
      days: ['2026-12-07'],
      installers: [installer({ capacityLiters: 60 })],
      jobs: [job('r1', 2, { in: { block: 4 } }), job('r2', 3, { in: { block: 4 } })],
    });
    const stops = result.routes[0].stops;
    expect(stops.map((s) => s.type)).toEqual(['START', 'JOB', 'WAREHOUSE', 'JOB', 'END']);
    expect(stops[2].loads).toEqual({ block: -4 });
    expect(result.routes[0].endInventory).toEqual({ block: 4 });
  });

  it('carries the van contents over to the next day', () => {
    const result = run({
      installers: [installer({ stock: { block: 4 } })],
      jobs: [job('mon', 1, { out: { block: 4 }, deadline: '2026-12-07' }), job('tue', 1, { out: { block: 4 }, earliestDate: '2026-12-08' })],
    });
    // Monday uses the 4 blocks in the van; Tuesday needs a warehouse visit.
    expect(summary(result)).toEqual(['ann 2026-12-07: START mon END', 'ann 2026-12-08: START WAREHOUSE tue END']);
  });

  it('plans a dependent job after the job it depends on', () => {
    const result = run({
      installers: [installer(), installer({ id: 'bob' })],
      jobs: [job('sticker', 2, { dependsOn: 'install', serviceSeconds: 600 }), job('install', 5, { projectId: 'p2', point: 2 })],
    });
    const order = result.routes.flatMap((r) => r.jobIds.map((j) => `${r.date} ${r.installerId} ${j}`));
    const install = order.findIndex((o) => o.endsWith('install'));
    const sticker = order.findIndex((o) => o.endsWith('sticker'));
    expect(install).toBeGreaterThanOrEqual(0);
    expect(sticker).toBeGreaterThan(install);
    const [i, s] = [order[install].split(' '), order[sticker].split(' ')];
    expect(i[0] < s[0] || i[1] === s[1]).toBe(true);
  });

  it("doesn't plan a job whose dependency can't be planned", () => {
    const result = run({ jobs: [job('big', 2, { out: { panel: 50 } }), job('after', 2, { dependsOn: 'big' })] });
    expect(result.unplanned).toEqual(
      expect.arrayContaining([
        { jobId: 'big', reason: 'DOES_NOT_FIT' },
        { jobId: 'after', reason: 'DEPENDENCY' },
      ]),
    );
  });

  it('spreads work over vans to cut driving', () => {
    // Two clusters at opposite ends; Bob lives at the far end.
    const result = run({
      days: ['2026-12-07'],
      installers: [installer(), installer({ id: 'bob', home: 11 })],
      jobs: [job('near-a', 1), job('near-b', 2), job('far-a', 10), job('far-b', 11, { projectId: 'p11b' })],
    });
    const of = (id: string) => result.routes.find((r) => r.installerId === id)!.jobIds.sort();
    expect(of('ann')).toEqual(['near-a', 'near-b']);
    expect(of('bob')).toEqual(['far-a', 'far-b']);
  });

  it('keeps to the planning restriction of each job', () => {
    const result = run({
      jobs: [
        job('tuesday', 1, { restriction: [{ weekdays: [2], start: 0, end: 24 * H }] }),
        job('afternoon', 2, { restriction: [{ weekdays: [1, 2, 3, 4, 5], start: 12 * H, end: 24 * H }] }),
        job('sunday', 3, { restriction: [{ weekdays: [7], start: 0, end: 24 * H }] }),
      ],
    });
    const stopOf = (id: string) => {
      const route = result.routes.find((r) => r.jobIds.includes(id))!;
      return { date: route.date, stop: route.stops.find((s) => s.jobIds.includes(id))! };
    };
    expect(stopOf('tuesday').date).toBe('2026-12-08');
    expect(stopOf('afternoon').stop.arrival).toBeGreaterThanOrEqual(12 * H);
    expect(result.unplanned).toEqual([{ jobId: 'sunday', reason: 'RESTRICTION' }]);
  });
});
