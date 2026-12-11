import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminUser, DayPlan } from '../api/types';
import { availability, HIDDEN_INSTALLERS_KEY } from '../components/installers';
import { addDays, mondayOf, today } from '../dates';
import { PlanningPage } from '../pages/PlanningPage';
import { fakeApi, renderApp } from './render';

// Leaflet does not draw in jsdom; the route minimaps are tested in route-minimap.test.tsx.
vi.mock('../components/MapView', () => ({ MapView: () => <div data-testid="map" /> }));

const user = (id: string, firstName: string, lastName: string): AdminUser => ({
  id,
  email: `${id}@example.test`,
  firstName,
  lastName,
  phone: null,
  role: 'INSTALLER',
  locale: 'nl',
  immoCompanyId: null,
  active: true,
  hasPassword: true,
  createdAt: '2026-01-01T00:00:00Z',
});

/** A plan with one visit, at 08:00–09:00 UTC on `date`. */
const planOf = (id: string, installerId: string, installerName: string, date: string, status: DayPlan['status'] = 'PUBLISHED'): DayPlan => ({
  id,
  date,
  status,
  installerId,
  installerName,
  licensePlate: `PLATE-${installerId}`,
  totalDriveSeconds: 600,
  totalDistanceMeters: 5000,
  stops: [
    { id: `${id}-s0`, sequence: 0, type: 'START', plannedArrival: `${date}T07:30:00Z`, plannedDeparture: `${date}T07:30:00Z`, driveSecondsFromPrevious: 0, distanceMetersFromPrevious: 0, projectId: null, project: null, warehouse: null, jobs: [], loads: [] },
    {
      id: `${id}-s1`, sequence: 1, type: 'JOB', plannedArrival: `${date}T08:00:00Z`, plannedDeparture: `${date}T09:00:00Z`, driveSecondsFromPrevious: 600, distanceMetersFromPrevious: 5000,
      projectId: `pr-${id}`, project: { street: 'Kerkstraat', houseNumber: id, box: null, postalCode: '9000', city: 'Gent', accessNotes: null, immoCompany: 'Immo A', location: { lat: 51, lng: 3.7 } }, warehouse: null,
      jobs: [{ id: `j-${id}`, typeId: 't1', statusId: 'st1', phase: 'PLANNED', deadline: addDays(date, 30), estimatedMinutes: 60, description: null }], loads: [],
    },
  ],
});

const everyDay = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, startTime: '07:00', endTime: '18:00' }));
const tileValue = (label: string) => screen.getByText(label).closest('.tile')?.querySelector('.tile-value')?.textContent;

afterEach(() => localStorage.clear());

describe('planner: every installer', () => {
  it('shows an installer without a plan, absent or not working, and keeps a plan of an installer not in the list', async () => {
    const day = today();
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
    fakeApi({
      'GET /api/auth/me': [401, {}],
      'GET /api/config': [200, { lists: {}, settings: {} }],
      'GET /api/planning/changes': [200, []],
      'GET /api/users': [200, [user('i1', 'Tom', 'Claes'), user('i2', 'An', 'Peeters'), user('i3', 'Bart', 'Maes'), user('i4', 'Dirk', 'Wouters')]],
      'GET /api/day-plans': [200, [planOf('p1', 'i1', 'Tom Claes', day), planOf('p5', 'i5', 'Eva Oud', day)]],
      'GET /api/jobs': [200, { items: [], nextCursor: null }],
      'GET /api/installers/i1/work-schedule': [200, everyDay],
      'GET /api/installers/i2/work-schedule': [200, everyDay],
      'GET /api/installers/i3/work-schedule': [200, everyDay],
      'GET /api/installers/i4/work-schedule': [200, [{ weekday: (weekday % 7) + 1, startTime: '07:00', endTime: '16:00' }]],
      'GET /api/installers/i5/work-schedule': [200, everyDay],
      'GET /api/installers/i3/absences': [200, [{ id: 'a1', startDate: addDays(day, -1), endDate: addDays(day, 1), reason: null }]],
    });
    renderApp(<PlanningPage />);
    const board = await screen.findByRole('region', { name: 'Dagplanning per plaatser' });

    expect(await within(board).findByText('An Peeters')).toBeInTheDocument();
    expect(within(board).getByText('Niets ingepland')).toBeInTheDocument();
    expect(await within(board).findByText('Afwezig')).toBeInTheDocument();
    expect(await within(board).findByText('Werkt niet')).toBeInTheDocument();
    // Tom has a plan; Eva is not an active installer, yet her plan stays.
    expect(within(board).getByText('Tom Claes')).toBeInTheDocument();
    expect(within(board).getByText('Eva Oud')).toBeInTheDocument();
    expect(within(board).getByRole('button', { name: 'Kerkstraat p5, 9000 Gent' })).toBeInTheDocument();
    // By name: An, Bart, Dirk, Eva, Tom.
    const names = within(board).getAllByText(/^(An Peeters|Bart Maes|Dirk Wouters|Eva Oud|Tom Claes)$/).map((n) => n.textContent);
    expect(names).toEqual(['An Peeters', 'Bart Maes', 'Dirk Wouters', 'Eva Oud', 'Tom Claes']);
  });

  it('knows who is away: a day off, a day without hours, the default working weekdays', () => {
    const absence = [{ id: 'a', startDate: '2026-12-08', endDate: '2026-12-09', reason: null }];
    expect(availability('2026-12-09', everyDay, absence)).toBe('absent');
    expect(availability('2026-12-10', everyDay, absence)).toBe('free');
    expect(availability('2026-12-10', [{ weekday: 1, startTime: '07:00', endTime: '16:00' }], [])).toBe('off'); // a Thursday
    expect(availability('2026-12-12', [], [])).toBe('off'); // Saturday, default schedule
    expect(availability('2026-12-11', [], [])).toBe('free');
    expect(availability('2026-12-12', undefined, undefined)).toBe('free'); // not known yet
  });
});

