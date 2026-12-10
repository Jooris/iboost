import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DayPlan, PlanStop } from '../api/types';
import type { MapMarker } from '../components/map';
import { RouteMinimap } from '../components/RouteMinimap';
import { fakeApi, renderApp } from './render';

// Leaflet does not draw in jsdom: the map lists its markers and route.
vi.mock('../components/MapView', () => ({
  MapView: ({ markers = [], route = [], interactive = true }: { markers?: MapMarker[]; route?: unknown[]; interactive?: boolean }) => (
    <div data-testid={interactive ? 'map' : 'minimap'}>
      {markers.map((m, i) => (
        <span key={i}>{`${m.kind}:${m.label}`}</span>
      ))}
      <span>{`route:${route.length}`}</span>
    </div>
  ),
}));

const at = (lat: number, lng: number) => ({ lat, lng });
const stop = (sequence: number, type: PlanStop['type'], location: { lat: number; lng: number } | null): PlanStop => ({
  id: `s${sequence}`,
  sequence,
  type,
  plannedArrival: '2026-12-10T08:00:00Z',
  plannedDeparture: '2026-12-10T08:10:00Z',
  driveSecondsFromPrevious: 0,
  distanceMetersFromPrevious: 0,
  projectId: type === 'JOB' ? `p${sequence}` : null,
  project: type === 'JOB' ? { street: 'Kerkstraat', houseNumber: String(sequence), box: null, postalCode: '9000', city: 'Gent', accessNotes: null, immoCompany: null, location } : null,
  warehouse: type === 'WAREHOUSE' ? { name: 'Magazijn', location } : null,
  jobs: [],
  loads: [],
});
const plan = (stops: PlanStop[], home: { lat: number; lng: number } | null = at(51, 4)): DayPlan => ({
  id: 'dp1',
  date: '2026-12-10',
  status: 'DRAFT',
  installerId: 'i1',
  installerName: 'Jo Plaatser',
  licensePlate: '1-ABC-123',
  home,
  totalDriveSeconds: 0,
  totalDistanceMeters: 0,
  stops,
});

describe('route minimap in the planning', () => {
  it('shows the day from home and back, the stops in order, and opens it large', async () => {
    fakeApi({ 'GET /api/auth/me': [401, {}] });
    const stops = [stop(1, 'START', null), stop(2, 'WAREHOUSE', at(51.05, 4.05)), stop(3, 'JOB', at(51.1, 4.1)), stop(4, 'JOB', at(51.2, 4.2)), stop(5, 'END', null)];
    renderApp(<RouteMinimap plan={plan(stops)} />);
    const mini = await screen.findByTestId('minimap');
    // Home once (start and end are the same place), not numbered; the route runs home to home.
    expect(within(mini).getAllByText(/:/).map((e) => e.textContent)).toEqual(['home:H', 'warehouse:W', 'job:1', 'job:2', 'route:5']);

    await userEvent.click(screen.getByRole('button', { name: 'Toon de route van Jo Plaatser op een grote kaart' }));
    const dialog = await screen.findByRole('dialog', { name: 'Route van Jo Plaatser' });
    expect(within(dialog).getByTestId('map')).toHaveTextContent('job:2');
  });

  it('leaves home out when the van has no location', async () => {
    fakeApi({ 'GET /api/auth/me': [401, {}] });
    renderApp(<RouteMinimap plan={plan([stop(1, 'START', null), stop(2, 'JOB', at(51.1, 4.1)), stop(3, 'END', null)], null)} />);
    expect(within(await screen.findByTestId('minimap')).getAllByText(/:/).map((e) => e.textContent)).toEqual(['job:1', 'route:1']);
  });

  it('shows nothing when no stop is on the map', () => {
    fakeApi({ 'GET /api/auth/me': [401, {}] });
    renderApp(<RouteMinimap plan={plan([stop(1, 'JOB', null)], null)} />);
    expect(screen.queryByTestId('minimap')).not.toBeInTheDocument();
  });
});
