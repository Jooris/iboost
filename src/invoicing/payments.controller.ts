import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Actor } from '../auth/actor.js';
import { uuidSchema } from '../config/config.schemas.js';
import { PricingPolicy } from '../pricing/pricing.policy.js';
import { assignPaymentSchema, listPaymentsSchema, type AssignPayment, type ListPayments } from './invoicing.schemas.js';
import { CodaInboxService } from './coda-inbox.service.js';
import { PaymentsService } from './payments.service.js';

/** CODA statements are a few hundred bytes per movement. */
const MAX_STATEMENT_BYTES = 5 * 1024 * 1024;

/** Incoming payments: bank statement import, and matching by hand what the matcher couldn't. */
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly inbox: CodaInboxService,
  ) {}

  @Get()
  @Can(PricingPolicy, 'manage')
  list(@Query({ schema: listPaymentsSchema }) query: ListPayments) {
    return this.payments.list(query);
  }

  /** Multipart upload of a CODA statement in `file`: its credits are matched to invoices. */
  @Post('import')
  @HttpCode(200)
  @Can(PricingPolicy, 'manage')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_STATEMENT_BYTES, files: 1, fields: 0 } }))
  import(@CurrentUser() actor: Actor, @UploadedFile() file: { buffer: Buffer; originalname?: string } | undefined) {
    if (!file) throw new BadRequestException('file: a CODA statement is required');
    // CODA is ASCII; latin1 keeps any accented names readable.
    return this.payments.importCoda(actor, file.buffer.toString('latin1'), { filename: (file.originalname || 'statement').slice(0, 200), source: 'UPLOAD' });
  }

  /** The latest statements read (uploaded or from the inbox), with what they gave. */
  @Get('imports')
  @Can(PricingPolicy, 'manage')
  imports() {
    return this.payments.imports();
  }

  /** Picks up the inbox now instead of waiting for the next scheduled run. */
  @Post('inbox/run')
  @HttpCode(200)
  @Can(PricingPolicy, 'manage')
  runInbox(@CurrentUser() actor: Actor) {
    return this.inbox.run(actor);
  }

  @Patch(':id')
  @Can(PricingPolicy, 'manage')
  assign(@Param('id', { schema: uuidSchema }) id: string, @Body({ schema: assignPaymentSchema }) body: AssignPayment) {
    return this.payments.assign(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @Can(PricingPolicy, 'manage')
  remove(@Param('id', { schema: uuidSchema }) id: string) {
    return this.payments.remove(id);
  }
}
