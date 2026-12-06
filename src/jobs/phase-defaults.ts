import { and, eq } from 'drizzle-orm';
import type { Tx } from '../db/database.js';
import { advertisementStates, jobStatuses, projectStatuses } from '../db/schema.js';
import type { AdvertisementPhase, JobPhase, ProjectPhase } from '../workflow/phases.js';

// The status the engine uses when it moves something into a phase (is_default_for_phase).

function missing(what: string, phase: string): never {
  throw new Error(`No default ${what} is configured for phase ${phase}`);
}

export async function defaultJobStatusId(tx: Tx, phase: JobPhase): Promise<string> {
  const [row] = await tx
    .select({ id: jobStatuses.id })
    .from(jobStatuses)
    .where(and(eq(jobStatuses.phase, phase), eq(jobStatuses.isDefaultForPhase, true)));
  return row?.id ?? missing('job status', phase);
}

export async function defaultProjectStatusId(tx: Tx, phase: ProjectPhase): Promise<string> {
  const [row] = await tx
    .select({ id: projectStatuses.id })
    .from(projectStatuses)
    .where(and(eq(projectStatuses.phase, phase), eq(projectStatuses.isDefaultForPhase, true)));
  return row?.id ?? missing('project status', phase);
}

export async function defaultAdvertisementStateId(tx: Tx, phase: AdvertisementPhase): Promise<string> {
  const [row] = await tx
    .select({ id: advertisementStates.id })
    .from(advertisementStates)
    .where(and(eq(advertisementStates.phase, phase), eq(advertisementStates.isDefaultForPhase, true)));
  return row?.id ?? missing('advertisement state', phase);
}
