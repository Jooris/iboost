import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import type { JobPrice } from '../api/types';
import { useAuth } from '../auth/auth-context';
import { InvoicesPage } from '../pages/InvoicesPage';
import { InvoicingAdmin } from '../pages/admin/InvoicingAdmin';
import { fakeApi, renderApp } from './render';

const agent = { id: 'me', email: 'an@immo.be', firstName: 'An', lastName: 'Peeters', role: 'IMMO_AGENT', locale: 'nl', immoCompanyId: 'c1' };
const admin = { ...agent, id: 'adm', email: 'admin@immoboost.be', role: 'ADMIN', immoCompanyId: null };
const labels = (nl: string) => ({ nl, fr: nl, en: nl });
const row = (id: string, code: string, nl: string) => ({ id, code, label: labels(nl), sortOrder: 10, active: true });
const config = {
  lists: { 'job-types': [row('jt', 'INSTALL', 'Plaatsen')], 'advertisement-types': [row('at', 'BILLBOARD', 'Werfbord')] },
  jobStatusTransitions: [],
  settings: {},
};
const price = (workCents: number | null, materials = 0): JobPrice => ({
  workCents,
  surchargePercent: 0,
  surchargeCents: 0,
  materials: materials ? [{ itemId: 'i1', sku: 'BLOCK', name: 'Betonblok', unit: 'pcs', quantity: 2, unitPriceCents: materials / 2, totalCents: materials }] : [],
  totalCents: (workCents ?? 0) + materials,
});
const job = (id: string, street: string, p: JobPrice, draftInvoiceId: string | null = null) => ({
  id,
  projectId: `p-${id}`,
  immoCompanyId: 'c1',
  typeId: 'jt',
  advertisementTypeId: 'at',
  statusId: 'st-approved',
  plannedDate: '2026-11-20',
  day: '2026-11-20',
  address: { street, houseNumber: '1', box: null, postalCode: '9000', city: 'Gent' },
  reference: null,
  price: p,
  draftInvoiceId,
});
const invoice = {
  id: 'inv1',
  immoCompanyId: 'c1',
  companyName: 'Immo A',
  number: '2026-0001',
  status: 'ISSUED',
  periodStart: '2026-11-03',
  periodEnd: '2026-11-28',
  subtotalCents: 8000,
  vatCents: 1680,
  totalCents: 9680,
  issuedAt: '2026-12-01T10:00:00Z',
  dueDate: '2099-12-31',
  paidAt: null,
  createdAt: '2026-12-01T09:00:00Z',
  jobCount: 2,
  structuredReference: '202600000192',
  paidCents: 0,
  billingEmail: 'boekhouding@immo-a.be',
  reminderCount: 0,
  lastReminderAt: null,
};
const line = (id: string, description: string, total: number, itemId: string | null = null) => ({
  id,
  jobId: 'j-old',
  itemId,
  description,
  quantity: 1,
  unitPriceCents: total,
  surchargePercent: 0,
  vatPercent: 21,
  lineTotalCents: total,
  projectId: 'p-old',
  plannedDate: '2026-11-03',
});

function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().user ? children : null;
}

describe('customer invoices', () => {
  it('shows what is still to be invoiced, with prices, and the past invoices with their lines', async () => {
    fakeApi({
      'GET /api/auth/me': [200, agent],
      'GET /api/config': [200, config],
      'GET /api/invoices/uninvoiced': [200, [job('j1', 'Kerkstraat', price(4000, 700)), job('j2', 'Veldstraat', price(4500))]],
      'GET /api/invoices': [200, [invoice]],
      'GET /api/invoices/inv1': [200, { ...invoice, lines: [line('l1', 'Plaatsen · Werfbord · Meir 1', 8000)] }],
    });
    renderApp(<SignedIn><InvoicesPage /></SignedIn>, { path: '/invoices' });

    const pending = await screen.findByRole('region', { name: 'Nog te factureren' });
    expect(await within(pending).findByRole('link', { name: /Kerkstraat 1/ })).toBeTruthy();
    expect(within(pending).getByText(/47[.,]00/)).toBeTruthy();
    // 4700 + 4500
    expect(within(pending).getByText(/92[.,]00/)).toBeTruthy();

    const past = screen.getByRole('region', { name: 'Facturen' });
    const head = await within(past).findByRole('button', { name: /Factuur 2026-0001/ });
    expect(within(head).getByText('Openstaand')).toBeTruthy();
    await userEvent.click(head);
    expect(await within(past).findByRole('link', { name: 'Plaatsen · Werfbord · Meir 1' })).toBeTruthy();
    expect(within(past).getAllByText(/96[.,]80/)).toHaveLength(2); // in the header and the total line
  });
});

