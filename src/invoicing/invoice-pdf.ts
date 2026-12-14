import PDFDocument from 'pdfkit';
import { formatStructuredReference } from './structured-reference.js';

type Locale = 'nl' | 'fr' | 'en';

export interface InvoicePdfData {
  locale: Locale;
  issuer: { name: string; address: string; vatNumber: string; iban: string; bic: string; email: string };
  customer: { name: string; address: string[]; vatNumber: string | null };
  number: string | null;
  issuedOn: string | null;
  dueDate: string | null;
  periodStart: string;
  periodEnd: string;
  structuredReference: string | null;
  subtotalCents: number;
  vatCents: number;
  totalCents: number;
  paidCents: number;
  /** One per kind of work invoiced (job type · advertisement type) with its unit price. */
  summary: { label: string; count: number; unitPriceCents: number; amountCents: number }[];
  lines: { date: string | null; description: string; quantity: number; unitPriceCents: number; amountCents: number; material: boolean }[];
  vatPercent: number | null;
  /** Shown above the title: a payment reminder, with its number. */
  reminderLevel?: number;
}

const TEXTS: Record<Locale, Record<string, string>> = {
  nl: {
    invoice: 'Factuur',
    draft: 'Ontwerp',
    reminder: 'Herinnering',
    number: 'Factuurnummer',
    date: 'Factuurdatum',
    due: 'Vervaldag',
    period: 'Periode',
    vat: 'Btw',
    customer: 'Klant',
    summary: 'Overzicht per soort werk',
    kind: 'Soort werk',
    count: 'Aantal',
    unit: 'Eenheidsprijs',
    amount: 'Bedrag',
    details: 'Details',
    day: 'Datum',
    description: 'Omschrijving',
    subtotal: 'Totaal excl. btw',
    total: 'Totaal te betalen',
    paid: 'Reeds betaald',
    open: 'Nog te betalen',
    pay: 'Betaling',
    payText: 'Gelieve {amount} over te schrijven op {iban}{bic} vóór {due}, met de gestructureerde mededeling:',
    payNoDue: 'Gelieve {amount} over te schrijven op {iban}{bic}, met de gestructureerde mededeling:',
  },
  fr: {
    invoice: 'Facture',
    draft: 'Brouillon',
    reminder: 'Rappel',
    number: 'Numéro de facture',
    date: 'Date de facture',
    due: 'Échéance',
    period: 'Période',
    vat: 'TVA',
    customer: 'Client',
    summary: 'Récapitulatif par type de travail',
    kind: 'Type de travail',
    count: 'Nombre',
    unit: 'Prix unitaire',
    amount: 'Montant',
    details: 'Détails',
    day: 'Date',
    description: 'Description',
    subtotal: 'Total HTVA',
    total: 'Total à payer',
    paid: 'Déjà payé',
    open: 'Reste à payer',
    pay: 'Paiement',
    payText: 'Merci de verser {amount} sur le compte {iban}{bic} avant le {due}, avec la communication structurée :',
    payNoDue: 'Merci de verser {amount} sur le compte {iban}{bic}, avec la communication structurée :',
  },
  en: {
    invoice: 'Invoice',
    draft: 'Draft',
    reminder: 'Reminder',
    number: 'Invoice number',
    date: 'Invoice date',
    due: 'Due date',
    period: 'Period',
    vat: 'VAT',
    customer: 'Customer',
    summary: 'Summary per kind of work',
    kind: 'Kind of work',
    count: 'Count',
    unit: 'Unit price',
    amount: 'Amount',
    details: 'Details',
    day: 'Date',
    description: 'Description',
    subtotal: 'Total excl. VAT',
    total: 'Total to pay',
    paid: 'Already paid',
    open: 'Still to pay',
    pay: 'Payment',
    payText: 'Please transfer {amount} to {iban}{bic} before {due}, with the structured communication:',
    payNoDue: 'Please transfer {amount} to {iban}{bic}, with the structured communication:',
  },
};

const INTL: Record<Locale, string> = { nl: 'nl-BE', fr: 'fr-BE', en: 'en-GB' };

