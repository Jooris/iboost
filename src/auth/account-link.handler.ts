import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  PasswordResetHandler,
  type PasswordResetAccount,
  type PasswordResetLink,
} from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Mailer } from '@nestjs/mail';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { users } from '../db/schema.js';
import { accountLinkMail } from './account-link.mail.js';
import { UsersRepository } from './users.repository.js';

/**
 * Password links: "forgot your password" and invitations alike. An invited user has no password
 * yet, so the link sets the first one. The mail text depends on that.
 */
@Injectable()
export class AccountLinkHandler extends PasswordResetHandler {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly usersRepository: UsersRepository,
    private readonly mailer: Mailer,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('passwordReset', this);
  }

  async findUser(email: string): Promise<PasswordResetAccount | null> {
    const [row] = await this.db
      .select({ id: users.id, email: users.email, passwordHash: users.passwordHash })
      .from(users)
      .where(and(eq(users.email, email), eq(users.active, true)));
    return row ?? null;
  }

  async send(link: PasswordResetLink): Promise<void> {
    const [user] = await this.db
      .select({ firstName: users.firstName, locale: users.locale, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, link.userId));
    if (!user) return;
    await this.mailer.send({
      to: link.email,
      ...accountLinkMail(user.passwordHash === null ? 'invitation' : 'reset', user.locale, user.firstName, link.url),
    });
  }

  updatePassword(userId: string, passwordHash: string): Promise<void> {
    return this.usersRepository.updatePasswordHash(userId, passwordHash);
  }
}
