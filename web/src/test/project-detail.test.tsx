import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/auth-context';
import { ProjectDetailPage } from '../pages/ProjectDetailPage';
import { fakeApi, renderApp } from './render';

// Leaflet does not draw in jsdom.
vi.mock('../components/MapView', () => ({ MapView: () => <div data-testid="map" /> }));

const agent = { id: 'me', email: 'sara@immo.be', firstName: 'Sara', lastName: 'Makelaar', role: 'IMMO_AGENT', locale: 'nl', immoCompanyId: 'c1' };
const planner = { ...agent, role: 'PLANNER', immoCompanyId: null };
const labels = (nl: string) => ({ nl, fr: nl, en: nl });
const row = (id: string, code: string, nl: string, extra = {}) => ({ id, code, label: labels(nl), sortOrder: 10, active: true, ...extra });
const config = {
  lists: {
    'project-statuses': [row('ps-open', 'OPEN', 'Lopend', { phase: 'OPEN' })],
    purposes: [row('pu-sale', 'FOR_SALE', 'Te koop'), row('pu-rent', 'FOR_RENT', 'Te huur')],
    'real-estate-types': [row('rt', 'HOUSE', 'Huis')],
    urgencies: [row('u', 'NORMAL', 'Normaal')],
    'ground-types': [row('gt', 'LAWN', 'Gras')],
    'advertisement-types': [row('at', 'SIGN', 'Bord')],
    'advertisement-states': [row('as-active', 'ACTIVE', 'Geplaatst', { phase: 'ACTIVE' }), row('as-req', 'REQUESTED', 'Aangevraagd', { phase: 'REQUESTED' })],
    'job-types': [row('jt-install', 'INSTALL', 'Plaatsen', { effect: 'INSTALL' }), row('jt-repair', 'REPAIR', 'Herstelling', { effect: 'SERVICE', customerRequestable: true })],
    'job-statuses': [
      row('js-req', 'REQUESTED', 'Aangevraagd', { phase: 'REQUESTED' }),
      row('js-validated', 'VALIDATED', 'Gevalideerd', { phase: 'WORK_DONE' }),
      row('js-approved', 'APPROVED', 'Goedgekeurd', { phase: 'ACCEPTED' }),
      row('js-rejected', 'REJECTED', 'Afgekeurd', { phase: 'REQUESTED' }),
    ],
  },
  settings: {},
};
const ad = (id: string, stateId: string, extra = {}) => ({
  id,
  typeId: 'at',
  stateId,
  productItemId: 'item1',
  methodId: 'm1',
  groundTypeId: 'gt',
  purposeId: 'pu-sale',
  urgencyId: 'u',
  widthCm: 60,
  heightCm: 90,
  hasSignedSticker: false,
  placementNotes: 'voortuin links',
  installedAt: null,
  ...extra,
});
const job = (id: string, advertisementId: string, typeId: string, statusId: string, statusChangedAt: string) => ({
  id,
  advertisementId,
  typeId,
  statusId,
  urgencyId: 'u',
  deadline: '2026-12-10',
  plannedDate: null,
  description: null,
  statusChangedAt,
});
const project = {
  id: 'p1',
  immoCompanyId: 'c1',
  responsibleAgentId: 'me',
  reference: 'REF-1',
  street: 'Kerkstraat',
  houseNumber: '1',
  box: null,
  postalCode: '9000',
  city: 'Gent',
  location: { lat: 51, lng: 3.7 },
  purposeId: 'pu-sale',
  realEstateTypeId: 'rt',
  urgencyId: 'u',
  statusId: 'ps-open',
  phase: 'OPEN',
  accessNotes: 'Sleutel bij de buren',
  createdAt: '2026-12-01T10:00:00Z',
  advertisements: [ad('a1', 'as-active'), ad('a2', 'as-req', { productItemId: null })],
  jobs: [job('j1', 'a1', 'jt-install', 'js-validated', '2026-12-04T10:00:00Z'), job('j2', 'a2', 'jt-install', 'js-req', '2026-12-05T10:00:00Z')],
};
const photo = { id: 'ph1', url: '/api/jobs/j1/photos/ph1', contentType: 'image/jpeg', takenAt: '2026-12-04T09:50:00Z', createdAt: '2026-12-04T09:51:00Z', uploadedById: 'inst' };

function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().user ? children : null;
}
const page = (
  <SignedIn>
    <ProjectDetailPage />
  </SignedIn>
);

const billboard = { id: 'item1', sku: 'P1', name: 'Paneel te koop', immoCompanyId: 'c1', immoCompanyName: 'Immo', widthCm: 120, heightCm: 80, pictureUrl: '/api/billboards/item1/picture?v=1' };

