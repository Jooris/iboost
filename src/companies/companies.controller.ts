import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';
import { uuidSchema } from '../config/config.schemas.js';
import { createCompanySchema, updateCompanySchema, type CreateCompany, type UpdateCompany } from './companies.schemas.js';
import { CompaniesPolicy } from './companies.policy.js';
import { CompaniesService } from './companies.service.js';

@Controller('immo-companies')
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Get()
  @Can(CompaniesPolicy, 'read')
  list(@CurrentUser() actor: Actor) {
    return this.companies.list(actor);
  }

  @Get(':id')
  @Can(CompaniesPolicy, 'read')
  get(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.companies.get(actor, id);
  }

  @Post()
  @Can(CompaniesPolicy, 'create')
  create(@Body({ schema: createCompanySchema }) body: CreateCompany) {
    return this.companies.create(body);
  }

  @Patch(':id')
  @Can(CompaniesPolicy, 'update')
  update(
    @CurrentUser() actor: Actor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateCompanySchema }) body: UpdateCompany,
  ) {
    return this.companies.update(actor, id, body);
  }
}
