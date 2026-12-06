import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useAuth } from '../auth/auth-context';
import { AdminLayout } from '../pages/admin/AdminLayout';
import { ListsAdmin } from '../pages/admin/ConfigAdmin';
import { SchedulesAdmin } from '../pages/admin/SchedulesAdmin';
import { fakeApi, renderApp } from './render';

const person = (role: string) => ({ id: 'me', email: 'me@immoboost.be', firstName: 'Sam', lastName: 'Admin', role, locale: 'nl', immoCompanyId: null });
const labels = (nl: string) => ({ nl, fr: nl, en: nl });
const status = (id: string, code: string, phase: string, sortOrder: number) => ({ id, code, label: labels(code.toLowerCase()), sortOrder, active: true, phase, isDefaultForPhase: true, color: '#22c55e' });
const emptyLists = { purposes: [], 'real-estate-types': [], 'ground-types': [], 'item-categories': [], 'advertisement-types': [], urgencies: [], 'job-types': [], 'project-statuses': [], 'advertisement-states': [] };
const config = {
  lists: { ...emptyLists, 'job-statuses': [status('s1', 'NEW', 'REQUESTED', 10), status('s2', 'DONE', 'WORK_DONE', 20)] },
  jobStatusTransitions: [],
  publicHolidays: [],
  settings: { defaultWorkdayStart: '08:00', defaultWorkdayEnd: '16:30', workingWeekdays: [1, 2, 3, 4, 5] },
};

afterEach(() => vi.restoreAllMocks());

/** As in the app, where the layout renders once the user is known. */
function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().user ? children : null;
}

describe('administration menu', () => {
  it('shows a planner only the sections they may use', async () => {
    fakeApi({ 'GET /api/auth/me': [200, person('PLANNER')] });
    renderApp(<SignedIn><AdminLayout /></SignedIn>, { path: '/admin' });
    const nav = await screen.findByRole('navigation', { name: 'Beheer' });
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['Werkuren', 'Voorraad']);
  });
});

describe('configurable lists', () => {
  it('adds a job status with its phase', async () => {
    const calls = fakeApi({
      'GET /api/auth/me': [200, person('ADMIN')],
      'GET /api/config': [200, config],
      'POST /api/config/lists/job-statuses': [201, {}],
    });
    renderApp(<ListsAdmin />, { path: '/admin/lists/job-statuses', pattern: '/admin/lists/:list' });
    expect(await screen.findByText('new')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Toevoegen' }));
    const dialog = await screen.findByRole('dialog');
    const [nl, fr, en] = within(dialog).getAllByRole('textbox').slice(0, 3);
    await userEvent.type(nl, 'Wacht op klant');
    await userEvent.type(fr, 'Attend le client');
    await userEvent.type(en, 'Waiting for customer');
    await userEvent.type(within(dialog).getByLabelText('Code'), 'waiting customer');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Fase/), 'WORK_DONE');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Opslaan' }));

    await vi.waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      code: 'WAITING_CUSTOMER',
      label: { nl: 'Wacht op klant', fr: 'Attend le client', en: 'Waiting for customer' },
      sortOrder: 30,
      active: true,
      phase: 'WORK_DONE',
      isDefaultForPhase: false,
      color: null,
    });
  });

  it('says to deactivate a value that is still in use', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fakeApi({
      'GET /api/auth/me': [200, person('ADMIN')],
      'GET /api/config': [200, config],
      'DELETE /api/config/lists/job-statuses/s1': [409, { message: 'This is in use; deactivate it instead' }],
    });
    renderApp(<ListsAdmin />, { path: '/admin/lists/job-statuses', pattern: '/admin/lists/:list' });
    await screen.findByText('new');
    await userEvent.click(screen.getAllByRole('button', { name: 'Verwijderen' })[0]);
    expect(await screen.findByText('Deze waarde is in gebruik. Maak ze inactief.')).toBeInTheDocument();
  });
});

describe('working hours', () => {
  it('saves the periods added to the week', async () => {
    const calls = fakeApi({
      'GET /api/auth/me': [200, person('PLANNER')],
      'GET /api/config': [200, config],
      'GET /api/users': [200, [{ ...person('INSTALLER'), id: 'i1', firstName: 'Jo', lastName: 'Plaatser', active: true }]],
      'GET /api/installers/i1/work-schedule': [200, []],
      'GET /api/installers/i1/absences': [200, []],
      'PUT /api/installers/i1/work-schedule': (body) => [200, body],
    });
    renderApp(<SchedulesAdmin />, { path: '/admin/schedules' });
    expect(await screen.findByText(/Geen eigen uren: werkt 08:00–16:30/)).toBeInTheDocument();

    const addButtons = screen.getAllByRole('button', { name: '+ toevoegen' });
    await userEvent.click(addButtons[0]);
    await userEvent.click(addButtons[2]);
    await userEvent.click(screen.getByRole('button', { name: 'Opslaan' }));

    await vi.waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual([
      { weekday: 1, startTime: '08:00', endTime: '16:30' },
      { weekday: 3, startTime: '08:00', endTime: '16:30' },
    ]);
  });
});
