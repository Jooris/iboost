import { drizzle } from 'drizzle-orm/node-postgres';
import { seedDefaults } from './seed-defaults.js';

// Run with `npm run db:seed` after `npm run db:migrate`.
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}
const db = drizzle({ connection: url });
try {
  await seedDefaults(db);
  console.log('Default reference data is in place.');
} finally {
  await db.$client.end();
}
