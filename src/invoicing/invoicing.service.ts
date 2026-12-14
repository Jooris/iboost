import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, desc, eq, gt, inArray, like, lt, ne, sql } from 'drizzle-orm';
import { isImmoUser, type Actor } from '../auth/actor.js';
import type { Database, Tx } from '../db/database.js';
import {
  advertisements,
  advertisementTypes,
  immoCompanies,
  invoiceLines,
  invoiceReminders,
  payments,
  invoices,
  jobs,
  jobStatuses,
  jobTypes,
  projects,
} from '../db/schema.js';
import { JobStatusService } from '../jobs/job-status.service.js';
import { defaultJobStatusId } from '../jobs/phase-defaults.js';
import { PricingService, type JobPrice } from '../pricing/pricing.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { localDate } from '../workflow/working-days.js';
import type { CreateInvoice, ListInvoices } from './invoicing.schemas.js';
import { PaymentsService } from './payments.service.js';
import { structuredReferenceFor } from './structured-reference.js';

/** Immo users never see drafts: those are ImmoBoost's work in progress. */
const VISIBLE_TO_CUSTOMERS = ['ISSUED', 'PAID'] as const;

const jobDay = sql<string>`coalesce(${jobs.plannedDate}, (${jobs.createdAt} at time zone 'UTC')::date)::text`;

/**
 * Invoices: an admin collects a company's accepted jobs into a draft, takes some out if needed,
 * and issues it, which numbers it and moves its jobs to Invoiced. Lines are stored with their
 * prices, so a later change to the price list doesn't change an invoice.
 */
