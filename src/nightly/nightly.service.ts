import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Cron } from '@nestjs/schedule';
import { alias } from 'drizzle-orm/pg-core';
import { and, desc, eq, gt, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import type { Actor } from '../auth/actor.js';
import { pgErrorOf } from '../common/app-exception.filter.js';
import type { Database } from '../db/database.js';
import { dayPlans, immoCompanies, invoices, nightlyJob, nightlyRuns, payments, users, type NightlyAction } from '../db/schema.js';
import { CodaInboxService } from '../invoicing/coda-inbox.service.js';
import { DayPlansService } from '../planning/day-plans.service.js';
import { MyDayService } from '../planning/my-day.service.js';
import { addDays } from '../planning/zoned-time.js';
import { SettingsService } from '../settings/settings.service.js';
import { nightlyDay, previousDay } from './nightly-time.js';

export type NightlyJob = (typeof nightlyJob.enumValues)[number];

/** In the order they run. */
export const NIGHTLY_JOBS: readonly NightlyJob[] = ['PUBLISH_PLANS', 'RETURN_OPEN_WORK', 'CHECK_PAYMENTS'];

/** How far back the first payment check looks, when no earlier check ran. */
const FIRST_CHECK_HOURS = 24;

/**
 * The jobs run every night when the day is over (00:00 in the configured time zone):
 *  - PUBLISH_PLANS: every draft day plan for the new day that the planner didn't publish is published.
 *  - RETURN_OPEN_WORK: every day an installer didn't close (that day or earlier) is closed: work
 *    not done goes back to the planning backlog and is listed in the planner's planning changes.
 *  - CHECK_PAYMENTS: the CODA inbox is read, and every bank payment since the last check is
 *    reported: paid for the right amount, a deviating amount, or no invoice found.
 * Each run is logged with what it did (nightly_runs), for the admin's job log. The schedule is
 * checked every 5 minutes until 06:00, and the log's one-run-per-job-and-day rule makes sure a
 * job runs once per night, also with several app instances or after a restart.
 */
@Injectable()
export class NightlyService {
  private readonly logger = new Logger(NightlyService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly dayPlans: DayPlansService,
    private readonly myDay: MyDayService,
    private readonly inbox: CodaInboxService,
  ) {}

  @Cron('0 */5 * * * *')
  async tick(): Promise<void> {
    const day = nightlyDay(new Date(), await this.settings.get('timeZone'));
    if (!day) return;
    for (const job of NIGHTLY_JOBS) {
      const run = await this.run(job, day, null);
      if (run) this.logger.log(`Nightly job ${job} for ${day}: ${run.status}, ${run.actions.length} action(s)`);
    }
  }

  /** An admin runs a job now, for the day that ended before today. */
  async runNow(actor: Actor, job: NightlyJob) {
    const day = previousDay(new Date(), await this.settings.get('timeZone'));
    return this.run(job, day, actor);
  }

  /** The latest runs, newest first. */
  list(limit = 100) {
    const starter = alias(users, 'starter');
    return this.db
      .select({
        id: nightlyRuns.id,
        job: nightlyRuns.job,
        day: nightlyRuns.day,
        status: nightlyRuns.status,
        actions: nightlyRuns.actions,
        error: nightlyRuns.error,
        startedAt: nightlyRuns.startedAt,
        finishedAt: nightlyRuns.finishedAt,
        startedBy: { id: starter.id, firstName: starter.firstName, lastName: starter.lastName },
      })
      .from(nightlyRuns)
      .leftJoin(starter, eq(starter.id, nightlyRuns.startedById))
      .orderBy(desc(nightlyRuns.startedAt))
      .limit(limit)
      .then((rows) => rows.map((r) => ({ ...r, startedBy: r.startedBy?.id ? r.startedBy : null })));
  }

  /**
   * Runs one job for `day` and logs it. A scheduled run (no actor) that already ran for that day
   * returns null.
   */
  async run(job: NightlyJob, day: string, actor: Actor | null) {
    let runId: string;
    try {
      [{ id: runId }] = await this.db.insert(nightlyRuns).values({ job, day, startedById: actor?.id ?? null }).returning({ id: nightlyRuns.id });
    } catch (error) {
      if (pgErrorOf(error)?.code === '23505') return null;
      throw error;
    }
    const actions: NightlyAction[] = [];
    let error: string | null = null;
    let checkedUntil: Date | null = null;
    try {
      if (job === 'PUBLISH_PLANS') await this.publishPlans(day, actions);
      else if (job === 'RETURN_OPEN_WORK') await this.returnOpenWork(day, actions);
      else checkedUntil = await this.checkPayments(actions);
    } catch (e) {
      error = (e as Error).message;
      this.logger.error(`Nightly job ${job} for ${day} failed`, e as Error);
    }
    const failed = error !== null || actions.some((a) => a.kind === 'ERROR' || a.kind === 'STATEMENT_FAILED');
    const [row] = await this.db
      .update(nightlyRuns)
      .set({ status: failed ? 'FAILED' : 'OK', actions, error, checkedUntil, finishedAt: new Date() })
      .where(eq(nightlyRuns.id, runId))
      .returning();
    return row;
  }

  /** Publishes the drafts for the day after `day`. */
  private async publishPlans(day: string, actions: NightlyAction[]): Promise<void> {
    const date = addDays(day, 1);
    const drafts = await this.db
      .select({ id: dayPlans.id, date: dayPlans.date, firstName: users.firstName, lastName: users.lastName })
      .from(dayPlans)
      .innerJoin(users, eq(users.id, dayPlans.installerId))
      .where(and(eq(dayPlans.date, date), eq(dayPlans.status, 'DRAFT')))
      .orderBy(users.firstName, users.lastName);
    for (const plan of drafts) {
      const installer = `${plan.firstName} ${plan.lastName}`;
      try {
        const published = await this.dayPlans.publishAs(null, plan.id);
        actions.push({ kind: 'PLAN_PUBLISHED', dayPlanId: plan.id, installer, date: plan.date, jobs: published.jobs });
      } catch (e) {
        actions.push({ kind: 'ERROR', subject: `${installer} ${plan.date}`, message: (e as Error).message });
      }
    }
  }

  /** Closes every published day up to `day` the installer left open. */
  private async returnOpenWork(day: string, actions: NightlyAction[]): Promise<void> {
    const open = await this.db
      .select({ id: dayPlans.id, date: dayPlans.date, firstName: users.firstName, lastName: users.lastName })
      .from(dayPlans)
      .innerJoin(users, eq(users.id, dayPlans.installerId))
      .where(and(lte(dayPlans.date, day), inArray(dayPlans.status, ['PUBLISHED', 'IN_PROGRESS'])))
      .orderBy(dayPlans.date, users.firstName, users.lastName);
    for (const plan of open) {
      const installer = `${plan.firstName} ${plan.lastName}`;
      try {
        const closed = await this.myDay.closeAs(null, plan.id, null);
        actions.push({ kind: 'DAY_CLOSED', dayPlanId: plan.id, installer, date: plan.date, returnedJobs: closed.returnedJobIds.length });
      } catch (e) {
        actions.push({ kind: 'ERROR', subject: `${installer} ${plan.date}`, message: (e as Error).message });
      }
    }
  }

  /**
   * Reads the CODA inbox, then reports every bank payment recorded since the previous check.
   * Returns up to when it checked.
   */
  private async checkPayments(actions: NightlyAction[]): Promise<Date> {
    const [previous] = await this.db
      .select({ checkedUntil: nightlyRuns.checkedUntil })
      .from(nightlyRuns)
      .where(and(eq(nightlyRuns.job, 'CHECK_PAYMENTS'), isNotNull(nightlyRuns.checkedUntil)))
      .orderBy(desc(nightlyRuns.checkedUntil))
      .limit(1);
    const since = previous?.checkedUntil ?? new Date(Date.now() - FIRST_CHECK_HOURS * 3_600_000);

    const inbox = await this.inbox.run(null);
    for (const f of inbox.files) {
      if (f.ok) {
        actions.push({ kind: 'STATEMENT_READ', filename: f.filename, matched: f.matched ?? 0, deviating: f.deviating ?? 0, unmatched: f.unmatched ?? 0, duplicates: f.duplicates ?? 0 });
      } else {
        actions.push({ kind: 'STATEMENT_FAILED', filename: f.filename, message: f.error ?? '' });
      }
    }

    // The database's clock, as payments.created_at is: nothing recorded meanwhile is skipped or reported twice.
    const [{ until }] = await this.db.select({ until: sql<Date>`clock_timestamp()`.mapWith((v: string | Date) => new Date(v)) }).from(sql`(select 1) as one`);
    const received = await this.db
      .select({
        id: payments.id,
        amountCents: payments.amountCents,
        match: payments.match,
        counterparty: payments.counterpartyName,
        communication: payments.communication,
        invoiceNumber: invoices.number,
        totalCents: invoices.totalCents,
        paidCents: invoices.paidCents,
        company: immoCompanies.name,
      })
      .from(payments)
      .leftJoin(invoices, eq(invoices.id, payments.invoiceId))
      .leftJoin(immoCompanies, eq(immoCompanies.id, invoices.immoCompanyId))
      .where(and(inArray(payments.source, ['CODA', 'BANK_API']), gt(payments.createdAt, since), lte(payments.createdAt, until)))
      .orderBy(payments.createdAt);
    for (const p of received) {
      if (p.match === 'MATCHED') {
        actions.push({ kind: 'PAYMENT_OK', paymentId: p.id, invoiceNumber: p.invoiceNumber, company: p.company, amountCents: p.amountCents });
      } else if (p.match === 'DEVIATING') {
        actions.push({
          kind: 'PAYMENT_DEVIATING',
          paymentId: p.id,
          invoiceNumber: p.invoiceNumber,
          company: p.company,
          amountCents: p.amountCents,
          totalCents: p.totalCents ?? 0,
          paidCents: p.paidCents ?? 0,
        });
      } else if (p.match === 'UNMATCHED') {
        actions.push({ kind: 'PAYMENT_UNMATCHED', paymentId: p.id, amountCents: p.amountCents, counterparty: p.counterparty, communication: p.communication });
      }
    }
    return until;
  }
}
