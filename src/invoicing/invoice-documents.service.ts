import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Mailer } from '@nestjs/mail';
import { asc, eq, sql } from 'drizzle-orm';
import type { Actor } from '../auth/actor.js';
import type { Database } from '../db/database.js';
import { advertisements, advertisementTypes, immoCompanies, invoiceLines, invoiceReminders, jobs, jobTypes, users } from '../db/schema.js';
import { SettingsService } from '../settings/settings.service.js';
import { renderInvoicePdf, type InvoicePdfData } from './invoice-pdf.js';
import { InvoicingService } from './invoicing.service.js';
import { formatStructuredReference } from './structured-reference.js';

type Locale = InvoicePdfData['locale'];

/** The invoice as a PDF, and the payment reminders sent for it (with that PDF attached). */
@Injectable()
export class InvoiceDocumentsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly invoicing: InvoicingService,
    private readonly settings: SettingsService,
    private readonly mailer: Mailer,
  ) {}

  /** The PDF and the file name to give it. Whoever may see the invoice may download it. */
  async pdf(actor: Actor, id: string, reminderLevel?: number) {
    const invoice = await this.invoicing.get(actor, id);
    const [company] = await this.db.select().from(immoCompanies).where(eq(immoCompanies.id, invoice.immoCompanyId));
    const locale = company.defaultLocale;
    const [name, address, vatNumber, iban, bic, email] = await Promise.all([
      this.settings.get('invoiceIssuerName'),
      this.settings.get('invoiceIssuerAddress'),
      this.settings.get('invoiceIssuerVatNumber'),
      this.settings.get('invoiceIssuerIban'),
      this.settings.get('invoiceIssuerBic'),
      this.settings.get('invoiceIssuerEmail'),
    ]);

    // The kind of work of each work line, for the summary.
    const kinds = await this.db
      .select({
        lineId: invoiceLines.id,
        jobType: jobTypes.label,
        advertisementType: advertisementTypes.label,
      })
      .from(invoiceLines)
      .innerJoin(jobs, eq(jobs.id, invoiceLines.jobId))
      .innerJoin(jobTypes, eq(jobTypes.id, jobs.typeId))
      .innerJoin(advertisements, eq(advertisements.id, jobs.advertisementId))
      .innerJoin(advertisementTypes, eq(advertisementTypes.id, advertisements.typeId))
      .where(sql`${invoiceLines.invoiceId} = ${id} and ${invoiceLines.itemId} is null`)
      .orderBy(asc(jobTypes.sortOrder), asc(advertisementTypes.sortOrder));
    const kindOf = new Map(kinds.map((k) => [k.lineId, `${k.jobType[locale]} · ${k.advertisementType[locale]}`]));
    const summary = new Map<string, InvoicePdfData['summary'][number]>();
    const materials = new Map<string, InvoicePdfData['summary'][number]>();
    for (const l of invoice.lines) {
      const work = l.itemId === null;
      const label = work ? (kindOf.get(l.id) ?? l.description) : l.description;
      const groups = work ? summary : materials;
      // Same kind at another price (another price list period, a surcharge): its own row.
      const key = `${label}|${l.unitPriceCents}|${l.surchargePercent}`;
      const g = groups.get(key) ?? { label: l.surchargePercent ? `${label} (+${l.surchargePercent}%)` : label, count: 0, unitPriceCents: l.unitPriceCents, amountCents: 0 };
      g.count += l.quantity;
      g.amountCents += l.lineTotalCents;
      groups.set(key, g);
    }
    const rates = [...new Set(invoice.lines.map((l) => l.vatPercent))];

    const data: InvoicePdfData = {
      locale,
      issuer: { name, address, vatNumber, iban, bic, email },
      customer: {
        name: company.name,
        address: [`${company.street} ${company.houseNumber}${company.box ? ` ${company.box}` : ''}`, `${company.postalCode} ${company.city}`],
        vatNumber: company.vatNumber,
      },
      number: invoice.number,
      issuedOn: invoice.issuedAt ? new Date(invoice.issuedAt).toISOString().slice(0, 10) : null,
      dueDate: invoice.dueDate,
      periodStart: invoice.periodStart,
      periodEnd: invoice.periodEnd,
      structuredReference: invoice.structuredReference,
      subtotalCents: invoice.subtotalCents,
      vatCents: invoice.vatCents,
      totalCents: invoice.totalCents,
      paidCents: invoice.paidCents,
      summary: [...summary.values(), ...materials.values()],
      lines: invoice.lines.map((l) => ({
        date: l.plannedDate,
        description: l.description,
        quantity: l.quantity,
        unitPriceCents: l.unitPriceCents,
        amountCents: l.lineTotalCents,
        material: l.itemId !== null,
      })),
      vatPercent: rates.length === 1 ? rates[0] : null,
      reminderLevel,
    };
    const prefix = { nl: 'factuur', fr: 'facture', en: 'invoice' }[locale];
    return { content: await renderInvoicePdf(data), filename: `${prefix}-${invoice.number ?? 'draft'}.pdf`, invoice, company };
  }

  async reminders(actor: Actor, id: string) {
    await this.invoicing.get(actor, id); // 404 when unknown
    return this.db
      .select({
        id: invoiceReminders.id,
        level: invoiceReminders.level,
        sentTo: invoiceReminders.sentTo,
        openCents: invoiceReminders.openCents,
        note: invoiceReminders.note,
        sentAt: invoiceReminders.sentAt,
        sentByName: sql<string | null>`${users.firstName} || ' ' || ${users.lastName}`,
      })
      .from(invoiceReminders)
      .leftJoin(users, eq(users.id, invoiceReminders.sentById))
      .where(eq(invoiceReminders.invoiceId, id))
      .orderBy(asc(invoiceReminders.sentAt));
  }

  /**
   * Mails a payment reminder to the company's billing address, with the invoice attached, and
   * records it. Only for an issued invoice that is past its due date.
   */
  async sendReminder(actor: Actor, id: string, note?: string) {
    const invoice = await this.invoicing.get(actor, id);
    if (invoice.status !== 'ISSUED') throw new ConflictException('Only an unpaid issued invoice gets a reminder');
    if (!invoice.billingEmail) throw new BadRequestException('The company has no billing email address: add one first');
    const level = invoice.reminderCount + 1;
    const { content, filename, company } = await this.pdf(actor, id, level);
    const open = invoice.totalCents - invoice.paidCents;
    const [issuerName, iban] = await Promise.all([this.settings.get('invoiceIssuerName'), this.settings.get('invoiceIssuerIban')]);
    const mail = reminderMail(company.defaultLocale, {
      level,
      number: invoice.number!,
      dueDate: invoice.dueDate!,
      open,
      reference: invoice.structuredReference,
      iban,
      issuer: issuerName,
      note,
    });
    await this.mailer.send({
      to: invoice.billingEmail,
      subject: mail.subject,
      text: mail.text,
      attachments: [{ filename, content, contentType: 'application/pdf' }],
    });
    await this.db.insert(invoiceReminders).values({ invoiceId: id, level, sentTo: invoice.billingEmail, openCents: open, note: note || null, sentById: actor.id });
    return this.reminders(actor, id);
  }
}

