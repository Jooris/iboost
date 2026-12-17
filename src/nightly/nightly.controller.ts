import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';
import { NightlyPolicy } from './nightly.policy.js';
import { runNightlyJobSchema, type RunNightlyJob } from './nightly.schemas.js';
import { NightlyService } from './nightly.service.js';

/** The nightly jobs' log for the admin screen, and running a job now. */
@Controller('nightly-runs')
export class NightlyController {
  constructor(private readonly nightly: NightlyService) {}

  @Get()
  @Can(NightlyPolicy, 'manage')
  list() {
    return this.nightly.list();
  }

  /** Runs one job now, for the day that ended before today; logged like a scheduled run. */
  @Post()
  @HttpCode(200)
  @Can(NightlyPolicy, 'manage')
  run(@CurrentUser() actor: Actor, @Body({ schema: runNightlyJobSchema }) body: RunNightlyJob) {
    return this.nightly.runNow(actor, body.job);
  }
}
