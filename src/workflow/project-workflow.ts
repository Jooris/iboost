import { isCancellablePhase, isOpenPhase, type AdvertisementPhase, type JobEffect, type JobPhase, type ProjectPhase } from './phases.js';
import { WorkflowError } from './workflow-error.js';

export { WorkflowError };

// The rules of docs/domain.md, "Workflow rules", as pure functions: each takes the current state
// and returns a plan of changes in terms of phases and effects. Services load the state, resolve
// phases/effects to the configured default status/type (is_default_for_phase / _for_effect),
// and apply the plan in one transaction.

export interface ProjectSnapshot {
  id: string;
  phase: ProjectPhase;
  urgencyId: string;
}

export interface AdvertisementSnapshot {
  id: string;
  phase: AdvertisementPhase;
  urgencyId: string;
  /** From the advertisement's type. */
  stickerApplicable: boolean;
  hasSignedSticker: boolean;
}

export interface JobSnapshot {
  id: string;
  advertisementId: string;
  jobTypeId: string;
  effect: JobEffect;
  phase: JobPhase;
}

export interface NewJob {
  advertisementId: string;
  /** Null = the default job type for `effect`. */
  jobTypeId: string | null;
  effect: JobEffect;
  urgencyId: string;
  /** An existing job that has to be finished first. */
  dependsOnJobId?: string;
  description?: string;
}

export interface WorkflowPlan {
  createJobs: NewJob[];
  /** Jobs to move to the default CANCELLED status. */
  cancelJobIds: string[];
  advertisementChanges: { id: string; phase?: AdvertisementPhase; hasSignedSticker?: boolean }[];
  /** Set when the project moves to another phase. */
  projectPhase?: ProjectPhase;
}

const emptyPlan = (): WorkflowPlan => ({ createJobs: [], cancelJobIds: [], advertisementChanges: [] });

const jobsOf = (ad: AdvertisementSnapshot, jobs: readonly JobSnapshot[]) =>
  jobs.filter((j) => j.advertisementId === ad.id);

const hasOpen = (jobs: readonly JobSnapshot[], effect: JobEffect) =>
  jobs.some((j) => j.effect === effect && isOpenPhase(j.phase));

function requireProjectPhase(project: ProjectSnapshot, allowed: ProjectPhase[], action: string): void {
  if (!allowed.includes(project.phase)) {
    throw new WorkflowError(`Cannot ${action}: project is ${project.phase}`);
  }
}

/** A new advertisement gets an install job; its urgency defaults to the project's. */
export function planAddAdvertisement(
  project: ProjectSnapshot,
  urgencyId?: string,
): { urgencyId: string; job: Omit<NewJob, 'advertisementId'> } {
  requireProjectPhase(project, ['OPEN'], 'add an advertisement');
  const u = urgencyId ?? project.urgencyId;
  return { urgencyId: u, job: { jobTypeId: null, effect: 'INSTALL', urgencyId: u } };
}

/** A customer request (repair, change…) on an advertisement that is on site. */
export function planServiceRequest(
  project: ProjectSnapshot,
  ad: AdvertisementSnapshot,
  jobs: readonly JobSnapshot[],
  jobType: { id: string; effect: JobEffect; customerRequestable: boolean },
  description: string,
  urgencyId?: string,
): WorkflowPlan {
  if (!jobType.customerRequestable || jobType.effect !== 'SERVICE') {
    throw new WorkflowError('This job type cannot be requested');
  }
  requireProjectPhase(project, ['OPEN', 'SIGNED'], 'request work');
  if (ad.phase !== 'ACTIVE') throw new WorkflowError(`Cannot request work: advertisement is ${ad.phase}`);
  const adJobs = jobsOf(ad, jobs);
  if (hasOpen(adJobs, 'REMOVE')) throw new WorkflowError('Advertisement is being removed');
  if (adJobs.some((j) => j.jobTypeId === jobType.id && isOpenPhase(j.phase))) {
    throw new WorkflowError('This request is already open for this advertisement');
  }
  return {
    ...emptyPlan(),
    createJobs: [
      { advertisementId: ad.id, jobTypeId: jobType.id, effect: 'SERVICE', urgencyId: urgencyId ?? ad.urgencyId, description },
    ],
  };
}

/**
 * Takes one advertisement away: work not started on it is cancelled; if it was never installed
 * it is simply cancelled, otherwise a remove job follows any work in progress.
 */
function addRemoval(plan: WorkflowPlan, ad: AdvertisementSnapshot, jobs: readonly JobSnapshot[], urgencyId: string): void {
  if (ad.phase === 'REMOVED' || ad.phase === 'CANCELLED') return;
  const adJobs = jobsOf(ad, jobs);
  const openRemove = adJobs.find((j) => j.effect === 'REMOVE' && isOpenPhase(j.phase));

  plan.cancelJobIds.push(...adJobs.filter((j) => j !== openRemove && isCancellablePhase(j.phase)).map((j) => j.id));
  if (openRemove) return;

  const inProgress = adJobs.find((j) => j.phase === 'IN_PROGRESS');
  if (ad.phase === 'REQUESTED' && !inProgress) {
    plan.advertisementChanges.push({ id: ad.id, phase: 'CANCELLED' });
    return;
  }
  plan.createJobs.push({
    advertisementId: ad.id,
    jobTypeId: null,
    effect: 'REMOVE',
    urgencyId,
    dependsOnJobId: inProgress?.id,
  });
}

