import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/auth-context';
import type { MapMarker } from '../components/map';
import { ProjectsPage } from '../pages/ProjectsPage';
import { fakeApi, renderApp } from './render';

// Leaflet does not draw in jsdom: the map shows its markers as buttons.
vi.mock('../components/MapView', () => ({
  MapView: ({ markers = [], onMarkerClick }: { markers?: MapMarker[]; onMarkerClick?: (id: string) => void }) => (
    <div data-testid="map">
      {markers.map((m) => (
        <button key={m.id} type="button" aria-pressed={!!m.selected} onClick={() => onMarkerClick?.(m.id!)}>
          {`pin ${m.title}`}
        </button>
      ))}
    </div>
  ),
}));

const person = { id: 'me', email: 'sara@immo.be', firstName: 'Sara', lastName: 'Makelaar', role: 'IMMO_AGENT', locale: 'nl', immoCompanyId: 'c1' };
const labels = (nl: string) => ({ nl, fr: nl, en: nl });
const row = (id: string, code: string, nl: string, extra = {}) => ({ id, code, label: labels(nl), sortOrder: 10, active: true, ...extra });
const config = {
  lists: {
    'project-statuses': [row('ps-open', 'OPEN', 'Lopend', { phase: 'OPEN' }), row('ps-closing', 'CLOSING', 'Wordt afgesloten', { phase: 'CLOSING' })],
    purposes: [row('pu', 'SALE', 'Koop')],
    urgencies: [row('u', 'NORMAL', 'Normaal')],
    'advertisement-types': [row('at', 'SIGN', 'Bord')],
    'advertisement-states': [row('as', 'ACTIVE', 'Geplaatst', { phase: 'ACTIVE' })],
    'job-types': [row('jt', 'REPAIR', 'Herstelling')],
    'job-statuses': [row('js', 'PLANNED', 'Ingepland', { phase: 'PLANNED' })],
  },
  settings: {},
};
const project = (id: string, street: string, extra = {}) => ({
  id,
  immoCompanyId: 'c1',
  immoCompanyName: 'Immo Gent',
  responsibleAgentId: 'me',
  reference: `REF-${id}`,
  street,
  houseNumber: '1',
  box: null,
  postalCode: '9000',
  city: 'Gent',
  location: { lat: 51, lng: 3.7 },
  purposeId: 'pu',
  realEstateTypeId: 'rt',
  urgencyId: 'u',
  statusId: 'ps-open',
  phase: 'OPEN',
  accessNotes: null,
  createdAt: '2026-12-01T10:00:00Z',
  ...extra,
});
const p1 = project('p1', 'Kerkstraat');
const p2 = project('p2', 'Molenstraat', { statusId: 'ps-closing', phase: 'CLOSING', location: null });

/** As in the app, where pages render once the user is known. */
function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().user ? children : null;
}
/** The address bar, to check what the page writes into it. */
function Address() {
  return <output data-testid="address">{useLocation().search}</output>;
}
const page = (
  <SignedIn>
    <ProjectsPage />
    <Address />
  </SignedIn>
);
const address = () => decodeURIComponent(screen.getByTestId('address').textContent ?? '');

const planner = { ...person, id: 'pl', email: 'planner@immoboost.be', role: 'PLANNER', immoCompanyId: null };
const company = (id: string, name: string, active = true) => ({ id, name, active });

function backend(me: object = person, companies = [company('c1', 'Immo Gent'), company('c3', 'Antwerp Homes'), company('c2', 'Zeno Vastgoed', false)]) {
  return fakeApi({
    'GET /api/auth/me': [200, me],
    'GET /api/immo-companies': [200, companies],
    'GET /api/config': [200, config],
    'GET /api/projects': [200, { items: [p1, p2], nextCursor: null }],
    'GET /api/projects/p1': [
      200,
      {
        ...p1,
        advertisements: [{ id: 'a1', typeId: 'at', stateId: 'as', purposeId: 'pu', urgencyId: 'u', hasSignedSticker: false }],
        jobs: [{ id: 'j1', advertisementId: 'a1', typeId: 'jt', statusId: 'js', urgencyId: 'u', deadline: '2026-12-10', plannedDate: '2026-12-09', description: null, statusChangedAt: '' }],
      },
    ],
  });
}

describe('projects list', () => {
  it('counts the loaded projects in tiles and shows the located ones on the map', async () => {
    backend();
    renderApp(page, { path: '/projects' });
    expect(await screen.findByRole('button', { name: 'Kerkstraat 1, 9000 Gent' })).toBeInTheDocument();
    expect(screen.getByText('Actieve projecten').previousSibling).toHaveTextContent('2');
    expect(screen.getByText('Wordt afgesloten', { selector: '.tile-label' }).previousSibling).toHaveTextContent('1');
    expect(screen.getByText('Niet op de kaart').previousSibling).toHaveTextContent('1');
    const map = screen.getByTestId('map');
    expect(within(map).getAllByRole('button')).toHaveLength(1);
  });

  it('searches with the q parameter', async () => {
    const calls = backend();
    const urls: string[] = [];
    const fetch = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      urls.push(String(input));
      return fetch(input, init);
    }) as typeof globalThis.fetch;
    renderApp(page, { path: '/projects' });
    await screen.findByRole('button', { name: 'Kerkstraat 1, 9000 Gent' });
    await userEvent.type(screen.getByRole('searchbox'), 'Kerk{Enter}');
    await vi.waitFor(() => expect(urls.some((u) => u.includes('/projects') && u.includes('q=Kerk'))).toBe(true));
    expect(calls.filter((c) => c.path === '/api/projects').length).toBeGreaterThan(1);
  });

  it('opens a summary with boards and the open task when a project is picked, and marks it on the map', async () => {
    backend();
    renderApp(page, { path: '/projects' });
    await userEvent.click(await screen.findByRole('button', { name: 'Kerkstraat 1, 9000 Gent' }));
    const panel = await screen.findByRole('complementary', { name: 'Samenvatting van het project' });
    expect(await within(panel).findByText('Borden (1)')).toBeInTheDocument();
    expect(within(panel).getByText('Geplaatst')).toBeInTheDocument();
    expect(within(panel).getByText(/Open taak: Herstelling/)).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: /Project openen/ })).toHaveAttribute('href', '/projects/p1');
    expect(screen.getByRole('button', { name: /^pin Kerkstraat/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('selects the row when its marker is clicked', async () => {
    backend();
    renderApp(page, { path: '/projects' });
    await userEvent.click(await screen.findByRole('button', { name: /^pin Kerkstraat/ }));
    expect(document.getElementById('project-row-p1')).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('complementary', { name: 'Samenvatting van het project' })).toBeInTheDocument();
  });
});

