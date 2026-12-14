import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLocation, useNavigate } from 'react-router';
import { addDays, isoWeek, today } from '../dates';
import { PlanningPage } from '../pages/PlanningPage';
import { fakeApi, renderApp } from './render';

// Leaflet does not draw in jsdom.
vi.mock('../components/MapView', () => ({ MapView: () => <div data-testid="map" /> }));

const address = { street: 'Veldstraat', houseNumber: '1', box: null, postalCode: '9000', city: 'Gent', country: 'BE' };

const job = {
  id: 'j1',
  projectId: 'pr1',
  advertisementId: 'ad1',
  typeId: 't1',
  effect: 'INSTALL',
  statusId: 'st1',
  phase: 'REQUESTED',
  statusChangedAt: '2026-12-01T09:00:00Z',
  urgencyId: 'u1',
  deadline: addDays(today(), 5),
  estimatedMinutes: 30,
  description: 'Links van de oprit',
  assignedInstallerId: null,
  plannedDate: null,
  draftDate: null,
  advertisementTypeId: 'at1',
  address,
  location: { lat: 51, lng: 3.7 },
};

const setup = () =>
  fakeApi({
    'GET /api/auth/me': [401, {}],
    'GET /api/config': [
      200,
      {
        lists: {
          'job-types': [{ id: 't1', code: 'INSTALL', label: { nl: 'Bord plaatsen', fr: 'P', en: 'P' }, sortOrder: 0, active: true, effect: 'INSTALL' }],
          'job-statuses': [{ id: 'st1', code: 'REQUESTED', label: { nl: 'Aangevraagd', fr: 'D', en: 'R' }, sortOrder: 0, active: true, phase: 'REQUESTED' }],
          'advertisement-types': [{ id: 'at1', code: 'SIGN', label: { nl: 'Werfbord', fr: 'P', en: 'S' }, sortOrder: 0, active: true }],
        },
        settings: {},
      },
    ],
    'GET /api/planning/changes': [200, []],
    'GET /api/users': [200, []],
    'GET /api/day-plans': [200, []],
    'GET /api/jobs': [200, { items: [job], nextCursor: null }],
    'GET /api/jobs/j1': [
      200,
      {
        ...job,
        items: [{ itemId: 'b', sku: 'BLOCK', name: 'Betonblok', kind: 'MATERIAL', direction: 'OUT', quantity: 4 }],
        photos: [],
        history: [],
        contacts: [{ role: 'AGENT', userId: 'u9', name: 'Els Agent', phone: '+32 470 11 22 33', jobId: null }],
      },
    ],
    'GET /api/jobs/j1/log': [200, []],
    'GET /api/projects/pr1': [
      200,
      {
        id: 'pr1',
        immoCompanyId: 'c1',
        responsibleAgentId: 'u9',
        reference: 'REF-7',
        location: null,
        purposeId: 'pu1',
        realEstateTypeId: 're1',
        urgencyId: 'u1',
        statusId: 'ps1',
        phase: 'OPEN',
        accessNotes: null,
        createdAt: '2026-11-30T09:00:00Z',
        ...address,
        advertisements: [{ id: 'ad1', typeId: 'at1', stateId: 'as1', productItemId: null, methodId: null, groundTypeId: null, purposeId: 'pu1', urgencyId: 'u1', widthCm: null, heightCm: null, hasSignedSticker: false, placementNotes: null, installedAt: null }],
        jobs: [{ id: 'j1', advertisementId: 'ad1', typeId: 't1', statusId: 'st1', urgencyId: 'u1', deadline: job.deadline, plannedDate: null, description: null, statusChangedAt: job.statusChangedAt }],
        contacts: [],
      },
    ],
    'GET /api/projects/pr1/log': [200, []],
    'GET /api/items': [200, []],
    'GET /api/installation-methods': [200, []],
  });

/** Shows where the router is, with a back button as the browser has. */
function Where() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="where">{`${location.pathname}${location.search}`}</output>
      <button type="button" onClick={() => navigate(-1)}>
        Browser terug
      </button>
    </>
  );
}

const planner = (
  <>
    <PlanningPage />
    <Where />
  </>
);
const where = () => screen.getByTestId('where').textContent ?? '';
const toPlanCard = async () => (await screen.findAllByText('Te plannen')).map((e) => e.closest('.to-plan')).find(Boolean) as HTMLElement;

afterEach(() => localStorage.clear());

