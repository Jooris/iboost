import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NightlyAdmin } from '../pages/admin/NightlyAdmin';
import { fakeApi, renderApp } from './render';

const admin = { id: 'me', email: 'me@immoboost.be', firstName: 'Sam', lastName: 'Admin', role: 'ADMIN', locale: 'nl', immoCompanyId: null };
const runs = [
  {
    id: 'r2',
    job: 'CHECK_PAYMENTS',
    day: '2026-12-16',
    status: 'OK',
    error: null,
    startedAt: '2026-12-16T23:00:05Z',
    finishedAt: '2026-12-16T23:00:06Z',
    startedBy: null,
    actions: [
      { kind: 'PAYMENT_OK', paymentId: 'p1', invoiceNumber: '2026-0001', company: 'Immo A', amountCents: 12100 },
      { kind: 'PAYMENT_DEVIATING', paymentId: 'p2', invoiceNumber: '2026-0002', company: 'Immo A', amountCents: 10000, totalCents: 12100, paidCents: 10000 },
    ],
  },
  {
    id: 'r1',
    job: 'RETURN_OPEN_WORK',
    day: '2026-12-16',
    status: 'OK',
    error: null,
    startedAt: '2026-12-16T23:00:04Z',
    finishedAt: '2026-12-16T23:00:05Z',
    startedBy: null,
    actions: [{ kind: 'DAY_CLOSED', dayPlanId: 'd1', installer: 'Ann Peeters', date: '2026-12-16', returnedJobs: 2 }],
  },
];

afterEach(() => vi.restoreAllMocks());

describe('nightly jobs admin', () => {
  it('lists every run with what it did, and runs a job now', async () => {
    const calls = fakeApi({
      'GET /api/auth/me': [200, admin],
      'GET /api/nightly-runs': [200, runs],
      'POST /api/nightly-runs': [200, { ...runs[1], id: 'r3', actions: [] }],
    });
    renderApp(<NightlyAdmin />, { path: '/admin/nightly' });

    expect(await screen.findByText(/Dag van Ann Peeters op .* afgesloten: 2 taken terug naar te plannen/)).toBeInTheDocument();
    expect(screen.getByText(/Factuur 2026-0001 \(Immo A\) betaald/)).toBeInTheDocument();
    expect(screen.getByText(/Factuur 2026-0002 \(Immo A\): .*100[.,]00 ontvangen/)).toBeInTheDocument();
    expect(screen.getAllByText('Gepland').length).toBe(2);

    const card = screen.getByRole('heading', { name: 'Open werk terugzetten' }).closest('section, article, div.card') as HTMLElement;
    await userEvent.click(within(card).getByRole('button', { name: 'Nu uitvoeren' }));
    await vi.waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ job: 'RETURN_OPEN_WORK' }));
  });
});
