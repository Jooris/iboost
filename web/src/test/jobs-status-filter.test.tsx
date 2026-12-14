import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { ConfigRow } from '../api/types';
import { JobsPage } from '../pages/JobsPage';
import { fakeApi, renderApp } from './render';

const status = (id: string, phase: string, nl: string, sortOrder: number, active = true): ConfigRow => ({
  id,
  code: id.toUpperCase(),
  label: { nl, fr: nl, en: nl },
  phase,
  sortOrder,
  active,
  color: '#3366cc',
});

const statuses = [
  status('s-req', 'REQUESTED', 'Nieuw', 1),
  status('s-old', 'REQUESTED', 'Verouderd', 2, false),
  status('s-plan', 'PLANNED', 'Bij installateur', 1),
  status('s-busy', 'IN_PROGRESS', 'Onderweg', 1),
  status('s-done', 'WORK_DONE', 'Klaar', 1),
  status('s-photo', 'WORK_DONE', 'Wacht op foto', 2),
  status('s-ok', 'ACCEPTED', 'Goedgekeurd', 1),
];

/** Shows the address bar, so tests can read ?status=. */
function Where() {
  return <output data-testid="where">{useLocation().search}</output>;
}

const setup = () =>
  fakeApi({
    'GET /api/auth/me': [401, {}],
    'GET /api/config': [200, { lists: { 'job-statuses': statuses }, settings: {} }],
    'GET /api/jobs': [200, { items: [], nextCursor: null }],
  });

const render = (path = '/jobs') =>
  renderApp(
    <>
      <JobsPage />
      <Where />
    </>,
    { path },
  );

const inAddress = () => new URLSearchParams(screen.getByTestId('where').textContent ?? '').get('status');
const lastJobsQuery = (calls: ReturnType<typeof setup>) => calls.filter((c) => c.path === '/api/jobs').at(-1)?.query;
const chip = (name: string) => screen.getByRole('button', { name });

afterEach(() => localStorage.clear());

describe('jobs: filter on statuses', () => {
  it('starts on Open: its statuses in the address and in the request, inactive ones hidden', async () => {
    const calls = setup();
    render();
    await waitFor(() => expect(inAddress()).toBe('s-req,s-plan,s-busy'));
    expect(chip('Open')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('Nieuw')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('Klaar')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: 'Verouderd' })).not.toBeInTheDocument();
    expect(screen.getByText('3 statussen')).toBeInTheDocument();
    await waitFor(() => expect(lastJobsQuery(calls)).toMatchObject({ statusIds: 's-req,s-plan,s-busy' }));
  });

  it('combines two statuses into one request with both', async () => {
    const calls = setup();
    render('/jobs?status=s-req');
    await userEvent.click(await screen.findByRole('button', { name: 'Klaar' }));
    await waitFor(() => expect(lastJobsQuery(calls)).toMatchObject({ statusIds: 's-req,s-done' }));
    expect(inAddress()).toBe('s-req,s-done');
    expect(screen.getByText('2 statussen')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('turns on exactly the statuses of a quick choice, and marks it', async () => {
    const calls = setup();
    render('/jobs?status=s-req,s-ok');
    await userEvent.click(await screen.findByRole('button', { name: 'Na te kijken' }));
    expect(inAddress()).toBe('s-done,s-photo');
    expect(chip('Na te kijken')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('Nieuw')).toHaveAttribute('aria-pressed', 'false');
    expect(chip('Goedgekeurd')).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() => expect(lastJobsQuery(calls)).toMatchObject({ statusIds: 's-done,s-photo' }));
  });

  it('switches a whole phase with its name, and clears everything', async () => {
    const calls = setup();
    render('/jobs?status=s-done');
    await userEvent.click(await screen.findByRole('button', { name: 'Uitgevoerd' }));
    expect(inAddress()).toBe('s-done,s-photo');
    await userEvent.click(screen.getByRole('button', { name: 'Uitgevoerd' }));
    expect(inAddress()).toBe('');

    await userEvent.click(screen.getByRole('button', { name: 'Nieuw' }));
    await userEvent.click(screen.getByRole('button', { name: 'Alles wissen' }));
    expect(inAddress()).toBe('');
    expect(screen.getByText('Alle statussen')).toBeInTheDocument();
    await waitFor(() => expect(lastJobsQuery(calls)).toMatchObject({ phases: 'REQUESTED,PLANNED,IN_PROGRESS,WORK_DONE,ACCEPTED,INVOICED,CANCELLED' }));
    expect(lastJobsQuery(calls)).not.toHaveProperty('statusIds');
  });

  it('remembers the last choice for a visit without ?status=', async () => {
    setup();
    const first = render('/jobs?status=s-ok');
    await screen.findByRole('button', { name: 'Goedgekeurd' });
    first.unmount();

    const calls = setup();
    render('/jobs');
    await waitFor(() => expect(inAddress()).toBe('s-ok'));
    expect(chip('Te factureren')).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(lastJobsQuery(calls)).toMatchObject({ statusIds: 's-ok' }));
  });
});