describe('planner: a job or a project in a side panel', () => {
  it('opens a job from "Te plannen" in the panel, without leaving the planning', async () => {
    setup();
    renderApp(planner, { path: '/planning' });
    const card = await toPlanCard();
    const link = await within(card).findByRole('link', { name: 'Bord plaatsen' });
    expect(link).toHaveAttribute('href', '/jobs/j1'); // Ctrl/Cmd or the middle button: the full page in a new tab
    await userEvent.click(link);

    const panel = await screen.findByRole('complementary', { name: 'Taak' });
    expect(await within(panel).findByRole('heading', { name: 'Bord plaatsen' })).toBeInTheDocument();
    expect(within(panel).getByText('Veldstraat 1, 9000 Gent')).toBeInTheDocument();
    expect(within(panel).getByText(/4× Betonblok/)).toBeInTheDocument();
    expect(within(panel).getByText(/Links van de oprit/)).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: /Els Agent/ })).toHaveAttribute('href', 'tel:+32470112233');
    expect(within(panel).queryByRole('button', { name: /Starten|Afwerken/ })).not.toBeInTheDocument();
    expect(where()).toMatch(/^\/planning\?/);
    expect(where()).toContain('job=j1');

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('complementary', { name: 'Taak' })).not.toBeInTheDocument();
    expect(where()).toBe('/planning');
  });

  it('goes to the full job page with "Volledig openen"', async () => {
    setup();
    renderApp(planner, { path: '/planning?job=j1', routes: [['/jobs/:id', <h1 key="j">Taakpagina</h1>]] });
    const panel = await screen.findByRole('complementary', { name: 'Taak' });
    const full = within(panel).getByRole('link', { name: /Volledig openen/ });
    expect(full).toHaveAttribute('href', '/jobs/j1');
    await userEvent.click(full);
    expect(await screen.findByRole('heading', { name: 'Taakpagina' })).toBeInTheDocument();
  });

  it('opens a job of the project in the panel, and goes back to the project', async () => {
    setup();
    renderApp(planner, { path: '/planning?project=pr1' });
    let panel = await screen.findByRole('complementary', { name: 'Project' });
    expect(await within(panel).findByRole('heading', { name: 'Veldstraat 1, 9000 Gent' })).toBeInTheDocument();
    expect(within(panel).getByText('REF-7')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: /Volledig openen/ })).toHaveAttribute('href', '/projects/pr1');
    expect(within(panel).queryByRole('button', { name: /Bord toevoegen/ })).not.toBeInTheDocument();

    const ad = await within(panel).findByRole('listitem', { name: 'Werfbord' });
    await userEvent.click(within(ad).getByRole('link', { name: 'Bord plaatsen' }));
    panel = await screen.findByRole('complementary', { name: 'Taak' });
    expect(await within(panel).findByRole('heading', { name: 'Bord plaatsen' })).toBeInTheDocument();
    expect(where()).toContain('job=j1');

    await userEvent.click(within(panel).getByRole('button', { name: /Terug naar project/ }));
    panel = await screen.findByRole('complementary', { name: 'Project' });
    expect(within(panel).getByRole('heading', { name: 'Veldstraat 1, 9000 Gent' })).toBeInTheDocument();
    expect(where()).not.toContain('job=');
  });

  it('opens on the week of ?date=…&view=week, and the back button closes the panel first', async () => {
    setup();
    const wednesday = '2026-12-16';
    renderApp(planner, { path: `/planning?date=${wednesday}&view=week` });
    expect(await screen.findByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(new RegExp(`Week ${isoWeek(wednesday)} · 14 dec`))).toBeInTheDocument();

    await userEvent.click(await within(await toPlanCard()).findByRole('link', { name: 'Bord plaatsen' }));
    expect(await screen.findByRole('complementary', { name: 'Taak' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Browser terug' }));
    expect(screen.queryByRole('complementary', { name: 'Taak' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(new RegExp(`Week ${isoWeek(wednesday)} · 14 dec`))).toBeInTheDocument();
    expect(where()).toBe(`/planning?date=${wednesday}&view=week`);
  });

  it('keeps the day and the view in the address, and the back button returns to the previous one', async () => {
    setup();
    renderApp(planner, { path: '/planning?date=2026-12-14&changes=1' });
    await userEvent.click(await screen.findByRole('button', { name: 'Volgende dag' }));
    expect(where()).toContain('date=2026-12-15');
    expect(where()).toContain('changes=1');
    await userEvent.click(screen.getByRole('button', { name: 'Week' }));
    expect(where()).toContain('view=week');

    await userEvent.click(screen.getByRole('button', { name: 'Browser terug' }));
    expect(where()).not.toContain('view=week');
    await userEvent.click(screen.getByRole('button', { name: 'Browser terug' }));
    expect(where()).toBe('/planning?date=2026-12-14&changes=1');
  });
});
