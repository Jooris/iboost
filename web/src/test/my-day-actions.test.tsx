import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { DayPlan, DaySuggestion, PlanningChange } from '../api/types';
import { addDays, today } from '../dates';
import { MyDayPage } from '../pages/MyDayPage';
import { PlanningPage } from '../pages/PlanningPage';
import { fakeApi, renderApp } from './render';

const installer = { id: 'inst1', email: 'jo@immoboost.be', firstName: 'Jo', lastName: 'Plaatser', role: 'INSTALLER', locale: 'nl', immoCompanyId: null };
const planner = { ...installer, id: 'pl1', role: 'PLANNER' };
const labels = (nl: string) => ({ nl, fr: nl, en: nl });
const row = (id: string, code: string, nl: string, extra = {}) => ({ id, code, label: labels(nl), sortOrder: 10, active: true, ...extra });
const config = {
  lists: {
    'job-statuses': [row('st-planned', 'PLANNED', 'Gepland', { phase: 'PLANNED' }), row('st-requested', 'REQUESTED', 'Aangevraagd', { phase: 'REQUESTED' })],
    'job-types': [row('jt', 'INSTALL', 'Plaatsen', { effect: 'INSTALL' })],
    urgencies: [row('u', 'NORMAL', 'Normaal')],
    'item-categories': [],
  },
  settings: {},
};

const day = today();
const at = (clock: string) => new Date(`${day}T${clock}:00`).toISOString();
const address = (street: string) => ({ street, houseNumber: '1', box: null, postalCode: '9000', city: 'Gent' });
const visit = (id: string, street: string, from: string, to: string, jobId: string) => ({
  id, sequence: 0, type: 'JOB' as const, plannedArrival: at(from), plannedDeparture: at(to), driveSecondsFromPrevious: 600, distanceMetersFromPrevious: 5000,
  projectId: `pr-${id}`, project: { ...address(street), accessNotes: null, immoCompany: 'Immo A', location: { lat: 51, lng: 3.7 } }, warehouse: null,
  jobs: [{ id: jobId, typeId: 'jt', statusId: 'st-planned', phase: 'PLANNED' as const, deadline: day, estimatedMinutes: 30, description: null }], loads: [],
});
const plan: DayPlan = {
  id: 'p1',
  date: day,
  status: 'PUBLISHED',
  installerId: 'inst1',
  installerName: 'Jo Plaatser',
  licensePlate: '1-ABC-123',
  totalDriveSeconds: 1800,
  totalDistanceMeters: 25_000,
  breaks: [{ id: 'b1', afterStopId: 's1', minutes: 30 }],
  stops: [
    { id: 's0', sequence: 0, type: 'START', plannedArrival: at('07:00'), plannedDeparture: at('07:00'), driveSecondsFromPrevious: 0, distanceMetersFromPrevious: 0, projectId: null, project: null, warehouse: null, jobs: [], loads: [] },
    visit('s1', 'Kerkstraat', '07:30', '08:00', 'j1'),
    { id: 'sb', sequence: 2, type: 'BREAK', breakId: 'b1', plannedArrival: at('08:00'), plannedDeparture: at('08:30'), driveSecondsFromPrevious: 0, distanceMetersFromPrevious: 0, projectId: null, project: null, warehouse: null, jobs: [], loads: [] },
    visit('s2', 'Stationslaan', '08:40', '09:10', 'j2'),
  ],
};
const saved = { dayPlans: [plan], removedDayPlanIds: [], warnings: [] };

