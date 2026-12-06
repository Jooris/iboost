import type { PgAsyncDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { relations } from './relations.js';

/** The injected database: node-postgres in the app, PGlite in tests. */
export type Database = PgAsyncDatabase<PgQueryResultHKT, typeof relations>;
/** The transaction handle passed to db.transaction() callbacks. */
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
