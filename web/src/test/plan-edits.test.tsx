import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminUser, DayPlan, JobPhase, PlanEditResult, PlanEditWarning } from '../api/types';
import { addDays, today } from '../dates';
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

/** A published plan with one visit at Kerkstraat {id}, 08:00–09:00 UTC. */
const planOf = (id: string, installerId: string, installerName: string, date: string, phase: JobPhase = 'PLANNED'): DayPlan => ({
  id,
  date,
  status: 'PUBLISHED',
  installerId,
  installerName,
  licensePlate: `PLATE-${installerId}`,
  totalDriveSeconds: 600,
  totalDistanceMeters: 5000,
  warnings: [],
  changedAt: null,
  stops: [
    { id: `${id}-s0`, sequence: 0, type: 'START', plannedArrival: `${date}T07:30:00Z`, plannedDeparture: `${date}T07:30:00Z`, driveSecondsFromPrevious: 0, distanceMetersFromPrevious: 0, projectId: null, project: null, warehouse: null, jobs: [], loads: [] },
    {
      id: `${id}-s1`, sequence: 1, type: 'JOB', plannedArrival: `${date}T08:00:00Z`, plannedDeparture: `${date}T09:00:00Z`, driveSecondsFromPrevious: 600, distanceMetersFromPrevious: 5000,
      projectId: `pr-${id}`, project: { street: 'Kerkstraat', houseNumber: id, box: null, postalCode: '9000', city: 'Gent', accessNotes: null, immoCompany: 'Immo A', location: { lat: 51, lng: 3.7 } }, warehouse: null,
      jobs: [{ id: `j-${id}`, typeId: 't1', statusId: 'st1', phase, deadline: addDays(date, 30), estimatedMinutes: 60, description: null }], loads: [],
    },
  ],
});

const everyDay = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, startTime: '07:00', endTime: '18:00' }));
const saved: PlanEditResult = { dayPlans: [], removedDayPlanIds: [], warnings: [] };

const setup = ({ phase = 'PLANNED', moves }: { phase?: JobPhase; moves?: (body: unknown) => [number, unknown] } = {}) => {
  const day = today();
  const calls = fakeApi({
    'GET /api/auth/me': [401, {}],
    'GET /api/config': [200, { lists: {}, settings: {} }],
    'GET /api/planning/changes': [200, []],
    'GET /api/users': [200, [user('i1', 'Tom', 'Claes'), user('i2', 'An', 'Peeters'), user('i3', 'Bart', 'Maes')]],
    'GET /api/day-plans': [200, [planOf('p1', 'i1', 'Tom Claes', day, phase), planOf('p2', 'i2', 'An Peeters', day)]],
    'GET /api/jobs': [
      200,
      {
        items: [{ id: 'j-open', projectId: 'pr9', typeId: 't1', effect: 'INSTALL', urgencyId: 'u1', phase: 'REQUESTED', deadline: addDays(day, 5), estimatedMinutes: 30, description: null, address: { street: 'Veldstraat', houseNumber: '9', box: null, postalCode: '9000', city: 'Gent' }, location: { lat: 51, lng: 3.7 } }],
        nextCursor: null,
      },
    ],
    'GET /api/installers/i1/work-schedule': [200, everyDay],
    'GET /api/installers/i2/work-schedule': [200, everyDay],
    'GET /api/installers/i3/work-schedule': [200, everyDay],
    'POST /api/planning/moves': moves ?? [200, saved],
    'DELETE /api/planning/stops/p1-s1': [200, saved],
  });
  return { day, calls };
};

const moveCalls = (calls: ReturnType<typeof fakeApi>) => calls.filter((c) => c.method === 'POST' && c.path === '/api/planning/moves');
const planLoads = (calls: ReturnType<typeof fakeApi>) => calls.filter((c) => c.method === 'GET' && c.path === '/api/day-plans').length;

/** Opens the side panel of Tom's stop and moves it to An's day, before her visit. */
async function moveToAn() {
  await userEvent.click(await screen.findByRole('button', { name: 'Kerkstraat p1, 9000 Gent' }));
  const form = await screen.findByRole('form', { name: 'Verplaatsen naar' });
  await userEvent.selectOptions(within(form).getByLabelText('Plaatser'), 'An Peeters');
  const place = within(form).getByLabelText('Plaats');
  await within(place).findByRole('option', { name: 'Voor Kerkstraat p2, 9000 Gent' });
  await userEvent.selectOptions(place, 'Voor Kerkstraat p2, 9000 Gent');
  await userEvent.click(within(form).getByRole('button', { name: 'Verplaatsen' }));
}

