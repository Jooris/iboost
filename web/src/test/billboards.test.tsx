import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DayPlan } from '../api/types';
import { today } from '../dates';
import { BillboardsAdmin } from '../pages/admin/BillboardsAdmin';
import { MyDayPage } from '../pages/MyDayPage';
import { fakeApi, renderApp } from './render';

const labels = (nl: string) => ({ nl, fr: nl, en: nl });
const row = (id: string, code: string, nl: string, extra = {}) => ({ id, code, label: labels(nl), sortOrder: 10, active: true, ...extra });
const config = {
  lists: {
    purposes: [row('pu-sale', 'FOR_SALE', 'Te koop')],
    'real-estate-types': [row('rt-house', 'HOUSE', 'Huis')],
    'advertisement-types': [row('at', 'BILLBOARD', 'Werfbord')],
    'job-statuses': [row('st-planned', 'PLANNED', 'Gepland', { phase: 'PLANNED' })],
    'job-types': [row('jt', 'INSTALL', 'Plaatsen', { effect: 'INSTALL' })],
  },
  settings: {},
};
const admin = { id: 'me', email: 'me@immoboost.be', firstName: 'Sam', lastName: 'Admin', role: 'ADMIN', locale: 'nl', immoCompanyId: null };
const installer = { ...admin, id: 'inst1', role: 'INSTALLER' };
const board = (id: string, name: string, extra = {}) => ({
  id,
  sku: id.toUpperCase(),
  name,
  immoCompanyId: 'c1',
  immoCompanyName: 'Immo A',
  advertisementTypeId: null,
  purposeId: 'pu-sale',
  realEstateTypeId: null,
  widthCm: 120,
  heightCm: 80,
  volumeLiters: 0,
  weightKg: 0,
  unitPriceCents: null,
  active: true,
  pictureUrl: `/api/billboards/${id}/picture?v=1`,
  stock: { warehouse: 4, vans: 1, sites: 2 },
  jobCount: 0,
  ...extra,
});

describe('billboards admin', () => {
  it('lists the active billboards, deletes an unused one and only disables one in use', async () => {
    const calls = fakeApi({
      'GET /api/auth/me': [200, admin],
      'GET /api/config': [200, config],
      'GET /api/immo-companies': [200, [{ id: 'c1', name: 'Immo A' }]],
      'GET /api/billboards': [200, [board('b1', 'Bord te koop'), board('b2', 'Bord in gebruik', { jobCount: 3 })]],
      'DELETE /api/billboards/b1': [204, null],
      'PATCH /api/billboards/b2': [200, {}],
    });
    renderApp(<BillboardsAdmin />, { path: '/admin/billboards' });
    const used = (await screen.findByText('Bord in gebruik')).closest('tr')!;
    const unused = screen.getByText('Bord te koop').closest('tr')!;
    expect(calls.find((c) => c.path === '/api/billboards')?.query).toEqual({ state: 'active' });
    expect(within(unused).getByRole('img', { name: 'Foto van Bord te koop' })).toHaveAttribute('src', '/api/billboards/b1/picture?v=1');
    expect(within(unused).getByText('4 / 1 / 2')).toBeInTheDocument();
    expect(within(unused).getByText('Te koop')).toBeInTheDocument();

    expect(within(used).queryByRole('button', { name: 'Verwijderen' })).toBeNull();
    await userEvent.click(within(used).getByRole('button', { name: 'Op niet actief zetten' }));
    await vi.waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ active: false }));

    await userEvent.click(within(unused).getByRole('button', { name: 'Verwijderen' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Verwijderen' }));
    await vi.waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/billboards/b1')).toBe(true));
  });

  it('creates a billboard in a standard size, then uploads its picture', async () => {
    const calls = fakeApi({
      'GET /api/auth/me': [200, admin],
      'GET /api/config': [200, config],
      'GET /api/immo-companies': [200, [{ id: 'c1', name: 'Immo A' }]],
      'GET /api/billboards': [200, []],
      'POST /api/billboards': [201, board('new', 'Nieuw')],
      'POST /api/billboards/new/picture': [200, board('new', 'Nieuw')],
    });
    renderApp(<BillboardsAdmin />, { path: '/admin/billboards' });
    await userEvent.click(await screen.findByRole('button', { name: 'Nieuw werfbord' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Code'), 'A-SALE');
    await userEvent.type(within(dialog).getByLabelText(/^Naam/), 'Te koop groot');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Klant/), 'c1');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Afmeting/), '200x100');
    expect(within(dialog).getByRole('button', { name: 'Opslaan' })).toBeDisabled();
    globalThis.URL.createObjectURL = () => 'blob:preview';
    globalThis.URL.revokeObjectURL = () => undefined;
    await userEvent.upload(within(dialog).getByLabelText(/^Foto/), new File(['x'], 'bord.jpg', { type: 'image/jpeg' }));
    // Without its picture a new billboard can't be saved.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Opslaan' }));
    await vi.waitFor(() => expect(calls.map((c) => `${c.method} ${c.path}`)).toContain('POST /api/billboards/new/picture'));
    expect(calls.find((c) => c.method === 'POST' && c.path === '/api/billboards')?.body).toMatchObject({ sku: 'A-SALE', name: 'Te koop groot', immoCompanyId: 'c1', widthCm: 200, heightCm: 100, purposeId: null });
  });
});

describe('billboards on my day', () => {
  it('lists the billboards to have in the van, and shows each job its billboard', async () => {
    const day = today();
    const at = (clock: string) => new Date(`${day}T${clock}:00`).toISOString();
    const plan: DayPlan = {
      id: 'p1',
      date: day,
      status: 'PUBLISHED',
      installerId: 'inst1',
      installerName: 'Jo',
      licensePlate: '1-ABC-123',
      totalDriveSeconds: 0,
      totalDistanceMeters: 0,
      stops: [
        {
          id: 's2', sequence: 1, type: 'JOB', plannedArrival: at('08:05'), plannedDeparture: at('08:50'), driveSecondsFromPrevious: 0, distanceMetersFromPrevious: 0,
          projectId: 'pr1', project: { street: 'Kerkstraat', houseNumber: '1', box: null, postalCode: '9000', city: 'Gent', accessNotes: null, immoCompany: 'Immo A', location: { lat: 51.04, lng: 3.7 } }, warehouse: null,
          jobs: [{ id: 'j1', typeId: 'jt', statusId: 'st-planned', phase: 'PLANNED', deadline: day, estimatedMinutes: 45, description: null }], loads: [],
        },
      ],
    } as DayPlan;
    const b = board('b1', 'Bord te koop');
    fakeApi({
      'GET /api/auth/me': [200, installer],
      'GET /api/config': [200, config],
      'GET /api/day-plans': [200, [plan]],
      'GET /api/day-plans/p1/billboards': [200, { bring: [{ ...b, quantity: 2, inVan: 1 }], bringBack: [], jobs: { j1: [{ direction: 'OUT', quantity: 2, billboard: b }] } }],
    });
    renderApp(<MyDayPage />, { path: '/my-day' });
    const card = await screen.findByRole('region', { name: 'Werfborden in de bestelwagen vandaag' });
    expect(within(card).getByText('2× Bord te koop')).toBeInTheDocument();
    expect(within(card).getByText('In de bestelwagen: 1, nog 1 te laden')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Kerkstraat 1/ });
    expect(within(link).getByText('Plaats 2× Bord te koop')).toBeInTheDocument();
    expect(within(link).getByRole('img', { name: 'Foto van Bord te koop' })).toBeInTheDocument();
  });
});
