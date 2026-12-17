import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { getDrizzleToken } from '@nestjs/drizzle';
import { InMemoryMailTransport, MailTransport } from '@nestjs/mail';
import { InMemoryDisk, STORAGE_MODULE_OPTIONS } from '@nestjs/storage';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { configureApp } from '../../src/app.setup.js';
import type { Actor } from '../../src/auth/actor.js';
import type { Database } from '../../src/db/database.js';
import * as s from '../../src/db/schema.js';
import { seedDefaults } from '../../src/db/seed/seed-defaults.js';
import { createTestDatabase } from '../../src/db/test-database.testing.js';
import { Geocoder, type AddressSuggestion, type SearchOptions } from '../../src/geocoding/geocoder.js';

process.env.APP_URL = 'http://app.test';

/** The whole app on a fresh PGlite database with the default reference data. */
/** Answers address searches from a fixed list; records what was asked. */
export class FakeGeocoder extends Geocoder {
  available = true;
  readonly searches: { query: string; options: SearchOptions }[] = [];
  results: AddressSuggestion[] = [];

  search(query: string, options: SearchOptions): Promise<AddressSuggestion[]> {
    this.searches.push({ query, options });
    return Promise.resolve(this.results);
  }
}

export async function createTestApp() {
  // Imported after APP_URL is set: AppModule reads the environment when it loads.
  const { AppModule } = await import('../../src/app.module.js');
  const database = await createTestDatabase();
  await seedDefaults(database.db);
  const db = database.db as unknown as Database;
  const mailbox = new InMemoryMailTransport();
  const photos = new InMemoryDisk();
  const statements = new InMemoryDisk();
  const hasher = new PasswordHasher({ logN: 10 });
  const geocoder = new FakeGeocoder();

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(getDrizzleToken())
    .useValue(db)
    .overrideProvider(MailTransport)
    .useValue(mailbox)
    .overrideProvider(STORAGE_MODULE_OPTIONS)
    .useValue({ default: 'photos', disks: { photos, statements } })
    .overrideProvider(PasswordHasher)
    .useValue(hasher)
    .overrideProvider(Geocoder)
    .useValue(geocoder)
    .compile();
  const app = configureApp(moduleRef.createNestApplication()) as INestApplication<App>;
  await app.init();
  const http = () => request(app.getHttpServer());

  /** Creates a user; with a password, it can sign in. */
  const createUser = async (
    role: Actor['role'],
    opts: { email: string; immoCompanyId?: string; password?: string },
  ): Promise<Actor> => {
    const [u] = await db
      .insert(s.users)
      .values({
        email: opts.email,
        firstName: 'Test',
        lastName: role,
        role,
        immoCompanyId: opts.immoCompanyId ?? null,
        passwordHash: opts.password ? await hasher.hash(opts.password) : null,
      })
      .returning();
    return { id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, role, locale: u.locale, immoCompanyId: u.immoCompanyId };
  };

  /** Signs in and returns the Cookie header for later requests. */
  const signIn = async (email: string, password: string): Promise<string> => {
    const res = await http().post('/api/auth/sign-in').send({ email, password }).expect(200);
    return sessionCookie(res.headers['set-cookie']);
  };

  const billboards = new Map<string, string>();
  /** A generic billboard of the company (made once): every new advertisement needs one. */
  const billboard = async (immoCompanyId: string): Promise<string> => {
    let id = billboards.get(immoCompanyId);
    if (!id) {
      [{ id }] = await db
        .insert(s.items)
        .values({ sku: `BB-${immoCompanyId}`, name: 'Billboard', kind: 'MATERIAL', isBillboard: true, immoCompanyId, widthCm: 120, heightCm: 80 })
        .returning({ id: s.items.id });
      billboards.set(immoCompanyId, id);
    }
    return id;
  };

  return {
    app,
    db,
    billboard,
    /** The photo storage, in memory. */
    photos,
    /** Bank statements: the CODA inbox, in memory. */
    statements,
    /** The address search, answering from `geocoder.results`. */
    geocoder,
    /** Sent mail, oldest first. */
    get mails() {
      return mailbox.mails.map((m) => ({ to: m.to[0].address, subject: m.subject, text: m.text ?? '', attachments: m.attachments.map((a) => a.filename ?? '') }));
    },
    http,
    createUser,
    signIn,
    close: async () => {
      await app.close();
      await database.close();
    },
  };
}

/** The `name=value` part of the session cookie from Set-Cookie headers. */
export function sessionCookie(setCookie: string | string[] | undefined): string {
  const cookies = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const sid = cookies.find((c) => /^(__Host-)?sid=/.test(c));
  if (!sid) throw new Error(`No session cookie in ${JSON.stringify(cookies)}`);
  return sid.split(';')[0];
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;
