import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useAuth } from '../auth/auth-context';
import { Layout } from '../components/Layout';
import { fakeApi, renderApp } from './render';

const person = (role: string) => ({ id: 'me', email: 'me@immoboost.be', firstName: 'Sam', lastName: 'Peeters', role, locale: 'nl', immoCompanyId: null });

/** As in the app, where the layout renders once the user is known. */
function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().user ? children : null;
}

const linksIn = (nav: HTMLElement) => within(nav).getAllByRole('link').map((a) => a.textContent);

async function renderAs(role: string, path = '/', pattern?: string) {
  fakeApi({ 'GET /api/auth/me': [200, person(role)], 'POST /api/auth/sign-out': [204, null] });
  renderApp(<SignedIn><Layout /></SignedIn>, { path, pattern, routes: [['/sign-in', <p key="sign-in">sign-in page</p>]] });
  return screen.findByRole('navigation', { name: 'Menu' });
}

describe('sidebar', () => {
  beforeEach(() => localStorage.clear());

  it('shows an immo agent their projects, approvals and invoices, and no administration', async () => {
    expect(linksIn(await renderAs('IMMO_AGENT'))).toEqual(['🏠Projecten', '✅Goedkeuringen', '🧾Facturen']);
    expect(screen.queryByRole('navigation', { name: 'Beheer' })).not.toBeInTheDocument();
  });

  it('shows an installer their day', async () => {
    expect(linksIn(await renderAs('INSTALLER'))).toEqual(['📅Mijn dag']);
    expect(screen.queryByRole('navigation', { name: 'Beheer' })).not.toBeInTheDocument();
  });

  it('counts the changed plans an installer has not seen yet by "Mijn dag"', async () => {
    const plan = (id: string, changes: number) => ({ id, status: 'PUBLISHED', unseenChanges: Array.from({ length: changes }, () => ({ kind: 'STOP_ADDED' })) });
    fakeApi({ 'GET /api/auth/me': [200, person('INSTALLER')], 'GET /api/day-plans': [200, [plan('a', 2), plan('b', 0), plan('c', 1)]] });
    renderApp(<SignedIn><Layout /></SignedIn>);
    const nav = await screen.findByRole('navigation', { name: 'Menu' });
    expect(await within(nav).findByText('2 gewijzigde planningen nog niet gezien')).toBeInTheDocument();
  });

  it('shows the office planning, review, jobs and projects, with the administration sections they may use', async () => {
    const nav = await renderAs('PLANNER');
    expect(within(nav).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/planning', '/review', '/jobs', '/projects']);
    const admin = screen.getByRole('navigation', { name: 'Beheer' });
    await userEvent.click(within(admin).getByRole('button', { name: 'Beheer openen' }));
    expect(linksIn(admin)).toEqual(['Werkuren', 'Voorraad']);
    expect(within(admin).getByRole('link', { name: 'Werkuren' })).toHaveAttribute('href', '/admin/schedules');
  });

  it('gives an immo company admin their administration sections', async () => {
    await renderAs('IMMO_ADMIN', '/admin/users', '/admin/*');
    expect(linksIn(screen.getByRole('navigation', { name: 'Beheer' }))).toEqual(['Gebruikers', 'Immokantoren']);
  });

  it('marks the page that is open', async () => {
    const nav = await renderAs('ADMIN', '/jobs');
    expect(within(nav).getByRole('link', { name: 'Taken' })).toHaveClass('active');
    expect(within(nav).getByRole('link', { name: 'Planning' })).not.toHaveClass('active');
  });

  it('shows who is signed in, and signs them out', async () => {
    await renderAs('PLANNER');
    expect(screen.getByText('Sam Peeters')).toBeInTheDocument();
    expect(screen.getByText('Planner')).toBeInTheDocument();
    expect(screen.getByLabelText('Taal')).toHaveValue('nl');
    await userEvent.click(screen.getByRole('button', { name: 'Afmelden' }));
    expect(await screen.findByText('sign-in page')).toBeInTheDocument();
  });

  it('opens and closes the menu with its button', async () => {
    await renderAs('INSTALLER');
    const button = screen.getByRole('button', { name: 'Menu openen of sluiten' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes the menu when a link in it is followed', async () => {
    const nav = await renderAs('PLANNER', '/planning', '/*');
    const button = screen.getByRole('button', { name: 'Menu openen of sluiten' });
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(within(nav).getByRole('link', { name: 'Taken' }));
    expect(within(nav).getByRole('link', { name: 'Taken' })).toHaveClass('active');
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes the menu when a link outside it is followed', async () => {
    await renderAs('PLANNER', '/jobs', '/*');
    const button = screen.getByRole('button', { name: 'Menu openen of sluiten' });
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(within(screen.getByRole('banner')).getByRole('link', { name: 'ImmoBoost' }));
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps the menu open while the page stays the same', async () => {
    const nav = await renderAs('PLANNER', '/jobs', '/*');
    const button = screen.getByRole('button', { name: 'Menu openen of sluiten' });
    await userEvent.click(button);
    await userEvent.click(within(nav).getByRole('link', { name: 'Taken' }));
    expect(button).toHaveAttribute('aria-expanded', 'true');
  });

  describe('administration group', () => {
    const toggle = () => within(screen.getByRole('navigation', { name: 'Beheer' })).getByRole('button');

    it('is folded by default', async () => {
      await renderAs('ADMIN');
      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
      expect(toggle()).toHaveAccessibleName('Beheer openen');
      expect(toggle()).toHaveAttribute('aria-controls', 'side-nav-admin');
      expect(screen.queryByRole('link', { name: 'Gebruikers' })).not.toBeInTheDocument();
    });

    it('opens and closes with a click', async () => {
      await renderAs('ADMIN');
      await userEvent.click(toggle());
      expect(toggle()).toHaveAttribute('aria-expanded', 'true');
      expect(toggle()).toHaveAccessibleName('Beheer sluiten');
      expect(screen.getByRole('link', { name: 'Gebruikers' })).toHaveAttribute('href', '/admin/users');
      await userEvent.click(toggle());
      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('link', { name: 'Gebruikers' })).not.toBeInTheDocument();
    });

    it('is open on an administration page, with that section marked', async () => {
      await renderAs('ADMIN', '/admin/users', '/admin/*');
      expect(toggle()).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('link', { name: 'Gebruikers' })).toHaveClass('active');
    });

    it('opens when an administration page is opened', async () => {
      await renderAs('PLANNER', '/jobs', '/*');
      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
      await userEvent.click(toggle());
      await userEvent.click(screen.getByRole('link', { name: 'Werkuren' }));
      await userEvent.click(toggle());
      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
      await userEvent.click(within(screen.getByRole('navigation', { name: 'Menu' })).getByRole('link', { name: 'Taken' }));
      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    });

    it('remembers the choice after a reload', async () => {
      await renderAs('ADMIN');
      await userEvent.click(toggle());
      cleanup();
      await renderAs('ADMIN');
      expect(toggle()).toHaveAttribute('aria-expanded', 'true');

      // Closed again by hand: it stays closed, also after a reload.
      await userEvent.click(toggle());
      cleanup();
      await renderAs('ADMIN');
      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    });
  });
});
