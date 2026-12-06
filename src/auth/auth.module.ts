import { Module } from '@nestjs/common';
import { AccountLinkHandler } from './account-link.handler.js';
import { AuthController } from './auth.controller.js';
import { CredentialsService } from './credentials.service.js';
import { DrizzleAuthStore } from './drizzle-auth.store.js';
import { SessionAuth } from './session.auth.js';
import { UsersRepository } from './users.repository.js';

/** Sign-in, sessions, password links. AuthenticationModule.forRoot is in AppModule (guard order). */
@Module({
  controllers: [AuthController],
  providers: [DrizzleAuthStore, SessionAuth, UsersRepository, CredentialsService, AccountLinkHandler],
  exports: [UsersRepository],
})
export class AuthModule {}
