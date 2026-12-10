import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { StockModule } from '../stock/stock.module.js';
import { AutoTransitionScheduler } from './auto-transition.scheduler.js';
import { JobStatusService } from './job-status.service.js';
import { JobsController } from './jobs.controller.js';
import { JobsPolicy } from './jobs.policy.js';
import { JobsService } from './jobs.service.js';
import { WorkflowApplier } from './workflow-applier.js';

@Module({
  imports: [PricingModule, SettingsModule, StockModule],
  controllers: [JobsController],
  providers: [JobStatusService, JobsService, JobsPolicy, WorkflowApplier, AutoTransitionScheduler],
  exports: [JobStatusService, WorkflowApplier],
})
export class JobsModule {}
