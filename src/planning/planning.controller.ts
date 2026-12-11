import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';
import { uuidSchema } from '../config/config.schemas.js';
import { DayPlansService } from './day-plans.service.js';
import { InstallerScheduleService } from './installer-schedule.service.js';
import { MyDayService } from './my-day.service.js';
import { PlanningChangesService } from './planning-changes.service.js';
import {
  absenceSchema,
  addBreakSchema,
  closeDaySchema,
  listPlanningChangesSchema,
  ownDayMoveSchema,
  type AddBreak,
  type CloseDay,
  type ListPlanningChanges,
  type OwnDayMove,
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
    private readonly myDay: MyDayService,
    private readonly changes: PlanningChangesService,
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

  /** Open work near the day's route, most urgent and closest first, with where each fits best. */
  @Get('day-plans/:id/suggestions')
  @Can(PlanningPolicy, 'ownDay')
  suggestions(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.myDay.suggestions(actor, id);
  }

  /** The installer changes their own day: a visit to another place, or open work taken in. 409 with warnings unless `force`. */
  @Post('day-plans/:id/moves')
  @Can(PlanningPolicy, 'ownDay')
  @HttpCode(200)
  ownDayMove(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: ownDayMoveSchema }) body: OwnDayMove) {
    return this.myDay.move(actor, id, body);
  }

  /** The installer takes a visit out of their own day: its work is to be planned again. */
  @Delete('day-plans/:id/stops/:routeStopId')
  @Can(PlanningPolicy, 'ownDay')
  @HttpCode(200)
  ownDayUnplan(
    @CurrentUser() actor: Actor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Param('routeStopId', { schema: uuidSchema }) routeStopId: string,
  ) {
    return this.myDay.unplan(actor, id, routeStopId);
  }

  @Post('day-plans/:id/breaks')
  @Can(PlanningPolicy, 'ownDay')
  @HttpCode(200)
  addBreak(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: addBreakSchema }) body: AddBreak) {
    return this.myDay.addBreak(actor, id, body);
  }

  @Delete('day-plans/:id/breaks/:breakId')
  @Can(PlanningPolicy, 'ownDay')
  @HttpCode(200)
  removeBreak(
    @CurrentUser() actor: Actor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Param('breakId', { schema: uuidSchema }) breakId: string,
  ) {
    return this.myDay.removeBreak(actor, id, breakId);
  }

  /** The installer closes their working day; open work goes back to be planned and the planner is told. */
  @Post('day-plans/:id/close')
  @Can(PlanningPolicy, 'ownDay')
  @HttpCode(200)
  close(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: closeDaySchema }) body: CloseDay) {
    return this.myDay.close(actor, id, body);
  }

  /** What installers changed in their days or left open, for the planner to review. */
  @Get('planning/changes')
  @Can(PlanningPolicy, 'plan')
  listChanges(@Query({ schema: listPlanningChangesSchema }) query: ListPlanningChanges) {
    return this.changes.list(query);
  }

  @Post('planning/changes/:id/reviewed')
  @Can(PlanningPolicy, 'plan')
  @HttpCode(204)
  reviewed(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.changes.markReviewed(actor, id);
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
