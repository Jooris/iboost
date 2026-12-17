import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { StorageDisk, type StoredUpload } from '@nestjs/storage';
import { and, asc, eq, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { isImmoUser, type Actor } from '../auth/actor.js';
import type { Database } from '../db/database.js';
import {
  advertisements,
  dayPlans,
  immoCompanies,
  items,
  jobItems,
  jobs,
  jobStatuses,
  methodItems,
  projects,
  routeStopJobs,
  routeStops,
  stockLevels,
  stockLocations,
  stockMovements,
  vans,
} from '../db/schema.js';
import { WorkflowError } from '../workflow/workflow-error.js';
import { matchCondition } from './billboard-match.js';
import type { CreateBillboard, ListBillboards, MatchingBillboards, UpdateBillboard } from './billboards.schemas.js';

const pictureUrl = (b: { id: string; pictureKey: string | null; updatedAt: Date }) =>
  b.pictureKey ? `/api/billboards/${b.id}/picture?v=${b.updatedAt.getTime()}` : null;

/** The columns a billboard is shown with. */
const columns = {
  id: items.id,
  sku: items.sku,
  name: items.name,
  immoCompanyId: items.immoCompanyId,
  immoCompanyName: immoCompanies.name,
  advertisementTypeId: items.advertisementTypeId,
  purposeId: items.purposeId,
  realEstateTypeId: items.realEstateTypeId,
  widthCm: items.widthCm,
  heightCm: items.heightCm,
  volumeLiters: items.volumeLiters,
  weightKg: items.weightKg,
  unitPriceCents: items.unitPriceCents,
  pictureKey: items.pictureKey,
  active: items.active,
  createdAt: items.createdAt,
  updatedAt: items.updatedAt,
};
interface Row {
  id: string;
  sku: string;
  name: string;
  immoCompanyId: string | null;
  immoCompanyName: string;
  advertisementTypeId: string | null;
  purposeId: string | null;
  realEstateTypeId: string | null;
  widthCm: number | null;
  heightCm: number | null;
  volumeLiters: number;
  weightKg: number;
  unitPriceCents: number | null;
  pictureKey: string | null;
  active: boolean;
  updatedAt: Date;
}

/**
 * Billboards: the boards advertisements put on site, one immo company's each. A billboard is a
 * catalog item (is_billboard) so that stock, van loads and job materials work for it as for any
 * other material; this service is its own screen on top of that.
 */
@Injectable()
export class BillboardsService {
  private readonly logger = new Logger(BillboardsService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly disk: StorageDisk,
  ) {}

  /**
   * The overview: by default only active billboards. Each with its stock (in warehouses, in vans,
   * on sites) and how many jobs use it, which decides whether it can still be deleted.
   */
  async list(f: ListBillboards) {
    const like = f.q && `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = await this.db
      .select(columns)
      .from(items)
      .innerJoin(immoCompanies, eq(immoCompanies.id, items.immoCompanyId))
      .where(
        and(
          eq(items.isBillboard, true),
          f.immoCompanyIds?.length ? inArray(items.immoCompanyId, f.immoCompanyIds) : undefined,
          f.advertisementTypeId ? or(eq(items.advertisementTypeId, f.advertisementTypeId), isNull(items.advertisementTypeId)) : undefined,
          f.purposeId ? or(eq(items.purposeId, f.purposeId), isNull(items.purposeId)) : undefined,
          f.realEstateTypeId ? or(eq(items.realEstateTypeId, f.realEstateTypeId), isNull(items.realEstateTypeId)) : undefined,
          f.state === 'all' ? undefined : eq(items.active, f.state === 'active'),
          like ? or(ilike(items.sku, like), ilike(items.name, like)) : undefined,
        ),
      )
      .orderBy(asc(immoCompanies.name), asc(items.name));
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const stock = await this.db
      .select({ itemId: stockLevels.itemId, type: stockLocations.type, quantity: sql<number>`sum(${stockLevels.quantity})`.mapWith(Number) })
      .from(stockLevels)
      .innerJoin(stockLocations, eq(stockLocations.id, stockLevels.locationId))
      .where(inArray(stockLevels.itemId, ids))
      .groupBy(stockLevels.itemId, stockLocations.type);
    const usage = await this.db
      .select({ itemId: jobItems.itemId, jobs: sql<number>`count(distinct ${jobItems.jobId})`.mapWith(Number) })
      .from(jobItems)
      .where(inArray(jobItems.itemId, ids))
      .groupBy(jobItems.itemId);
    return rows.map((r) => {
      const at = (type: string) => stock.find((s) => s.itemId === r.id && s.type === type)?.quantity ?? 0;
      return {
        ...this.present(r),
        stock: { warehouse: at('WAREHOUSE'), vans: at('VAN'), sites: at('SITE') },
        jobCount: usage.find((u) => u.itemId === r.id)?.jobs ?? 0,
      };
    });
  }

  async get(id: string) {
    return this.present(await this.find(id));
  }

  async create(input: CreateBillboard) {
    const [row] = await this.db
      .insert(items)
      .values({ ...input, kind: 'MATERIAL', isBillboard: true })
      .returning({ id: items.id });
    return this.get(row.id);
  }

  async update(id: string, input: UpdateBillboard) {
    await this.find(id);
    await this.db.update(items).set(input).where(eq(items.id, id));
    return this.get(id);
  }

  /**
   * Deletes a billboard that no job (in any status) or advertisement uses, with its stock and
   * stock history. One that is used can only be made inactive (409).
   */
  async remove(id: string) {
    const key = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ pictureKey: items.pictureKey })
        .from(items)
        .where(and(eq(items.id, id), eq(items.isBillboard, true)))
        .for('update');
      if (!row) throw new NotFoundException('Billboard not found');
      const used = (await tx.$count(jobItems, eq(jobItems.itemId, id))) + (await tx.$count(advertisements, eq(advertisements.productItemId, id)));
      if (used > 0) throw new WorkflowError('This billboard is used by jobs: it can only be made inactive');
      await tx.delete(stockMovements).where(eq(stockMovements.itemId, id));
      await tx.delete(stockLevels).where(eq(stockLevels.itemId, id));
      await tx.delete(methodItems).where(eq(methodItems.itemId, id));
      await tx.delete(items).where(eq(items.id, id));
      return row.pictureKey;
    });
    if (key) await this.deleteFile(key);
  }

  /** Stores a new picture; the old one is deleted. On any refusal the upload is deleted again. */
  async setPicture(id: string, file: StoredUpload) {
    let old: string | null;
    try {
      old = await this.db.transaction(async (tx) => {
        const [row] = await tx
          .select({ pictureKey: items.pictureKey })
          .from(items)
          .where(and(eq(items.id, id), eq(items.isBillboard, true)))
          .for('update');
        if (!row) throw new NotFoundException('Billboard not found');
        await tx.update(items).set({ pictureKey: file.key, pictureContentType: file.contentType, updatedAt: new Date() }).where(eq(items.id, id));
        return row.pictureKey;
      });
    } catch (error) {
      await this.deleteFile(file.key);
      throw error;
    }
    if (old && old !== file.key) await this.deleteFile(old);
    return this.get(id);
  }

  /** The picture's storage key, for whoever may see the billboard: ImmoBoost, and its own company. */
  async pictureOf(actor: Actor, id: string) {
    const [row] = await this.db
      .select({ pictureKey: items.pictureKey })
      .from(items)
      .where(and(eq(items.id, id), eq(items.isBillboard, true), isImmoUser(actor) ? eq(items.immoCompanyId, actor.immoCompanyId) : undefined));
    if (!row?.pictureKey) throw new NotFoundException('Picture not found');
    return row.pictureKey;
  }

  /**
   * The active billboards a new advertisement on the project may use: the project's company's,
   * for the advertisement's type, purpose and the project's real-estate type, or generic in them.
   */
  async matching(actor: Actor, q: MatchingBillboards) {
    const [project] = await this.db
      .select({ immoCompanyId: projects.immoCompanyId, purposeId: projects.purposeId, realEstateTypeId: projects.realEstateTypeId })
      .from(projects)
      .where(and(eq(projects.id, q.projectId), isImmoUser(actor) ? eq(projects.immoCompanyId, actor.immoCompanyId) : undefined));
    if (!project) throw new NotFoundException('Project not found');
    const rows = await this.db
      .select(columns)
      .from(items)
      .innerJoin(immoCompanies, eq(immoCompanies.id, items.immoCompanyId))
      .where(
        matchCondition({
          immoCompanyId: project.immoCompanyId,
          advertisementTypeId: q.advertisementTypeId,
          purposeId: q.purposeId ?? project.purposeId,
          realEstateTypeId: project.realEstateTypeId,
        }),
      )
      .orderBy(asc(items.name));
    return rows.map((r) => this.present(r));
  }

  /**
   * What an installer needs for a day plan: every billboard to bring (summed over the day's jobs,
   * with what the van holds now) and to bring back, and per job its billboards.
   */
  async forDayPlan(actor: Actor, dayPlanId: string) {
    const [plan] = await this.db
      .select({ installerId: dayPlans.installerId, status: dayPlans.status })
      .from(dayPlans)
      .where(eq(dayPlans.id, dayPlanId));
    if (!plan || (actor.role === 'INSTALLER' && (plan.installerId !== actor.id || plan.status === 'DRAFT'))) {
      throw new NotFoundException('Day plan not found');
    }
    const lines = await this.db
      .select({
        jobId: jobItems.jobId,
        direction: jobItems.direction,
        quantity: jobItems.quantity,
        ...columns,
      })
      .from(routeStops)
      .innerJoin(routeStopJobs, eq(routeStopJobs.routeStopId, routeStops.id))
      .innerJoin(jobs, eq(jobs.id, routeStopJobs.jobId))
      .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
      .innerJoin(jobItems, eq(jobItems.jobId, jobs.id))
      .innerJoin(items, eq(items.id, jobItems.itemId))
      .innerJoin(immoCompanies, eq(immoCompanies.id, items.immoCompanyId))
      .where(and(eq(routeStops.dayPlanId, dayPlanId), eq(items.isBillboard, true), ne(jobStatuses.phase, 'CANCELLED')))
      .orderBy(asc(routeStops.sequence), asc(routeStopJobs.sequence), asc(items.name));

    const [van] = await this.db.select({ id: vans.id }).from(vans).where(eq(vans.installerId, plan.installerId));
    const inVan = new Map<string, number>();
    const ids = [...new Set(lines.map((l) => l.id))];
    if (van && ids.length > 0) {
      const levels = await this.db
        .select({ itemId: stockLevels.itemId, quantity: stockLevels.quantity })
        .from(stockLevels)
        .innerJoin(stockLocations, eq(stockLocations.id, stockLevels.locationId))
        .where(and(eq(stockLocations.vanId, van.id), inArray(stockLevels.itemId, ids)));
      for (const l of levels) inVan.set(l.itemId, l.quantity);
    }

    const total = (direction: 'OUT' | 'IN') => {
      const sums = new Map<string, { billboard: ReturnType<BillboardsService['present']>; quantity: number }>();
      for (const l of lines.filter((x) => x.direction === direction && x.quantity > 0)) {
        const entry = sums.get(l.id) ?? { billboard: this.present(l), quantity: 0 };
        entry.quantity += l.quantity;
        sums.set(l.id, entry);
      }
      return [...sums.values()].map((e) => ({ ...e.billboard, quantity: e.quantity, inVan: inVan.get(e.billboard.id) ?? 0 }));
    };
    const perJob: Record<string, { direction: 'OUT' | 'IN'; quantity: number; billboard: ReturnType<BillboardsService['present']> }[]> = {};
    for (const l of lines) (perJob[l.jobId] ??= []).push({ direction: l.direction, quantity: l.quantity, billboard: this.present(l) });
    return { bring: total('OUT'), bringBack: total('IN'), jobs: perJob };
  }

  private async find(id: string): Promise<Row> {
    const [row] = await this.db
      .select(columns)
      .from(items)
      .innerJoin(immoCompanies, eq(immoCompanies.id, items.immoCompanyId))
      .where(and(eq(items.id, id), eq(items.isBillboard, true)));
    if (!row) throw new NotFoundException('Billboard not found');
    return row;
  }

  private present(r: Row) {
    return {
      id: r.id,
      sku: r.sku,
      name: r.name,
      immoCompanyId: r.immoCompanyId!,
      immoCompanyName: r.immoCompanyName,
      advertisementTypeId: r.advertisementTypeId,
      purposeId: r.purposeId,
      realEstateTypeId: r.realEstateTypeId,
      widthCm: r.widthCm,
      heightCm: r.heightCm,
      volumeLiters: r.volumeLiters,
      weightKg: r.weightKg,
      unitPriceCents: r.unitPriceCents,
      active: r.active,
      pictureUrl: pictureUrl(r),
    };
  }

  private async deleteFile(key: string) {
    await this.disk.delete(key).catch((e) => this.logger.warn(`Could not delete ${key}: ${e}`));
  }
}
