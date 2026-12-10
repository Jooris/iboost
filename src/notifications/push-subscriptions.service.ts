import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Actor } from '../auth/actor.js';
import type { Database } from '../db/database.js';
import { pushSubscriptions } from '../db/schema.js';
import type { PushSubscriptionInput } from './push.schemas.js';

/** The devices that get a user's push notifications. */
@Injectable()
export class PushSubscriptionsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /**
   * Adds the browser's subscription to the signed-in user, or refreshes its keys. An endpoint is
   * one browser: when someone else signs in on it and subscribes, it becomes theirs.
   */
  async subscribe(actor: Actor, input: PushSubscriptionInput, userAgent: string | undefined): Promise<void> {
    const values = { userId: actor.id, kind: 'webpush' as const, p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent: userAgent?.slice(0, 512) ?? null };
    await this.db
      .insert(pushSubscriptions)
      .values({ endpoint: input.endpoint, ...values })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: values });
  }

  /** Only the user's own subscription; anyone else's is "not found". */
  async unsubscribe(actor: Actor, endpoint: string): Promise<void> {
    const removed = await this.db
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, actor.id)))
      .returning({ id: pushSubscriptions.id });
    if (removed.length === 0) throw new NotFoundException('Push subscription not found');
  }

  /** The user's Web Push subscriptions. */
  async webPushOf(userId: string) {
    const rows = await this.db
      .select({ id: pushSubscriptions.id, endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth })
      .from(pushSubscriptions)
      .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.kind, 'webpush')));
    return rows.flatMap((r) => (r.p256dh && r.auth ? [{ ...r, p256dh: r.p256dh, auth: r.auth }] : []));
  }

  async markUsed(ids: string[]): Promise<void> {
    if (ids.length > 0) await this.db.update(pushSubscriptions).set({ lastUsedAt: sql`now()` }).where(inArray(pushSubscriptions.id, ids));
  }

  async remove(ids: string[]): Promise<void> {
    if (ids.length > 0) await this.db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, ids));
  }
}