describe('projects list: immo agency filter', () => {
  const projectCalls = (calls: ReturnType<typeof backend>) => calls.filter((c) => c.path === '/api/projects');

  it('is not there for an immo user, who gets no company column either', async () => {
    const calls = backend();
    renderApp(page, { path: '/projects' });
    await screen.findByRole('button', { name: 'Kerkstraat 1, 9000 Gent' });
    expect(screen.queryByRole('button', { name: /Immokantoren/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Immokantoor' })).not.toBeInTheDocument();
    expect(projectCalls(calls).every((c) => !c.query?.immoCompanyIds)).toBe(true);
    expect(calls.some((c) => c.path === '/api/immo-companies')).toBe(false);
  });

  it('lets the office pick agencies: sends immoCompanyIds and writes them into the address', async () => {
    const calls = backend(planner);
    renderApp(page, { path: '/projects' });
    await screen.findByRole('button', { name: 'Kerkstraat 1, 9000 Gent' });
    expect(screen.getByRole('columnheader', { name: 'Immokantoor' })).toBeInTheDocument();
    expect(screen.getAllByRole('cell', { name: 'Immo Gent' })).toHaveLength(2);

    await userEvent.click(screen.getByRole('button', { name: /Immokantoren: alle/ }));
    const panel = screen.getByRole('group', { name: 'Immokantoren' });
    // Alphabetical, the inactive one last.
    expect(within(panel).getAllByRole('checkbox').map((c) => c.closest('label')?.textContent)).toEqual(['Antwerp Homes', 'Immo Gent', 'Zeno VastgoedInactief']);
    expect(within(panel).queryByRole('searchbox')).not.toBeInTheDocument();

    await userEvent.click(within(panel).getByRole('checkbox', { name: /Zeno Vastgoed/ }));
    expect(screen.getByRole('button', { name: /Immokantoren: 2 gekozen/ })).toBeInTheDocument();
    expect(address()).toBe('?companies=c3,c1');
    await waitFor(() => expect(projectCalls(calls).at(-1)?.query?.immoCompanyIds).toBe('c3,c1'));

    await userEvent.click(within(panel).getByRole('button', { name: 'Geen' }));
    expect(await screen.findByText('Geen immokantoren gekozen. Kies ze bij "Immokantoren".')).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('checkbox', { name: 'Antwerp Homes' }));
    expect(address()).toBe('?companies=c3');
    await waitFor(() => expect(projectCalls(calls).at(-1)?.query?.immoCompanyIds).toBe('c3'));

    await userEvent.click(within(panel).getByRole('button', { name: 'Alle' }));
    expect(address()).toBe('');
    expect(screen.getByRole('button', { name: /Immokantoren: alle/ })).toBeInTheDocument();
  });

  it('starts from the address, with the state and the search too', async () => {
    const calls = backend(planner);
    renderApp(page, { path: '/projects?state=all&q=Kerk&companies=c1,c2' });
    await screen.findByRole('button', { name: 'Kerkstraat 1, 9000 Gent' });
    expect(projectCalls(calls)[0].query).toMatchObject({ state: 'all', q: 'Kerk', immoCompanyIds: 'c1,c2' });
    expect(screen.getByRole('button', { name: /Immokantoren: 2 gekozen/ })).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveValue('Kerk');
    expect(screen.getByRole('tab', { name: 'Alle' })).toHaveAttribute('aria-selected', 'true');

    await userEvent.click(screen.getByRole('tab', { name: 'Afgesloten' }));
    expect(address()).toBe('?state=closed&q=Kerk&companies=c1,c2');
  });

  it('gets a search field when there are many agencies', async () => {
    backend(planner, Array.from({ length: 10 }, (_, i) => company(`c${i}`, `Kantoor ${String.fromCharCode(65 + i)}`)));
    renderApp(page, { path: '/projects' });
    await userEvent.click(await screen.findByRole('button', { name: /Immokantoren: alle/ }));
    const panel = screen.getByRole('group', { name: 'Immokantoren' });
    await userEvent.type(within(panel).getByRole('searchbox', { name: 'Zoeken in Immokantoren' }), 'or c');
    expect(within(panel).getAllByRole('checkbox').map((c) => c.closest('label')?.textContent)).toEqual(['Kantoor C']);
  });
});
