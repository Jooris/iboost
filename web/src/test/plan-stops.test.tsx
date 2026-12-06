import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DayPlan } from '../api/types';
import { PlanStops } from '../components/PlanStops';
import { messages } from '../i18n/messages';
import { fakeApi, renderApp } from './render';

const plan: DayPlan = {
  id: 'p1',
  date: '2026-12-08',
  status: 'PUBLISHED',
  installerId: 'i1',
  installerName: 'Tom Claes',
  licensePlate: '1-ABC-123',
  totalDriveSeconds: 1800,
  totalDistanceMeters: 25_000,
  stops: [
    { id: 's0', sequence: 0, type: 'START', plannedArrival: '2026-12-08T07:00:00Z', plannedDeparture: '2026-12-08T07:00:00Z', driveSecondsFromPrevious: 0, distanceMetersFromPrevious: 0, projectId: null, project: null, warehouse: null, jobs: [], loads: [] },
    {
      id: 's1', sequence: 1, type: 'WAREHOUSE', plannedArrival: '2026-12-08T07:20:00Z', plannedDeparture: '2026-12-08T07:35:00Z', driveSecondsFromPrevious: 1200, distanceMetersFromPrevious: 15_000,
      projectId: null, project: null, warehouse: { name: 'Depot Gent', location: { lat: 51, lng: 3.7 } }, jobs: [],
      loads: [{ itemId: 'b', sku: 'BLOCK', name: 'Betonblok', unit: 'st', quantity: 4 }, { itemId: 'p', sku: 'P', name: 'Paneel', unit: 'st', quantity: -1 }],
    },
    {
      id: 's2', sequence: 2, type: 'JOB', plannedArrival: '2026-12-08T07:45:00Z', plannedDeparture: '2026-12-08T08:30:00Z', driveSecondsFromPrevious: 600, distanceMetersFromPrevious: 10_000,
      projectId: 'pr1', project: { street: 'Kerkstraat', houseNumber: '1', box: null, postalCode: '9000', city: 'Gent', accessNotes: 'Sleutel bij buren', immoCompany: 'Immo A', location: { lat: 51.04, lng: 3.7 } }, warehouse: null,
      jobs: [{ id: 'j1', typeId: 't1', statusId: 'st1', phase: 'PLANNED', deadline: '2026-12-10', estimatedMinutes: 45, description: null }], loads: [],
    },
  ],
};

describe('day plan stops', () => {
  it('shows times, loads and the job stop with its address', async () => {
    fakeApi({ 'GET /api/auth/me': [401, {}], 'GET /api/config': [200, { lists: {}, settings: {} }] });
    renderApp(<PlanStops plan={plan} showNavigation />);
    expect(await screen.findByText(/Depot Gent/)).toBeInTheDocument();
    expect(screen.getByText(/Laden 4 st Betonblok/)).toBeInTheDocument();
    expect(screen.getByText(/Lossen 1 st Paneel/)).toBeInTheDocument();
    expect(screen.getByText('Kerkstraat 1, 9000 Gent')).toBeInTheDocument();
    expect(screen.getByText('Sleutel bij buren')).toBeInTheDocument();
    expect(screen.getByText('08:45')).toBeInTheDocument(); // Brussels time
    expect(screen.getAllByRole('link', { name: 'Navigeren' })).toHaveLength(2);
  });
});

describe('translations', () => {
  it('has every text in Dutch and French', () => {
    for (const locale of ['nl', 'fr'] as const) {
      for (const [key, text] of Object.entries(messages[locale])) expect(text, `${locale} ${key}`).not.toBe('');
      expect(Object.keys(messages[locale]).sort()).toEqual(Object.keys(messages.en).sort());
    }
  });
});
