import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/auth-context';
import { Layout } from '../components/Layout';
import { PlanningPage } from '../pages/PlanningPage';
import type { Push } from '../push';
import { fakeApi, renderApp } from './render';

// Leaflet does not draw in jsdom.
vi.mock('../components/MapView', () => ({ MapView: () => <div data-testid="map" /> }));

const push = vi.hoisted(() => ({ current: null as unknown as Push }));
vi.mock('../push', async (original) => ({ ...(await original<typeof import('../push')>()), usePush: () => push.current }));

const setPush = (state: Push['state'], fresh = false) => {
  push.current = { state, fresh, enable: vi.fn(), disable: vi.fn(), busy: false, error: null };
  return push.current;
};

const person = (role: string) => ({ id: 'me', email: 'me@immoboost.be', firstName: 'Sam', lastName: 'Peeters', role, locale: 'nl', immoCompanyId: null });

function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().user ? children : null;
}

/** The sidebar of a signed-in user; the bell in it. */
async function sidebarAs(role: string) {
  fakeApi({ 'GET /api/auth/me': [200, person(role)] });
  renderApp(
    <SignedIn>
      <Layout />
    </SignedIn>,
  );
  await screen.findByRole('navigation', { name: 'Menu' });
  return within(screen.getByRole('complementary'));
}

describe('the 🔔 button by the user', () => {
  beforeEach(() => setPush('off'));

  it('shows a dot when notifications were never set on this device, and asks permission only on "aanzetten"', async () => {
    const p = setPush('off', true);
    const sidebar = await sidebarAs('PLANNER');
    const bell = sidebar.getByRole('button', { name: 'Meldingen: nog niet ingesteld' });
    expect(bell).toHaveTextContent('🔕');
    expect(bell.querySelector('.nav-dot')).not.toBeNull();

    await userEvent.click(bell);
    const panel = sidebar.getByRole('dialog', { name: 'Meldingen' });
    expect(within(panel).getByText(/als een plaatser zijn werkdag afsluit/)).toBeInTheDocument();
    expect(p.enable).not.toHaveBeenCalled();
    await userEvent.click(within(panel).getByRole('button', { name: 'Meldingen aanzetten' }));
    expect(p.enable).toHaveBeenCalledOnce();
  });

  it('shows they are off without a dot once set before', async () => {
    const sidebar = await sidebarAs('ADMIN');
    const bell = sidebar.getByRole('button', { name: 'Meldingen: uit' });
    expect(bell).toHaveTextContent('🔕');
    expect(bell.querySelector('.nav-dot')).toBeNull();
  });

  it('shows they are on, and turns them off', async () => {
    const p = setPush('on');
    const sidebar = await sidebarAs('INSTALLER');
    const bell = sidebar.getByRole('button', { name: 'Meldingen: aan' });
    expect(bell).toHaveTextContent('🔔');

    await userEvent.click(bell);
    const panel = sidebar.getByRole('dialog', { name: 'Meldingen' });
    expect(within(panel).getByText('Meldingen staan aan op dit toestel.')).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('button', { name: 'Uitzetten' }));
    expect(p.disable).toHaveBeenCalledOnce();
  });

  it('explains how to allow them again in the browser when they are blocked', async () => {
    setPush('denied');
    const sidebar = await sidebarAs('PLANNER');
    await userEvent.click(sidebar.getByRole('button', { name: 'Meldingen: geblokkeerd' }));
    const panel = sidebar.getByRole('dialog', { name: 'Meldingen' });
    expect(within(panel).getByText(/slotje naast het adres/)).toBeInTheDocument();
    expect(within(panel).queryByRole('button')).not.toBeInTheDocument();
  });

  it('asks to put the app on the home screen on an iPhone in Safari', async () => {
    setPush('ios-install');
    const sidebar = await sidebarAs('INSTALLER');
    await userEvent.click(sidebar.getByRole('button', { name: 'Meldingen: niet beschikbaar' }));
    expect(sidebar.getByText(/Zet de app op je beginscherm/)).toBeInTheDocument();
  });

  it('closes with Escape', async () => {
    const sidebar = await sidebarAs('PLANNER');
    const bell = sidebar.getByRole('button', { name: 'Meldingen: uit' });
    await userEvent.click(bell);
    await userEvent.keyboard('{Escape}');
    expect(sidebar.queryByRole('dialog')).not.toBeInTheDocument();
    expect(bell).toHaveFocus();
  });

  it('is also in the mobile bar', async () => {
    await sidebarAs('PLANNER');
    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Meldingen: uit' })).toBeInTheDocument();
  });

  it('is not there when the server has no push', async () => {
    setPush('hidden');
    const sidebar = await sidebarAs('PLANNER');
    expect(sidebar.queryByRole('button', { name: /^Meldingen/ })).not.toBeInTheDocument();
  });
});

describe('the planner', () => {
  it('shows no card to turn on notifications', async () => {
    setPush('off', true);
    fakeApi({
      'GET /api/auth/me': [401, {}],
      'GET /api/config': [200, { lists: {}, settings: {} }],
      'GET /api/planning/changes': [200, []],
      'GET /api/users': [200, []],
      'GET /api/day-plans': [200, []],
      'GET /api/jobs': [200, { items: [], nextCursor: null }],
      'GET /api/items': [200, []],
    });
    renderApp(<PlanningPage />, { path: '/planning?date=2026-12-15' });
    await screen.findByRole('button', { name: /dinsdag 15 december/i });
    expect(screen.queryByText('Meldingen aanzetten')).not.toBeInTheDocument();
    expect(screen.queryByText(/als een plaatser zijn werkdag afsluit/)).not.toBeInTheDocument();
  });
});
