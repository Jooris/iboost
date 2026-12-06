import { Injectable } from '@nestjs/common';
import {
  AuthenticationStorage,
  type EmailTokenPurpose,
  type EmailTokenRecord,
  type EmailTokenStore,
  type MfaState,
  type SessionRecord,
  type SessionStore,
} from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, inArray, lt, lte } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { authEmailTokens, authSessions, users } from '../db/schema.js';
import { actorColumns, toActor } from './users.repository.js';

/** At most this many outstanding email tokens; anyone can ask for a reset link. */
const MAX_EMAIL_TOKENS = 10_000;

type SessionRow = typeof authSessions.$inferSelect;

const toRecord = (row: SessionRow): SessionRecord => ({
  id: row.id,
  userId: row.userId,
  createdAt: row.createdAt,
  expiresAt: row.expiresAt,
  lastActiveAt: row.lastActiveAt,
  ...(row.mfa != null && { mfa: row.mfa as MfaState }),
  ...(row.metadata != null && { metadata: row.metadata }),
});

/** Keeps @nestjs/authentication's sessions and email tokens in PostgreSQL. */
@Injectable()
export class DrizzleAuthStore implements SessionStore, EmailTokenStore {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ sessions: this, emailTokens: this });
  }

  // ------------------------------------------------------------ sessions

  async getSession(id: string): Promise<SessionRecord | undefined> {
    // The active user comes with the session: one query per request (SessionAuth.validate).
    const [row] = await this.db
      .select({ session: authSessions, user: actorColumns, active: users.active })
      .from(authSessions)
      .innerJoin(users, eq(users.id, authSessions.userId))
      .where(eq(authSessions.id, id));
    if (!row) return undefined;
    const record = toRecord(row.session);
    return row.active ? { ...record, extra: { user: toActor(row.user) } } : record;
  }

  async createSession(record: SessionRecord): Promise<void> {
    await this.db.delete(authSessions).where(lte(authSessions.expiresAt, record.createdAt));
    await this.db.insert(authSessions).values({
      id: record.id,
      userId: record.userId,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      lastActiveAt: record.lastActiveAt,
      mfa: record.mfa ?? null,
      metadata: record.metadata ?? null,
    });
  }

  async touchSession(id: string, lastActiveAt: Date): Promise<void> {
    await this.db
      .update(authSessions)
      .set({ lastActiveAt })
      .where(and(eq(authSessions.id, id), lt(authSessions.lastActiveAt, lastActiveAt)));
  }

  async deleteSession(id: string): Promise<boolean> {
    const deleted = await this.db.delete(authSessions).where(eq(authSessions.id, id)).returning({ id: authSessions.id });
    return deleted.length > 0;
  }

  async listUserSessions(userId: string): Promise<SessionRecord[]> {
    const rows = await this.db.select().from(authSessions).where(eq(authSessions.userId, userId));
    return rows.map(toRecord);
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.db.delete(authSessions).where(eq(authSessions.userId, userId));
  }

  // ------------------------------------------------------------ email tokens

  async saveEmailToken(record: EmailTokenRecord): Promise<void> {
    await this.db.delete(authEmailTokens).where(lte(authEmailTokens.expiresAt, record.createdAt));
    await this.db.insert(authEmailTokens).values({
      id: record.id,
      purpose: record.purpose,
      userId: record.userId,
      email: record.email,
      fingerprint: record.fingerprint ?? null,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
    });
    // Past the cap, drop the tokens that expire first.
    const count = await this.db.$count(authEmailTokens);
    if (count > MAX_EMAIL_TOKENS) {
      const firstToExpire = this.db
        .select({ id: authEmailTokens.id })
        .from(authEmailTokens)
        .orderBy(asc(authEmailTokens.expiresAt))
        .limit(count - MAX_EMAIL_TOKENS);
      await this.db.delete(authEmailTokens).where(inArray(authEmailTokens.id, firstToExpire));
    }
  }

  async consumeEmailToken(id: string, purpose: EmailTokenPurpose): Promise<EmailTokenRecord | undefined> {
    const [row] = await this.db
      .delete(authEmailTokens)
      .where(and(eq(authEmailTokens.id, id), eq(authEmailTokens.purpose, purpose)))
      .returning();
    if (!row) return undefined;
    return {
      id: row.id,
      purpose: row.purpose as EmailTokenPurpose,
      userId: row.userId,
      email: row.email,
      ...(row.fingerprint != null && { fingerprint: row.fingerprint }),
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
    };
  }

  async deleteUserEmailTokens(userId: string, purpose: EmailTokenPurpose): Promise<void> {
    await this.db
      .delete(authEmailTokens)
      .where(and(eq(authEmailTokens.userId, userId), eq(authEmailTokens.purpose, purpose)));
  }
}
