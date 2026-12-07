import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useAuth } from '../auth/auth-context';
import { CompaniesAdmin } from '../pages/admin/CompaniesAdmin';
import { ProjectNewPage } from '../pages/ProjectNewPage';
import { fakeApi, renderApp } from './render';

// Leaflet does not draw in jsdom.
vi.mock('../components/MapView', () => ({ MapView: () => <div data-testid="map" /> }));

const admin = { id: 'me', email: 'me@immoboost.be', firstName: 'Sam', lastName: 'Admin', role: 'ADMIN', locale: 'nl', immoCompanyId: null };
const kerkstraat = { label: 'Kerkstraat 12, 9000 Gent', street: 'Kerkstraat', houseNumber: '12', postalCode: '9000', city: 'Gent', location: { lat: 51.05, lng: 3.71 } };

function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().user ? children : null;
}

const openNewCompany = async () => {
  renderApp(
    <SignedIn>
      <CompaniesAdmin />
    </SignedIn>,
    { path: '/admin/companies' },
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Nieuw immokantoor' }));
  return screen.findByRole('dialog');
};

describe('address search', () => {
  it('fills in the address from a suggestion', async () => {
    const calls = fakeApi({
      'GET /api/auth/me': [200, admin],
      'GET /api/immo-companies': [200, []],
      'GET /api/geocoding/status': [200, { available: true }],
      'GET /api/geocoding/search': [200, [kerkstraat]],
    });
    const dialog = await openNewCompany();

    await userEvent.type(await within(dialog).findByRole('combobox', { name: 'Adres zoeken' }), 'kerkstraat 12');
    await userEvent.click(await within(dialog).findByRole('option', { name: 'Kerkstraat 12, 9000 Gent' }));

    expect(within(dialog).getByLabelText('Straat')).toHaveValue('Kerkstraat');
    expect(within(dialog).getByLabelText('Nummer')).toHaveValue('12');
    expect(within(dialog).getByLabelText('Postcode')).toHaveValue('9000');
    expect(within(dialog).getByLabelText('Gemeente')).toHaveValue('Gent');
    // Debounced: one search for the whole text, not one per key.
    expect(calls.filter((c) => c.path === '/api/geocoding/search')).toHaveLength(1);
  });

  it('picks the first suggestion with Enter, without submitting the form', async () => {
    const calls = fakeApi({
      'GET /api/auth/me': [200, admin],
      'GET /api/immo-companies': [200, []],
      'GET /api/geocoding/status': [200, { available: true }],
      'GET /api/geocoding/search': [200, [kerkstraat]],
    });
    const dialog = await openNewCompany();
    const box = await within(dialog).findByRole('combobox', { name: 'Adres zoeken' });
    await userEvent.type(box, 'kerkstraat 12');
    await within(dialog).findByRole('option', { name: 'Kerkstraat 12, 9000 Gent' });
    await userEvent.keyboard('{Enter}');

    expect(within(dialog).getByLabelText('Straat')).toHaveValue('Kerkstraat');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('is not shown when the server has no address search', async () => {
    const calls = fakeApi({
      'GET /api/auth/me': [200, admin],
      'GET /api/immo-companies': [200, []],
      'GET /api/geocoding/status': [200, { available: false }],
    });
    const dialog = await openNewCompany();
    await within(dialog).findByLabelText('Straat');
    await vi.waitFor(() => expect(calls.some((c) => c.path === '/api/geocoding/status')).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(within(dialog).queryByRole('combobox', { name: 'Adres zoeken' })).not.toBeInTheDocument();
  });

  it('places the pin of a new project at the chosen address', async () => {
    const agent = { ...admin, role: 'IMMO_AGENT', immoCompanyId: 'c1' };
    const row = (id: string) => ({ id, code: id, label: { nl: id, fr: id, en: id }, sortOrder: 10, active: true });
    const calls = fakeApi({
      'GET /api/auth/me': [200, agent],
      'GET /api/config': [200, { lists: { purposes: [row('koop')], 'real-estate-types': [row('woning')], urgencies: [] }, settings: {} }],
      'GET /api/geocoding/status': [200, { available: true }],
      'GET /api/geocoding/search': [200, [kerkstraat]],
      'POST /api/projects': [201, { id: 'p9' }],
    });
    renderApp(
      <SignedIn>
        <ProjectNewPage />
      </SignedIn>,
      { path: '/projects/new', routes: [['/projects/:id', <h1 key="d">Projectdetail</h1>]] },
    );

    await userEvent.type(await screen.findByRole('combobox', { name: 'Adres zoeken' }), 'kerkstraat 12');
    await userEvent.click(await screen.findByRole('option', { name: 'Kerkstraat 12, 9000 Gent' }));
    expect(screen.getByLabelText('Gemeente')).toHaveValue('Gent');
    expect(screen.getByText('Klik op de kaart om de locatie te zetten of te verplaatsen.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Volgende →' }));
    await userEvent.selectOptions(await screen.findByLabelText('Te'), 'koop');
    await userEvent.selectOptions(screen.getByLabelText('Soort pand'), 'woning');
    await userEvent.click(screen.getByRole('button', { name: 'Volgende →' }));
    await userEvent.click(screen.getByRole('button', { name: 'Project aanmaken' }));

    await screen.findByRole('heading', { name: 'Projectdetail' });
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ street: 'Kerkstraat', city: 'Gent', location: kerkstraat.location });
  });
});
