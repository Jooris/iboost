import { parseArgs } from 'node:util';
import { PasswordResetService } from '@nestjs/authentication';
import { getDrizzleToken } from '@nestjs/drizzle';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { normalizeEmail } from '../auth/users.repository.js';
import type { Database } from '../db/database.js';
import { users } from '../db/schema.js';

// Creates an ImmoBoost admin and emails the link to choose a password (in development the
// link is printed in the log). For the very first account; after that, admins invite users.
//
//   npm run admin:create -- --email jan@immoboost.be --first-name Jan --last-name Peeters [--locale nl]

const { values } = parseArgs({
  options: {
    email: { type: 'string' },
    'first-name': { type: 'string' },
    'last-name': { type: 'string' },
    locale: { type: 'string', default: 'nl' },
  },
});
const email = values.email && normalizeEmail(values.email);
const locale = values.locale as 'nl' | 'fr' | 'en';
if (!email || !values['first-name'] || !values['last-name'] || !['nl', 'fr', 'en'].includes(locale)) {
  console.error('Usage: npm run admin:create -- --email <email> --first-name <name> --last-name <name> [--locale nl|fr|en]');
  process.exit(1);
}

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['log', 'warn', 'error', 'debug'] });
try {
  const db = app.get<Database>(getDrizzleToken());
  await db.insert(users).values({ email, firstName: values['first-name']!, lastName: values['last-name']!, role: 'ADMIN', locale });
  app.get(PasswordResetService).request(email);
  console.log(`Admin ${email} created; the link to choose a password is on its way.`);
} finally {
  await app.close(); // waits for the link to be sent
}
