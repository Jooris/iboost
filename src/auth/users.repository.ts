import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { users } from '../db/schema.js';
import type { Actor } from './actor.js';

/** The user columns every request needs; never the password hash. */
export const actorColumns = {
  id: users.id,
  email: users.email,
  firstName: users.firstName,
  lastName: users.lastName,
  phone: users.phone,
  role: users.role,
  locale: users.locale,
  immoCompanyId: users.immoCompanyId,
};

export const toActor = (row: Actor): Actor => ({ ...row });

/** Emails are stored and looked up trimmed, lowercased and in Unicode NFC. */
export const normalizeEmail = (email: string) => email.trim().toLowerCase().normalize('NFC');

/** The only place that reads or writes password hashes. */
@Injectable()
export class UsersRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async findCredentials(email: string): Promise<{ user: Actor; passwordHash: string | null } | null> {
    const [row] = await this.db
      .select({ ...actorColumns, passwordHash: users.passwordHash })
      .from(users)
      .where(and(eq(users.email, normalizeEmail(email)), eq(users.active, true)));
    if (!row) return null;
    const { passwordHash, ...user } = row;
    return { user, passwordHash };
  }

  async updatePasswordHash(userId: string, passwordHash: string): Promise<void> {
    await this.db.update(users).set({ passwordHash }).where(eq(users.id, userId));
  }
}
