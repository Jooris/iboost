import { Module } from '@nestjs/common';
import { JobsModule } from '../jobs/jobs.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsPolicy } from './projects.policy.js';
import { ProjectsService } from './projects.service.js';

@Module({ imports: [JobsModule, PricingModule], controllers: [ProjectsController], providers: [ProjectsService, ProjectsPolicy], exports: [ProjectsService] })
export class ProjectsModule {}
