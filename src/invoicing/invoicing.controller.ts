import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';
import { uuidSchema } from '../config/config.schemas.js';
import { PricingPolicy } from '../pricing/pricing.policy.js';
import {
  addJobsSchema,
  createInvoiceSchema,
  listInvoicesSchema,
  uninvoicedSchema,
  type AddJobs,
  type CreateInvoice,
  type ListInvoices,
  type Uninvoiced,
} from './invoicing.schemas.js';
import { InvoicingService } from './invoicing.service.js';

@Controller('invoices')
export class InvoicingController {
  constructor(private readonly invoicing: InvoicingService) {}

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
}
