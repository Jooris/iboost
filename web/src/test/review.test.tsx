import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ReviewPage } from '../pages/ReviewPage';
import { fakeApi, renderApp } from './render';

const person = { id: 'me', email: 'me@immoboost.be', firstName: 'Sam', lastName: 'Planner', role: 'PLANNER', locale: 'nl', immoCompanyId: null };
const labels = (nl: string) => ({ nl, fr: nl, en: nl });
const row = (id: string, code: string, nl: string, extra = {}) => ({ id, code, label: labels(nl), sortOrder: 10, active: true, ...extra });
const config = {
  lists: {
    'job-statuses': [
      row('st-finished', 'FINISHED', 'Uitgevoerd', { phase: 'WORK_DONE', color: '#0891b2' }),
      row('st-validated', 'VALIDATED', 'Gevalideerd', { phase: 'WORK_DONE' }),
      row('st-rejected', 'REJECTED', 'Afgekeurd', { phase: 'REQUESTED' }),
    ],
    'job-types': [row('jt', 'INSTALL', 'Plaatsen', { effect: 'INSTALL' })],
    'advertisement-types': [row('at', 'SIGN', 'Bord')],
  },
  settings: {},
};
const address = { street: 'Kerkstraat', houseNumber: '12', box: null, postalCode: '9000', city: 'Gent' };
const job = {
  id: 'j1',
  projectId: 'p1',
  advertisementId: 'a1',
  typeId: 'jt',
  effect: 'INSTALL',
  statusId: 'st-finished',
  phase: 'WORK_DONE',
  statusChangedAt: '2026-12-04T10:30:00Z',
  urgencyId: 'u1',
  deadline: '2026-12-05',
  estimatedMinutes: 30,
  description: null,
  assignedInstallerId: 'inst1',
  plannedDate: '2026-12-04',
  advertisementTypeId: 'at',
  address,
  location: null,
};
const photo = { id: 'ph1', url: '/api/jobs/j1/photos/ph1', contentType: 'image/jpeg', takenAt: '2026-12-04T10:20:00Z', createdAt: '2026-12-04T10:21:00Z', uploadedById: 'inst1' };

/** The office's API with one finished job; a status change takes it out of the list. */
function backend() {
  let done = false;
  const calls = fakeApi({
    'GET /api/auth/me': [200, person],
    'GET /api/config': [200, config],
    'GET /api/jobs': () => [200, { items: done ? [] : [job], nextCursor: null }],
    'GET /api/users': [200, [{ id: 'inst1', firstName: 'Jo', lastName: 'Plaatser', role: 'INSTALLER' }]],
    'GET /api/jobs/j1': [200, { ...job, items: [], photos: [photo], history: [] }],
    'GET /api/jobs/j1/next-statuses': [
      200,
      [
        { toStatusId: 'st-validated', requiresPhoto: false, requiresComment: false },
        { toStatusId: 'st-rejected', requiresPhoto: false, requiresComment: true },
      ],
    ],
    'POST /api/jobs/j1/status': () => {
      done = true;
      return [200, {}];
    },
  });
  return calls;
}

describe('review of finished work', () => {
  it('lists finished jobs with address, installer and photos', async () => {
    const calls = backend();
    renderApp(<ReviewPage />, { path: '/review' });
    const card = await screen.findByRole('region', { name: 'Kerkstraat 12, 9000 Gent' });
    expect(within(card).getByText(/Jo Plaatser/)).toBeInTheDocument();
    expect(await within(card).findByRole('img')).toHaveAttribute('src', '/api/jobs/j1/photos/ph1');
    expect(await within(card).findByRole('button', { name: 'Gevalideerd' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Afgekeurd' })).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'GET' && c.path === '/api/jobs')).toBe(true);
  });

  it('marks a job whose materials differ from the plan', async () => {
    const other = { ...job, id: 'j2', address: { ...address, houseNumber: '14' }, materialDeviates: true };
    fakeApi({
      'GET /api/auth/me': [200, person],
      'GET /api/config': [200, config],
      'GET /api/jobs': [200, { items: [{ ...job, materialDeviates: false }, other], nextCursor: null }],
      'GET /api/users': [200, []],
    });
    renderApp(<ReviewPage />, { path: '/review' });
    const deviating = await screen.findByRole('region', { name: 'Kerkstraat 14, 9000 Gent' });
    expect(within(deviating).getByText('Materiaal wijkt af')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Kerkstraat 12, 9000 Gent' })).queryByText('Materiaal wijkt af')).not.toBeInTheDocument();
  });

  it('validates a job, which then leaves the list', async () => {
    const calls = backend();
    renderApp(<ReviewPage />, { path: '/review' });
    await userEvent.click(await screen.findByRole('button', { name: 'Gevalideerd' }));
    expect(await screen.findByText('Geen uitgevoerd werk om te controleren.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ toStatusId: 'st-validated', expectedFromStatusId: 'st-finished' });
  });

  it('rejects a job only with a reason', async () => {
    const calls = backend();
    renderApp(<ReviewPage />, { path: '/review' });
    await userEvent.click(await screen.findByRole('button', { name: 'Afgekeurd' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bevestigen' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await userEvent.type(within(dialog).getByLabelText('Reden'), 'Bord staat scheef');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bevestigen' }));
    expect(await screen.findByText('Geen uitgevoerd werk om te controleren.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ toStatusId: 'st-rejected', comment: 'Bord staat scheef', expectedFromStatusId: 'st-finished' });
  });
});
