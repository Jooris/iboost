import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { createTestApp, sessionCookie, type TestApp } from './support/test-app.js';

describe('Authentication (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
    await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: 'correct horse battery' });
  }, 60_000);
  afterAll(() => t.close());

  it('answers the health check without signing in', async () => {
    await t.http().get('/api/health').expect(200, { status: 'ok' });
  });

  it('refuses protected routes without a session', async () => {
    await t.http().get('/api/auth/me').expect(401);
  });

  it('signs in, knows the user, and signs out', async () => {
    const cookie = await t.signIn('Planner@ImmoBoost.be ', 'correct horse battery');
    const me = await t.http().get('/api/auth/me').set('Cookie', cookie).expect(200);
    expect(me.body).toMatchObject({ email: 'planner@immoboost.be', role: 'PLANNER', immoCompanyId: null });
    expect(me.body).not.toHaveProperty('passwordHash');

    await t.http().post('/api/auth/sign-out').set('Cookie', cookie).expect(204);
    await t.http().get('/api/auth/me').set('Cookie', cookie).expect(401);
  });

  it('answers a wrong password and an unknown email the same way', async () => {
    const wrong = await t.http().post('/api/auth/sign-in').send({ email: 'planner@immoboost.be', password: 'nope' });
    const unknown = await t.http().post('/api/auth/sign-in').send({ email: 'nobody@immoboost.be', password: 'nope' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('refuses a sign-in posted from another site', async () => {
    await t
      .http()
      .post('/api/auth/sign-in')
      .set('Origin', 'https://evil.example')
      .send({ email: 'planner@immoboost.be', password: 'correct horse battery' })
      .expect(403);
  });

  it('lets an invited user set a password from the emailed link', async () => {
    await t.createUser('INSTALLER', { email: 'installer@immoboost.be' });
    await t.http().post('/api/auth/password/forgot').send({ email: 'installer@immoboost.be' }).expect(202);
    // The link is sent after the response (so timing reveals nothing): wait for it.
    await expect.poll(() => t.mails.length, { timeout: 5_000 }).toBeGreaterThan(0);
    const mail = t.mails.at(-1)!;
    expect(mail.to).toBe('installer@immoboost.be');
    expect(mail.subject).toBe('Uw account bij ImmoBoost'); // invitation, in the user's language
    const token = new URL(/https?:\S+/.exec(mail.text)![0]).searchParams.get('token');

    await t.http().post('/api/auth/password/set').send({ token, password: 'short' }).expect(400);
    const res = await t.http().post('/api/auth/password/set').send({ token, password: 'a long new password' }).expect(204);
    await t.http().get('/api/auth/me').set('Cookie', sessionCookie(res.headers['set-cookie'])).expect(200);

    // The link works once.
    await t.http().post('/api/auth/password/set').send({ token, password: 'another long password' }).expect(401);
    await t.signIn('installer@immoboost.be', 'a long new password');
  });

  it('ends the sessions of a deactivated user at once', async () => {
    const user = await t.createUser('PLANNER', { email: 'leaver@immoboost.be', password: 'correct horse battery' });
    const cookie = await t.signIn('leaver@immoboost.be', 'correct horse battery');
    const { eq } = await import('drizzle-orm');
    await t.db.update(s.users).set({ active: false }).where(eq(s.users.id, user.id));
    await t.http().get('/api/auth/me').set('Cookie', cookie).expect(401);
  });
});