function backend(person: typeof agent | typeof planner = agent, p: typeof project = project, billboards: unknown[] = [billboard]) {
  return fakeApi({
    'GET /api/billboards/matching': [200, billboards],
    'GET /api/auth/me': [200, person],
    'GET /api/config': [200, config],
    'GET /api/projects/p1': [200, p],
    'GET /api/items': [200, [{ id: 'item1', sku: 'P1', name: 'Paneel te koop', kind: 'MATERIAL', immoCompanyId: 'c1', advertisementTypeId: 'at', purposeId: 'pu-sale' }]],
    'GET /api/installation-methods': [200, [{ id: 'm1', code: 'STAKE', label: labels('Paal in de grond'), installMinutes: 20 }]],
    'GET /api/installation-methods/suggest': [
      200,
      [
        { id: 'm1', code: 'STAKE', label: labels('Paal in de grond'), installMinutes: 20 },
        { id: 'm2', code: 'BLOCKS', label: labels('Betonblokken'), installMinutes: 30 },
      ],
    ],
    'GET /api/jobs/j1': [200, { ...job('j1', 'a1', 'jt-install', 'js-validated', ''), items: [], photos: [photo], history: [] }],
    'GET /api/jobs/j1/next-statuses': [
      200,
      person.role === 'PLANNER'
        ? []
        : [
            { toStatusId: 'js-approved', requiresPhoto: false, requiresComment: false },
            { toStatusId: 'js-rejected', requiresPhoto: false, requiresComment: true },
          ],
    ],
    'GET /api/jobs/j2/next-statuses': [200, []],
    'POST /api/jobs/j1/status': [200, {}],
    'POST /api/projects/p1/advertisements': [201, {}],
    'POST /api/advertisements/a1/removal': [200, {}],
    'POST /api/advertisements/a1/requests': [201, {}],
    'POST /api/projects/p1/sign': [200, {}],
    'PUT /api/projects/p1/planning-restriction': [200, {}],
  });
}

const render = () => renderApp(page, { path: '/projects/p1', pattern: '/projects/:id' });

