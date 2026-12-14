import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, gte, inArray, ne, or, sql, type SQL } from 'drizzle-orm';
import type { Actor } from '../auth/actor.js';
import type { Database, Tx } from '../db/database.js';
import {
  items,
  jobItems,
  jobs,
  jobTypes,
  projects,
  stockLevels,
  stockLocations,
  stockMovements,
  vans,
  warehouses,
} from '../db/schema.js';
import { WorkflowError } from '../workflow/workflow-error.js';
import type { Count, LevelsQuery, Move, MovementsQuery } from './stock.schemas.js';

type Owner = { warehouseId: string } | { vanId: string } | { projectId: string };

interface Movement {
  itemId: string;
  quantity: number;
  fromLocationId: string | null;
  toLocationId: string | null;
  reason: string;
  jobId?: string;
  performedById?: string | null;
  /** Bookings of work done on site may take a location below zero: the work happened. */
  allowNegative?: boolean;
}

/** Stock per location, changed only through movements so every change can be traced. */
@Injectable()
export class StockService {
  private readonly logger = new Logger(StockService.name);

  constructor(@InjectDrizzle() private readonly db: Database) {}

  // ---------------------------------------------------------------- reading

  /** Locations with what they belong to: warehouse name, van plate, project address. */
  locations() {
    return this.db
      .select({
        id: stockLocations.id,
        type: stockLocations.type,
        warehouseId: stockLocations.warehouseId,
        warehouseName: warehouses.name,
        vanId: stockLocations.vanId,
        vanPlate: vans.licensePlate,
        installerId: vans.installerId,
        projectId: stockLocations.projectId,
        projectAddress: sql<string | null>`${projects.street} || ' ' || ${projects.houseNumber} || ', ' || ${projects.city}`,
      })
      .from(stockLocations)
      .leftJoin(warehouses, eq(warehouses.id, stockLocations.warehouseId))
      .leftJoin(vans, eq(vans.id, stockLocations.vanId))
      .leftJoin(projects, eq(projects.id, stockLocations.projectId));
  }

  levels(q: LevelsQuery) {
    return this.db
      .select({
        locationId: stockLevels.locationId,
        itemId: stockLevels.itemId,
        sku: items.sku,
        name: items.name,
        kind: items.kind,
        unit: items.unit,
        quantity: stockLevels.quantity,
        volumeLiters: items.volumeLiters,
        weightKg: items.weightKg,
      })
      .from(stockLevels)
      .innerJoin(items, eq(items.id, stockLevels.itemId))
      .where(
        and(
          q.locationId ? eq(stockLevels.locationId, q.locationId) : undefined,
          q.itemId ? eq(stockLevels.itemId, q.itemId) : undefined,
          q.includeEmpty ? undefined : ne(stockLevels.quantity, 0),
        ),
      )
      .orderBy(items.sku);
  }

  /** Newest first. */
  async movements(q: MovementsQuery) {
    let before: SQL | undefined;
    if (q.before) {
      const [ref] = await this.db.select({ createdAt: stockMovements.createdAt }).from(stockMovements).where(eq(stockMovements.id, q.before));
      if (!ref) throw new BadRequestException('Unknown movement');
      before = sql`(${stockMovements.createdAt}, ${stockMovements.id}) < (${ref.createdAt.toISOString()}::timestamptz, ${q.before}::uuid)`;
    }
    return this.db
      .select()
      .from(stockMovements)
      .where(
        and(
          q.itemId ? eq(stockMovements.itemId, q.itemId) : undefined,
          q.locationId ? or(eq(stockMovements.fromLocationId, q.locationId), eq(stockMovements.toLocationId, q.locationId)) : undefined,
          q.jobId ? eq(stockMovements.jobId, q.jobId) : undefined,
          before,
        ),
      )
      .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
      .limit(q.limit);
  }

  // ---------------------------------------------------------------- writing

  /** A manual movement. Installers may only load and unload their own van at a warehouse. */
  async move(actor: Actor, input: Move) {
    return this.db.transaction(async (tx) => {
      if (actor.role === 'INSTALLER') await this.assertWarehouseAndOwnVan(tx, actor, input);
      return this.record(tx, { ...input, performedById: actor.id });
    });
  }

  /** An inventory count: books the difference with what the system had. */
  async count(actor: Actor, input: Count) {
    return this.db.transaction((tx) => this.countIn(tx, actor, input));
  }

  /** An inventory count inside the caller's transaction (also used by the stock import). */
  async countIn(tx: Tx, actor: Actor, input: Count) {
    const [level] = await tx
      .select({ quantity: stockLevels.quantity })
      .from(stockLevels)
      .where(and(eq(stockLevels.locationId, input.locationId), eq(stockLevels.itemId, input.itemId)))
      .for('update');
    const difference = input.countedQuantity - (level?.quantity ?? 0);
    if (difference === 0) return null;
    const reason = `Inventory count${input.reason ? `: ${input.reason}` : ''}`;
    return this.record(tx, {
      itemId: input.itemId,
      quantity: Math.abs(difference),
      fromLocationId: difference < 0 ? input.locationId : null,
      toLocationId: difference > 0 ? input.locationId : null,
      reason,
      performedById: actor.id,
    });
  }

  /** The stock location of a warehouse, van or project site; created the first time. */
  async locationOf(tx: Tx | Database, owner: Owner): Promise<string> {
    const type = 'warehouseId' in owner ? 'WAREHOUSE' : 'vanId' in owner ? 'VAN' : 'SITE';
    await tx.insert(stockLocations).values({ type, ...owner }).onConflictDoNothing();
    const column = 'warehouseId' in owner ? stockLocations.warehouseId : 'vanId' in owner ? stockLocations.vanId : stockLocations.projectId;
    const [row] = await tx.select({ id: stockLocations.id }).from(stockLocations).where(eq(column, Object.values(owner)[0]));
    return row.id;
  }

