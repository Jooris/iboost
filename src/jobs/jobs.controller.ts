import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';
import { uuidSchema } from '../config/config.schemas.js';
import { JobStatusService } from './job-status.service.js';
import { JobsPolicy } from './jobs.policy.js';
import {
  changeStatusSchema,
  jobItemsSchema,
  listJobsSchema,
  type ChangeStatus,
  type JobItemsInput,
  type ListJobs,
} from './jobs.schemas.js';
import { JobsService } from './jobs.service.js';

/**
 * Everyone signed in reaches these routes; what they see is scoped in the service (company,
 * assigned installer) and which status changes they may make is configured per transition.
 */
@Controller('jobs')
@Can.Anyone()
export class JobsController {
  constructor(
    private readonly jobs: JobsService,
    private readonly jobStatus: JobStatusService,
  ) {}

  @Get()
  list(@CurrentUser() actor: Actor, @Query({ schema: listJobsSchema }) query: ListJobs) {
    return this.jobs.list(actor, query);
  }

  @Get(':id')
  get(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.jobs.get(actor, id);
  }

  @Get(':id/next-statuses')
  nextStatuses(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.jobs.nextStatuses(actor, id);
  }

  @Post(':id/status')
  @HttpCode(200)
  async changeStatus(
    @CurrentUser() actor: Actor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: changeStatusSchema }) body: ChangeStatus,
  ) {
    await this.jobStatus.changeStatus(actor, { jobId: id, ...body });
    return this.jobs.get(actor, id);
  }

  /** The planner adjusts what the installer brings and brings back. */
  @Put(':id/items')
  @Can(JobsPolicy, 'plan')
  replaceItems(
    @CurrentUser() actor: Actor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: jobItemsSchema }) body: JobItemsInput,
  ) {
    return this.jobs.replaceItems(actor, id, body);
  }
}
