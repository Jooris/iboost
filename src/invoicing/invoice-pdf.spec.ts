import { describe, expect, it } from 'vitest';
import { renderInvoicePdf } from './invoice-pdf.js';

describe('renderInvoicePdf', () => {
  it('renders a PDF, on more pages when there are many lines', async () => {
    const line = { date: '2026-11-03', description: 'Plaatsing · Werfbord · Kerkstraat 12, 9000 Gent', quantity: 1, unitPriceCents: 4000, amountCents: 4000, material: false };
    const pdf = await renderInvoicePdf({
      locale: 'nl',
      issuer: { name: 'ImmoBoost', address: 'Straat 1\n9000 Gent', vatNumber: 'BE0123456789', iban: 'BE68 5390 0754 7034', bic: 'GKCCBEBB', email: 'facturen@immoboost.be' },
      customer: { name: 'Immo A', address: ['Meir 1', '2000 Antwerpen'], vatNumber: null },
      number: '2026-0001',
      issuedOn: '2026-12-01',
      dueDate: '2026-12-31',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      structuredReference: '202600000192',
      subtotalCents: 400000,
      vatCents: 84000,
      totalCents: 484000,
      paidCents: 0,
      summary: [{ label: 'Plaatsing · Werfbord', count: 100, unitPriceCents: 4000, amountCents: 400000 }],
      lines: Array.from({ length: 100 }, () => line),
      vatPercent: 21,
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
  });
});
