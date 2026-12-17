import { Module } from '@nestjs/common';
import { InvoicingModule } from '../invoicing/invoicing.module.js';
import { PlanningModule } from '../planning/planning.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { NightlyController } from './nightly.controller.js';
import { NightlyPolicy } from './nightly.policy.js';
import { NightlyService } from './nightly.service.js';

@Module({
  imports: [PlanningModule, InvoicingModule, SettingsModule],
  controllers: [NightlyController],
  providers: [NightlyService, NightlyPolicy],
})
export class NightlyModule {}
