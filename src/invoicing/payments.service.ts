import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Actor } from '../auth/actor.js';
import type { Database, Tx } from '../db/database.js';
import { bankStatementImports, immoCompanies, invoices, payments } from '../db/schema.js';
import { SettingsService } from '../settings/settings.service.js';
import { localDate } from '../workflow/working-days.js';
import { CodaError, parseCoda, type BankCredit } from './coda.js';
import type { ListPayments, ManualPayment } from './invoicing.schemas.js';
import { findStructuredReference } from './structured-reference.js';

export interface ImportResult {
  /** Credits in the file. */
  found: number;
  /** Already imported before: skipped. */
  duplicates: number;
  matched: number;
  deviating: number;
  unmatched: number;
}

/**
 * Payments and how they settle invoices. Every source (an admin, a CODA statement, later a bank
 * API) hands its credits to `receive`, which finds the invoice from the structured communication.
 * An invoice's paidCents is the sum of its payments: equal to its total, it is PAID and its
 * payments MATCHED; any other sum makes them DEVIATING (an overpaid invoice is PAID too, a
 * partly paid one stays ISSUED), for an admin to look at.
 */
@Injectable()
export class PaymentsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly settings: SettingsService,
  ) {}

  list(f: ListPayments) {
    return this.db
      .select({
        ...paymentColumns,
        invoiceNumber: invoices.number,
        companyName: immoCompanies.name,
      })
      .from(payments)
      .leftJoin(invoices, eq(invoices.id, payments.invoiceId))
      .leftJoin(immoCompanies, eq(immoCompanies.id, invoices.immoCompanyId))
      .where(and(f.match ? eq(payments.match, f.match) : undefined, f.invoiceId ? eq(payments.invoiceId, f.invoiceId) : undefined))
      .orderBy(desc(payments.valueDate), desc(payments.createdAt))
      .limit(500);
  }

  /** The latest statements read, newest first. */
  imports() {
    return this.db.select().from(bankStatementImports).orderBy(desc(bankStatementImports.importedAt)).limit(30);
  }

  /** Reads a CODA statement, receives its credits and logs the import. */
  async importCoda(actor: Actor | null, content: string, file: { filename: string; source: 'UPLOAD' | 'INBOX' }): Promise<ImportResult> {
    let credits: BankCredit[];
    try {
      credits = parseCoda(content);
    } catch (e) {
      if (e instanceof CodaError) {
        await this.db.insert(bankStatementImports).values({ ...file, error: e.message, importedById: actor?.id ?? null });
        throw new BadRequestException(e.message);
      }
      throw e;
    }
    const result: ImportResult = { found: credits.length, duplicates: 0, matched: 0, deviating: 0, unmatched: 0 };
    for (const credit of credits) {
      const match = await this.receive(actor, credit, 'CODA');
      if (match === null) result.duplicates++;
      else if (match === 'MATCHED') result.matched++;
      else if (match === 'DEVIATING') result.deviating++;
      else result.unmatched++;
    }
    await this.db.insert(bankStatementImports).values({ ...file, ...result, importedById: actor?.id ?? null });
    return result;
  }

  /**
   * Records one incoming payment and settles what it can. Returns what became of it, or null
   * when the bank reference was received before. The entry point for any future bank feed.
   */
  async receive(actor: Actor | null, credit: BankCredit, source: 'CODA' | 'BANK_API' | 'MANUAL', invoiceId?: string) {
    return this.db.transaction(async (tx) => {
      const reference = credit.structuredReference ?? findStructuredReference(credit.communication);
      let target: { id: string } | undefined;
      if (invoiceId) {
        target = await this.lockInvoice(tx, invoiceId);
      } else if (reference) {
        [target] = await tx
          .select({ id: invoices.id })
          .from(invoices)
          .where(and(eq(invoices.structuredReference, reference), inArray(invoices.status, ['ISSUED', 'PAID'])))
          .for('update');
      }
      const [payment] = await tx
        .insert(payments)
        .values({
          invoiceId: target?.id ?? null,
          amountCents: credit.amountCents,
          valueDate: credit.valueDate,
          structuredReference: reference,
          communication: credit.communication,
          counterpartyName: credit.counterpartyName,
          counterpartyAccount: credit.counterpartyAccount,
          bankReference: credit.bankReference || null,
          source,
          match: 'UNMATCHED',
          createdById: actor?.id ?? null,
        })
        .onConflictDoNothing({ target: payments.bankReference })
        .returning({ id: payments.id });
      if (!payment) return null;
      if (!target) return 'UNMATCHED' as const;
      return this.settle(tx, target.id, payment.id);
    });
  }

  /** An admin records a payment by hand: by default the invoice's open amount, today. */
  async addManual(actor: Actor, invoiceId: string, input: ManualPayment) {
    const invoice = await this.invoice(invoiceId);
    if (invoice.status !== 'ISSUED' && invoice.status !== 'PAID') throw new ConflictException('Only an issued invoice can be paid');
    const open = invoice.totalCents - invoice.paidCents;
    const amountCents = input.amountCents ?? open;
    if (amountCents <= 0) throw new ConflictException('Nothing is open on this invoice');
    const timeZone = await this.settings.get('timeZone');
    await this.receive(
      actor,
      {
        bankReference: '',
        amountCents,
        valueDate: input.valueDate ?? localDate(new Date(), timeZone),
        structuredReference: invoice.structuredReference,
        communication: input.note ?? null,
        counterpartyName: null,
        counterpartyAccount: null,
      },
      'MANUAL',
      invoiceId,
    );
  }

  /** Puts a payment on an invoice (or takes it off with null), or sets it aside. */
  async assign(paymentId: string, change: { invoiceId?: string | null; ignore?: boolean; note?: string | null }) {
    await this.db.transaction(async (tx) => {
      const [payment] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for('update');
      if (!payment) throw new NotFoundException('Payment not found');
      const before = payment.invoiceId;
      const after = change.ignore ? null : change.invoiceId === undefined ? before : change.invoiceId;
      if (after) {
        const target = await this.lockInvoice(tx, after);
        if (!target) throw new BadRequestException('Unknown invoice');
      }
      await tx
        .update(payments)
        .set({
          invoiceId: after,
          match: change.ignore ? 'IGNORED' : 'UNMATCHED',
          ...(change.note !== undefined ? { note: change.note } : {}),
        })
        .where(eq(payments.id, paymentId));
      if (before && before !== after) await this.settle(tx, before);
      if (after) await this.settle(tx, after, paymentId);
    });
    const [row] = await this.db.select(paymentColumns).from(payments).where(eq(payments.id, paymentId));
    return row;
  }

  /** Removes a payment typed by hand (a mistake); bank payments are set aside instead. */
  async remove(paymentId: string) {
    await this.db.transaction(async (tx) => {
      const [payment] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for('update');
      if (!payment) throw new NotFoundException('Payment not found');
      if (payment.source !== 'MANUAL') throw new ConflictException('A bank payment can’t be removed: ignore it instead');
      await tx.delete(payments).where(eq(payments.id, paymentId));
      if (payment.invoiceId) await this.settle(tx, payment.invoiceId);
    });
  }

  // ------------------------------------------------------------------ helpers

  /**
   * Recomputes what was paid on an invoice and what that means: status, paidAt, and whether its
   * payments match. Returns the match of `paymentId` when given.
   */
  private async settle(tx: Tx, invoiceId: string, paymentId?: string) {
    const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId)).for('update');
    const on = await tx
      .select({ id: payments.id, amountCents: payments.amountCents, valueDate: payments.valueDate })
      .from(payments)
      .where(and(eq(payments.invoiceId, invoiceId), sql`${payments.match} <> 'IGNORED'`));
    const paidCents = on.reduce((sum, p) => sum + p.amountCents, 0);
    const match = paidCents === invoice.totalCents ? ('MATCHED' as const) : ('DEVIATING' as const);
    const paid = on.length > 0 && paidCents >= invoice.totalCents;
    const lastDay = on.map((p) => p.valueDate).sort().at(-1);
    await tx
      .update(invoices)
      .set({
        paidCents,
        ...(invoice.status === 'ISSUED' && paid ? { status: 'PAID' as const, paidAt: lastDay ? new Date(`${lastDay}T12:00:00Z`) : new Date() } : {}),
        ...(invoice.status === 'PAID' && !paid ? { status: 'ISSUED' as const, paidAt: null } : {}),
      })
      .where(eq(invoices.id, invoiceId));
    if (on.length) await tx.update(payments).set({ match }).where(inArray(payments.id, on.map((p) => p.id)));
    return paymentId ? match : undefined;
  }

  private async lockInvoice(tx: Tx, id: string) {
    const [invoice] = await tx.select({ id: invoices.id, status: invoices.status }).from(invoices).where(eq(invoices.id, id)).for('update');
    if (!invoice) throw new NotFoundException('Invoice not found');
    if (invoice.status !== 'ISSUED' && invoice.status !== 'PAID') throw new ConflictException('Only an issued invoice can be paid');
    return invoice;
  }

  private async invoice(id: string) {
    const [invoice] = await this.db.select().from(invoices).where(eq(invoices.id, id));
    if (!invoice) throw new NotFoundException('Invoice not found');
    return invoice;
  }
}

const paymentColumns = {
  id: payments.id,
  invoiceId: payments.invoiceId,
  amountCents: payments.amountCents,
  valueDate: payments.valueDate,
  structuredReference: payments.structuredReference,
  communication: payments.communication,
  counterpartyName: payments.counterpartyName,
  counterpartyAccount: payments.counterpartyAccount,
  source: payments.source,
  match: payments.match,
  note: payments.note,
  createdAt: payments.createdAt,
};