describe('planner: installer filter', () => {
  const setup = () => {
    const monday = mondayOf(today());
    return fakeApi({
      'GET /api/auth/me': [401, {}],
      'GET /api/config': [200, { lists: {}, settings: {} }],
      'GET /api/planning/changes': [200, []],
      'GET /api/users': [200, [user('i1', 'Tom', 'Claes'), user('i2', 'An', 'Peeters'), user('i3', 'Bart', 'Maes')]],
      'GET /api/day-plans': [
        200,
        [planOf('p1', 'i1', 'Tom Claes', monday, 'DRAFT'), planOf('p2', 'i1', 'Tom Claes', addDays(monday, 1), 'DRAFT'), planOf('p3', 'i2', 'An Peeters', addDays(monday, 2))],
      ],
      'GET /api/jobs': [200, { items: [], nextCursor: null }],
      'GET /api/installers/i1/work-schedule': [200, everyDay],
      'GET /api/installers/i2/work-schedule': [200, everyDay],
      'GET /api/installers/i3/work-schedule': [200, everyDay],
      'POST /api/planning/runs': [200, { travelTimes: 'ROAD', plans: [], unplanned: [] }],
    });
  };

  it('hides the rows of the installers left out, counts only the chosen ones, and plans for them', async () => {
    const calls = setup();
    renderApp(<PlanningPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Week' }));
    const grid = await screen.findByRole('table', { name: 'Week per plaatser' });
    await within(grid).findByText('Bart Maes');
    expect(within(grid).getAllByRole('rowheader')).toHaveLength(3);
    expect(tileValue('Concepten deze week')).toBe('2');
    expect(tileValue('Stops deze week')).toBe('3');

    await userEvent.click(screen.getByRole('button', { name: /Plaatsers: alle/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Tom Claes' }));
    expect(screen.getByRole('button', { name: /Plaatsers: 2 gekozen/ })).toBeInTheDocument();
    expect(within(grid).queryByText('Tom Claes')).not.toBeInTheDocument();
    expect(within(grid).getAllByRole('rowheader')).toHaveLength(2);
    expect(tileValue('Concepten deze week')).toBe('0');
    expect(tileValue('Stops deze week')).toBe('1');
    expect(JSON.parse(localStorage.getItem(HIDDEN_INSTALLERS_KEY) ?? '[]')).toEqual(['i1']);

    await userEvent.click(screen.getByRole('button', { name: 'Geen' }));
    expect(screen.getByText('Geen plaatsers gekozen. Kies ze bij "Plaatsers".')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Planning maken voor 0 plaatsers/ })).toBeDisabled();

    await userEvent.click(screen.getByRole('checkbox', { name: 'An Peeters' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('checkbox', { name: 'An Peeters' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Planning maken voor 1 plaatsers/ }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Planning maken voor 1 plaatsers' }));
    await waitFor(() => expect(calls.find((c) => c.path === '/api/planning/runs')?.body).toMatchObject({ installerIds: ['i2'] }));

    await userEvent.click(screen.getByRole('button', { name: /Plaatsers: 1 gekozen/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Alle' }));
    expect(within(screen.getByRole('table', { name: 'Week per plaatser' })).getAllByRole('rowheader')).toHaveLength(3);
    expect(localStorage.getItem(HIDDEN_INSTALLERS_KEY)).toBeNull();
    expect(screen.getByRole('button', { name: /^⚙️ Planning maken$/ })).toBeInTheDocument();
  });

  it('remembers the choice after a reload, and shows an installer who came later', async () => {
    localStorage.setItem(HIDDEN_INSTALLERS_KEY, JSON.stringify(['i1', 'gone']));
    setup();
    renderApp(<PlanningPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Week' }));
    const grid = await screen.findByRole('table', { name: 'Week per plaatser' });
    expect(await within(grid).findByText('Bart Maes')).toBeInTheDocument();
    expect(within(grid).getByText('An Peeters')).toBeInTheDocument();
    expect(within(grid).queryByText('Tom Claes')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Plaatsers: 2 gekozen/ })).toBeInTheDocument();
  });
});
