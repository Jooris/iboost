import { inArray, type InferInsertModel } from 'drizzle-orm';
import type { PgAsyncDatabase, PgQueryResultHKT, PgTable } from 'drizzle-orm/pg-core';
import { SETTING_DEFINITIONS } from '../../settings/setting-definitions.js';
import * as schema from '../schema.js';
import * as defaults from './defaults.js';

// oxlint-disable-next-line typescript/no-explicit-any -- works with any driver and relations
type AnyPgDatabase = PgAsyncDatabase<PgQueryResultHKT, any>;
type Tx = Parameters<Parameters<AnyPgDatabase['transaction']>[0]>[0];

const withOrder = <T>(rows: T[]) => rows.map((r, i) => ({ ...r, sortOrder: (i + 1) * 10 }));

/** Inserts the rows only into an empty table; returns whether it did. */
async function seedIfEmpty<T extends PgTable>(tx: Tx, table: T, rows: InferInsertModel<T>[]): Promise<boolean> {
  if ((await tx.$count(table)) > 0) return false;
  // Callers' rows are checked against the table; TypeScript can't follow that for a generic table.
  await tx.insert(table).values(rows as never);
  return true;
}

/**
 * Loads the default reference data into a new installation. Each table is filled only while it
 * is empty, so anything changed, added or deleted in the app is never overwritten or brought
 * back. Settings are added per missing key, so new settings reach existing installations.
 */
export async function seedDefaults(db: AnyPgDatabase): Promise<void> {
  await db.transaction(async (tx) => {
    await seedIfEmpty(tx, schema.purposes, withOrder(defaults.purposes));
    await seedIfEmpty(tx, schema.realEstateTypes, withOrder(defaults.realEstateTypes));
    await seedIfEmpty(tx, schema.groundTypes, withOrder(defaults.groundTypes));
    await seedIfEmpty(tx, schema.itemCategories, withOrder(defaults.itemCategories));
    await seedIfEmpty(tx, schema.advertisementTypes, withOrder(defaults.advertisementTypes));
    await seedIfEmpty(tx, schema.urgencies, withOrder(defaults.urgencies));
    await seedIfEmpty(tx, schema.jobTypes, withOrder(defaults.jobTypes));
    await seedIfEmpty(tx, schema.projectStatuses, withOrder(defaults.projectStatuses));
    await seedIfEmpty(tx, schema.advertisementStates, withOrder(defaults.advertisementStates));
    await seedIfEmpty(tx, schema.publicHolidays, defaults.publicHolidays);

    if (await seedIfEmpty(tx, schema.jobStatuses, withOrder(defaults.jobStatuses))) {
      const rows = await tx
        .select({ id: schema.jobStatuses.id, code: schema.jobStatuses.code })
        .from(schema.jobStatuses)
        .where(inArray(schema.jobStatuses.code, defaults.jobStatuses.map((s) => s.code)));
      const idOf = (code: string) => {
        const row = rows.find((r) => r.code === code);
        if (!row) throw new Error(`Seed transition refers to unknown status ${code}`);
        return row.id;
      };
      await tx.insert(schema.jobStatusTransitions).values(
        defaults.jobStatusTransitions.map((t) => ({
          fromStatusId: idOf(t.from),
          toStatusId: idOf(t.to),
          allowedRoles: t.roles,
          requiresPhoto: t.requiresPhoto ?? false,
          requiresComment: t.requiresComment ?? false,
          autoAfterWorkingDays: t.autoAfterWorkingDays ?? null,
        })),
      );
    }

    for (const [key, def] of Object.entries(SETTING_DEFINITIONS)) {
      await tx.insert(schema.settings).values({ key, value: def.initial }).onConflictDoNothing();
    }
  });
}
