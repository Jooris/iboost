import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { OnEvent } from '@nestjs/event-emitter';
import { eq } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { users } from '../db/schema.js';
import { DayPlanChanged, DayPlanPublished, type DayPlanChange } from '../planning/day-plan-changed.event.js';
import { netChanges } from '../planning/unseen-changes.js';
import { addDays } from '../planning/zoned-time.js';
import { SettingsService } from '../settings/settings.service.js';
import { localDate } from '../workflow/working-days.js';
import { planPushText, type PlanPushSummary } from './plan-push.texts.js';
import { PushSender, type PushMessage } from './push-sender.js';
import { PushSubscriptionsService } from './push-subscriptions.service.js';

/** What happened to one of the installer's days since the last notification. */
interface PendingDay {
  published: boolean;
  changes: DayPlanChange[];
}

interface PendingInstaller {
  days: Map<string, PendingDay>;
  timer?: NodeJS.Timeout;
}

/**
 * Tells the installer on their phone that their published plan changed, or that a plan was
 * published, even with the app closed. Changes are bundled per installer: the notification goes
 * out once their plans have not changed for `pushBundleSeconds`, so five stops moved in a row
 * give one notification. A change to today or tomorrow goes at once (with what was waiting).
 * One notification per day plan, tagged per day, so a newer one replaces the older on the phone.
 *
 * Runs after the planning transaction and apart from it: nothing here can make a planning
 * change fail. What is waiting lives in memory (one API instance); it is sent on shutdown.
 */
@Injectable()
export class PlanPushNotifier implements OnModuleDestroy {
  private readonly logger = new Logger(PlanPushNotifier.name);
  private readonly pending = new Map<string, PendingInstaller>();

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly sender: PushSender,
    private readonly subscriptions: PushSubscriptionsService,
  ) {}

  @OnEvent(DayPlanChanged.event)
  onChanged(event: DayPlanChanged): void {
    this.queue(event.installerId, event.date, (day) => day.changes.push(...event.changes));
  }

  @OnEvent(DayPlanPublished.event)
  onPublished(event: DayPlanPublished): void {
    this.queue(event.installerId, event.date, (day) => {
      // A fresh plan: what changed before it was taken back and published again no longer matters.
      day.published = true;
      day.changes = [];
    });
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.pending.keys()].map((installerId) => this.flush(installerId)));
  }

  /** Adds to what waits for the installer (at once, so nothing is lost), then (re)sets the timer. */
  private queue(installerId: string, date: string, update: (day: PendingDay) => void): void {
    if (!this.sender.enabled) return;
    const entry = this.pending.get(installerId) ?? { days: new Map<string, PendingDay>() };
    this.pending.set(installerId, entry);
    const day = entry.days.get(date) ?? { published: false, changes: [] };
    entry.days.set(date, day);
    update(day);
    this.schedule(installerId).catch((error: unknown) => this.logger.error(`Push for installer ${installerId} failed`, error as Error));
  }

  private async schedule(installerId: string): Promise<void> {
    const [timeZone, bundleSeconds] = await Promise.all([this.settings.get('timeZone'), this.settings.get('pushBundleSeconds')]);
    const entry = this.pending.get(installerId);
    if (!entry) return; // sent meanwhile
    clearTimeout(entry.timer);
    const tomorrow = addDays(localDate(new Date(), timeZone), 1);
    if (bundleSeconds === 0 || [...entry.days.keys()].some((date) => date <= tomorrow)) {
      await this.flush(installerId);
      return;
    }
    entry.timer = setTimeout(() => {
      this.flush(installerId).catch((error: unknown) => this.logger.error(`Push for installer ${installerId} failed`, error as Error));
    }, bundleSeconds * 1000);
    entry.timer.unref();
  }

  /** Sends what waits for the installer to each of their devices; forgets devices that are gone. */
  private async flush(installerId: string): Promise<void> {
    const entry = this.pending.get(installerId);
    if (!entry) return;
    this.pending.delete(installerId);
    clearTimeout(entry.timer);

    const targets = await this.subscriptions.webPushOf(installerId);
    if (targets.length === 0) return;
    const [user] = await this.db.select({ locale: users.locale }).from(users).where(eq(users.id, installerId));
    if (!user) return;
    const messages = [...entry.days].flatMap(([date, day]): PushMessage[] => {
      const text = planPushText(user.locale, date, summarize(day));
      return text ? [{ ...text, tag: `day-plan-${date}`, data: { url: `/my-day?date=${date}` } }] : [];
    });
    if (messages.length === 0) return;

    const gone = new Set<string>();
    const used = new Set<string>();
    for (const message of messages) {
      await Promise.all(
        targets
          .filter((target) => !gone.has(target.id))
          .map(async (target) => {
            try {
              const outcome = await this.sender.send(target, message);
              (outcome === 'gone' ? gone : used).add(target.id);
            } catch (error) {
              this.logger.warn(`Push to ${new URL(target.endpoint).host} failed: ${(error as Error).message}`);
            }
          }),
      );
    }
    await this.subscriptions.remove([...gone]);
    await this.subscriptions.markUsed([...used].filter((id) => !gone.has(id)));
  }
}

/** The changes folded per stop (added then removed is nothing), counted by kind. */
function summarize(day: PendingDay): PlanPushSummary {
  // The events arrive in the order they happened; netChanges wants that order as a time.
  const net = netChanges(day.changes.map((change, i) => ({ ...change, createdAt: new Date(i) })));
  return {
    published: day.published,
    added: net.filter((c) => c.kind === 'STOP_ADDED').length,
    removed: net.filter((c) => c.kind === 'STOP_REMOVED').length,
    moved: net.filter((c) => c.kind === 'STOP_RESCHEDULED').length,
  };
}