describe('project detail', () => {
  it('shows the advertising with its state, details and open task, and the history', async () => {
    backend();
    render();
    const board = await screen.findByRole('listitem', { name: 'Bord · Paneel te koop' });
    expect(within(board).getByText('Geplaatst')).toBeInTheDocument();
    expect(within(board).getByText('Paal in de grond · Gras · 60×90 cm')).toBeInTheDocument();
    expect(within(board).getByText('“voortuin links”')).toBeInTheDocument();
    const requested = screen.getByRole('listitem', { name: 'Bord' });
    expect(within(requested).getByText(/Open taak:/)).toBeInTheDocument();
    expect(within(requested).getByRole('button', { name: /Aanvraag annuleren/ })).toBeInTheDocument();
    expect(within(requested).queryByRole('button', { name: /Herstelling/ })).toBeNull();

    const history = screen.getByRole('region', { name: 'Historiek' });
    const items = within(history).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Aangevraagd');
    expect(items[1]).toHaveTextContent('Gevalideerd');
  });

  it('lets the customer approve validated work, with its photos', async () => {
    const calls = backend();
    render();
    const card = await screen.findByRole('region', { name: 'Wacht op jouw goedkeuring' });
    expect(await within(card).findByRole('img')).toHaveAttribute('src', '/api/jobs/j1/photos/ph1');
    await userEvent.click(within(card).getByRole('button', { name: 'Goedkeuren' }));
    await vi.waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.path === '/api/jobs/j1/status')?.body).toEqual({ toStatusId: 'js-approved', expectedFromStatusId: 'js-validated' }));
  });

  it('asks a reason before rejecting work', async () => {
    const calls = backend();
    render();
    const card = await screen.findByRole('region', { name: 'Wacht op jouw goedkeuring' });
    await userEvent.click(await within(card).findByRole('button', { name: 'Afkeuren' }));
    const dialog = screen.getByRole('dialog', { name: 'Afkeuren' });
    await userEvent.type(within(dialog).getByLabelText('Reden'), 'Bord hangt scheef');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Afkeuren' }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === 'POST' && c.path === '/api/jobs/j1/status')?.body).toEqual({ toStatusId: 'js-rejected', comment: 'Bord hangt scheef', expectedFromStatusId: 'js-validated' }),
    );
  });

  it('suggests an installation method when adding advertising, and sends it', async () => {
    const calls = backend();
    render();
    await userEvent.click(await screen.findByRole('button', { name: /Reclame toevoegen/ }));
    const dialog = screen.getByRole('dialog', { name: 'Reclame toevoegen' });
    const method = within(dialog).getByLabelText('Plaatsingsmethode');
    await vi.waitFor(() => expect(method).toHaveValue('m1'));
    expect(within(dialog).getByRole('option', { name: 'Paal in de grond (voorstel)' })).toBeInTheDocument();
    expect(within(dialog).getByText(/Voorstel op basis van/)).toBeInTheDocument();
    // The only billboard that suits it is chosen, with its picture.
    expect(await within(dialog).findByRole('img', { name: 'Foto van Paneel te koop' })).toHaveAttribute('src', billboard.pictureUrl);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Toevoegen en plaatsing aanvragen' }));
    await vi.waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.path === '/api/projects/p1/advertisements')?.body).toMatchObject({ typeId: 'at', methodId: 'm1', billboardId: 'item1' }));
    expect(calls.find((c) => c.path === '/api/billboards/matching')?.query).toEqual({ projectId: 'p1', advertisementTypeId: 'at' });
  });

  it('warns and does not save advertising without a billboard that suits it', async () => {
    backend(agent, project, []);
    render();
    await userEvent.click(await screen.findByRole('button', { name: /Reclame toevoegen/ }));
    const dialog = screen.getByRole('dialog', { name: 'Reclame toevoegen' });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Er is geen werfbord');
    expect(within(dialog).getByRole('button', { name: 'Toevoegen en plaatsing aanvragen' })).toBeDisabled();
  });

  it('requests a repair, removal and the sold sticker', async () => {
    const calls = backend();
    render();
    const board = await screen.findByRole('listitem', { name: 'Bord · Paneel te koop' });

    await userEvent.click(within(board).getByRole('button', { name: /Herstelling of wijziging/ }));
    let dialog = screen.getByRole('dialog', { name: 'Herstelling of wijziging aanvragen' });
    await userEvent.type(within(dialog).getByLabelText('Beschrijf het probleem of de wijziging'), 'Omgewaaid');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Aanvraag versturen' }));
    await vi.waitFor(() => expect(calls.find((c) => c.path === '/api/advertisements/a1/requests')?.body).toEqual({ jobTypeId: 'jt-repair', description: 'Omgewaaid' }));

    await userEvent.click(within(board).getByRole('button', { name: /Laten weghalen/ }));
    dialog = screen.getByRole('dialog', { name: 'Laten weghalen' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bevestigen' }));
    await vi.waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/advertisements/a1/removal')).toBe(true));

    await userEvent.click(screen.getByRole('button', { name: /Verkocht melden/ }));
    dialog = screen.getByRole('dialog', { name: 'Verkocht melden' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bevestigen' }));
    await vi.waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/projects/p1/sign')).toBe(true));
    expect(screen.getByRole('button', { name: 'Project afsluiten' })).toBeInTheDocument();
  });

  it('says "rented" for a project for rent', async () => {
    backend(agent, { ...project, purposeId: 'pu-rent' });
    render();
    expect(await screen.findByRole('button', { name: /Verhuurd melden/ })).toBeInTheDocument();
  });

  it('shows the office the same page without the customer actions', async () => {
    backend(planner);
    render();
    expect(await screen.findByRole('listitem', { name: 'Bord · Paneel te koop' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Reclame toevoegen/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Laten weghalen/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Project afsluiten' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Wacht op jouw goedkeuring' })).toBeNull();
  });

  it('shows when the work may be done, and lets the planner restrict it to some days and the morning', async () => {
    const calls = backend(planner);
    render();
    expect(await screen.findByText(/Elke werkdag, op elk uur/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Wijzigen' }));
    const dialog = screen.getByRole('dialog', { name: 'Wanneer mag het werk gebeuren?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Alleen op bepaalde dagen of uren' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'vrijdag' }));
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: 'Wanneer' }), 'In de voormiddag (voor 12:00)');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Opslaan' }));
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({
      path: '/api/projects/p1/planning-restriction',
      body: { planningRestriction: [{ weekdays: [1, 2, 3, 4], from: null, to: '12:00' }] },
    });
  });

  it('describes a restriction in a few words', async () => {
    backend(agent, {
      ...project,
      planningRestriction: [
        { weekdays: [1, 2, 3, 4, 5], from: null, to: '12:00' },
        { weekdays: [6], from: '09:00', to: '11:00' },
      ],
    } as typeof project);
    render();
    expect(await screen.findByText(/ma–vr voormiddag; za 09:00–11:00/)).toBeInTheDocument();
  });
});
