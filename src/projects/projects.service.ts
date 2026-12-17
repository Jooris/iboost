import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, desc, eq, gte, ilike, inArray, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import { IMMO_ROLES, isImmoUser, type Actor } from '../auth/actor.js';
import { matchCondition } from '../billboards/billboard-match.js';
import { toPoint, withLatLng } from '../common/geo.js';
import { contactsFor } from '../contacts/contacts.js';
import type { Database, Tx } from '../db/database.js';
import {
  advertisements,
  immoCompanies,
  installationMethods,
  items,
  jobs,
  jobTypes,
  projects,
  projectStatuses,
  urgencies,
  users,
} from '../db/schema.js';
import { defaultAdvertisementStateId, defaultProjectStatusId } from '../jobs/phase-defaults.js';
import { loadProjectState, type ProjectState } from '../jobs/project-state.js';
import { WorkflowApplier } from '../jobs/workflow-applier.js';
import { seesPrices } from '../pricing/pricing.policy.js';
import { PricingService } from '../pricing/pricing.service.js';
import {
  planAddAdvertisement,
  planMarkSigned,
  planRemoveAdvertisement,
  planRequestClose,
  planServiceRequest,
  type WorkflowPlan,
} from '../workflow/project-workflow.js';
import type {
  AddAdvertisement,
  CreateProject,
  ListProjects,
  PlanningRestrictionInput,
  Removal,
  ServiceRequest,
  UpdateProject,
} from './projects.schemas.js';


const projectColumns = {
  id: projects.id,
  immoCompanyId: projects.immoCompanyId,
  immoCompanyName: immoCompanies.name,
  responsibleAgentId: projects.responsibleAgentId,
  reference: projects.reference,
  street: projects.street,
  houseNumber: projects.houseNumber,
  box: projects.box,
  postalCode: projects.postalCode,
  city: projects.city,
  country: projects.country,
  location: projects.location,
  purposeId: projects.purposeId,
  realEstateTypeId: projects.realEstateTypeId,
  urgencyId: projects.urgencyId,
  statusId: projects.statusId,
  phase: projectStatuses.phase,
  accessNotes: projects.accessNotes,
  planningRestriction: projects.planningRestriction,
  signedAt: projects.signedAt,
  closeRequestedAt: projects.closeRequestedAt,
  closedAt: projects.closedAt,
  createdAt: projects.createdAt,
};

const present = withLatLng;

const encodeCursor = (row: { createdAt: Date; id: string }) =>
  Buffer.from(`${row.createdAt.toISOString()}|${row.id}`).toString('base64url');

