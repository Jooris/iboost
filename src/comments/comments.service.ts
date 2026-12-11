import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import type { Actor } from '../auth/actor.js';
import type { Database } from '../db/database.js';
import { comments, jobs, jobStatusHistory, jobTypes, projects, users } from '../db/schema.js';
import type { CommentInput } from './comments.schemas.js';

const personName = sql<string | null>`nullif(trim(concat(${users.firstName}, ' ', ${users.lastName})), '')`;

/** One line of a log: a comment, or a step in a job's status history. */
export type LogEntry =
  | { kind: 'COMMENT'; id: string; jobId: string | null; jobTypeId: string | null; authorId: string; authorName: string | null; body: string; createdAt: Date }
  | {
      kind: 'STATUS';
      id: string;
      jobId: string;
      jobTypeId: string;
      fromStatusId: string | null;
      toStatusId: string;
      changedById: string | null;
      changedByName: string | null;
      automatic: boolean;
      comment: string | null;
      createdAt: Date;
    };

/**
 * ImmoBoost's internal comments on projects and jobs, and the full log they sit in: the comments
 * together with every status step (who, when, remark) of the job, or of all the project's jobs.
 */
@Injectable()
export class CommentsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async jobLog(actor: Actor, jobId: string) {
    await this.job(actor, jobId);
    return this.log(eq(comments.jobId, jobId), eq(jobStatusHistory.jobId, jobId));
  }

  async projectLog(projectId: string) {
    const [project] = await this.db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId));
    if (!project) throw new NotFoundException('Project not found');
    return this.log(eq(comments.projectId, projectId), eq(jobs.projectId, projectId));
  }

  async addToJob(actor: Actor, jobId: string, input: CommentInput) {
    const job = await this.job(actor, jobId);
    if (input.jobId && input.jobId !== jobId) throw new BadRequestException('This comment is about another job');
    await this.db.insert(comments).values({ projectId: job.projectId, jobId, authorId: actor.id, body: input.body });
    return this.jobLog(actor, jobId);
  }

  async addToProject(actor: Actor, projectId: string, input: CommentInput) {
    if (input.jobId) {
      const [job] = await this.db.select({ projectId: jobs.projectId }).from(jobs).where(eq(jobs.id, input.jobId));
      if (!job || job.projectId !== projectId) throw new BadRequestException('That job is not on this project');
    }
    const [project] = await this.db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId));
    if (!project) throw new NotFoundException('Project not found');
    await this.db.insert(comments).values({ projectId, jobId: input.jobId ?? null, authorId: actor.id, body: input.body });
    return this.projectLog(projectId);
  }

  /** The job, if this user may talk about it: the office any, an installer only their own. */
  private async job(actor: Actor, jobId: string) {
    const [job] = await this.db
      .select({ projectId: jobs.projectId })
      .from(jobs)
      .where(and(eq(jobs.id, jobId), actor.role === 'INSTALLER' ? eq(jobs.assignedInstallerId, actor.id) : undefined));
    if (!job) throw new NotFoundException('Job not found');
    return job;
  }

  /** Comments and status steps, oldest first. */
  private async log(commentWhere: SQL, historyWhere: SQL): Promise<LogEntry[]> {
    const [commentRows, steps] = await Promise.all([
      this.db
        .select({
          id: comments.id,
          jobId: comments.jobId,
          jobTypeId: jobs.typeId,
          authorId: comments.authorId,
          authorName: personName,
          body: comments.body,
          createdAt: comments.createdAt,
        })
        .from(comments)
        .innerJoin(users, eq(users.id, comments.authorId))
        .leftJoin(jobs, eq(jobs.id, comments.jobId))
        .where(commentWhere),
      this.db
        .select({
          id: jobStatusHistory.id,
          jobId: jobStatusHistory.jobId,
          jobTypeId: jobs.typeId,
          fromStatusId: jobStatusHistory.fromStatusId,
          toStatusId: jobStatusHistory.toStatusId,
          changedById: jobStatusHistory.changedById,
          changedByName: personName,
          automatic: jobStatusHistory.automatic,
          comment: jobStatusHistory.comment,
          createdAt: jobStatusHistory.createdAt,
        })
        .from(jobStatusHistory)
        .innerJoin(jobs, eq(jobs.id, jobStatusHistory.jobId))
        .innerJoin(jobTypes, eq(jobTypes.id, jobs.typeId))
        .leftJoin(users, eq(users.id, jobStatusHistory.changedById))
        .where(historyWhere)
        .orderBy(asc(jobStatusHistory.createdAt)),
    ]);
    const entries: LogEntry[] = [
      ...commentRows.map((c) => ({ kind: 'COMMENT' as const, ...c })),
      ...steps.map((h) => ({ kind: 'STATUS' as const, ...h })),
    ];
    return entries.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }
}