describe('admin invoicing', () => {
  it('drafts an invoice from the ticked jobs, leaving out unpriced ones and those on another draft', async () => {
    const calls = fakeApi({
      'GET /api/auth/me': [200, admin],
      'GET /api/config': [200, config],
      'GET /api/immo-companies': [200, [{ id: 'c1', name: 'Immo A' }]],
      'GET /api/invoices': [200, []],
      'GET /api/invoices/uninvoiced': [
        200,
        [job('j1', 'Kerkstraat', price(4000)), job('j2', 'Veldstraat', price(4500)), job('j3', 'Meir', price(null)), job('j4', 'Lange Gasthuisstraat', price(3000), 'other-draft')],
      ],
      'POST /api/invoices': [201, { ...invoice, id: 'new', status: 'DRAFT', number: null, lines: [] }],
      'GET /api/invoices/new': [200, { ...invoice, id: 'new', status: 'DRAFT', number: null, lines: [] }],
    });
    renderApp(<SignedIn><InvoicingAdmin /></SignedIn>, { path: '/admin/invoicing' });

    await userEvent.click(await screen.findByRole('button', { name: 'Nieuwe factuur' }));
    const dialog = await screen.findByRole('dialog');
    const kerk = await within(dialog).findByRole('checkbox', { name: /Kerkstraat/ });
    expect((kerk as HTMLInputElement).checked).toBe(true);
    // Work without a price is hidden until asked for, and can't be ticked.
    expect(within(dialog).queryByRole('checkbox', { name: /Meir/ })).toBeNull();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Werk zonder prijs tonen (1)' }));
    expect((within(dialog).getByRole('checkbox', { name: /Meir/ }) as HTMLInputElement).disabled).toBe(true);
    expect(within(dialog).queryByRole('checkbox', { name: /Lange Gasthuisstraat/ })).toBeNull();
    expect(within(dialog).getByText(/1 opdrachten staan al op een ontwerpfactuur/)).toBeTruthy();

    await userEvent.click(kerk);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ontwerp maken met 1 opdrachten' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/invoices')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ immoCompanyId: 'c1', jobIds: ['j2'] });
  });

  it('takes a job off a draft and issues it after confirmation', async () => {
    const draft = { ...invoice, status: 'DRAFT', number: null };
    const calls = fakeApi({
      'GET /api/auth/me': [200, admin],
      'GET /api/config': [200, config],
      'GET /api/immo-companies': [200, [{ id: 'c1', name: 'Immo A' }]],
      'GET /api/invoices': [200, [draft]],
      'GET /api/invoices/inv1': [200, { ...draft, lines: [line('l1', 'Plaatsen · Werfbord · Meir 1', 8000), line('l2', 'Betonblok', 700, 'i1')] }],
      'DELETE /api/invoices/inv1/jobs/j-old': [200, { ...draft, lines: [] }],
      'POST /api/invoices/inv1/issue': [200, { ...invoice, lines: [] }],
    });
    renderApp(<SignedIn><InvoicingAdmin /></SignedIn>, { path: '/admin/invoicing?view=all' });

    await userEvent.click(await screen.findByRole('button', { name: 'Ontwerp' }));
    const dialog = await screen.findByRole('dialog');
    // One remove button per job, not per material line.
    const removes = await within(dialog).findAllByRole('button', { name: 'Verwijderen' });
    expect(removes).toHaveLength(1);
    await userEvent.click(removes[0]);
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/invoices/inv1/jobs/j-old')).toBe(true));

    await userEvent.click(within(dialog).getByRole('button', { name: 'Factuur uitreiken' }));
    expect(calls.some((c) => c.path.endsWith('/issue'))).toBe(false);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ja, uitreiken' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/invoices/inv1/issue')).toBe(true));
  });

  it('shows uninvoiced work per customer, collapsed, without unpriced work unless asked, and drafts from a group', async () => {
    const other = { ...job('j9', 'Grote Markt', price(5000)), immoCompanyId: 'c2' };
    const calls = fakeApi({
      'GET /api/auth/me': [200, admin],
      'GET /api/config': [200, config],
      'GET /api/immo-companies': [200, [{ id: 'c1', name: 'Immo A' }, { id: 'c2', name: 'Immo B' }]],
      'GET /api/invoices/counts': [200, { uninvoiced: 3, invoices: 1, unpaidCents: 9680, late: 0, deviating: 0, unmatchedPayments: 0 }],
      'GET /api/invoices/uninvoiced': [200, [job('j1', 'Kerkstraat', price(4000)), job('j3', 'Meir', price(null)), other]],
      'POST /api/invoices': [201, { ...invoice, id: 'new', status: 'DRAFT', number: null, lines: [] }],
      'GET /api/invoices/new': [200, { ...invoice, id: 'new', status: 'DRAFT', number: null, lines: [] }],
    });
    renderApp(<SignedIn><InvoicingAdmin /></SignedIn>, { path: '/admin/invoicing' });

    const groupA = await screen.findByRole('button', { name: /Immo A/ });
    expect(groupA.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: /Immo B/ })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /Kerkstraat/ })).toBeNull();

    await userEvent.click(groupA);
    expect(await screen.findByRole('checkbox', { name: /Kerkstraat/ })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /Meir/ })).toBeNull();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Werk zonder prijs tonen (1)' }));
    expect(await screen.findByRole('checkbox', { name: /Meir/ })).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Ontwerp maken met 1 opdrachten' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ immoCompanyId: 'c1', jobIds: ['j1'] }));
  });

  it('lists late invoices and sends a reminder with a note', async () => {
    const late = { ...invoice, dueDate: '2026-01-31', reminderCount: 1, lastReminderAt: '2026-02-10T09:00:00Z' };
    const calls = fakeApi({
      'GET /api/auth/me': [200, admin],
      'GET /api/config': [200, { ...config, settings: { reminderIntervalDays: 14 } }],
      'GET /api/immo-companies': [200, [{ id: 'c1', name: 'Immo A' }]],
      'GET /api/invoices': [200, [late]],
      'POST /api/invoices/inv1/reminders': [201, []],
    });
    renderApp(<SignedIn><InvoicingAdmin /></SignedIn>, { path: '/admin/invoicing?view=late' });

    expect(await screen.findByText(/1 verstuurd, laatste op/)).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.method === 'GET' && c.path === '/api/invoices')).toBe(true));
    await userEvent.click(screen.getAllByRole('button', { name: 'Herinnering sturen' })[0]);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/boekhouding@immo-a\.be/)).toBeTruthy();
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Persoonlijke boodschap/ }), 'Graag snel.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Versturen' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ note: 'Graag snel.' }));
  });

  it('imports a bank statement and puts an unmatched payment on an invoice', async () => {
    const payment = {
      id: 'pay1',
      invoiceId: null,
      amountCents: 2100,
      valueDate: '2026-12-06',
      structuredReference: null,
      communication: 'rest factuur',
      counterpartyName: 'Immo A BV',
      counterpartyAccount: 'BE71096123456769',
      source: 'CODA',
      match: 'UNMATCHED',
      note: null,
      createdAt: '2026-12-06T10:00:00Z',
    };
    const calls = fakeApi({
      'GET /api/auth/me': [200, admin],
      'GET /api/config': [200, config],
      'GET /api/immo-companies': [200, [{ id: 'c1', name: 'Immo A' }]],
      'GET /api/payments': [200, [payment]],
      'GET /api/payments/imports': [200, [{ id: 'imp1', filename: '2026-12-07.cod', source: 'INBOX', found: 2, duplicates: 0, matched: 2, deviating: 0, unmatched: 0, error: null, importedAt: '2026-12-07T08:15:00Z' }]],
      'POST /api/payments/inbox/run': [200, { files: [] }],
      'GET /api/invoices': [200, [invoice]],
      'POST /api/payments/import': [200, { found: 3, duplicates: 0, matched: 1, deviating: 1, unmatched: 1 }],
      'PATCH /api/payments/pay1': [200, { ...payment, invoiceId: 'inv1', match: 'DEVIATING' }],
    });
    renderApp(<SignedIn><InvoicingAdmin /></SignedIn>, { path: '/admin/invoicing?view=payments' });

    await userEvent.upload(await screen.findByLabelText('CODA-bestand'), new File(['0000'], 'statement.cod', { type: 'text/plain' }));
    expect(await screen.findByText(/3 betalingen gelezen: 1 gekoppeld, 1 met afwijkend bedrag, 1 met de hand te koppelen/)).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/payments/import')).toBe(true);

    expect(await screen.findByText(/2026-12-07\.cod · uit de inbox · 2 betalingen gelezen/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Nu nakijken' }));
    expect(await screen.findByText('Geen nieuwe uittreksels in de inbox.')).toBeTruthy();

    await userEvent.click(await screen.findByRole('button', { name: 'Aan factuur koppelen' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(await within(dialog).findByRole('combobox', { name: 'Factuur' }), 'inv1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Opslaan' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ invoiceId: 'inv1' }));
  });
});
