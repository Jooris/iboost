import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Actor } from '../auth/actor.js';
import type { Database } from '../db/database.js';
import { jobs, jobStatuses, planningChanges, projects, users } from '../db/schema.js';
import { MyDayService } from './my-day.service.js';
import type { ListPlanningChanges } from './planning.schemas.js';

/**
 * The planner's "planning changes": work an installer left open when closing their day, took
 * out of it, or took from the backlog. Each comes with the day plan the planner should look at
 * because of it, until the planner marks it reviewed.
 */
@Injectable()
export class PlanningChangesService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly myDay: MyDayService,
  ) {}

  async list(query: ListPlanningChanges) {
    const reviewer = alias(users, 'reviewer');
    const rows = await this.db
      .select({
        id: planningChanges.id,
        kind: planningChanges.kind,
        installerId: planningChanges.installerId,
        installerFirstName: users.firstName,
        installerLastName: users.lastName,
        date: planningChanges.date,
        dayPlanId: planningChanges.dayPlanId,
        projectId: planningChanges.projectId,
        jobIds: planningChanges.jobIds,
        note: planningChanges.note,
        createdAt: planningChanges.createdAt,
        reviewedAt: planningChanges.reviewedAt,
        reviewerFirstName: reviewer.firstName,
        reviewerLastName: reviewer.lastName,
        street: projects.street,
        houseNumber: projects.houseNumber,
        box: projects.box,
        postalCode: projects.postalCode,
        city: projects.city,
      })
      .from(planningChanges)
      .innerJoin(users, eq(users.id, planningChanges.installerId))
      .leftJoin(reviewer, eq(reviewer.id, planningChanges.reviewedById))
      .leftJoin(projects, eq(projects.id, planningChanges.projectId))
      .where(query.all ? undefined : isNull(planningChanges.reviewedAt))
      .orderBy(desc(planningChanges.createdAt))
      .limit(100);
    const jobIds = [...new Set(rows.flatMap((r) => r.jobIds))];
    const jobRows = jobIds.length
      ? await this.db
          .select({ id: jobs.id, typeId: jobs.typeId, statusId: jobs.statusId, phase: jobStatuses.phase, deadline: jobs.deadline, plannedDate: jobs.plannedDate })
          .from(jobs)
          .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
          .where(inArray(jobs.id, jobIds))
      : [];
    const reviewDates = new Map<string, string>();
    for (const r of rows) {
      if (r.kind === 'TAKEN_FROM_BACKLOG') continue;
      const key = `${r.installerId}|${r.date}`;
      if (!reviewDates.has(key)) reviewDates.set(key, await this.myDay.reviewDateAfter(r.installerId, r.date));
    }
    return rows.map(({ installerFirstName, installerLastName, reviewerFirstName, reviewerLastName, street, houseNumber, box, postalCode, city, ...r }) => ({
      ...r,
      installerName: `${installerFirstName} ${installerLastName}`,
      reviewedByName: reviewerFirstName ? `${reviewerFirstName} ${reviewerLastName}` : null,
      project: street === null ? null : { street, houseNumber, box, postalCode, city },
      jobs: r.jobIds.flatMap((id) => jobRows.filter((j) => j.id === id)),
      /**
       * The day planning to look at because of this change: the day itself for work taken in,
       * otherwise the installer's next day plan (or next working day), where open work may go.
       */
      review: { installerId: r.installerId, date: r.kind === 'TAKEN_FROM_BACKLOG' ? r.date : reviewDates.get(`${r.installerId}|${r.date}`)! },
    }));
  }

  async markReviewed(actor: Actor, id: string) {
    const [row] = await this.db
      .update(planningChanges)
      .set({ reviewedAt: new Date(), reviewedById: actor.id })
      .where(and(eq(planningChanges.id, id), isNull(planningChanges.reviewedAt)))
      .returning({ id: planningChanges.id });
    if (!row) {
      const [exists] = await this.db.select({ id: planningChanges.id }).from(planningChanges).where(eq(planningChanges.id, id));
      if (!exists) throw new NotFoundException('Planning change not found');
    }
  }
}
