import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';
import { uuidSchema } from '../config/config.schemas.js';
import { UsersPolicy } from './users.policy.js';
import {
  createUserSchema,
  listUsersSchema,
  ownProfileSchema,
  updateUserSchema,
  type CreateUser,
  type ListUsers,
  type OwnProfile,
  type UpdateUser,
} from './users.schemas.js';
import { UsersService } from './users.service.js';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @Can(UsersPolicy, 'read')
  list(@CurrentUser() actor: Actor, @Query({ schema: listUsersSchema }) query: ListUsers) {
    return this.users.list(actor, query);
  }

  /** Everyone keeps their own phone number (and language) up to date. */
  @Patch('me')
  @Can.Anyone()
  updateSelf(@CurrentUser() actor: Actor, @Body({ schema: ownProfileSchema }) body: OwnProfile) {
    return this.users.updateSelf(actor, body);
  }

  @Get(':id')
  @Can(UsersPolicy, 'read')
  get(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.users.get(actor, id);
  }

  @Post()
  @Can(UsersPolicy, 'manage')
  create(@CurrentUser() actor: Actor, @Body({ schema: createUserSchema }) body: CreateUser) {
    return this.users.create(actor, body);
  }

  @Patch(':id')
  @Can(UsersPolicy, 'manage')
  update(
    @CurrentUser() actor: Actor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateUserSchema }) body: UpdateUser,
  ) {
    return this.users.update(actor, id, body);
  }

  @Post(':id/invite')
  @Can(UsersPolicy, 'manage')
  @HttpCode(202)
  invite(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.users.invite(actor, id);
  }
}