describe('my day: changing and closing the day', () => {
  it('shows a break, and lets the installer reorder, take out and add a break', async () => {
    const calls = fakeApi({
      'GET /api/auth/me': [200, installer],
      'GET /api/config': [200, config],
      'GET /api/day-plans': [200, [plan]],
      'GET /api/push/public-key': [200, { publicKey: null }],
      'POST /api/day-plans/p1/moves': [200, saved],
      'DELETE /api/day-plans/p1/stops/s1': [200, saved],
      'POST /api/day-plans/p1/breaks': [200, saved],
      'DELETE /api/day-plans/p1/breaks/b1': [200, saved],
    });
    renderApp(<MyDayPage />, { path: '/my-day' });
    expect(await screen.findByText('Pauze (30 min)')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Mijn dag aanpassen/ }));
    expect(screen.getByRole('button', { name: 'Vroeger: Kerkstraat 1, 9000 Gent' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Vroeger: Stationslaan 1, 9000 Gent' }));
    await waitFor(() => expect(calls.find((c) => c.path === '/api/day-plans/p1/moves')?.body).toEqual({ routeStopId: 's2', position: 0, force: true }));

    await userEvent.click(screen.getByRole('button', { name: 'Uit mijn dag halen: Kerkstraat 1, 9000 Gent' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/day-plans/p1/stops/s1')).toBe(true));

    await userEvent.click(screen.getAllByRole('button', { name: /☕ Pauze/ })[1]);
    await userEvent.click(await screen.findByRole('button', { name: '15 min' }));
    await waitFor(() => expect(calls.find((c) => c.path === '/api/day-plans/p1/breaks')?.body).toEqual({ afterStopId: 's2', minutes: 15 }));

    const pause = screen.getByText('Pauze (30 min)').closest('li')!;
    await userEvent.click(within(pause).getByRole('button', { name: /Weghalen/ }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/day-plans/p1/breaks/b1')).toBe(true));
  });

  it('suggests work nearby and adds it to the day', async () => {
    const suggestion: DaySuggestion = {
      projectId: 'pr9', address: address('Veldstraat'), location: { lat: 51, lng: 3.7 }, distanceKm: 1.2, deadline: addDays(day, 2), urgencyRank: 2, estimatedMinutes: 20, position: 1,
      jobs: [{ id: 'j9', typeId: 'jt', effect: 'INSTALL', deadline: addDays(day, 2), estimatedMinutes: 20, description: null, urgencyId: 'u', returnedFromDate: addDays(day, -1) }],
    };
    const calls = fakeApi({
      'GET /api/auth/me': [200, installer],
      'GET /api/config': [200, config],
      'GET /api/day-plans': [200, [plan]],
      'GET /api/push/public-key': [200, { publicKey: null }],
      'GET /api/day-plans/p1/suggestions': [200, [suggestion]],
      'POST /api/day-plans/p1/moves': [200, saved],
    });
    renderApp(<MyDayPage />, { path: '/my-day' });
    await userEvent.click(await screen.findByRole('button', { name: /Werk toevoegen/ }));
    const item = (await screen.findByText('Veldstraat 1, 9000 Gent')).closest('li')!;
    expect(within(item).getByText(/1.2 km van je route/)).toBeInTheDocument();
    expect(within(item).getByText(/Eerder niet af/)).toBeInTheDocument();
    await userEvent.click(within(item).getByRole('button', { name: 'Toevoegen' }));
    await waitFor(() => expect(calls.find((c) => c.path === '/api/day-plans/p1/moves')?.body).toEqual({ jobIds: ['j9'], force: true }));
    expect(await within(item).findByRole('button', { name: /Toegevoegd/ })).toBeDisabled();
  });

  it('closes the day with a remark', async () => {
    const calls = fakeApi({
      'GET /api/auth/me': [200, installer],
      'GET /api/config': [200, config],
      'GET /api/day-plans': [200, [plan]],
      'GET /api/push/public-key': [200, { publicKey: null }],
      'POST /api/day-plans/p1/close': [200, { ...plan, status: 'DONE' }],
    });
    renderApp(<MyDayPage />, { path: '/my-day' });
    await userEvent.click(await screen.findByRole('button', { name: /Mijn dag afsluiten/ }));
    expect(screen.getByText('Nog niet af: 2. Dit werk gaat terug naar de planner.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Opmerking/), 'Poort dicht');
    await userEvent.click(screen.getByRole('button', { name: /Dag afsluiten/ }));
    await waitFor(() => expect(calls.find((c) => c.path === '/api/day-plans/p1/close')?.body).toEqual({ note: 'Poort dicht' }));
  });

  it('shows a closed day without the buttons to change it', async () => {
    fakeApi({
      'GET /api/auth/me': [200, installer],
      'GET /api/config': [200, config],
      'GET /api/day-plans': [200, [{ ...plan, status: 'DONE', closedAt: at('16:30') }]],
      'GET /api/push/public-key': [200, { publicKey: null }],
    });
    renderApp(<MyDayPage />, { path: '/my-day' });
    expect(await screen.findByText(/Dag afgesloten om 16:30/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mijn dag aanpassen/ })).not.toBeInTheDocument();
  });
});

describe('planning changes for the planner', () => {
  const change: PlanningChange = {
    id: 'c1', kind: 'NOT_COMPLETED', installerId: 'inst1', installerName: 'Jo Plaatser', date: day, dayPlanId: 'p1', projectId: 'pr1', project: address('Kerkstraat'), jobIds: ['j1'],
    jobs: [{ id: 'j1', typeId: 'jt', statusId: 'st-requested', phase: 'REQUESTED', deadline: day, plannedDate: null }],
    note: 'Poort dicht', createdAt: at('16:30'), reviewedAt: null, reviewedByName: null, review: { installerId: 'inst1', date: addDays(day, 1) },
  };

  it('lists what installers left open, opens the day to review and marks it reviewed', async () => {
    const returned = { id: 'j1', projectId: 'pr1', advertisementId: 'a', typeId: 'jt', effect: 'INSTALL', statusId: 'st-requested', phase: 'REQUESTED', statusChangedAt: at('16:30'), urgencyId: 'u', deadline: addDays(day, 3), estimatedMinutes: 30, description: null, assignedInstallerId: null, plannedDate: null, returnedFromDate: day, advertisementTypeId: 'at', address: address('Kerkstraat'), location: { lat: 51, lng: 3.7 } };
    const calls = fakeApi({
      'GET /api/auth/me': [200, planner],
      'GET /api/config': [200, config],
      'GET /api/day-plans': [200, []],
      'GET /api/users': [200, []],
      'GET /api/jobs': [200, { items: [returned], nextCursor: null }],
      'GET /api/push/public-key': [200, { publicKey: null }],
      'GET /api/planning/changes': [200, [change]],
      'POST /api/planning/changes/c1/reviewed': [204, null],
    });
    renderApp(<PlanningPage />, { path: '/planning' });
    const item = (await screen.findByText(/Jo Plaatser kreeg dit niet af/)).closest('li')!;
    expect(within(item).getByText('“Poort dicht”')).toBeInTheDocument();
    // The job is back in "To plan", in its own colour.
    const card = (await screen.findAllByText('Kerkstraat 1, 9000 Gent')).map((el) => el.closest('li')).find((li) => li?.classList.contains('job-card'))!;
    expect(card).toHaveClass('returned');

    await userEvent.click(within(item).getByRole('button', { name: /Bekijk/ }));
    await waitFor(() => expect(calls.some((c) => c.path === '/api/day-plans' && c.method === 'GET')).toBe(true));
    await userEvent.click(within(item).getByRole('button', { name: /Bekeken/ }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/planning/changes/c1/reviewed')).toBe(true));
  });
});