export function planRemoveAdvertisement(
  project: ProjectSnapshot,
  ad: AdvertisementSnapshot,
  jobs: readonly JobSnapshot[],
  urgencyId?: string,
): WorkflowPlan {
  requireProjectPhase(project, ['OPEN', 'SIGNED'], 'remove an advertisement');
  if (ad.phase === 'REMOVED' || ad.phase === 'CANCELLED') {
    throw new WorkflowError(`Advertisement is already ${ad.phase}`);
  }
  if (hasOpen(jobsOf(ad, jobs), 'REMOVE')) throw new WorkflowError('Removal is already requested');
  const plan = emptyPlan();
  addRemoval(plan, ad, jobs, urgencyId ?? ad.urgencyId);
  return plan;
}

/** Sale or rental signed: every advertisement whose type takes a sticker gets one. */
export function planMarkSigned(
  project: ProjectSnapshot,
  ads: readonly AdvertisementSnapshot[],
  jobs: readonly JobSnapshot[],
): WorkflowPlan {
  requireProjectPhase(project, ['OPEN'], 'mark the project signed');
  const plan: WorkflowPlan = { ...emptyPlan(), projectPhase: 'SIGNED' };
  for (const ad of ads) {
    if (!ad.stickerApplicable || ad.hasSignedSticker) continue;
    if (ad.phase !== 'ACTIVE' && ad.phase !== 'REQUESTED') continue;
    const adJobs = jobsOf(ad, jobs);
    if (hasOpen(adJobs, 'STICKER') || hasOpen(adJobs, 'REMOVE')) continue;
    const pendingInstall = adJobs.find((j) => j.effect === 'INSTALL' && isOpenPhase(j.phase));
    plan.createJobs.push({
      advertisementId: ad.id,
      jobTypeId: null,
      effect: 'STICKER',
      urgencyId: ad.urgencyId,
      dependsOnJobId: ad.phase === 'REQUESTED' ? pendingInstall?.id : undefined,
    });
  }
  return plan;
}

/** Everything comes off the site; the project closes once the last removal is done. */
export function planRequestClose(
  project: ProjectSnapshot,
  ads: readonly AdvertisementSnapshot[],
  jobs: readonly JobSnapshot[],
): WorkflowPlan {
  requireProjectPhase(project, ['OPEN', 'SIGNED'], 'close the project');
  const plan = emptyPlan();
  for (const ad of ads) addRemoval(plan, ad, jobs, project.urgencyId);

  const openWorkLeft = jobs.some((j) => isOpenPhase(j.phase) && !plan.cancelJobIds.includes(j.id));
  plan.projectPhase = plan.createJobs.length === 0 && !openWorkLeft ? 'CLOSED' : 'CLOSING';
  return plan;
}

/**
 * Consequences of a job moving from one phase to another, however it got there (installer,
 * planner, configured transition). `ads` and `jobs` are the whole project's, before the move.
 */
export function planJobPhaseChange(
  project: ProjectSnapshot,
  job: JobSnapshot,
  toPhase: JobPhase,
  ads: readonly AdvertisementSnapshot[],
  jobs: readonly JobSnapshot[],
): WorkflowPlan {
  const ad = ads.find((a) => a.id === job.advertisementId);
  if (!ad) throw new Error(`Advertisement ${job.advertisementId} not loaded`);
  const plan = emptyPlan();

  // The work was carried out on site: apply the job type's effect.
  if (job.phase === 'IN_PROGRESS' && toPhase === 'WORK_DONE') {
    if (job.effect === 'INSTALL') plan.advertisementChanges.push({ id: ad.id, phase: 'ACTIVE' });
    if (job.effect === 'STICKER') plan.advertisementChanges.push({ id: ad.id, hasSignedSticker: true });
    if (job.effect === 'REMOVE') plan.advertisementChanges.push({ id: ad.id, phase: 'REMOVED' });
  }

  // An install that will never happen: the advertisement never reaches the site.
  if (toPhase === 'CANCELLED' && job.effect === 'INSTALL' && ad.phase === 'REQUESTED') {
    const otherInstall = jobs.some(
      (j) => j.id !== job.id && j.advertisementId === ad.id && j.effect === 'INSTALL' && isOpenPhase(j.phase),
    );
    if (!otherInstall) plan.advertisementChanges.push({ id: ad.id, phase: 'CANCELLED' });
  }

  // A closing project closes when nothing is on site and no work is left.
  if (project.phase === 'CLOSING' && !isOpenPhase(toPhase)) {
    const phaseAfter = (a: AdvertisementSnapshot) =>
      plan.advertisementChanges.find((c) => c.id === a.id && c.phase)?.phase ?? a.phase;
    const adsLeft = ads.some((a) => phaseAfter(a) === 'ACTIVE' || phaseAfter(a) === 'REQUESTED');
    const openWorkLeft = jobs.some((j) => j.id !== job.id && isOpenPhase(j.phase));
    if (!adsLeft && !openWorkLeft) plan.projectPhase = 'CLOSED';
  }
  return plan;
}
