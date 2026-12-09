import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { LatLng } from '../api/types';
import { useAuth } from '../auth/auth-context';
import type { MapMarker } from '../components/map';
import { ProjectNewPage } from '../pages/ProjectNewPage';
import { fakeApi, renderApp } from './render';

// Leaflet does not draw in jsdom: the map shows its pins as text and a click picks a fixed point.
vi.mock('../components/MapView', () => ({
  MapView: ({ markers = [], onPick }: { markers?: MapMarker[]; onPick?: (p: LatLng) => void }) => (
    <div data-testid="map">
      {markers.map((m) => (
        <span key={`${m.position.lat},${m.position.lng}`}>{`pin ${m.position.lat},${m.position.lng}`}</span>
      ))}
      {onPick && (
        <button type="button" onClick={() => onPick({ lat: 51.2, lng: 4.4 })}>
          kaart klikken
        </button>
      )}
    </div>
  ),
}));

const person = { id: 'me', email: 'sara@immo.be', firstName: 'Sara', lastName: 'Makelaar', role: 'IMMO_AGENT', locale: 'nl', immoCompanyId: 'c1' };
const labels = (nl: string) => ({ nl, fr: nl, en: nl });
const row = (id: string, nl: string, extra = {}) => ({ id, code: id.toUpperCase(), label: labels(nl), sortOrder: 10, active: true, ...extra });
const config = {
  lists: {
    purposes: [row('pu-sale', 'Koop')],
    'real-estate-types': [row('rt-house', 'Woning')],
    urgencies: [row('u-normal', 'Normaal', { isDefault: true }), row('u-high', 'Dringend', { sortOrder: 20 })],
  },
  settings: {},
};

function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().user ? children : null;
}

const open = (routes: Parameters<typeof fakeApi>[0] = {}) => {
  const calls = fakeApi({
    'GET /api/auth/me': [200, person],
    'GET /api/config': [200, config],
    'GET /api/geocoding/status': [200, { available: false }],
    'POST /api/projects': [201, { id: 'p9' }],
    ...routes,
  });
  renderApp(
    <SignedIn>
      <ProjectNewPage />
    </SignedIn>,
    { path: '/projects/new', routes: [['/projects/:id', <h1 key="d">Projectdetail</h1>]] },
  );
  return calls;
};

const overview = () => screen.getByRole('heading', { name: 'Overzicht', level: 2 }).closest('section')!;
const next = () => userEvent.click(screen.getByRole('button', { name: 'Volgende →' }));

async function fillAddress() {
  await userEvent.type(await screen.findByLabelText('Straat'), 'Kerkstraat');
  await userEvent.type(screen.getByLabelText('Nummer'), '12');
  await userEvent.type(screen.getByLabelText('Postcode'), '9000');
  await userEvent.type(screen.getByLabelText('Gemeente'), 'Gent');
}

describe('new project', () => {
  it('walks through the steps and creates the project with one POST', async () => {
    const calls = open();
    await fillAddress();
    await userEvent.click(screen.getByRole('button', { name: 'kaart klikken' }));
    expect(screen.getByText('pin 51.2,4.4')).toBeInTheDocument();
    await next();

    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Project');
    await userEvent.selectOptions(await screen.findByLabelText('Te'), 'Koop');
    await userEvent.selectOptions(screen.getByLabelText('Soort pand'), 'Woning');
    await userEvent.selectOptions(screen.getByLabelText('Dringendheid'), 'Dringend');
    await userEvent.type(screen.getByLabelText('Referentie'), 'IVD-1');
    await userEvent.type(screen.getByLabelText('Toegang'), 'Sleutel bij de buren');
    await next();

    const summary = overview();
    expect(summary).toHaveTextContent('Kerkstraat 12');
    expect(summary).toHaveTextContent('Dringend');
    expect(summary).toHaveTextContent('Sleutel bij de buren');
    expect(within(summary).queryByText(/Nog geen locatie/)).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await userEvent.click(screen.getByRole('button', { name: 'Project aanmaken' }));
    expect(await screen.findByRole('heading', { name: 'Projectdetail' })).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({
      path: '/api/projects',
      body: {
        street: 'Kerkstraat',
        houseNumber: '12',
        box: null,
        postalCode: '9000',
        city: 'Gent',
        reference: 'IVD-1',
        purposeId: 'pu-sale',
        realEstateTypeId: 'rt-house',
        urgencyId: 'u-high',
        accessNotes: 'Sleutel bij de buren',
        location: { lat: 51.2, lng: 4.4 },
      },
    });
  });

  it('does not move on while a required field of the step is empty', async () => {
    open();
    await screen.findByLabelText('Straat');
    await next();
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Adres');

    await fillAddress();
    await next();
    await next();
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Project');
  });

  it('keeps what was filled in when going back to change it, and leaves out the default urgency', async () => {
    const calls = open();
    await fillAddress();
    await next();
    await userEvent.selectOptions(await screen.findByLabelText('Te'), 'Koop');
    await userEvent.selectOptions(screen.getByLabelText('Soort pand'), 'Woning');
    await next();

    expect(overview()).toHaveTextContent(/Nog geen locatie/);
    await userEvent.click(screen.getByRole('button', { name: 'Wijzig: Adres' }));
    expect(screen.getByLabelText('Straat')).toHaveValue('Kerkstraat');
    await userEvent.clear(screen.getByLabelText('Nummer'));
    await userEvent.type(screen.getByLabelText('Nummer'), '14');
    await next();
    expect(screen.getByLabelText('Te')).toHaveValue('pu-sale');
    await next();

    await userEvent.click(screen.getByRole('button', { name: 'Project aanmaken' }));
    await screen.findByRole('heading', { name: 'Projectdetail' });
    const body = calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>;
    expect(body).toMatchObject({ houseNumber: '14', reference: null, accessNotes: null, location: null });
    expect(body).not.toHaveProperty('urgencyId');
  });

  it('shows what the server refuses and stays on the overview', async () => {
    open({ 'POST /api/projects': [400, { message: ['postalCode must be 4 digits'] }] });
    await fillAddress();
    await next();
    await userEvent.selectOptions(await screen.findByLabelText('Te'), 'Koop');
    await userEvent.selectOptions(screen.getByLabelText('Soort pand'), 'Woning');
    await next();
    await userEvent.click(screen.getByRole('button', { name: 'Project aanmaken' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('postalCode must be 4 digits');
    expect(overview()).toBeInTheDocument();
  });
});
