import { eq } from 'drizzle-orm';
import type { Tx } from '../db/database.js';
import {
  advertisements,
  advertisementStates,
  advertisementTypes,
  jobs,
  jobStatuses,
  jobTypes,
  projects,
  projectStatuses,
} from '../db/schema.js';
import type { AdvertisementSnapshot, JobSnapshot, ProjectSnapshot } from '../workflow/project-workflow.js';

export interface ProjectState {
  project: ProjectSnapshot & { immoCompanyId: string };
  ads: AdvertisementSnapshot[];
  jobs: JobSnapshot[];
}

/**
 * A project's workflow state, with the project row locked for the rest of the transaction:
 * changes on one project are serialised, so concurrent actions can't miss each other's jobs.
 */
export async function loadProjectState(tx: Tx, projectId: string): Promise<ProjectState | undefined> {
  const [project] = await tx
    .select({
      id: projects.id,
      immoCompanyId: projects.immoCompanyId,
      urgencyId: projects.urgencyId,
      phase: projectStatuses.phase,
    })
    .from(projects)
    .innerJoin(projectStatuses, eq(projectStatuses.id, projects.statusId))
    .where(eq(projects.id, projectId))
    .for('update', { of: projects });
  if (!project) return undefined;

  const ads = await tx
    .select({
      id: advertisements.id,
      phase: advertisementStates.phase,
      urgencyId: advertisements.urgencyId,
      stickerApplicable: advertisementTypes.stickerApplicable,
      hasSignedSticker: advertisements.hasSignedSticker,
    })
    .from(advertisements)
    .innerJoin(advertisementStates, eq(advertisementStates.id, advertisements.stateId))
    .innerJoin(advertisementTypes, eq(advertisementTypes.id, advertisements.typeId))
    .where(eq(advertisements.projectId, projectId));

  const projectJobs = await tx
    .select({
      id: jobs.id,
      advertisementId: jobs.advertisementId,
      jobTypeId: jobs.typeId,
      effect: jobTypes.effect,
      phase: jobStatuses.phase,
    })
    .from(jobs)
    .innerJoin(jobTypes, eq(jobTypes.id, jobs.typeId))
    .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
    .where(eq(jobs.projectId, projectId));

  return { project, ads, jobs: projectJobs };
}
