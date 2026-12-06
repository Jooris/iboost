import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { relations } from './relations.js';

/** A fresh in-memory PostgreSQL + PostGIS with all migrations applied. Tests only. */
export async function createTestDatabase() {
  const client = new PGlite({ extensions: { postgis } });
  const db = drizzle({ client, relations });
  await migrate(db, { migrationsFolder: `${import.meta.dirname}/../../drizzle` });
  return { db, close: () => client.close() };
}