@Injectable()
export class InvoicingService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly pricing: PricingService,
    private readonly settings: SettingsService,
    private readonly jobStatus: JobStatusService,
    private readonly payments: PaymentsService,
  ) {}

  /**
   * Invoices, newest first. `view` narrows to the admin's work lists: unpaid (issued, open),
   * overdue (unpaid and past the due date, oldest due first) or deviating (paid another amount).
   */
  async list(actor: Actor, f: ListInvoices) {
    const today = f.view === 'overdue' ? localDate(new Date(), await this.settings.get('timeZone')) : null;
    return this.db
      .select({ ...invoiceSummary, companyName: immoCompanies.name, billingEmail: immoCompanies.billingEmail, jobCount, reminderCount, lastReminderAt })
      .from(invoices)
      .innerJoin(immoCompanies, eq(immoCompanies.id, invoices.immoCompanyId))
      .where(
        and(
          this.scope(actor),
          f.immoCompanyId ? eq(invoices.immoCompanyId, f.immoCompanyId) : undefined,
          f.status ? eq(invoices.status, f.status) : undefined,
          f.view === 'unpaid' || f.view === 'overdue' ? eq(invoices.status, 'ISSUED') : undefined,
          today ? lt(invoices.dueDate, today) : undefined,
          f.view === 'deviating' ? and(inArray(invoices.status, ['ISSUED', 'PAID']), gt(invoices.paidCents, 0), ne(invoices.paidCents, invoices.totalCents)) : undefined,
        ),
      )
      .orderBy(...(f.view === 'overdue' || f.view === 'unpaid' ? [asc(invoices.dueDate), asc(invoices.number)] : [desc(invoices.createdAt)]));
  }

  /** The figures on the admin's invoicing tiles. */
  async counts(actor: Actor) {
    const today = localDate(new Date(), await this.settings.get('timeZone'));
    const [[row], uninvoiced, [unmatched]] = await Promise.all([
      this.db
        .select({
          invoices: sql<number>`count(*)`.mapWith(Number),
          unpaidCents: sql<number>`coalesce(sum(${invoices.totalCents} - ${invoices.paidCents}) filter (where ${invoices.status} = 'ISSUED'), 0)`.mapWith(Number),
          late: sql<number>`count(*) filter (where ${invoices.status} = 'ISSUED' and ${invoices.dueDate} < ${today})`.mapWith(Number),
          deviating: sql<number>`count(*) filter (where ${invoices.status} in ('ISSUED', 'PAID') and ${invoices.paidCents} > 0 and ${invoices.paidCents} <> ${invoices.totalCents})`.mapWith(Number),
        })
        .from(invoices),
      this.uninvoiced(actor),
      this.db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(payments).where(eq(payments.match, 'UNMATCHED')),
    ]);
    return { ...row, uninvoiced: uninvoiced.filter((j) => j.price.workCents !== null).length, unmatchedPayments: unmatched.n };
  }

  async get(actor: Actor, id: string, db: Database | Tx = this.db) {
    const [invoice] = await db
      .select({ ...invoiceSummary, companyName: immoCompanies.name, billingEmail: immoCompanies.billingEmail, jobCount, reminderCount, lastReminderAt })
      .from(invoices)
      .innerJoin(immoCompanies, eq(immoCompanies.id, invoices.immoCompanyId))
      .where(and(eq(invoices.id, id), this.scope(actor)));
    if (!invoice) throw new NotFoundException('Invoice not found');
    const lines = await db
      .select({
        id: invoiceLines.id,
        jobId: invoiceLines.jobId,
        itemId: invoiceLines.itemId,
        description: invoiceLines.description,
        quantity: invoiceLines.quantity,
        unitPriceCents: invoiceLines.unitPriceCents,
        surchargePercent: invoiceLines.surchargePercent,
        vatPercent: invoiceLines.vatPercent,
        lineTotalCents: invoiceLines.lineTotalCents,
        projectId: jobs.projectId,
        plannedDate: jobs.plannedDate,
      })
      .from(invoiceLines)
      .leftJoin(jobs, eq(jobs.id, invoiceLines.jobId))
      .where(eq(invoiceLines.invoiceId, id))
      .orderBy(asc(jobs.plannedDate), asc(invoiceLines.jobId), sql`${invoiceLines.itemId} nulls first`);
    return { ...invoice, lines };
  }

  /**
   * Accepted jobs that are on no issued invoice yet, with their price. For an admin, of one company
   * (or all), with the draft they are on; for immo users, their own company's.
   */
  async uninvoiced(actor: Actor, immoCompanyId?: string) {
    const company = isImmoUser(actor) ? actor.immoCompanyId : immoCompanyId;
    const rows = await this.db
      .select({
        id: jobs.id,
        projectId: jobs.projectId,
        immoCompanyId: projects.immoCompanyId,
        typeId: jobs.typeId,
        advertisementTypeId: advertisements.typeId,
        statusId: jobs.statusId,
        plannedDate: jobs.plannedDate,
        day: jobDay,
        address: {
          street: projects.street,
          houseNumber: projects.houseNumber,
          box: projects.box,
          postalCode: projects.postalCode,
          city: projects.city,
        },
        reference: projects.reference,
        draftInvoiceId: invoiceLines.invoiceId,
      })
      .from(jobs)
      .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
      .innerJoin(projects, eq(projects.id, jobs.projectId))
      .innerJoin(advertisements, eq(advertisements.id, jobs.advertisementId))
      .leftJoin(invoiceLines, eq(invoiceLines.id, jobs.invoiceLineId))
      .where(and(eq(jobStatuses.phase, 'ACCEPTED'), company ? eq(projects.immoCompanyId, company) : undefined))
      .orderBy(asc(jobDay), asc(jobs.id));
    const prices = await this.pricing.priceJobs(rows.map((r) => r.id));
    return rows.map(({ draftInvoiceId, ...row }) => ({
      ...row,
      price: prices.get(row.id)!,
      // Which draft it is on is ImmoBoost's business.
      ...(isImmoUser(actor) ? {} : { draftInvoiceId }),
    }));
  }

  /** A draft for a company, with the given accepted jobs on it. */
  async create(actor: Actor, input: CreateInvoice) {
    const id = await this.db.transaction(async (tx) => {
      const [company] = await tx.select({ id: immoCompanies.id }).from(immoCompanies).where(eq(immoCompanies.id, input.immoCompanyId));
      if (!company) throw new BadRequestException('Unknown immo company');
      const [invoice] = await tx
        .insert(invoices)
        .values({ immoCompanyId: input.immoCompanyId, periodStart: sql`current_date`, periodEnd: sql`current_date` })
        .returning({ id: invoices.id });
      await this.addLines(tx, invoice.id, input.immoCompanyId, input.jobIds);
      await this.recalculate(tx, invoice.id);
      return invoice.id;
    });
    return this.get(actor, id);
  }

  async addJobs(actor: Actor, id: string, jobIds: string[]) {
    await this.db.transaction(async (tx) => {
      const invoice = await this.lockDraft(tx, id);
      await this.addLines(tx, id, invoice.immoCompanyId, jobIds);
      await this.recalculate(tx, id);
    });
    return this.get(actor, id);
  }

  /** Takes a job off a draft: it is free to invoice later. */
  async removeJob(actor: Actor, id: string, jobId: string) {
    await this.db.transaction(async (tx) => {
      await this.lockDraft(tx, id);
      const [line] = await tx
        .select({ id: invoiceLines.id })
        .from(jobs)
        .innerJoin(invoiceLines, eq(invoiceLines.id, jobs.invoiceLineId))
        .where(and(eq(jobs.id, jobId), eq(invoiceLines.invoiceId, id)));
      if (!line) throw new NotFoundException('Job is not on this invoice');
      await tx.update(jobs).set({ invoiceLineId: null }).where(eq(jobs.id, jobId));
      await tx.delete(invoiceLines).where(and(eq(invoiceLines.invoiceId, id), eq(invoiceLines.jobId, jobId)));
      await this.recalculate(tx, id);
    });
    return this.get(actor, id);
  }

  async remove(id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.lockDraft(tx, id);
      await this.release(tx, id);
      await tx.delete(invoices).where(eq(invoices.id, id));
    });
  }

  /** Numbers the draft, sets its due date and moves its jobs to Invoiced. */
  async issue(actor: Actor, id: string) {
    await this.db.transaction(async (tx) => {
      const invoice = await this.lockDraft(tx, id);
      const lines = await tx
        .select({ jobId: jobs.id, statusId: jobs.statusId, phase: jobStatuses.phase })
        .from(invoiceLines)
        .innerJoin(jobs, eq(jobs.invoiceLineId, invoiceLines.id))
        .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
        .where(eq(invoiceLines.invoiceId, id))
        .for('update', { of: jobs });
      if (lines.length === 0) throw new ConflictException('An invoice needs at least one job');
      const notAccepted = lines.filter((l) => l.phase !== 'ACCEPTED');
      if (notAccepted.length) throw new ConflictException('Some jobs on this invoice are no longer accepted: take them off first');

      const [timeZone, dueDays] = await Promise.all([this.settings.get('timeZone', tx), this.settings.get('invoiceDueDays', tx)]);
      const today = localDate(new Date(), timeZone);
      const number = await this.nextNumber(tx, today.slice(0, 4));
      await tx
        .update(invoices)
        .set({ status: 'ISSUED', number, structuredReference: structuredReferenceFor(number), issuedAt: new Date(), dueDate: addDays(today, dueDays) })
        .where(eq(invoices.id, invoice.id));

      const invoiced = await defaultJobStatusId(tx, 'INVOICED');
      for (const line of lines) {
        await this.jobStatus.moveIn(tx, actor, { jobId: line.jobId, toStatusId: invoiced, expectedFromStatusId: line.statusId });
      }
    });
    return this.get(actor, id);
  }

  /** Paid in full, by hand: records a payment of what is still open. */
  async markPaid(actor: Actor, id: string) {
    const invoice = await this.get(actor, id); // 404 when it doesn't exist
    if (invoice.status !== 'ISSUED') throw new ConflictException('Only an issued invoice can be marked as paid');
    await this.payments.addManual(actor, id, {});
    return this.get(actor, id);
  }

  // ------------------------------------------------------------------ helpers

  private scope(actor: Actor) {
    if (isImmoUser(actor)) return and(eq(invoices.immoCompanyId, actor.immoCompanyId), inArray(invoices.status, VISIBLE_TO_CUSTOMERS));
    return undefined;
  }

  private async lockDraft(tx: Tx, id: string) {
    const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, id)).for('update');
    if (!invoice) throw new NotFoundException('Invoice not found');
    if (invoice.status !== 'DRAFT') throw new ConflictException('Only a draft invoice can be changed');
    return invoice;
  }

  /** Puts the jobs on the invoice: a line for the work (with its urgency surcharge) and one per billable material. */
  private async addLines(tx: Tx, invoiceId: string, immoCompanyId: string, jobIds: string[]) {
    const ids = [...new Set(jobIds)];
    const rows = await tx
      .select({
        id: jobs.id,
        phase: jobStatuses.phase,
        invoiceLineId: jobs.invoiceLineId,
        immoCompanyId: projects.immoCompanyId,
        jobType: jobTypes.label,
        advertisementType: advertisementTypes.label,
        locale: immoCompanies.defaultLocale,
        reference: projects.reference,
        street: projects.street,
        houseNumber: projects.houseNumber,
        box: projects.box,
        postalCode: projects.postalCode,
        city: projects.city,
      })
      .from(jobs)
      .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
      .innerJoin(jobTypes, eq(jobTypes.id, jobs.typeId))
      .innerJoin(advertisements, eq(advertisements.id, jobs.advertisementId))
      .innerJoin(advertisementTypes, eq(advertisementTypes.id, advertisements.typeId))
      .innerJoin(projects, eq(projects.id, jobs.projectId))
      .innerJoin(immoCompanies, eq(immoCompanies.id, projects.immoCompanyId))
      .where(inArray(jobs.id, ids))
      .for('update', { of: jobs });
    if (rows.length !== ids.length) throw new BadRequestException('Unknown job');
    const refused = (why: string) => {
      throw new ConflictException(why);
    };
    for (const job of rows) {
      if (job.immoCompanyId !== immoCompanyId) refused('Every job must belong to the invoice’s company');
      if (job.phase !== 'ACCEPTED') refused('Only accepted jobs can be invoiced');
      if (job.invoiceLineId !== null) refused('A job is already on another invoice');
    }

    const prices = await this.pricing.priceJobs(ids, tx);
    const unpriced = rows.filter((r) => prices.get(r.id)?.workCents == null);
    if (unpriced.length) throw new ConflictException(`No price in the price list for ${unpriced.length} job(s)`);
    const vatPercent = await this.settings.get('vatPercent', tx);

    for (const job of rows) {
      const price = prices.get(job.id)! as JobPrice & { workCents: number };
      const address = `${job.street} ${job.houseNumber}${job.box ? ` ${job.box}` : ''}, ${job.postalCode} ${job.city}`;
      const description = [job.jobType[job.locale], job.advertisementType[job.locale], address, job.reference].filter(Boolean).join(' · ');
      const [work] = await tx
        .insert(invoiceLines)
        .values({
          invoiceId,
          jobId: job.id,
          description,
          quantity: 1,
          unitPriceCents: price.workCents,
          surchargePercent: price.surchargePercent,
          vatPercent,
          lineTotalCents: price.workCents + price.surchargeCents,
        })
        .returning({ id: invoiceLines.id });
      if (price.materials.length) {
        await tx.insert(invoiceLines).values(
          price.materials.map((m) => ({
            invoiceId,
            jobId: job.id,
            itemId: m.itemId,
            description: m.name,
            quantity: m.quantity,
            unitPriceCents: m.unitPriceCents,
            vatPercent,
            lineTotalCents: m.totalCents,
          })),
        );
      }
      await tx.update(jobs).set({ invoiceLineId: work.id }).where(eq(jobs.id, job.id));
    }
  }

  /** Frees the draft's jobs so its lines can go. */
  private async release(tx: Tx, invoiceId: string) {
    await tx
      .update(jobs)
      .set({ invoiceLineId: null })
      .where(inArray(jobs.invoiceLineId, tx.select({ id: invoiceLines.id }).from(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId))));
  }

  /** Totals (VAT per rate, rounded per rate) and the period its jobs were done in. */
  private async recalculate(tx: Tx, invoiceId: string) {
    const lines = await tx
      .select({ total: invoiceLines.lineTotalCents, vatPercent: invoiceLines.vatPercent, day: jobDay })
      .from(invoiceLines)
      .leftJoin(jobs, eq(jobs.id, invoiceLines.jobId))
      .where(eq(invoiceLines.invoiceId, invoiceId));
    const subtotalCents = lines.reduce((sum, l) => sum + l.total, 0);
    const byRate = new Map<number, number>();
    for (const l of lines) byRate.set(l.vatPercent, (byRate.get(l.vatPercent) ?? 0) + l.total);
    const vatCents = [...byRate].reduce((sum, [rate, base]) => sum + Math.round((base * rate) / 100), 0);
    const days = lines.map((l) => l.day).filter(Boolean).sort();
    await tx
      .update(invoices)
      .set({
        subtotalCents,
        vatCents,
        totalCents: subtotalCents + vatCents,
        ...(days.length ? { periodStart: days[0], periodEnd: days[days.length - 1] } : {}),
      })
      .where(eq(invoices.id, invoiceId));
  }

  /** YYYY-0001, YYYY-0002, … without gaps: one issuer at a time. */
  private async nextNumber(tx: Tx, year: string): Promise<string> {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('invoice_number'))`);
    const [last] = await tx
      .select({ number: invoices.number })
      .from(invoices)
      .where(like(invoices.number, `${year}-%`))
      .orderBy(desc(invoices.number))
      .limit(1);
    const next = last?.number ? Number(last.number.slice(5)) + 1 : 1;
    return `${year}-${String(next).padStart(4, '0')}`;
  }
}

const invoiceSummary = {
  id: invoices.id,
  immoCompanyId: invoices.immoCompanyId,
  number: invoices.number,
  status: invoices.status,
  periodStart: invoices.periodStart,
  periodEnd: invoices.periodEnd,
  subtotalCents: invoices.subtotalCents,
  vatCents: invoices.vatCents,
  totalCents: invoices.totalCents,
  issuedAt: invoices.issuedAt,
  dueDate: invoices.dueDate,
  paidAt: invoices.paidAt,
  structuredReference: invoices.structuredReference,
  paidCents: invoices.paidCents,
  createdAt: invoices.createdAt,
};

const reminderCount = sql<number>`(select count(*) from ${invoiceReminders} where ${invoiceReminders.invoiceId} = ${invoices.id})`.mapWith(Number);
const lastReminderAt = sql<string | null>`(select max(${invoiceReminders.sentAt}) from ${invoiceReminders} where ${invoiceReminders.invoiceId} = ${invoices.id})`.mapWith(
  (v: string | Date | null) => (v === null ? null : new Date(v).toISOString()),
);

const jobCount = sql<number>`(select count(distinct ${invoiceLines.jobId}) from ${invoiceLines} where ${invoiceLines.invoiceId} = ${invoices.id})`.mapWith(Number);

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