  /**
   * Books the materials of a job the installer just finished: install materials go from the van to
   * the site, materials brought back go from the site to the van, materials of other jobs (sticker,
   * repair parts) are used up. Tools don't move. The quantities are what the installer confirmed
   * (job_items.used_quantity), else the plan. Booked once per job, even if the work is redone.
   */
  async recordJobExecution(tx: Tx, jobId: string, performedById: string | null): Promise<void> {
    if ((await tx.$count(stockMovements, eq(stockMovements.jobId, jobId))) > 0) return;
    const [job] = await tx
      .select({ projectId: jobs.projectId, effect: jobTypes.effect, installerId: jobs.assignedInstallerId })
      .from(jobs)
      .innerJoin(jobTypes, eq(jobTypes.id, jobs.typeId))
      .where(eq(jobs.id, jobId));
    // What the installer confirmed, else the plan; nothing to book for a line of 0.
    const lines = (
      await tx
        .select({
          itemId: jobItems.itemId,
          direction: jobItems.direction,
          quantity: sql<number>`coalesce(${jobItems.usedQuantity}, ${jobItems.quantity})`.mapWith(Number),
        })
        .from(jobItems)
        .innerJoin(items, eq(items.id, jobItems.itemId))
        .where(and(eq(jobItems.jobId, jobId), eq(items.kind, 'MATERIAL')))
    ).filter((l) => l.quantity > 0);
    if (lines.length === 0) return;

    const [van] = job.installerId
      ? await tx.select({ id: vans.id }).from(vans).where(eq(vans.installerId, job.installerId))
      : [];
    if (!van) {
      this.logger.warn(`Job ${jobId} was finished without an installer's van: its materials are not booked`);
      return;
    }
    const vanLocation = await this.locationOf(tx, { vanId: van.id });
    const siteLocation = await this.locationOf(tx, { projectId: job.projectId });

    for (const line of lines) {
      const toSite = line.direction === 'OUT' && job.effect === 'INSTALL';
      await this.record(tx, {
        itemId: line.itemId,
        quantity: line.quantity,
        fromLocationId: line.direction === 'OUT' ? vanLocation : siteLocation,
        toLocationId: line.direction === 'IN' ? vanLocation : toSite ? siteLocation : null,
        reason: line.direction === 'IN' ? 'Brought back from site' : toSite ? 'Installed on site' : 'Used on site',
        jobId,
        performedById,
        allowNegative: true,
      });
    }
  }

  /** Writes the movement and changes both levels in the caller's transaction. */
  private async record(tx: Tx, m: Movement) {
    if (m.fromLocationId) await this.change(tx, m.fromLocationId, m.itemId, -m.quantity, m.allowNegative ?? false);
    if (m.toLocationId) await this.change(tx, m.toLocationId, m.itemId, m.quantity, true);
    const [row] = await tx
      .insert(stockMovements)
      .values({
        itemId: m.itemId,
        quantity: m.quantity,
        fromLocationId: m.fromLocationId,
        toLocationId: m.toLocationId,
        jobId: m.jobId ?? null,
        reason: m.reason,
        performedById: m.performedById ?? null,
      })
      .returning();
    return row;
  }

  /** One conditional statement, so two takes of the last pieces can't both succeed. */
  private async change(tx: Tx, locationId: string, itemId: string, delta: number, allowNegative: boolean): Promise<void> {
    const updated = await tx
      .update(stockLevels)
      .set({ quantity: sql`${stockLevels.quantity} + ${delta}` })
      .where(
        and(
          eq(stockLevels.locationId, locationId),
          eq(stockLevels.itemId, itemId),
          allowNegative ? undefined : gte(stockLevels.quantity, -delta),
        ),
      )
      .returning({ quantity: stockLevels.quantity });
    if (updated.length) return;

    const [exists] = await tx
      .select({ quantity: stockLevels.quantity })
      .from(stockLevels)
      .where(and(eq(stockLevels.locationId, locationId), eq(stockLevels.itemId, itemId)));
    if (exists || (delta < 0 && !allowNegative)) {
      throw new WorkflowError(`Not enough in stock (${exists?.quantity ?? 0} available)`);
    }
    await tx
      .insert(stockLevels)
      .values({ locationId, itemId, quantity: delta })
      .onConflictDoUpdate({ target: [stockLevels.locationId, stockLevels.itemId], set: { quantity: sql`${stockLevels.quantity} + ${delta}` } });
  }

  private async assertWarehouseAndOwnVan(tx: Tx, actor: Actor, m: Move): Promise<void> {
    const ids = [m.fromLocationId, m.toLocationId].filter((x): x is string => x !== null);
    const locations = await tx
      .select({ id: stockLocations.id, type: stockLocations.type, installerId: vans.installerId })
      .from(stockLocations)
      .leftJoin(vans, eq(vans.id, stockLocations.vanId))
      .where(inArray(stockLocations.id, ids));
    const ownVan = locations.some((l) => l.type === 'VAN' && l.installerId === actor.id);
    const warehouse = locations.some((l) => l.type === 'WAREHOUSE');
    if (ids.length !== 2 || !ownVan || !warehouse) {
      throw new WorkflowError('Installers can only load or unload their own van at a warehouse');
    }
  }
}

