import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { seedDefaults } from '../db/seed/seed-defaults.js';

// Brings a database up to date: applies the migrations in drizzle/ that have not run yet, then
// adds missing default reference data (never changes existing rows). Safe to run on every deploy.
// In development `npm run db:migrate` and `npm run db:seed` do the same with drizzle-kit.
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}
const db = drizzle({ connection: url });
try {
  await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '../../drizzle') });
  console.log('Migrations are up to date.');
  await seedDefaults(db);
  console.log('Default reference data is in place.');
} finally {
  await db.$client.end();
}