afterEach(() => localStorage.clear());

describe('planner: changing plans by hand', () => {
  it('moves a stop from the side panel to another installer and place, and loads the plans again', async () => {
    const { day, calls } = setup();
    renderApp(<PlanningPage />);
    await screen.findByRole('button', { name: 'Kerkstraat p1, 9000 Gent' });
    const before = planLoads(calls);
    await moveToAn();
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(1));
    expect(moveCalls(calls)[0].body).toEqual({ routeStopId: 'p1-s1', toInstallerId: 'i2', toDate: day, position: 0 });
    await waitFor(() => expect(planLoads(calls)).toBeGreaterThan(before));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the warnings of a 409 in plain words, and "Toch verplaatsen" sends the same move with force', async () => {
    const warnings: PlanEditWarning[] = [
      { code: 'DAY_TOO_LONG', minutesLate: 45, installerId: 'i2', date: today(), dayPlanId: 'p2' },
      { code: 'VAN_OVER_CAPACITY', excessLiters: 12, excessKg: 0, installerId: 'i2', date: today(), dayPlanId: 'p2' },
      { code: 'ABSENT', installerId: 'i2', date: today(), dayPlanId: 'p2' },
      { code: 'PUBLISHED_PLAN', plans: [{ installerId: 'i2', date: today(), dayPlanId: 'p2' }] },
    ];
    const { day, calls } = setup({
      moves: (body) => ((body as { force?: boolean }).force ? [200, { ...saved, warnings }] : [409, { statusCode: 409, message: 'The change has warnings', warnings }]),
    });
    renderApp(<PlanningPage />);
    await moveToAn();

    const dialog = await screen.findByRole('dialog', { name: 'Toch verplaatsen?' });
    const [y, m, d] = day.split('-').map(Number);
    expect(within(dialog).getByText(/De dag van An Peeters loopt 45 min uit/)).toBeInTheDocument();
    expect(within(dialog).getByText(/De wagen van An Peeters is te vol: 12 l te veel/)).toBeInTheDocument();
    expect(within(dialog).getByText(new RegExp(`An Peeters is afwezig op ${d}/${m}`))).toBeInTheDocument();
    expect(within(dialog).getByText(new RegExp(`De planning van An Peeters voor \\w+ ${d}/${m} is al gepubliceerd. An Peeters krijgt een melding van de wijziging.`))).toBeInTheDocument();
    expect(y).toBeGreaterThan(2000);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Toch verplaatsen' }));
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(2));
    expect(moveCalls(calls)[1].body).toEqual({ routeStopId: 'p1-s1', toInstallerId: 'i2', toDate: day, position: 0, force: true });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('changes nothing after "Annuleren"', async () => {
    const { calls } = setup({ moves: () => [409, { statusCode: 409, message: 'The change has warnings', warnings: [{ code: 'ABSENT', installerId: 'i2', date: today(), dayPlanId: 'p2' }] }] });
    renderApp(<PlanningPage />);
    await moveToAn();
    const dialog = await screen.findByRole('dialog');
    const loads = planLoads(calls);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Annuleren' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(moveCalls(calls)).toHaveLength(1);
    expect(moveCalls(calls)[0].body).not.toHaveProperty('force');
    expect(planLoads(calls)).toBe(loads);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // The stop is where it was: in Tom's plan, still open in the panel.
    expect(screen.getByText('Tom Claes · Gepubliceerd')).toBeInTheDocument();
  });

  it('shows a real refusal of the API as an error, without the dialog', async () => {
    setup({ moves: () => [409, { statusCode: 409, message: 'Work at this stop has started' }] });
    renderApp(<PlanningPage />);
    await moveToAn();
    expect(await screen.findByRole('alert')).toHaveTextContent('Work at this stop has started');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps a started stop where it is: not draggable, locked, and the panel says why', async () => {
    setup({ phase: 'IN_PROGRESS' });
    renderApp(<PlanningPage />);
    const started = (await screen.findByRole('button', { name: 'Kerkstraat p1, 9000 Gent' })).closest('li');
    const open = screen.getByRole('button', { name: 'Kerkstraat p2, 9000 Gent' }).closest('li');
    expect(started).toHaveAttribute('draggable', 'false');
    expect(open).toHaveAttribute('draggable', 'true');
    expect(within(started as HTMLElement).getByRole('img', { name: 'Vergrendeld' })).toBeInTheDocument();
    expect(started).toHaveAttribute('title', expect.stringContaining('Het werk aan deze stop is gestart: je kan hem niet meer verplaatsen.'));

    await userEvent.click(screen.getByRole('button', { name: 'Kerkstraat p1, 9000 Gent' }));
    expect(await screen.findByText(/Het werk aan deze stop is gestart/, { selector: 'p' })).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Verplaatsen naar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Uit planning halen' })).not.toBeInTheDocument();
  });

  it('takes a stop out with the button in the side panel', async () => {
    const { calls } = setup();
    renderApp(<PlanningPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Kerkstraat p1, 9000 Gent' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Uit planning halen' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/planning/stops/p1-s1')).toBe(true));
  });

  it('plans a job by dropping it in the column of an installer without a plan, and takes a stop out by dropping it on "Te plannen"', async () => {
    const { day, calls } = setup();
    const { container } = renderApp(<PlanningPage />);
    await screen.findByRole('button', { name: 'Kerkstraat p1, 9000 Gent' });
    const job = (await screen.findByText('Veldstraat 9, 9000 Gent')).closest('li') as HTMLElement;
    // Columns by name: An, Bart (no plan), Tom.
    const bart = container.querySelectorAll('.day-col')[1];
    fireEvent.dragStart(job);
    fireEvent.dragOver(bart, { clientY: 40 });
    fireEvent.drop(bart, { clientY: 40 });
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(1));
    expect(moveCalls(calls)[0].body).toEqual({ jobIds: ['j-open'], toInstallerId: 'i3', toDate: day, position: 0 });

    const stop = screen.getByRole('button', { name: 'Kerkstraat p1, 9000 Gent' }).closest('li') as HTMLElement;
    fireEvent.dragStart(stop);
    const list = screen.getByText(/Laat hier los om de stop uit de planning te halen/).closest('section') as HTMLElement;
    fireEvent.dragOver(list);
    fireEvent.drop(list);
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/planning/stops/p1-s1')).toBe(true));
  });

  it('puts a stop dropped on another day of the week at the end of that day', async () => {
    const { day, calls } = setup();
    renderApp(<PlanningPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Week' }));
    const grid = await screen.findByRole('table', { name: 'Week per plaatser' });
    const stop = (await within(grid).findAllByText(/Kerkstraat p1/))[0].closest('li') as HTMLElement;
    const anRow = within(grid).getByRole('rowheader', { name: /An Peeters/ }).closest('[role="row"]') as HTMLElement;
    const anToday = within(anRow).getByText(/Kerkstraat p2/).closest('[role="cell"]') as HTMLElement;
    fireEvent.dragStart(stop);
    fireEvent.dragOver(anToday);
    fireEvent.drop(anToday);
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(1));
    expect(moveCalls(calls)[0].body).toEqual({ routeStopId: 'p1-s1', toInstallerId: 'i2', toDate: day, position: 1 });
  });

  it('shows the warnings saved with a plan in its column', async () => {
    const day = today();
    fakeApi({
      'GET /api/auth/me': [401, {}],
      'GET /api/config': [200, { lists: {}, settings: {} }],
      'GET /api/planning/changes': [200, []],
      'GET /api/users': [200, [user('i1', 'Tom', 'Claes')]],
      'GET /api/day-plans': [200, [{ ...planOf('p1', 'i1', 'Tom Claes', day), warnings: [{ code: 'DAY_TOO_LONG', minutesLate: 30 }] }]],
      'GET /api/jobs': [200, { items: [], nextCursor: null }],
      'GET /api/installers/i1/work-schedule': [200, everyDay],
    });
    renderApp(<PlanningPage />);
    expect(await screen.findByText(/De dag van Tom Claes loopt 30 min uit/)).toBeInTheDocument();
  });
});
