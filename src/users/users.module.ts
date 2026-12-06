import { Module } from '@nestjs/common';
import { UsersController } from './users.controller.js';
import { UsersPolicy } from './users.policy.js';
import { UsersService } from './users.service.js';

@Module({ controllers: [UsersController], providers: [UsersService, UsersPolicy] })
export class UsersModule {}
