import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DayPlan } from '../api/types';
import { useAuth } from '../auth/auth-context';
import { addDays, today } from '../dates';
import { JobPage } from '../pages/JobPage';
import { MyDayPage } from '../pages/MyDayPage';
import { SeenState } from '../pages/PlanningPage';
import { fakeApi, renderApp } from './render';

const installer = { id: 'inst1', email: 'jo@immoboost.be', firstName: 'Jo', lastName: 'Plaatser', role: 'INSTALLER', locale: 'nl', immoCompanyId: null };
const planner = { ...installer, id: 'pl1', role: 'PLANNER' };
const labels = (nl: string) => ({ nl, fr: nl, en: nl });
const row = (id: string, code: string, nl: string, extra = {}) => ({ id, code, label: labels(nl), sortOrder: 10, active: true, ...extra });
const config = {
  lists: {
    'job-statuses': [
      row('st-planned', 'PLANNED', 'Gepland', { phase: 'PLANNED' }),
      row('st-progress', 'IN_PROGRESS', 'Bezig', { phase: 'IN_PROGRESS' }),
      row('st-finished', 'FINISHED', 'Uitgevoerd', { phase: 'WORK_DONE' }),
      row('st-requested', 'REQUESTED', 'Aangevraagd', { phase: 'REQUESTED' }),
      row('st-cancelled', 'CANCELLED', 'Geannuleerd', { phase: 'CANCELLED' }),
    ],
    'job-types': [row('jt', 'INSTALL', 'Plaatsen', { effect: 'INSTALL' })],
    'advertisement-types': [row('at', 'SIGN', 'Werfbord')],
  },
  settings: {},
};

function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().user ? children : null;
}
const jobPage = (
  <SignedIn>
    <JobPage />
  </SignedIn>
);

const day = today();
const at = (clock: string) => new Date(`${day}T${clock}:00`).toISOString();
const plan: DayPlan = {
  id: 'p1',
  date: day,
  status: 'PUBLISHED',
  installerId: 'inst1',
  installerName: 'Jo Plaatser',
  licensePlate: '1-ABC-123',
  totalDriveSeconds: 1800,
  totalDistanceMeters: 25_000,
  stops: [
    { id: 's0', sequence: 0, type: 'START', plannedArrival: at('07:00'), plannedDeparture: at('07:00'), driveSecondsFromPrevious: 0, distanceMetersFromPrevious: 0, projectId: null, project: null, warehouse: null, jobs: [], loads: [] },
    {
      id: 's1', sequence: 1, type: 'WAREHOUSE', plannedArrival: at('07:20'), plannedDeparture: at('07:35'), driveSecondsFromPrevious: 1200, distanceMetersFromPrevious: 15_000,
      projectId: null, project: null, warehouse: { name: 'Depot Gent', location: { lat: 51, lng: 3.7 } }, jobs: [],
      loads: [{ itemId: 'b', sku: 'BLOCK', name: 'Betonblok', unit: 'st', quantity: 4 }],
    },
    {
      id: 's2', sequence: 2, type: 'JOB', plannedArrival: at('08:05'), plannedDeparture: at('08:50'), driveSecondsFromPrevious: 600, distanceMetersFromPrevious: 10_000,
      projectId: 'pr1', project: { street: 'Kerkstraat', houseNumber: '1', box: null, postalCode: '9000', city: 'Gent', accessNotes: null, immoCompany: 'Immo A', location: { lat: 51.04, lng: 3.7 } }, warehouse: null,
      jobs: [{ id: 'j1', typeId: 'jt', statusId: 'st-planned', phase: 'PLANNED', deadline: day, estimatedMinutes: 45, description: null }], loads: [],
    },
  ],
};

