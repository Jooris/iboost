import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Cron, CronExpression } from '@nestjs/schedule';
import { and, inArray, isNotNull, lte } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { jobs, jobStatusTransitions } from '../db/schema.js';
import { SettingsService } from '../settings/settings.service.js';
import { autoTransitionFrom, isAutoTransitionDue, type AutoTransition } from '../workflow/auto-transitions.js';
import { WorkflowError } from '../workflow/workflow-error.js';
import { JobStatusService } from './job-status.service.js';

/**
 * Makes the configured automatic status changes (e.g. validated work the customer didn't react
 * to is approved after 5 working days). Safe with several app instances: each change checks
 * that the job is still in the status it was found in.
 */
@Injectable()
export class AutoTransitionScheduler {
  private readonly logger = new Logger(AutoTransitionScheduler.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly jobStatus: JobStatusService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async tick(): Promise<void> {
    const changed = await this.run(new Date());
    if (changed > 0) this.logger.log(`Automatic status changes: ${changed}`);
  }

  /** Makes every automatic change that is due at `now`; returns how many jobs changed. */
  async run(now: Date): Promise<number> {
    const autos = (
      await this.db
        .select({
          fromStatusId: jobStatusTransitions.fromStatusId,
          toStatusId: jobStatusTransitions.toStatusId,
          autoAfterWorkingDays: jobStatusTransitions.autoAfterWorkingDays,
        })
        .from(jobStatusTransitions)
        .where(isNotNull(jobStatusTransitions.autoAfterWorkingDays))
    ).filter((t): t is AutoTransition => t.autoAfterWorkingDays !== null);
    if (autos.length === 0) return 0;

    // N working days are at least N calendar days: skip anything younger than the shortest wait.
    const minDays = Math.min(...autos.map((t) => t.autoAfterWorkingDays));
    const candidates = await this.db
      .select({ id: jobs.id, statusId: jobs.statusId, statusChangedAt: jobs.statusChangedAt })
      .from(jobs)
      .where(
        and(
          inArray(jobs.statusId, [...new Set(autos.map((t) => t.fromStatusId))]),
          lte(jobs.statusChangedAt, new Date(now.getTime() - minDays * 86_400_000)),
        ),
      );
    if (candidates.length === 0) return 0;

    const calendar = await this.settings.workCalendar();
    let changed = 0;
    for (const job of candidates) {
      const t = autoTransitionFrom(job.statusId, autos);
      if (!t || !isAutoTransitionDue(job.statusChangedAt, t.autoAfterWorkingDays, now, calendar)) continue;
      try {
        await this.jobStatus.changeStatusAutomatically({
          jobId: job.id,
          toStatusId: t.toStatusId,
          expectedFromStatusId: job.statusId,
        });
        changed++;
      } catch (error) {
        // Moved by someone else since it was read: nothing to do.
        if (error instanceof WorkflowError) continue;
        this.logger.error(`Automatic status change of job ${job.id} failed`, error instanceof Error ? error.stack : error);
      }
    }
    return changed;
  }
}
