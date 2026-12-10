import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';
import { uuidSchema } from '../config/config.schemas.js';
import { DayPlansService } from './day-plans.service.js';
import { InstallerScheduleService } from './installer-schedule.service.js';
import {
  absenceSchema,
  listAbsencesSchema,
  listDayPlansSchema,
  planningMoveSchema,
  planningRunSchema,
  unplanStopSchema,
  workScheduleSchema,
  type AbsenceInput,
  type ListDayPlans,
  type PlanningMove,
  type PlanningRun,
  type UnplanStop,
  type WorkScheduleInput,
} from './planning.schemas.js';
import { PlanEditsService } from './plan-edits.service.js';
import { PlanningPolicy } from './planning.policy.js';
import { PlanningService } from './planning.service.js';

@Controller()
export class PlanningController {
  constructor(
    private readonly planning: PlanningService,
    private readonly dayPlans: DayPlansService,
    private readonly edits: PlanEditsService,
  ) {}

  /** Plans open jobs into draft day plans for the period (replacing earlier drafts). */
  @Post('planning/runs')
  @Can(PlanningPolicy, 'plan')
  @HttpCode(200)
  run(@Body({ schema: planningRunSchema }) body: PlanningRun) {
    return this.planning.run(body);
  }

  /**
   * Moves a stop (to another place, day or installer), or plans open jobs by hand. With
   * warnings and without `force`: 409 with the warnings, nothing saved.
   */
  @Post('planning/moves')
  @Can(PlanningPolicy, 'plan')
  @HttpCode(200)
  move(@CurrentUser() actor: Actor, @Body({ schema: planningMoveSchema }) body: PlanningMove) {
    return this.edits.move(actor, body);
  }

  /** Takes a stop out of its plan: its jobs are to be planned again. */
  @Delete('planning/stops/:routeStopId')
  @Can(PlanningPolicy, 'plan')
  @HttpCode(200)
  unplan(
    @CurrentUser() actor: Actor,
    @Param('routeStopId', { schema: uuidSchema }) routeStopId: string,
    @Query({ schema: unplanStopSchema }) query: UnplanStop,
  ) {
    return this.edits.unplan(actor, routeStopId, query.force);
  }

  @Get('day-plans')
  @Can(PlanningPolicy, 'read')
  list(@CurrentUser() actor: Actor, @Query({ schema: listDayPlansSchema }) query: ListDayPlans) {
    return this.dayPlans.list(actor, query);
  }

  @Get('day-plans/:id')
  @Can(PlanningPolicy, 'read')
  get(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.dayPlans.get(actor, id);
  }

  /** The installer saw the changes to their published plan; they are no longer flagged. */
  @Post('day-plans/:id/seen')
  @Can(PlanningPolicy, 'confirmSeen')
  @HttpCode(200)
  seen(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.dayPlans.markSeen(actor, id);
  }

  @Post('day-plans/:id/publish')
  @Can(PlanningPolicy, 'plan')
  @HttpCode(200)
  publish(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.dayPlans.publish(actor, id);
  }

  @Post('day-plans/:id/unpublish')
  @Can(PlanningPolicy, 'plan')
  @HttpCode(200)
  unpublish(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.dayPlans.unpublish(actor, id);
  }

  @Delete('day-plans/:id')
  @Can(PlanningPolicy, 'plan')
  @HttpCode(204)
  remove(@Param('id', { schema: uuidSchema }) id: string) {
    return this.dayPlans.remove(id);
  }
}

@Controller('installers/:installerId')
export class InstallerScheduleController {
  constructor(private readonly schedules: InstallerScheduleService) {}

  @Get('work-schedule')
  @Can(PlanningPolicy, 'read')
  schedule(@CurrentUser() actor: Actor, @Param('installerId', { schema: uuidSchema }) installerId: string) {
    return this.schedules.schedule(actor, installerId);
  }

  @Put('work-schedule')
  @Can(PlanningPolicy, 'plan')
  replaceSchedule(
    @CurrentUser() actor: Actor,
    @Param('installerId', { schema: uuidSchema }) installerId: string,
    @Body({ schema: workScheduleSchema }) body: WorkScheduleInput,
  ) {
    return this.schedules.replaceSchedule(actor, installerId, body);
  }

  @Get('absences')
  @Can(PlanningPolicy, 'read')
  absences(
    @CurrentUser() actor: Actor,
    @Param('installerId', { schema: uuidSchema }) installerId: string,
    @Query({ schema: listAbsencesSchema }) query: { from?: string },
  ) {
    return this.schedules.absences(actor, installerId, query.from);
  }

  @Post('absences')
  @Can(PlanningPolicy, 'plan')
  addAbsence(
    @CurrentUser() actor: Actor,
    @Param('installerId', { schema: uuidSchema }) installerId: string,
    @Body({ schema: absenceSchema }) body: AbsenceInput,
  ) {
    return this.schedules.addAbsence(actor, installerId, body);
  }

  @Delete('absences/:absenceId')
  @Can(PlanningPolicy, 'plan')
  @HttpCode(204)
  removeAbsence(
    @CurrentUser() actor: Actor,
    @Param('installerId', { schema: uuidSchema }) installerId: string,
    @Param('absenceId', { schema: uuidSchema }) absenceId: string,
  ) {
    return this.schedules.removeAbsence(actor, installerId, absenceId);
  }
}
