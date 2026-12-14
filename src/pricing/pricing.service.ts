import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, gt, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../db/database.js';
import { advertisements, items, jobItems, jobs, priceListEntries, projects, urgencies, urgencyOverrides } from '../db/schema.js';

/** A billable material of a job: what the installer brought out (OUT), at the item's price. */
export interface MaterialPrice {
  itemId: string;
  sku: string;
  name: string;
  unit: string;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
}

/** What a job costs the immo company, excluding VAT. */
export interface JobPrice {
  /** The price list's price for the work; null when the price list has none for it. */
  workCents: number | null;
  /** The urgency surcharge on the work: the company's own, or the standard one. */
  surchargePercent: number;
  surchargeCents: number;
  materials: MaterialPrice[];
  /** Work + surcharge + materials. */
  totalCents: number;
}

/** The day a job is priced at: the day it was planned (done), or else the day it was requested. */
const priceDate = sql<string>`coalesce(${jobs.plannedDate}, (${jobs.createdAt} at time zone 'UTC')::date)::text`;

/**
 * Prices jobs from the price list (job type × advertisement type, the company's own price before
 * the ImmoBoost default, the latest one valid on the job's day), the urgency surcharge on that,
 * and the billable materials (items with a price that went out to the job).
 */
@Injectable()
export class PricingService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async priceJobs(jobIds: string[], db: Database | Tx = this.db): Promise<Map<string, JobPrice>> {
    const prices = new Map<string, JobPrice>();
    if (jobIds.length === 0) return prices;

    const rows = await db
      .select({
        jobId: jobs.id,
        immoCompanyId: projects.immoCompanyId,
        jobTypeId: jobs.typeId,
        advertisementTypeId: advertisements.typeId,
        day: priceDate,
        surchargePercent: sql<number>`coalesce(${urgencyOverrides.surchargePercent}, ${urgencies.surchargePercent})`.mapWith(Number),
      })
      .from(jobs)
      .innerJoin(projects, eq(projects.id, jobs.projectId))
      .innerJoin(advertisements, eq(advertisements.id, jobs.advertisementId))
      .innerJoin(urgencies, eq(urgencies.id, jobs.urgencyId))
      .leftJoin(urgencyOverrides, and(eq(urgencyOverrides.urgencyId, jobs.urgencyId), eq(urgencyOverrides.immoCompanyId, projects.immoCompanyId)))
      .where(inArray(jobs.id, jobIds));
    if (rows.length === 0) return prices;

    const entries = await db
      .select()
      .from(priceListEntries)
      .where(
        and(
          inArray(priceListEntries.jobTypeId, [...new Set(rows.map((r) => r.jobTypeId))]),
          inArray(priceListEntries.advertisementTypeId, [...new Set(rows.map((r) => r.advertisementTypeId))]),
        ),
      );
    const materials = await db
      .select({
        jobId: jobItems.jobId,
        itemId: items.id,
        sku: items.sku,
        name: items.name,
        unit: items.unit,
        quantity: jobItems.quantity,
        unitPriceCents: items.unitPriceCents,
      })
      .from(jobItems)
      .innerJoin(items, eq(items.id, jobItems.itemId))
      // The planned quantities (not yet what the installer confirmed); a line the installer added is planned 0.
      .where(and(inArray(jobItems.jobId, jobIds), eq(jobItems.direction, 'OUT'), gt(jobItems.quantity, 0), isNotNull(items.unitPriceCents)));

    for (const row of rows) {
      const workCents = workPrice(entries, row);
      const surchargeCents = workCents === null ? 0 : Math.round((workCents * row.surchargePercent) / 100);
      const lines = materials
        .filter((m) => m.jobId === row.jobId)
        .map(({ jobId: _job, unitPriceCents, ...m }) => ({ ...m, unitPriceCents: unitPriceCents!, totalCents: Math.round(m.quantity * unitPriceCents!) }));
      prices.set(row.jobId, {
        workCents,
        surchargePercent: row.surchargePercent,
        surchargeCents,
        materials: lines,
        totalCents: (workCents ?? 0) + surchargeCents + lines.reduce((sum, l) => sum + l.totalCents, 0),
      });
    }
    return prices;
  }

  async priceJob(jobId: string, db: Database | Tx = this.db): Promise<JobPrice | null> {
    return (await this.priceJobs([jobId], db)).get(jobId) ?? null;
  }
}

type Entry = typeof priceListEntries.$inferSelect;

/** The company's own price before the default; of those, the one that started last, valid on the day. */
export function workPrice(
  entries: Entry[],
  job: { immoCompanyId: string; jobTypeId: string; advertisementTypeId: string; day: string },
): number | null {
  const valid = entries.filter(
    (e) =>
      e.jobTypeId === job.jobTypeId &&
      e.advertisementTypeId === job.advertisementTypeId &&
      e.validFrom <= job.day &&
      (e.validTo === null || e.validTo >= job.day) &&
      (e.immoCompanyId === null || e.immoCompanyId === job.immoCompanyId),
  );
  const best = (list: Entry[]) => list.sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0];
  return (best(valid.filter((e) => e.immoCompanyId === job.immoCompanyId)) ?? best(valid.filter((e) => e.immoCompanyId === null)))?.priceCents ?? null;
}
