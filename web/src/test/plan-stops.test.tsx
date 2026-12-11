import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DayPlan, JobDetail } from '../api/types';
import { lateJobs, overrun, stones } from '../components/plan';
import { addDays, isoWeek, mondayOf, today } from '../dates';
import { PlanningPage } from '../pages/PlanningPage';
import { PlanStops } from '../components/PlanStops';
import { messages } from '../i18n/messages';
import { fakeApi, renderApp } from './render';

// Leaflet does not draw in jsdom; the route minimaps are tested in route-minimap.test.tsx.
vi.mock('../components/MapView', () => ({ MapView: () => <div data-testid="map" /> }));

const plan: DayPlan = {
  id: 'p1',
  date: '2026-12-08',
  status: 'PUBLISHED',
  installerId: 'i1',
  installerName: 'Tom Claes',
  licensePlate: '1-ABC-123',
  totalDriveSeconds: 1800,
  totalDistanceMeters: 25_000,
  stops: [
    { id: 's0', sequence: 0, type: 'START', plannedArrival: '2026-12-08T07:00:00Z', plannedDeparture: '2026-12-08T07:00:00Z', driveSecondsFromPrevious: 0, distanceMetersFromPrevious: 0, projectId: null, project: null, warehouse: null, jobs: [], loads: [] },
    {
      id: 's1', sequence: 1, type: 'WAREHOUSE', plannedArrival: '2026-12-08T07:20:00Z', plannedDeparture: '2026-12-08T07:35:00Z', driveSecondsFromPrevious: 1200, distanceMetersFromPrevious: 15_000,
      projectId: null, project: null, warehouse: { name: 'Depot Gent', location: { lat: 51, lng: 3.7 } }, jobs: [],
      loads: [{ itemId: 'b', sku: 'BLOCK', name: 'Betonblok', unit: 'st', quantity: 4 }, { itemId: 'p', sku: 'P', name: 'Paneel', unit: 'st', quantity: -1 }],
    },
    {
      id: 's2', sequence: 2, type: 'JOB', plannedArrival: '2026-12-08T07:45:00Z', plannedDeparture: '2026-12-08T08:30:00Z', driveSecondsFromPrevious: 600, distanceMetersFromPrevious: 10_000,
      projectId: 'pr1', project: { street: 'Kerkstraat', houseNumber: '1', box: null, postalCode: '9000', city: 'Gent', accessNotes: 'Sleutel bij buren', immoCompany: 'Immo A', location: { lat: 51.04, lng: 3.7 } }, warehouse: null,
      jobs: [{ id: 'j1', typeId: 't1', statusId: 'st1', phase: 'PLANNED', deadline: '2026-12-10', estimatedMinutes: 45, description: null }], loads: [],
    },
  ],
};

