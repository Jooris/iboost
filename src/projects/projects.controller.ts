import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';
import { uuidSchema } from '../config/config.schemas.js';
import { ProjectsPolicy } from './projects.policy.js';
import {
  addAdvertisementSchema,
  createProjectSchema,
  listProjectsSchema,
  removalSchema,
  serviceRequestSchema,
  setPlanningRestrictionSchema,
  updateProjectSchema,
  type SetPlanningRestriction,
  type AddAdvertisement,
  type CreateProject,
  type ListProjects,
  type Removal,
  type ServiceRequest,
  type UpdateProject,
} from './projects.schemas.js';
import { ProjectsService } from './projects.service.js';

@Controller()
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get('projects')
  @Can(ProjectsPolicy, 'read')
  list(@CurrentUser() actor: Actor, @Query({ schema: listProjectsSchema }) query: ListProjects) {
    return this.projects.list(actor, query);
  }

  @Get('projects/:id')
  @Can(ProjectsPolicy, 'read')
  get(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.projects.get(actor, id);
  }

  @Post('projects')
  @Can(ProjectsPolicy, 'request')
  create(@CurrentUser() actor: Actor, @Body({ schema: createProjectSchema }) body: CreateProject) {
    return this.projects.create(actor, body);
  }

  @Patch('projects/:id')
  @Can(ProjectsPolicy, 'request')
  update(
    @CurrentUser() actor: Actor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateProjectSchema }) body: UpdateProject,
  ) {
    return this.projects.update(actor, id, body);
  }

  /**
   * When work at the project may be done (days and hours), for every job of it. The planning
   * keeps to it; only the planner can plan outside it, after a warning.
   */
  @Put('projects/:id/planning-restriction')
  @Can(ProjectsPolicy, 'restrictPlanning')
  setPlanningRestriction(
    @CurrentUser() actor: Actor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: setPlanningRestrictionSchema }) body: SetPlanningRestriction,
  ) {
    return this.projects.setPlanningRestriction(actor, id, body.planningRestriction);
  }

  /** The sale or rental is signed. */
  @Post('projects/:id/sign')
  @Can(ProjectsPolicy, 'request')
  @HttpCode(200)
  sign(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.projects.markSigned(actor, id);
  }

  /** Remove everything and close. */
  @Post('projects/:id/close')
  @Can(ProjectsPolicy, 'request')
  @HttpCode(200)
  close(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.projects.requestClose(actor, id);
  }

  @Post('projects/:id/advertisements')
  @Can(ProjectsPolicy, 'request')
  addAdvertisement(
    @CurrentUser() actor: Actor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: addAdvertisementSchema }) body: AddAdvertisement,
  ) {
    return this.projects.addAdvertisement(actor, id, body);
  }

  /** A repair, change… on an advertisement that is on site. */
  @Post('advertisements/:id/requests')
  @Can(ProjectsPolicy, 'request')
  requestService(
    @CurrentUser() actor: Actor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: serviceRequestSchema }) body: ServiceRequest,
  ) {
    return this.projects.requestService(actor, id, body);
  }

  @Post('advertisements/:id/removal')
  @Can(ProjectsPolicy, 'request')
  @HttpCode(200)
  remove(
    @CurrentUser() actor: Actor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: removalSchema }) body: Removal,
  ) {
    return this.projects.removeAdvertisement(actor, id, body);
  }
}
