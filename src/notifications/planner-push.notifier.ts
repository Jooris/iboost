import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { OnEvent } from '@nestjs/event-emitter';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { users } from '../db/schema.js';
import { DayPlanClosed } from '../planning/day-plan-changed.event.js';
import { dayClosedPushText } from './plan-push.texts.js';
import { deliver } from './push-delivery.js';
import { PushSender } from './push-sender.js';
import { PushSubscriptionsService } from './push-subscriptions.service.js';

/**
 * Tells the planners on their devices that an installer closed their working day, with how much
 * work went back to be planned, and which day plan of that installer to review. A tap opens the
 * planning on that day. Runs after the transaction; a failure never touches the closing.
 */
@Injectable()
export class PlannerPushNotifier {
  private readonly logger = new Logger(PlannerPushNotifier.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly sender: PushSender,
    private readonly subscriptions: PushSubscriptionsService,
  ) {}

  @OnEvent(DayPlanClosed.event)
  onClosed(event: DayPlanClosed): void {
    if (!this.sender.enabled) return;
    this.notify(event).catch((error: unknown) => this.logger.error(`Push to planners for day plan ${event.dayPlanId} failed`, error as Error));
  }

  private async notify(event: DayPlanClosed): Promise<void> {
    const [installer] = await this.db.select({ firstName: users.firstName, lastName: users.lastName }).from(users).where(eq(users.id, event.installerId));
    if (!installer) return;
    const planners = await this.db
      .select({ id: users.id, locale: users.locale })
      .from(users)
      .where(and(eq(users.role, 'PLANNER'), eq(users.active, true)));
    for (const planner of planners) {
      const targets = await this.subscriptions.webPushOf(planner.id);
      if (targets.length === 0) continue;
      const text = dayClosedPushText(planner.locale, `${installer.firstName} ${installer.lastName}`, event.openJobIds.length, event.reviewDate);
      const message = { ...text, tag: `day-closed-${event.installerId}-${event.date}`, data: { url: `/planning?date=${event.reviewDate}&changes=1` } };
      await deliver(this.sender, this.subscriptions, this.logger, targets, [message]);
    }
  }
}