const MONEY: Record<Locale, string> = { nl: 'nl-BE', fr: 'fr-BE', en: 'en-GB' };

export function reminderMail(
  locale: Locale,
  v: { level: number; number: string; dueDate: string; open: number; reference: string | null; iban: string; issuer: string; note?: string },
) {
  const amount = new Intl.NumberFormat(MONEY[locale], { style: 'currency', currency: 'EUR' }).format(v.open / 100);
  const due = new Intl.DateTimeFormat(MONEY[locale], { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${v.dueDate}T00:00:00Z`));
  const ref = v.reference ? formatStructuredReference(v.reference) : '';
  const note = v.note ? `${v.note}\n\n` : '';
  switch (locale) {
    case 'fr':
      return {
        subject: `${v.level > 1 ? `${v.level}e rappel` : 'Rappel'} : facture ${v.number}`,
        text: `Bonjour,\n\n${note}Sauf erreur de notre part, la facture ${v.number}, échue le ${due}, n'est pas encore entièrement payée. Le montant restant est de ${amount}.\n\nMerci de le verser sur le compte ${v.iban}${ref ? ` avec la communication structurée ${ref}` : ''}. Vous trouverez la facture en pièce jointe.\n\nSi vous avez payé entre-temps, veuillez ignorer ce message.\n\nCordialement,\n${v.issuer}`,
      };
    case 'en':
      return {
        subject: `${v.level > 1 ? `Reminder ${v.level}` : 'Reminder'}: invoice ${v.number}`,
        text: `Hello,\n\n${note}Invoice ${v.number}, due on ${due}, has not been paid in full yet. ${amount} is still open.\n\nPlease transfer it to ${v.iban}${ref ? ` with the structured communication ${ref}` : ''}. The invoice is attached.\n\nIf you have paid in the meantime, please ignore this message.\n\nKind regards,\n${v.issuer}`,
      };
    default:
      return {
        subject: `${v.level > 1 ? `${v.level}e herinnering` : 'Herinnering'}: factuur ${v.number}`,
        text: `Beste,\n\n${note}Volgens onze gegevens is factuur ${v.number}, vervallen op ${due}, nog niet volledig betaald. Er staat nog ${amount} open.\n\nGelieve dit over te schrijven op ${v.iban}${ref ? ` met de gestructureerde mededeling ${ref}` : ''}. U vindt de factuur in bijlage.\n\nHebt u intussen betaald? Dan mag u dit bericht negeren.\n\nMet vriendelijke groeten,\n${v.issuer}`,
      };
  }
}