describe('my day', () => {
  it('shows the published plan: the warehouse stop with its load first, then the jobs with their arrival', async () => {
    fakeApi({ 'GET /api/auth/me': [200, installer], 'GET /api/config': [200, config], 'GET /api/day-plans': [200, [plan]] });
    renderApp(<MyDayPage />, { path: '/my-day' });
    const items = await screen.findAllByRole('listitem');
    const depot = items.findIndex((li) => li.textContent?.includes('Laden in Depot Gent'));
    const job = items.findIndex((li) => li.textContent?.includes('Kerkstraat 1, 9000 Gent'));
    expect(depot).toBeGreaterThan(-1);
    expect(job).toBeGreaterThan(depot);
    expect(screen.getByText('Laden 4 st Betonblok')).toBeInTheDocument();
    const link = await screen.findByRole('link', { name: /Taak openen: Plaatsen, Kerkstraat 1/ });
    expect(link).toHaveAttribute('href', '/jobs/j1');
    expect(within(link).getByText(/Gepland 08:05/)).toBeInTheDocument();
  });

  it('tells the installer their plan changed, tags the stop, and hides the notice once seen', async () => {
    const changed: DayPlan = {
      ...plan,
      changedAt: at('06:30'),
      installerSeenAt: null,
      unseenChanges: [
        { kind: 'STOP_ADDED', routeStopId: 's2', projectId: 'pr1', jobIds: ['j1'], project: { street: 'Kerkstraat', houseNumber: '1', box: null, postalCode: '9000', city: 'Gent' }, previousArrival: null, plannedArrival: at('08:05'), previousPosition: null, position: 0, changedAt: at('06:30') },
        { kind: 'STOP_REMOVED', routeStopId: 'gone', projectId: 'pr2', jobIds: ['j2'], project: { street: 'Stationslaan', houseNumber: '4', box: null, postalCode: '9000', city: 'Gent' }, previousArrival: at('10:00'), plannedArrival: null, previousPosition: 1, position: null, changedAt: at('06:30') },
      ],
    };
    let seen = false;
    const calls = fakeApi({
      'GET /api/auth/me': [200, installer],
      'GET /api/config': [200, config],
      'GET /api/day-plans': () => [200, [seen ? { ...changed, unseenChanges: [], installerSeenAt: at('07:00') } : changed]],
      'POST /api/day-plans/p1/seen': () => {
        seen = true;
        return [200, { ...changed, unseenChanges: [], installerSeenAt: at('07:00') }];
      },
    });
    renderApp(<MyDayPage />, { path: '/my-day' });

    const notice = await screen.findByRole('alert');
    expect(notice).toHaveTextContent(/Je planning voor .+ is gewijzigd/);
    expect(within(notice).getByText('Nieuw: Kerkstraat 1, 9000 Gent om 08:05')).toBeInTheDocument();
    expect(within(notice).getByText('Weg: Stationslaan 4, 9000 Gent')).toBeInTheDocument();
    // The new stop is tagged on the timeline.
    const card = await screen.findByRole('link', { name: /Taak openen: Plaatsen, Kerkstraat 1/ });
    expect(within(card).getByText('Nieuw')).toBeInTheDocument();

    await userEvent.click(within(notice).getByRole('button', { name: /Gezien/ }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/day-plans/p1/seen')).toBe(true);
    expect(within(screen.getByRole('link', { name: /Taak openen: Plaatsen, Kerkstraat 1/ })).queryByText('Nieuw')).not.toBeInTheDocument();
  });

  it('shows no notice when nothing changed', async () => {
    fakeApi({ 'GET /api/auth/me': [200, installer], 'GET /api/config': [200, config], 'GET /api/day-plans': [200, [{ ...plan, unseenChanges: [] }]] });
    renderApp(<MyDayPage />, { path: '/my-day' });
    await screen.findByRole('link', { name: /Taak openen/ });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('opens the day in the address, as a push notification links to it', async () => {
    const later = addDays(day, 3);
    fakeApi({ 'GET /api/auth/me': [200, installer], 'GET /api/config': [200, config], 'GET /api/day-plans': [200, [{ ...plan, date: later }]] });
    const asked: string[] = [];
    const answer = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      asked.push(String(input));
      return answer(input, init);
    }) as typeof fetch;
    renderApp(<MyDayPage />, { path: `/my-day?date=${later}` });
    await screen.findByRole('link', { name: /Taak openen/ });
    expect(asked).toContain(`/api/day-plans?from=${later}&to=${later}`);
    expect(screen.queryByText(/Vandaag/)).not.toBeInTheDocument();
  });

  it('never shows a draft', async () => {
    fakeApi({ 'GET /api/auth/me': [200, installer], 'GET /api/config': [200, config], 'GET /api/day-plans': [200, [{ ...plan, status: 'DRAFT' }]] });
    renderApp(<MyDayPage />, { path: '/my-day' });
    expect(await screen.findByText('Geen gepubliceerde planning voor deze dag.', { selector: 'p' })).toBeInTheDocument();
    expect(screen.queryByText(/Depot Gent/)).not.toBeInTheDocument();
  });
});

describe('seen by the installer, for the planner', () => {
  const show = async (p: DayPlan) => {
    fakeApi({ 'GET /api/auth/me': [200, planner] });
    const { container } = renderApp(
      <SignedIn>
        <SeenState plan={p} />
        <span>ready</span>
      </SignedIn>,
    );
    await screen.findByText('ready');
    return container;
  };

  it('says nothing about a plan not changed since publishing', async () => {
    expect((await show(plan)).querySelector('.seen-state')).toBeNull();
  });

  it('says a change is not seen yet, and who saw it when', async () => {
    const change = { kind: 'STOP_REMOVED' as const, routeStopId: 'x', projectId: null, jobIds: [], project: null, previousArrival: null, plannedArrival: null, previousPosition: 0, position: null, changedAt: at('06:30') };
    await show({ ...plan, changedAt: at('06:30'), installerSeenAt: null, unseenChanges: [change] });
    expect(screen.getByText('Nog niet gezien')).toBeInTheDocument();
  });

  it('says who saw it, and when', async () => {
    await show({ ...plan, changedAt: at('06:30'), installerSeenAt: at('08:12'), unseenChanges: [] });
    expect(screen.getByText('Gezien door Jo om 08:12')).toBeInTheDocument();
  });
});

const job = {
  id: 'j1',
  projectId: 'pr1',
  advertisementId: 'a1',
  typeId: 'jt',
  effect: 'INSTALL',
  statusId: 'st-planned',
  phase: 'PLANNED',
  statusChangedAt: at('06:00'),
  urgencyId: 'u1',
  deadline: day,
  estimatedMinutes: 45,
  description: 'Links van de oprit',
  assignedInstallerId: 'inst1',
  plannedDate: day,
  advertisementTypeId: 'at',
  address: { street: 'Kerkstraat', houseNumber: '1', box: null, postalCode: '9000', city: 'Gent' },
  location: { lat: 51.04, lng: 3.7 },
  items: [
    { itemId: 'b', sku: 'BLOCK', name: 'Betonblok', kind: 'MATERIAL', direction: 'OUT', quantity: 4 },
    { itemId: 'o', sku: 'OLD', name: 'Oud bord', kind: 'MATERIAL', direction: 'IN', quantity: 1 },
  ],
  photos: [] as unknown[],
  history: [],
};

/** A job the installer moves along: PLANNED → IN_PROGRESS → FINISHED, or back to PLANNED with a reason. */
function jobApi(user: object, state: Partial<typeof job>, next: object[]) {
  return fakeApi({
    'GET /api/auth/me': [200, user],
    'GET /api/config': [200, config],
    'GET /api/jobs/j1': [200, { ...job, ...state }],
    'GET /api/jobs/j1/next-statuses': [200, next],
    'POST /api/jobs/j1/status': [200, {}],
    'POST /api/jobs/j1/photos': [201, {}],
  });
}

describe('job screen', () => {
  it('shows address, navigation and the materials to take and bring back, and starts the job', async () => {
    const calls = jobApi(installer, {}, [{ toStatusId: 'st-progress', requiresPhoto: false, requiresComment: false }]);
    renderApp(jobPage, { path: '/jobs/j1', pattern: '/jobs/:id' });
    expect(await screen.findByText('Kerkstraat 1, 9000 Gent')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Navigeer met Waze' })).toHaveAttribute('href', expect.stringContaining('waze.com'));
    expect(screen.getByRole('link', { name: 'Google Maps' })).toHaveAttribute('href', expect.stringContaining('google.com/maps'));
    expect(screen.getByText('4× Betonblok')).toBeInTheDocument();
    expect(screen.getByText('1× Oud bord')).toBeInTheDocument();
    expect(screen.getByText('Foto’s kan je toevoegen zodra je gestart bent.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Foto nemen of toevoegen' })).not.toBeInTheDocument();

    await userEvent.click(await screen.findByRole('button', { name: 'Starten' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toMatchObject({ path: '/api/jobs/j1/status', body: { toStatusId: 'st-progress', expectedFromStatusId: 'st-planned' } }));
  });

  it('asks for a photo before Klaar, and uploads one', async () => {
    const calls = jobApi(installer, { statusId: 'st-progress', phase: 'IN_PROGRESS' }, [
      { toStatusId: 'st-finished', requiresPhoto: true, requiresComment: false },
      { toStatusId: 'st-planned', requiresPhoto: false, requiresComment: true },
    ]);
    const { container } = renderApp(jobPage, { path: '/jobs/j1', pattern: '/jobs/:id' });
    expect(await screen.findByRole('button', { name: 'Klaar' })).toBeDisabled();
    expect(screen.getByText('Voeg eerst een foto toe.')).toBeInTheDocument();

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, new File(['x'], 'bord.jpg', { type: 'image/jpeg' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/jobs/j1/photos')).toBe(true));
  });

  it('marks a job as not finished with a reason', async () => {
    const calls = jobApi(installer, { statusId: 'st-progress', phase: 'IN_PROGRESS', photos: [] }, [
      { toStatusId: 'st-finished', requiresPhoto: true, requiresComment: false },
      { toStatusId: 'st-planned', requiresPhoto: false, requiresComment: true },
    ]);
    renderApp(jobPage, { path: '/jobs/j1', pattern: '/jobs/:id' });
    await userEvent.click(await screen.findByRole('button', { name: 'Kan niet afwerken' }));
    const dialog = screen.getByRole('dialog', { name: 'Kan niet afwerken' });
    await userEvent.type(within(dialog).getByLabelText('Reden'), 'Klant niet thuis, poort op slot');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bevestigen' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')).toMatchObject({ body: { toStatusId: 'st-planned', comment: 'Klant niet thuis, poort op slot', expectedFromStatusId: 'st-progress' } }),
    );
  });

  describe('Klaar: what was used', () => {
    beforeEach(() => sessionStorage.clear());
    const photo = { id: 'ph1', url: '/api/jobs/j1/photos/ph1', contentType: 'image/jpeg', takenAt: null, createdAt: at('09:00'), uploadedById: 'inst1' };
    const inProgress = {
      statusId: 'st-progress',
      phase: 'IN_PROGRESS',
      immoCompanyId: 'immo-a',
      photos: [photo],
      items: [...job.items, { itemId: 'd', sku: 'DRILL', name: 'Boor', kind: 'TOOL', direction: 'OUT' as const, quantity: 1 }],
    };
    const finish = [{ toStatusId: 'st-finished', requiresPhoto: true, requiresComment: false }];
    const tape = { id: 't', sku: 'TAPE', name: 'Tape', kind: 'MATERIAL', immoCompanyId: null, advertisementTypeId: null, purposeId: null };
    const otherPanel = { ...tape, id: 'x', sku: 'B-PANEL', name: 'Bord Immo B', immoCompanyId: 'immo-b' };
    const api = () => {
      const calls = jobApi(installer, inProgress, finish);
      const fetchJob = globalThis.fetch;
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        if (new URL(String(input), 'http://app.test').pathname === '/api/items') {
          calls.push({ method: 'GET', path: '/api/items', body: undefined });
          return new Response(JSON.stringify([tape, otherPanel]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return fetchJob(input, init);
      }) as typeof fetch;
      return calls;
    };

    it('opens the checklist filled in with the plan; adjusting and adding send what was used', async () => {
      const calls = api();
      renderApp(jobPage, { path: '/jobs/j1', pattern: '/jobs/:id' });
      await userEvent.click(await screen.findByRole('button', { name: 'Klaar' }));
      const dialog = screen.getByRole('dialog', { name: 'Wat heb je gebruikt?' });
      const used = within(dialog).getByRole('region', { name: 'Gebruikt / geplaatst' });
      const back = within(dialog).getByRole('region', { name: 'Meegenomen' });
      expect(within(used).getByRole('checkbox', { name: /Betonblok/ })).toBeChecked();
      expect(within(used).getByLabelText('Aantal Betonblok')).toHaveValue(4);
      expect(within(back).getByLabelText('Aantal Oud bord')).toHaveValue(1);
      expect(within(dialog).queryByText('Boor')).not.toBeInTheDocument(); // tools stay in the van

      await userEvent.click(within(used).getByRole('button', { name: 'Minder Betonblok' }));
      expect(within(used).getByLabelText('Aantal Betonblok')).toHaveValue(3);
      expect(within(used).getByText('4 → 3')).toBeInTheDocument();
      await userEvent.click(within(back).getByRole('checkbox', { name: /Oud bord/ }));
      expect(within(back).getByText('1 → 0')).toBeInTheDocument();

      await userEvent.click(within(dialog).getByRole('button', { name: '+ Ander materiaal toevoegen' }));
      await userEvent.type(within(dialog).getByRole('searchbox', { name: 'Materiaal zoeken' }), 'ta');
      expect(await within(dialog).findByRole('button', { name: /Tape/ })).toBeInTheDocument();
      expect(within(dialog).queryByRole('button', { name: /Bord Immo B/ })).not.toBeInTheDocument(); // another company's
      await userEvent.click(within(dialog).getByRole('button', { name: /Tape/ }));
      await userEvent.click(within(used).getByRole('button', { name: 'Meer Tape' }));
      expect(within(used).getByLabelText('Aantal Tape')).toHaveValue(2);

      await userEvent.click(within(dialog).getByRole('button', { name: 'Bevestigen en afsluiten' }));
      await waitFor(() =>
        expect(calls.find((c) => c.method === 'POST' && c.path === '/api/jobs/j1/status')?.body).toEqual({
          toStatusId: 'st-finished',
          expectedFromStatusId: 'st-progress',
          usedItems: [
            { itemId: 'b', direction: 'OUT', quantity: 3 },
            { itemId: 'o', direction: 'IN', quantity: 0 },
            { itemId: 't', direction: 'OUT', quantity: 2 },
          ],
        }),
      );
      expect(sessionStorage.length).toBe(0);
    });

    it('keeps what was changed when the checklist closes by accident', async () => {
      api();
      renderApp(jobPage, { path: '/jobs/j1', pattern: '/jobs/:id' });
      await userEvent.click(await screen.findByRole('button', { name: 'Klaar' }));
      await userEvent.click(screen.getByRole('button', { name: 'Minder Betonblok' }));
      await userEvent.click(screen.getByRole('button', { name: '×' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Klaar' }));
      expect(screen.getByLabelText('Aantal Betonblok')).toHaveValue(3);
    });

    it('finishes a job without materials at once', async () => {
      const calls = jobApi(installer, { ...inProgress, items: [inProgress.items[2]] }, finish);
      renderApp(jobPage, { path: '/jobs/j1', pattern: '/jobs/:id' });
      await userEvent.click(await screen.findByRole('button', { name: 'Klaar' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ toStatusId: 'st-finished', expectedFromStatusId: 'st-progress' }));
    });

    it('shows the office the plan beside what was used, and the difference in the log', async () => {
      jobApi(planner, {
        statusId: 'st-finished',
        phase: 'WORK_DONE',
        items: [
          { ...job.items[0], usedQuantity: 3 },
          { ...job.items[1], usedQuantity: 1 },
          { itemId: 't', sku: 'TAPE', name: 'Tape', kind: 'MATERIAL', direction: 'OUT', quantity: 0, usedQuantity: 2 },
        ],
        history: [{ id: 'h1', fromStatusId: 'st-progress', toStatusId: 'st-finished', changedById: 'inst1', changedByName: 'Jo Plaatser', automatic: false, comment: null, createdAt: at('10:00') }],
      } as never, []);
      renderApp(jobPage, { path: '/jobs/j1', pattern: '/jobs/:id' });
      const table = await screen.findByRole('table');
      expect(within(table).getByRole('columnheader', { name: 'Gepland' })).toBeInTheDocument();
      expect(within(table).getByRole('columnheader', { name: 'Gebruikt' })).toBeInTheDocument();
      const block = within(table).getByRole('row', { name: /Betonblok/ });
      expect(block).toHaveClass('deviates');
      expect(within(block).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Betonblok', '4', '3 ⚠']);
      expect(within(table).getByRole('row', { name: /Oud bord/ })).not.toHaveClass('deviates');
      expect(screen.getAllByText('Materiaal wijkt af').length).toBeGreaterThan(0);
      expect(screen.getByText('Materiaal wijkt af: Betonblok 4 → 3, Tape 0 → 2')).toBeInTheDocument();
    });
  });

  it('keeps working for the office: back to the project, other moves by their status name', async () => {
    jobApi(planner, {}, [
      { toStatusId: 'st-requested', requiresPhoto: false, requiresComment: false },
      { toStatusId: 'st-cancelled', requiresPhoto: false, requiresComment: true },
    ]);
    renderApp(jobPage, { path: '/jobs/j1', pattern: '/jobs/:id' });
    expect(await screen.findByRole('link', { name: /Project/ })).toHaveAttribute('href', '/projects/pr1');
    expect(await screen.findByRole('button', { name: 'Aangevraagd' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Geannuleerd' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Foto nemen of toevoegen' })).toBeInTheDocument();
  });
});