/** The invoice as a one-or-more page A4 PDF. */
export function renderInvoicePdf(d: InvoicePdfData): Promise<Buffer> {
  const t = TEXTS[d.locale];
  const money = (cents: number) =>
    new Intl.NumberFormat(INTL[d.locale], { style: 'currency', currency: 'EUR' })
      .format(cents / 100)
      // Standard PDF fonts have no narrow no-break space.
      .replace(/[  ]/g, ' ');
  const day = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat(INTL[d.locale], { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`)) : '';
  const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '');

  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `${t.invoice} ${d.number ?? t.draft}`, Author: d.issuer.name } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;

  // Issuer, top left; customer, right.
  doc.font('Helvetica-Bold').fontSize(16).text(d.issuer.name || 'ImmoBoost', left, 50);
  doc.font('Helvetica').fontSize(9);
  for (const l of [...d.issuer.address.split('\n'), d.issuer.vatNumber && `${t.vat} ${d.issuer.vatNumber}`, d.issuer.email].filter(Boolean)) doc.text(l as string);
  const issuerEnd = doc.y;

  doc.font('Helvetica-Bold').fontSize(10).text(t.customer, left + width / 2, 50);
  doc.font('Helvetica').fontSize(10);
  doc.text(d.customer.name, { width: width / 2 });
  for (const l of d.customer.address) doc.text(l, { width: width / 2 });
  if (d.customer.vatNumber) doc.text(`${t.vat} ${d.customer.vatNumber}`, { width: width / 2 });
  doc.y = Math.max(issuerEnd, doc.y) + 25;

  // Title and facts.
  const title = d.reminderLevel ? `${t.reminder} ${d.reminderLevel} · ${t.invoice} ${d.number ?? ''}` : `${t.invoice} ${d.number ?? `(${t.draft})`}`;
  doc.font('Helvetica-Bold').fontSize(18).text(title, left);
  doc.moveDown(0.5);
  doc.font('Helvetica').fontSize(10);
  const facts: [string, string][] = [
    [t.number, d.number ?? t.draft],
    [t.date, day(d.issuedOn)],
    [t.due, day(d.dueDate)],
    [t.period, `${day(d.periodStart)} – ${day(d.periodEnd)}`],
  ];
  for (const [k, v] of facts) {
    if (!v) continue;
    const y = doc.y;
    doc.font('Helvetica').text(k, left, y, { width: 120 });
    doc.font('Helvetica-Bold').text(v, left + 120, y);
  }
  doc.moveDown(1);

  type Col = { w: number; align?: 'left' | 'right' };
  const row = (cells: string[], cols: Col[], bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    const heights = cells.map((c, i) => doc.heightOfString(c, { width: cols[i].w - 6 }));
    const h = Math.max(...heights) + 4;
    if (doc.y + h > bottom()) doc.addPage();
    const y = doc.y;
    let x = left;
    cells.forEach((c, i) => {
      doc.text(c, x + 3, y + 2, { width: cols[i].w - 6, align: cols[i].align ?? 'left' });
      x += cols[i].w;
    });
    doc.y = y + h;
    doc.x = left;
  };
  const rule = () => {
    doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(0.5).strokeColor('#999999').stroke();
    doc.y += 2;
  };
  const heading = (s: string) => {
    if (doc.y + 40 > bottom()) doc.addPage();
    doc.font('Helvetica-Bold').fontSize(11).text(s, left);
    doc.moveDown(0.3);
  };

  // Summary per kind of work.
  heading(t.summary);
  const sCols: Col[] = [{ w: width - 230 }, { w: 60, align: 'right' }, { w: 85, align: 'right' }, { w: 85, align: 'right' }];
  row([t.kind, t.count, t.unit, t.amount], sCols, true);
  rule();
  for (const s of d.summary) row([s.label, String(s.count), money(s.unitPriceCents), money(s.amountCents)], sCols);
  rule();
  doc.moveDown(1);

  // Every line.
  heading(t.details);
  const lCols: Col[] = [{ w: 65 }, { w: width - 65 - 45 - 75 - 80 }, { w: 45, align: 'right' }, { w: 75, align: 'right' }, { w: 80, align: 'right' }];
  row([t.day, t.description, t.count, t.unit, t.amount], lCols, true);
  rule();
  for (const l of d.lines) row([l.material ? '' : day(l.date), l.material ? `   ${l.description}` : l.description, String(l.quantity), money(l.unitPriceCents), money(l.amountCents)], lCols);
  rule();

  // Totals.
  const tCols: Col[] = [{ w: width - 120, align: 'right' }, { w: 120, align: 'right' }];
  row([t.subtotal, money(d.subtotalCents)], tCols);
  row([`${t.vat}${d.vatPercent !== null ? ` ${d.vatPercent}%` : ''}`, money(d.vatCents)], tCols);
  row([t.total, money(d.totalCents)], tCols, true);
  const open = d.totalCents - d.paidCents;
  if (d.paidCents > 0) {
    row([t.paid, money(d.paidCents)], tCols);
    row([t.open, money(Math.max(open, 0))], tCols, true);
  }
  doc.moveDown(1.5);

  // How to pay.
  if (d.structuredReference && open > 0) {
    if (doc.y + 90 > bottom()) doc.addPage();
    const y = doc.y;
    doc.rect(left, y, width, 80).lineWidth(1).strokeColor('#333333').stroke();
    doc.font('Helvetica-Bold').fontSize(11).text(t.pay, left + 10, y + 10);
    const vars = { amount: money(open), iban: d.issuer.iban || '…', bic: d.issuer.bic ? ` (BIC ${d.issuer.bic})` : '', due: day(d.dueDate) };
    doc.font('Helvetica').fontSize(10).text(fill(d.dueDate ? t.payText : t.payNoDue, vars), left + 10, doc.y + 4, { width: width - 20 });
    doc.font('Courier-Bold').fontSize(14).text(formatStructuredReference(d.structuredReference), left + 10, doc.y + 6);
    doc.y = y + 90;
  }

  doc.end();
  return done;
}
