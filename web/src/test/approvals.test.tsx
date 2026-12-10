import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import type { Role, Transition } from '../api/types';
import { useAuth } from '../auth/auth-context';
import { Layout } from '../components/Layout';
import { ApprovalsPage } from '../pages/ApprovalsPage';
import { approvalStatuses } from '../pages/approvals';
import { fakeApi, renderApp } from './render';

const agent = { id: 'me', email: 'an@immo.be', firstName: 'An', lastName: 'Peeters', role: 'IMMO_AGENT', locale: 'nl', immoCompanyId: 'c1' };
const labels = (nl: string) => ({ nl, fr: nl, en: nl });
const row = (id: string, code: string, nl: string, extra = {}) => ({ id, code, label: labels(nl), sortOrder: 10, active: true, ...extra });
const statuses = [
  row('st-finished', 'FINISHED', 'Uitgevoerd', { phase: 'WORK_DONE' }),
  row('st-validated', 'VALIDATED', 'Gevalideerd', { phase: 'WORK_DONE' }),
  row('st-approved', 'APPROVED', 'Goedgekeurd', { phase: 'ACCEPTED' }),
  row('st-rejected', 'REJECTED', 'Afgekeurd', { phase: 'REQUESTED' }),
];
const rule = (id: string, from: string, to: string, roles: Role[], extra: Partial<Transition> = {}): Transition => ({
  id,
  fromStatusId: from,
  toStatusId: to,
  allowedRoles: roles,
  requiresPhoto: false,
  requiresComment: false,
  autoAfterWorkingDays: null,
  ...extra,
});
const transitions = [
  rule('t1', 'st-finished', 'st-validated', ['PLANNER', 'ADMIN']),
  rule('t2', 'st-validated', 'st-approved', ['IMMO_AGENT', 'IMMO_ADMIN', 'ADMIN'], { autoAfterWorkingDays: 5 }),
  rule('t3', 'st-validated', 'st-rejected', ['IMMO_AGENT', 'IMMO_ADMIN', 'ADMIN'], { requiresComment: true }),
];
const config = {
  lists: { 'job-statuses': statuses, 'job-types': [row('jt', 'INSTALL', 'Plaatsen')], 'advertisement-types': [row('at', 'SIGN', 'Bord')] },
  jobStatusTransitions: transitions,
  settings: {},
};
const job = (id: string, statusId: string, street: string) => ({
  id,
  projectId: 'p1',
  advertisementId: 'a1',
  typeId: 'jt',
  effect: 'INSTALL',
  statusId,
  phase: 'WORK_DONE',
  statusChangedAt: '2026-12-08T10:30:00Z',
  urgencyId: 'u1',
  deadline: '2026-12-09',
  estimatedMinutes: 30,
  description: null,
  assignedInstallerId: null,
  plannedDate: '2026-12-08',
  advertisementTypeId: 'at',
  address: { street, houseNumber: '1', box: null, postalCode: '9000', city: 'Gent' },
  location: null,
});

/** The agent's API: one validated job (waiting for them) and one finished one (still with ImmoBoost). */
function backend() {
  let approved = false;
  return fakeApi({
    'GET /api/auth/me': [200, agent],
    'GET /api/config': [200, config],
    'GET /api/jobs': () => [200, { items: [job('j2', 'st-finished', 'Veldstraat'), ...(approved ? [] : [job('j1', 'st-validated', 'Kerkstraat')])], nextCursor: null }],
    'GET /api/jobs/j1': [200, { ...job('j1', 'st-validated', 'Kerkstraat'), items: [], photos: [], history: [] }],
    'GET /api/jobs/j1/next-statuses': [
      200,
      [
        { toStatusId: 'st-approved', requiresPhoto: false, requiresComment: false },
        { toStatusId: 'st-rejected', requiresPhoto: false, requiresComment: true },
      ],
    ],
    'POST /api/jobs/j1/status': () => ((approved = true), [200, {}]),
  });
}

function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().user ? children : null;
}

describe('approval inbox', () => {
  it('waits on the statuses the role may move a job out of', () => {
    expect(approvalStatuses(transitions, statuses, 'IMMO_AGENT').map((w) => [w.status.code, w.auto?.autoAfterWorkingDays])).toEqual([['VALIDATED', 5]]);
    expect(approvalStatuses(transitions, statuses, 'PLANNER').map((w) => w.status.code)).toEqual(['FINISHED']);
    expect(approvalStatuses(transitions, statuses, 'INSTALLER')).toEqual([]);
  });

  it('lists only the work waiting for the agent, and approves it', async () => {
    const calls = backend();
    renderApp(<SignedIn><ApprovalsPage /></SignedIn>, { path: '/approvals' });
    const card = await screen.findByRole('region', { name: 'Kerkstraat 1, 9000 Gent' });
    expect(screen.queryByRole('region', { name: 'Veldstraat 1, 9000 Gent' })).not.toBeInTheDocument();
    expect(within(card).getByText('Zonder reactie: goedgekeurd na 5 werkdagen')).toBeInTheDocument();
    await userEvent.click(await within(card).findByRole('button', { name: 'Goedgekeurd' }));
    expect(await screen.findByText('Niets wacht op uw goedkeuring.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ toStatusId: 'st-approved', expectedFromStatusId: 'st-validated' });
  });

  it('shows the count next to the inbox in the menu', async () => {
    backend();
    renderApp(<SignedIn><Layout /></SignedIn>, { path: '/' });
    expect(await screen.findByLabelText('1 wachten op goedkeuring')).toHaveTextContent('1');
  });
});