describe('day plan timeline', () => {
  it('shows times, drives, loads and the job stop with its address', async () => {
    fakeApi({ 'GET /api/auth/me': [401, {}], 'GET /api/config': [200, { lists: {}, settings: {} }] });
    renderApp(<PlanStops plan={plan} showNavigation />);
    expect(await screen.findByText(/Depot Gent/)).toBeInTheDocument();
    expect(screen.getByText(/Laden 4 st Betonblok/)).toBeInTheDocument();
    expect(screen.getByText(/Lossen 1 st Paneel/)).toBeInTheDocument();
    expect(screen.getByText('Kerkstraat 1, 9000 Gent')).toBeInTheDocument();
    expect(screen.getByText('Sleutel bij buren')).toBeInTheDocument();
    expect(screen.getByText(/08:45 – 09:30/)).toBeInTheDocument(); // Brussels time
    expect(screen.getByText(/Vertrek thuis/)).toBeInTheDocument();
    expect(screen.getByText(/20 min rijden · 15.0 km/)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Navigeren' })).toHaveLength(2);
  });
});

describe('translations', () => {
  it('has every text in Dutch and French', () => {
    for (const locale of ['nl', 'fr'] as const) {
      for (const [key, text] of Object.entries(messages[locale])) expect(text, `${locale} ${key}`).not.toBe('');
      expect(Object.keys(messages[locale]).sort()).toEqual(Object.keys(messages.en).sort());
    }
  });
});

describe('dates', () => {
  it('numbers the weeks as ISO 8601 does', () => {
    expect(isoWeek('2026-12-07')).toBe(50);
    expect(isoWeek('2026-01-01')).toBe(1); // a Thursday
    expect(isoWeek('2027-01-01')).toBe(53); // a Friday: still the last week of 2026
    expect(isoWeek('2024-12-30')).toBe(1); // Monday of week 1 of 2025
  });
});

describe('planning helpers', () => {
  it('flags late jobs, a too long day and counts the stones of the jobs', () => {
    const late = { ...plan, date: '2026-12-11' };
    expect(lateJobs(late).map((l) => l.job.id)).toEqual(['j1']);
    expect(lateJobs(plan)).toEqual([]);
    // Back at the last stop at 09:30 Brussels time; the Tuesday ends at 09:00.
    expect(overrun(plan, [{ weekday: 2, startTime: '07:00', endTime: '09:00' }])).toBe(30);
    expect(overrun(plan, [{ weekday: 2, startTime: '07:00', endTime: '17:00' }])).toBe(0);
    expect(overrun(plan, [{ weekday: 3, startTime: '07:00', endTime: '09:00' }])).toBe(0);
    const detail = { items: [{ itemId: 'b', direction: 'OUT', quantity: 4 }, { itemId: 'p', direction: 'OUT', quantity: 1 }, { itemId: 'b', direction: 'IN', quantity: 2 }] } as JobDetail;
    expect(stones(plan, new Map([['j1', detail]]), new Set(['b']))).toEqual({ out: 4, back: 2, complete: true });
    expect(stones(plan, new Map(), new Set(['b']))).toEqual({ out: 0, back: 0, complete: false });
  });
});

describe('planning page', () => {
  it('shows the day per installer with its state, stones and warnings, and publishes a draft', async () => {
    const day = today();
    const at = (time: string) => `${day}T${time}:00Z`;
    const draft: DayPlan = {
      ...plan,
      date: day,
      status: 'DRAFT',
      stops: [
        { ...plan.stops[0], plannedArrival: at('06:00'), plannedDeparture: at('06:00') },
        { ...plan.stops[1], plannedArrival: at('06:20'), plannedDeparture: at('06:35') },
        { ...plan.stops[2], plannedArrival: at('06:45'), plannedDeparture: at('07:30'), jobs: [{ ...plan.stops[2].jobs[0], deadline: addDays(day, -1) }] },
        { ...plan.stops[0], id: 's3', sequence: 3, type: 'END', plannedArrival: at('17:00'), plannedDeparture: at('17:00'), driveSecondsFromPrevious: 900, distanceMetersFromPrevious: 9000 },
      ],
    };
    const calls = fakeApi({
      'GET /api/auth/me': [401, {}],
      'GET /api/config': [200, { lists: { 'item-categories': [{ id: 'cat', code: 'FOUNDATION', label: { nl: 'Fundering', fr: 'F', en: 'F' }, sortOrder: 0, active: true }] }, settings: {} }],
      'GET /api/planning/changes': [200, []],
      'GET /api/items': [200, [{ id: 'b', sku: 'BLOCK', name: 'Betonblok' }]],
      'GET /api/day-plans': [200, [draft]],
      'GET /api/jobs': [200, { items: [{ id: 'j9', projectId: 'pr9', typeId: 't1', effect: 'INSTALL', urgencyId: 'u1', deadline: addDays(day, -2), estimatedMinutes: 30, description: null, address: { street: 'Veldstraat', houseNumber: '9', box: null, postalCode: '9000', city: 'Gent' }, location: null }], nextCursor: null }],
      'GET /api/jobs/j1': [200, { id: 'j1', items: [{ itemId: 'b', sku: 'BLOCK', name: 'Betonblok', kind: 'MATERIAL', direction: 'OUT', quantity: 4 }], photos: [], history: [] }],
      'GET /api/installers/i1/work-schedule': [200, [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, startTime: '07:00', endTime: '16:00' }))],
      'POST /api/day-plans/p1/publish': [200, {}],
    });
    renderApp(<PlanningPage />);
    expect(await screen.findByText('Tom Claes')).toBeInTheDocument();
    expect(screen.getByText('Concept')).toBeInTheDocument();
    expect(await screen.findByText(/4 stenen/)).toBeInTheDocument();
    expect(await screen.findByText(/Dag te lang/)).toBeInTheDocument();
    expect(screen.getByText(/Kerkstraat 1, Gent: na de deadline/)).toBeInTheDocument();
    expect(screen.getByText('Veldstraat 9, 9000 Gent')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Dag optimaliseren/ })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Publiceren' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/day-plans/p1/publish')).toBe(true));
  });

  const config = { lists: { 'item-categories': [{ id: 'cat', code: 'FOUNDATION', label: { nl: 'Fundering', fr: 'F', en: 'F' }, sortOrder: 0, active: true }] }, settings: {} };
  const onDay = (p: DayPlan, day: string, extra: Partial<DayPlan> = {}): DayPlan => ({
    ...p,
    ...extra,
    date: day,
    stops: p.stops.map((s) => ({ ...s, plannedArrival: s.plannedArrival.replace('2026-12-08', day), plannedDeparture: s.plannedDeparture.replace('2026-12-08', day) })),
  });

  it('shows the week per installer and day, and opens the day on a click', async () => {
    const monday = mondayOf(today());
    const wednesday = addDays(monday, 2);
    const calls = fakeApi({
      'GET /api/auth/me': [401, {}],
      'GET /api/config': [200, config],
      'GET /api/planning/changes': [200, []],
      'GET /api/items': [200, [{ id: 'b', sku: 'BLOCK', name: 'Betonblok' }]],
      'GET /api/day-plans': [200, [onDay(plan, monday), onDay(plan, wednesday, { id: 'p2', status: 'DRAFT', installerId: 'i2', installerName: 'An Peeters' })]],
      'GET /api/jobs': [200, { items: [], nextCursor: null }],
      'GET /api/jobs/j1': [200, { id: 'j1', items: [{ itemId: 'b', sku: 'BLOCK', name: 'Betonblok', kind: 'MATERIAL', direction: 'OUT', quantity: 3 }], photos: [], history: [] }],
      'GET /api/installers/i1/work-schedule': [200, []],
      'GET /api/installers/i2/work-schedule': [200, []],
    });
    renderApp(<PlanningPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Week' }));

    const grid = await screen.findByRole('table', { name: 'Week per plaatser' });
    expect(within(grid).getByText('Tom Claes')).toBeInTheDocument();
    expect(within(grid).getByText('An Peeters')).toBeInTheDocument();
    expect(within(grid).getByText('Gepubliceerd')).toBeInTheDocument();
    expect(within(grid).getByText('Concept')).toBeInTheDocument();
    expect(within(grid).getAllByText(/1 stops/)).toHaveLength(2);
    expect(await within(grid).findAllByText(/3 stenen/)).toHaveLength(2);
    expect(within(grid).getAllByRole('columnheader')).toHaveLength(6); // installer + Monday to Friday
    expect(screen.getByText(new RegExp(`Week ${isoWeek(monday)}`))).toBeInTheDocument();

    await userEvent.click(within(grid).getByRole('button', { name: /Dag van An Peeters op/ }));
    // The fake answers every range with both plans; what matters is the timeline being back, for that day.
    expect((await screen.findAllByRole('button', { name: 'Kerkstraat 1, 9000 Gent' })).length).toBeGreaterThan(0);
    expect(screen.getByText(/📅/).textContent).toContain(new Intl.DateTimeFormat('nl-BE', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${wednesday}T00:00:00Z`)));
    expect(screen.queryByRole('table', { name: 'Week per plaatser' })).not.toBeInTheDocument();
    expect(calls.filter((c) => c.path === '/api/day-plans').length).toBeGreaterThanOrEqual(2);
  });

  it('opens the details of a visit in a side panel', async () => {
    const day = today();
    fakeApi({
      'GET /api/auth/me': [401, {}],
      'GET /api/config': [
        200,
        {
          lists: {
            'job-types': [{ id: 't1', code: 'INSTALL', label: { nl: 'Bord plaatsen', fr: 'P', en: 'P' }, sortOrder: 0, active: true, effect: 'INSTALL' }],
            'job-statuses': [{ id: 'st1', code: 'PLANNED', label: { nl: 'Ingepland', fr: 'P', en: 'P' }, sortOrder: 0, active: true, color: '#00f' }],
          },
          settings: {},
        },
      ],
      'GET /api/day-plans': [200, [onDay(plan, day)]],
      'GET /api/jobs': [200, { items: [], nextCursor: null }],
      'GET /api/jobs/j1': [200, { id: 'j1', items: [{ itemId: 'b', sku: 'BLOCK', name: 'Betonblok', kind: 'MATERIAL', direction: 'OUT', quantity: 4 }, { itemId: 'p', sku: 'P', name: 'Paneel', kind: 'MATERIAL', direction: 'IN', quantity: 1 }], photos: [], history: [] }],
      'GET /api/installers/i1/work-schedule': [200, []],
    });
    renderApp(<PlanningPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Kerkstraat 1, 9000 Gent' }));

    const panel = screen.getByRole('complementary', { name: 'Bezoek' });
    expect(within(panel).getByRole('heading', { name: 'Kerkstraat 1, 9000 Gent' })).toBeInTheDocument();
    expect(within(panel).getByText('Immo A')).toBeInTheDocument();
    expect(within(panel).getByText('Bord plaatsen')).toBeInTheDocument();
    expect(within(panel).getByText('Ingepland')).toBeInTheDocument();
    expect(within(panel).getByText(/08:45 – 09:30 \(45 min\)/)).toBeInTheDocument();
    expect(await within(panel).findByText('Meenemen: 4 × Betonblok')).toBeInTheDocument();
    expect(within(panel).getByText('Terugbrengen: 1 × Paneel')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Taak openen' })).toHaveAttribute('href', '/jobs/j1');
    expect(within(panel).getByRole('link', { name: 'Project openen' })).toHaveAttribute('href', '/projects/pr1');

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('complementary', { name: 'Bezoek' })).not.toBeInTheDocument();
  });

  it('makes a planning and lists what could not be planned, with the reason', async () => {
    const calls = fakeApi({
      'GET /api/auth/me': [401, {}],
      'GET /api/config': [200, { lists: {}, settings: {} }],
      'GET /api/planning/changes': [200, []],
      'GET /api/day-plans': [200, []],
      'GET /api/jobs': [200, { items: [{ id: 'j9', projectId: 'pr9', typeId: 't1', effect: 'INSTALL', urgencyId: 'u1', deadline: '2030-01-01', estimatedMinutes: 30, description: null, address: { street: 'Veldstraat', houseNumber: '9', box: null, postalCode: '9000', city: 'Gent' }, location: null }], nextCursor: null }],
      'POST /api/planning/runs': [201, { travelTimes: 'ROAD', plans: [{ id: 'p2', installerId: 'i1', date: '2030-01-01', jobCount: 3 }], unplanned: [{ jobId: 'j9', reason: 'NO_LOCATION' }] }],
    });
    renderApp(<PlanningPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Planning maken/ }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Planning maken' }));
    expect(await screen.findByText('1 dagplanningen met 3 taken.')).toBeInTheDocument();
    expect(screen.getByText('Niet gepland (1)')).toBeInTheDocument();
    expect(screen.getByText(/het project heeft geen locatie/)).toBeInTheDocument();
    expect(calls.find((c) => c.path === '/api/planning/runs')?.body).toMatchObject({ from: expect.any(String), to: expect.any(String) });
  });
});
