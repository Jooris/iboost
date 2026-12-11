import { and, asc, desc, eq, inArray, isNotNull, ne, or } from 'drizzle-orm';
import { isImmoUser, type Actor } from '../auth/actor.js';
import type { Database } from '../db/database.js';
import { jobs, jobStatuses, jobStatusHistory, projects, users } from '../db/schema.js';

/** Someone this user can call about a job or project, with why they are the one to call. */
export interface Contact {
  /** REQUESTER: asked for the work; AGENT: responsible for the project; INSTALLER: assigned to the work; PLANNER: planned it. */
  role: 'REQUESTER' | 'AGENT' | 'INSTALLER' | 'PLANNER';
  userId: string;
  name: string;
  phone: string;
  /** For REQUESTER and INSTALLER: the job they are the contact for. */
  jobId: string | null;
}

const person = { id: users.id, firstName: users.firstName, lastName: users.lastName, phone: users.phone, role: users.role, active: users.active };
type Person = { id: string; firstName: string; lastName: string; phone: string | null; role: string; active: boolean };

/**
 * Who this user can call about the work: ImmoBoost staff call the immo company (who requested
 * each job, and the project's responsible agent); the immo company calls ImmoBoost (the
 * installer assigned to the work, and the planner who planned it, or else a planner). Only
 * active people with a phone number, never the user themselves.
 */
export async function contactsFor(db: Database, actor: Actor, scope: { projectId: string; jobIds: string[]; focus: 'job' | 'project' }): Promise<Contact[]> {
  const found: Contact[] = [];
  const add = (role: Contact['role'], p: Person | undefined | null, jobId: string | null = null) => {
    if (!p?.phone || !p.active || p.id === actor.id || found.some((c) => c.userId === p.id)) return;
    found.push({ role, userId: p.id, name: `${p.firstName} ${p.lastName}`, phone: p.phone, jobId });
  };
  const jobIds = scope.jobIds;

  if (!isImmoUser(actor)) {
    const requesters = jobIds.length
      ? await db
          .select({ jobId: jobs.id, ...person })
          .from(jobs)
          .innerJoin(users, eq(users.id, jobs.requestedById))
          .where(and(inArray(jobs.id, jobIds), isNotNull(users.immoCompanyId)))
          .orderBy(desc(jobs.createdAt))
      : [];
    const [agent] = await db.select(person).from(projects).innerJoin(users, eq(users.id, projects.responsibleAgentId)).where(eq(projects.id, scope.projectId));
    // On a project its agent comes first; on a job, who asked for it.
    if (scope.focus === 'project') add('AGENT', agent);
    for (const r of requesters) add('REQUESTER', r, r.jobId);
    add('AGENT', agent);
    return found;
  }

  if (jobIds.length === 0) return found;
  const installers = await db
    .select({ jobId: jobs.id, ...person })
    .from(jobs)
    .innerJoin(users, eq(users.id, jobs.assignedInstallerId))
    .where(inArray(jobs.id, jobIds))
    .orderBy(desc(jobs.plannedDate));
  for (const i of installers) add('INSTALLER', i, i.jobId);

  // The planner who last planned this work; else a planner who can be reached.
  const [planned] = await db
    .select(person)
    .from(jobStatusHistory)
    .innerJoin(jobStatuses, eq(jobStatuses.id, jobStatusHistory.toStatusId))
    .innerJoin(users, eq(users.id, jobStatusHistory.changedById))
    .where(and(inArray(jobStatusHistory.jobId, jobIds), eq(jobStatuses.phase, 'PLANNED'), or(eq(users.role, 'PLANNER'), eq(users.role, 'ADMIN')), isNotNull(users.phone), eq(users.active, true)))
    .orderBy(desc(jobStatusHistory.createdAt))
    .limit(1);
  if (planned) add('PLANNER', planned);
  else {
    const [anyPlanner] = await db
      .select(person)
      .from(users)
      .where(and(eq(users.role, 'PLANNER'), eq(users.active, true), isNotNull(users.phone), ne(users.phone, '')))
      .orderBy(asc(users.lastName), asc(users.firstName))
      .limit(1);
    add('PLANNER', anyPlanner);
  }
  return found;
}
