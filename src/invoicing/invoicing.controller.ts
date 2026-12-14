import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Query, StreamableFile } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';
import { uuidSchema } from '../config/config.schemas.js';
import { PricingPolicy } from '../pricing/pricing.policy.js';
import { InvoiceDocumentsService } from './invoice-documents.service.js';
import {
  addJobsSchema,
  manualPaymentSchema,
  sendReminderSchema,
  type ManualPayment,
  type SendReminder,
  createInvoiceSchema,
  listInvoicesSchema,
  uninvoicedSchema,
  type AddJobs,
  type CreateInvoice,
  type ListInvoices,
  type Uninvoiced,
} from './invoicing.schemas.js';
import { InvoicingService } from './invoicing.service.js';
import { PaymentsService } from './payments.service.js';

@Controller('invoices')
export class InvoicingController {
  constructor(
    private readonly invoicing: InvoicingService,
    private readonly documents: InvoiceDocumentsService,
    private readonly payments: PaymentsService,
  ) {}

  @Get()
  @Can(PricingPolicy, 'readInvoices')
  list(@CurrentUser() actor: Actor, @Query({ schema: listInvoicesSchema }) query: ListInvoices) {
    return this.invoicing.list(actor, query);
  }

  /** Accepted jobs on no issued invoice yet, with their price. */
  @Get('uninvoiced')
  @Can(PricingPolicy, 'readInvoices')
  uninvoiced(@CurrentUser() actor: Actor, @Query({ schema: uninvoicedSchema }) query: Uninvoiced) {
    return this.invoicing.uninvoiced(actor, query.immoCompanyId);
  }

  /** Figures for the admin's invoicing overview. */
  @Get('counts')
  @Can(PricingPolicy, 'manage')
  counts(@CurrentUser() actor: Actor) {
    return this.invoicing.counts(actor);
  }

  @Get(':id')
  @Can(PricingPolicy, 'readInvoices')
  get(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.invoicing.get(actor, id);
  }

  @Post()
  @Can(PricingPolicy, 'manage')
  create(@CurrentUser() actor: Actor, @Body({ schema: createInvoiceSchema }) body: CreateInvoice) {
    return this.invoicing.create(actor, body);
  }

  @Post(':id/jobs')
  @HttpCode(200)
  @Can(PricingPolicy, 'manage')
  addJobs(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: addJobsSchema }) body: AddJobs) {
    return this.invoicing.addJobs(actor, id, body.jobIds);
  }

  @Delete(':id/jobs/:jobId')
  @Can(PricingPolicy, 'manage')
  removeJob(
    @CurrentUser() actor: Actor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Param('jobId', { schema: uuidSchema }) jobId: string,
  ) {
    return this.invoicing.removeJob(actor, id, jobId);
  }

  @Delete(':id')
  @HttpCode(204)
  @Can(PricingPolicy, 'manage')
  remove(@Param('id', { schema: uuidSchema }) id: string) {
    return this.invoicing.remove(id);
  }

  @Post(':id/issue')
  @HttpCode(200)
  @Can(PricingPolicy, 'manage')
  issue(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.invoicing.issue(actor, id);
  }

  @Post(':id/paid')
  @HttpCode(200)
  @Can(PricingPolicy, 'manage')
  markPaid(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.invoicing.markPaid(actor, id);
  }

  /** The invoice as a PDF, for whoever may see it (a draft is marked as such). */
  @Get(':id/pdf')
  @Can(PricingPolicy, 'readInvoices')
  @Header('Cache-Control', 'private, no-store')
  async pdf(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    const { content, filename } = await this.documents.pdf(actor, id);
    return new StreamableFile(content, { type: 'application/pdf', disposition: `inline; filename="${filename}"`, length: content.length });
  }

  /** Payments on the invoice. */
  @Get(':id/payments')
  @Can(PricingPolicy, 'manage')
  listPayments(@Param('id', { schema: uuidSchema }) id: string) {
    return this.payments.list({ invoiceId: id });
  }

  /** A payment received outside the bank import (cash, another account…), or part of one. */
  @Post(':id/payments')
  @Can(PricingPolicy, 'manage')
  async addPayment(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: manualPaymentSchema }) body: ManualPayment) {
    await this.payments.addManual(actor, id, body);
    return this.invoicing.get(actor, id);
  }

  @Get(':id/reminders')
  @Can(PricingPolicy, 'manage')
  reminders(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.documents.reminders(actor, id);
  }

  /** Mails a payment reminder with the invoice to the company's billing address. */
  @Post(':id/reminders')
  @Can(PricingPolicy, 'manage')
  sendReminder(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: sendReminderSchema }) body: SendReminder) {
    return this.documents.sendReminder(actor, id, body.note);
  }
}