function decodeCursor(cursor: string): { createdAt: Date; id: string } {
  const [at, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const createdAt = new Date(at);
  if (!id || Number.isNaN(createdAt.getTime())) throw new BadRequestException('Invalid cursor');
  return { createdAt, id };
}

/** Projects, their advertisements, and the requests that create jobs. */
@Injectable()
export class ProjectsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly workflow: WorkflowApplier,
    private readonly pricing: PricingService,
  ) {}

  // ---------------------------------------------------------------- reading

  /** Newest first, a page at a time. Immo users only see their own company's projects. */
  async list(actor: Actor, f: ListProjects) {
    const after = f.cursor ? decodeCursor(f.cursor) : undefined;
    const conditions: (SQL | undefined)[] = [
      this.scope(actor),
      f.state === 'open' ? ne(projectStatuses.phase, 'CLOSED') : undefined,
      f.state === 'closed' ? eq(projectStatuses.phase, 'CLOSED') : undefined,
      f.statusId ? eq(projects.statusId, f.statusId) : undefined,
      f.responsibleAgentId ? eq(projects.responsibleAgentId, f.responsibleAgentId) : undefined,
      f.immoCompanyId ? eq(projects.immoCompanyId, f.immoCompanyId) : undefined,
      f.immoCompanyIds ? inArray(projects.immoCompanyId, f.immoCompanyIds) : undefined,
      f.createdFrom ? gte(projects.createdAt, new Date(`${f.createdFrom}T00:00:00Z`)) : undefined,
      f.createdTo ? lt(projects.createdAt, sql`(${f.createdTo}::date + 1)`) : undefined,
      f.q
        ? or(
            ilike(projects.street, `%${escapeLike(f.q)}%`),
            ilike(projects.city, `%${escapeLike(f.q)}%`),
            ilike(projects.postalCode, `${escapeLike(f.q)}%`),
            ilike(projects.reference, `%${escapeLike(f.q)}%`),
          )
        : undefined,
      after ? sql`(${projects.createdAt}, ${projects.id}) < (${after.createdAt.toISOString()}::timestamptz, ${after.id}::uuid)` : undefined,
    ];
    const rows = await this.db
      .select(projectColumns)
      .from(projects)
      .innerJoin(projectStatuses, eq(projectStatuses.id, projects.statusId))
      .innerJoin(immoCompanies, eq(immoCompanies.id, projects.immoCompanyId))
      .where(and(...conditions))
      .orderBy(desc(projects.createdAt), desc(projects.id))
      .limit(f.limit + 1);
    const page = rows.slice(0, f.limit);
    return {
      items: page.map(present),
      nextCursor: rows.length > f.limit ? encodeCursor(page[page.length - 1]) : null,
    };
  }

  /** The project with its advertisements and all their jobs. */
  async get(actor: Actor, id: string) {
    const [project] = await this.db
      .select(projectColumns)
      .from(projects)
      .innerJoin(projectStatuses, eq(projectStatuses.id, projects.statusId))
      .innerJoin(immoCompanies, eq(immoCompanies.id, projects.immoCompanyId))
      .where(and(eq(projects.id, id), this.scope(actor)));
    if (!project) throw new NotFoundException('Project not found');

    const ads = await this.db
      .select()
      .from(advertisements)
      .where(eq(advertisements.projectId, id))
      .orderBy(asc(advertisements.createdAt));
    const projectJobs = await this.db
      .select({
        id: jobs.id,
        advertisementId: jobs.advertisementId,
        typeId: jobs.typeId,
        statusId: jobs.statusId,
        urgencyId: jobs.urgencyId,
        deadline: jobs.deadline,
        plannedDate: jobs.plannedDate,
        dependsOnJobId: jobs.dependsOnJobId,
        description: jobs.description,
        statusChangedAt: jobs.statusChangedAt,
        createdAt: jobs.createdAt,
      })
      .from(jobs)
      .where(eq(jobs.projectId, id))
      .orderBy(asc(jobs.createdAt));
    const prices = seesPrices(actor) ? await this.pricing.priceJobs(projectJobs.map((j) => j.id)) : new Map();
    const contacts = await contactsFor(this.db, actor, { projectId: id, jobIds: projectJobs.map((j) => j.id), focus: 'project' });
    return { ...present(project), advertisements: ads, jobs: projectJobs.map((j) => ({ ...j, price: prices.get(j.id) ?? null })), contacts };
  }

  // ---------------------------------------------------------------- writing

  async create(actor: Actor, input: CreateProject) {
    const immoCompanyId = isImmoUser(actor) ? actor.immoCompanyId : input.immoCompanyId;
    if (!immoCompanyId) throw new BadRequestException('immoCompanyId is required');
    const responsibleAgentId = input.responsibleAgentId ?? (isImmoUser(actor) ? actor.id : undefined);
    if (!responsibleAgentId) throw new BadRequestException('responsibleAgentId is required');

    const id = await this.db.transaction(async (tx) => {
      await this.assertAgentOf(tx, responsibleAgentId, immoCompanyId);
      const [row] = await tx
        .insert(projects)
        .values({
          ...input,
          location: toPoint(input.location),
          immoCompanyId,
          responsibleAgentId,
          urgencyId: input.urgencyId ?? (await this.defaultUrgencyId(tx)),
          statusId: await defaultProjectStatusId(tx, 'OPEN'),
          createdById: actor.id,
        })
        .returning({ id: projects.id });
      return row.id;
    });
    return this.get(actor, id);
  }

  async update(actor: Actor, id: string, input: UpdateProject) {
    await this.db.transaction(async (tx) => {
      const state = await this.lockedState(tx, actor, id);
      if (input.responsibleAgentId) await this.assertAgentOf(tx, input.responsibleAgentId, state.project.immoCompanyId);
      const { location, ...rest } = input;
      await tx
        .update(projects)
        .set({ ...rest, ...(location !== undefined && { location: toPoint(location) }) })
        .where(eq(projects.id, id));
    });
    return this.get(actor, id);
  }

  /** When work at the project may be done; null: any time. */
  async setPlanningRestriction(actor: Actor, id: string, rules: PlanningRestrictionInput) {
    await this.db.transaction(async (tx) => {
      await this.lockedState(tx, actor, id);
      await tx.update(projects).set({ planningRestriction: rules }).where(eq(projects.id, id));
    });
    return this.get(actor, id);
  }

  /** Adds an advertisement and requests its installation. */
  async addAdvertisement(actor: Actor, projectId: string, input: AddAdvertisement) {
    await this.db.transaction(async (tx) => {
      const state = await this.lockedState(tx, actor, projectId);
      const { urgencyId, job } = planAddAdvertisement(state.project, input.urgencyId);
      await this.assertMethod(tx, input);
      const [project] = await tx
        .select({ purposeId: projects.purposeId, realEstateTypeId: projects.realEstateTypeId })
        .from(projects)
        .where(eq(projects.id, projectId));
      const purposeId = input.purposeId ?? project.purposeId;
      const [billboard] = await tx
        .select({ id: items.id })
        .from(items)
        .where(
          and(
            eq(items.id, input.billboardId),
            matchCondition({ immoCompanyId: state.project.immoCompanyId, advertisementTypeId: input.typeId, purposeId, realEstateTypeId: project.realEstateTypeId }),
          ),
        );
      if (!billboard) throw new BadRequestException('This billboard does not suit the advertisement');
      const { billboardId, ...fields } = input;

      const [ad] = await tx
        .insert(advertisements)
        .values({
          ...fields,
          productItemId: billboardId,
          projectId,
          purposeId,
          urgencyId,
          stateId: await defaultAdvertisementStateId(tx, 'REQUESTED'),
          createdById: actor.id,
        })
        .returning({ id: advertisements.id });
      await this.workflow.apply(tx, projectId, { createJobs: [{ ...job, advertisementId: ad.id }], cancelJobIds: [], advertisementChanges: [] }, actor);
    });
    return this.get(actor, projectId);
  }

  /** A repair, change… of an advertisement that is on site. */
  requestService(actor: Actor, advertisementId: string, input: ServiceRequest) {
    return this.onAdvertisement(actor, advertisementId, async (tx, state, ad) => {
      const [jobType] = await tx
        .select({ id: jobTypes.id, effect: jobTypes.effect, customerRequestable: jobTypes.customerRequestable })
        .from(jobTypes)
        .where(and(eq(jobTypes.id, input.jobTypeId), eq(jobTypes.active, true)));
      if (!jobType) throw new BadRequestException('Unknown job type');
      return planServiceRequest(state.project, ad, state.jobs, jobType, input.description, input.urgencyId);
    });
  }

  removeAdvertisement(actor: Actor, advertisementId: string, input: Removal) {
    return this.onAdvertisement(actor, advertisementId, async (_tx, state, ad) =>
      planRemoveAdvertisement(state.project, ad, state.jobs, input.urgencyId),
    );
  }

  /** The sale or rental is signed: stickers on the advertisements. */
  markSigned(actor: Actor, projectId: string) {
    return this.onProject(actor, projectId, (state) => planMarkSigned(state.project, state.ads, state.jobs));
  }

  /** Everything is to be removed; the project closes when that is done. */
  requestClose(actor: Actor, projectId: string) {
    return this.onProject(actor, projectId, (state) => planRequestClose(state.project, state.ads, state.jobs));
  }

  // ---------------------------------------------------------------- helpers

  private async onProject(actor: Actor, projectId: string, decide: (state: ProjectState) => WorkflowPlan) {
    await this.db.transaction(async (tx) => {
      const state = await this.lockedState(tx, actor, projectId);
      await this.workflow.apply(tx, projectId, decide(state), actor);
    });
    return this.get(actor, projectId);
  }

  private async onAdvertisement(
    actor: Actor,
    advertisementId: string,
    decide: (tx: Tx, state: ProjectState, ad: ProjectState['ads'][number]) => Promise<WorkflowPlan>,
  ) {
    const [row] = await this.db
      .select({ projectId: advertisements.projectId })
      .from(advertisements)
      .where(eq(advertisements.id, advertisementId));
    if (!row) throw new NotFoundException('Advertisement not found');
    await this.db.transaction(async (tx) => {
      const state = await this.lockedState(tx, actor, row.projectId);
      const ad = state.ads.find((a) => a.id === advertisementId)!;
      await this.workflow.apply(tx, row.projectId, await decide(tx, state, ad), actor);
    });
    return this.get(actor, row.projectId);
  }

  /** The project's state, locked; another company's project is simply not found. */
  private async lockedState(tx: Tx, actor: Actor, projectId: string): Promise<ProjectState> {
    const state = await loadProjectState(tx, projectId);
    if (!state || (isImmoUser(actor) && state.project.immoCompanyId !== actor.immoCompanyId)) {
      throw new NotFoundException('Project not found');
    }
    return state;
  }

  private scope(actor: Actor): SQL | undefined {
    return isImmoUser(actor) ? eq(projects.immoCompanyId, actor.immoCompanyId) : undefined;
  }

  private async assertAgentOf(tx: Tx, userId: string, immoCompanyId: string): Promise<void> {
    const [agent] = await tx
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, userId),
          eq(users.immoCompanyId, immoCompanyId),
          eq(users.active, true),
          inArray(users.role, [...IMMO_ROLES]),
        ),
      );
    if (!agent) throw new BadRequestException('The responsible agent must be an active user of the immo company');
  }

  /** The method must fit the advertisement type. */
  private async assertMethod(tx: Tx, input: AddAdvertisement): Promise<void> {
    if (input.methodId) {
      const [method] = await tx
        .select({ id: installationMethods.id })
        .from(installationMethods)
        .where(
          and(
            eq(installationMethods.id, input.methodId),
            eq(installationMethods.active, true),
            eq(installationMethods.advertisementTypeId, input.typeId),
          ),
        );
      if (!method) throw new BadRequestException('This installation method does not fit the advertisement type');
    }
  }

  private async defaultUrgencyId(tx: Tx): Promise<string> {
    const [row] = await tx.select({ id: urgencies.id }).from(urgencies).where(eq(urgencies.isDefault, true));
    if (!row) throw new BadRequestException('No default urgency is configured');
    return row.id;
  }
}

/** Escapes LIKE wildcards in user input. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}
