import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Job } from '../api/types';
import { addDays, today } from '../dates';
import { PlanningPage } from '../pages/PlanningPage';
import { fakeApi, renderApp } from './render';

// Leaflet does not draw in jsdom; the route minimaps are tested in route-minimap.test.tsx.
vi.mock('../components/MapView', () => ({ MapView: () => <div data-testid="map" /> }));

const job = (id: string, street: string, draftDate: string | null): Partial<Job> => ({
  id,
  projectId: `pr-${id}`,
  typeId: 't1',
  effect: 'INSTALL',
  urgencyId: 'u1',
  phase: 'REQUESTED',
  deadline: addDays(today(), 5),
  estimatedMinutes: 30,
  description: null,
  draftDate,
  address: { street, houseNumber: '1', box: null, postalCode: '9000', city: 'Gent', country: 'BE' },
  location: { lat: 51, lng: 3.7 },
});

const setup = (jobs: Partial<Job>[]) =>
  fakeApi({
    'GET /api/auth/me': [401, {}],
    'GET /api/config': [200, { lists: {}, settings: {} }],
    'GET /api/planning/changes': [200, []],
    'GET /api/users': [200, []],
    'GET /api/day-plans': [200, []],
    'GET /api/jobs': [200, { items: jobs, nextCursor: null }],
  });

const toPlanCard = async () => (await screen.findAllByText('Te plannen')).map((e) => e.closest('.to-plan')).find(Boolean) as HTMLElement;

afterEach(() => localStorage.clear());

describe('planner: jobs to plan, without those in a concept', () => {
  it('hides jobs already in a concept by default, and shows them with their day when the filter is off', async () => {
    setup([job('a', 'Veldstraat', null), job('b', 'Kouter', addDays(today(), 1))]);
    renderApp(<PlanningPage />);
    const card = await toPlanCard();
    expect(await within(card).findByText(/Veldstraat/)).toBeInTheDocument();
    expect(within(card).queryByText(/Kouter/)).not.toBeInTheDocument();
    expect(card.querySelector('.count')?.textContent).toBe('1');

    const filter = within(card).getByRole('checkbox', { name: 'Verberg taken die al in een concept staan' });
    expect(filter).toBeChecked();
    await userEvent.click(filter);
    expect(within(card).getByText(/Kouter/)).toBeInTheDocument();
    expect(within(card).getByText(/^📝 Concept /)).toBeInTheDocument();
    expect(card.querySelector('.count')?.textContent).toBe('2');
  });

  it('says when every job to plan is already in a concept', async () => {
    setup([job('b', 'Kouter', addDays(today(), 1))]);
    renderApp(<PlanningPage />);
    const card = await toPlanCard();
    expect(await within(card).findByText('Alle taken staan al in een concept. Zet de filter uit om ze te zien.')).toBeInTheDocument();
  });
});
