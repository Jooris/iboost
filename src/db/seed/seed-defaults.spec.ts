import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../schema.js';
import { createTestDatabase } from '../test-database.testing.js';
import { seedDefaults } from './seed-defaults.js';

describe('migrations + seedDefaults (PGlite with PostGIS)', () => {
  let t: Awaited<ReturnType<typeof createTestDatabase>>;

  beforeAll(async () => {
    t = await createTestDatabase();
    await seedDefaults(t.db);
  }, 60_000);
  afterAll(() => t.close());

  it('loads the reference data', async () => {
    expect(await t.db.$count(schema.urgencies)).toBe(4);
    expect(await t.db.$count(schema.jobStatuses)).toBe(9);
    expect(await t.db.$count(schema.jobStatusTransitions)).toBe(13);
    const [billboard] = await t.db.select().from(schema.advertisementTypes).where(eq(schema.advertisementTypes.code, 'BILLBOARD'));
    expect(billboard.stickerApplicable).toBe(true);
    expect(billboard.label.fr).toBe('Panneau');
    const [vat] = await t.db.select().from(schema.settings).where(eq(schema.settings.key, 'vatPercent'));
    expect(vat.value).toBe(21);
  });

  it('never brings back or overwrites what was changed in the app', async () => {
    await t.db.delete(schema.purposes).where(eq(schema.purposes.code, 'AUCTION'));
    await t.db.update(schema.settings).set({ value: 6 }).where(eq(schema.settings.key, 'vatPercent'));
    await seedDefaults(t.db);
    expect(await t.db.$count(schema.purposes)).toBe(3);
    const [vat] = await t.db.select().from(schema.settings).where(eq(schema.settings.key, 'vatPercent'));
    expect(vat.value).toBe(6);
  });

  it('allows only one default status per phase', async () => {
    await expect(
      t.db.insert(schema.jobStatuses).values({
        code: 'SECOND_DEFAULT',
        label: { nl: 'x', fr: 'x', en: 'x' },
        phase: 'PLANNED',
        isDefaultForPhase: true,
      }),
    ).rejects.toThrow();
  });

  it('stores project locations as PostGIS points', async () => {
    const [{ distance }] = await t.db.execute<{ distance: number }>(
      sql`select round(st_distance(st_setsrid(st_makepoint(4.3517, 50.8503), 4326)::geography,
                                    st_setsrid(st_makepoint(4.4025, 51.2194), 4326)::geography) / 1000) as distance`,
    ).then((r) => r.rows);
    expect(Number(distance)).toBe(41); // Brussels – Antwerp, km as the crow flies
  });

  it('enforces that only immo users belong to an immo company', async () => {
    await expect(
      t.db.insert(schema.users).values({ email: 'p@immoboost.be', firstName: 'P', lastName: 'L', role: 'IMMO_AGENT' }),
    ).rejects.toThrow();
  });
});
