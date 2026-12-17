import { Module } from '@nestjs/common';
import { JobsModule } from '../jobs/jobs.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { InvoicingController } from './invoicing.controller.js';
import { CodaInboxService } from './coda-inbox.service.js';
import { InvoiceDocumentsService } from './invoice-documents.service.js';
import { InvoicingService } from './invoicing.service.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';

@Module({
  imports: [JobsModule, PricingModule, SettingsModule],
  controllers: [InvoicingController, PaymentsController],
  providers: [InvoicingService, PaymentsService, InvoiceDocumentsService, CodaInboxService],
  exports: [PaymentsService, CodaInboxService],
})
export class InvoicingModule {}
