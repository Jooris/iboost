import { Module } from '@nestjs/common';
import { JobsModule } from '../jobs/jobs.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { DayPlansService } from './day-plans.service.js';
import { InstallerScheduleService } from './installer-schedule.service.js';
import { PlanEditsService } from './plan-edits.service.js';
import { InstallerScheduleController, PlanningController } from './planning.controller.js';
import { PlanningPolicy } from './planning.policy.js';
import { PlanningService } from './planning.service.js';
import { travelTimesProvider } from './travel/travel-times.js';

@Module({
  imports: [JobsModule, SettingsModule],
  controllers: [PlanningController, InstallerScheduleController],
  providers: [PlanningService, DayPlansService, PlanEditsService, InstallerScheduleService, PlanningPolicy, travelTimesProvider],
})
export class PlanningModule {}
