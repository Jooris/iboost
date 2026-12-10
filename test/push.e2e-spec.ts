import { EventEmitter2 } from '@nestjs/event-emitter';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as s from '../src/db/schema.js';
import { DayPlanChanged, DayPlanPublished, type DayPlanChange } from '../src/planning/day-plan-changed.event.js';
import { addDays } from '../src/planning/zoned-time.js';
import { localDate } from '../src/workflow/working-days.js';
import { createTestApp, type TestApp } from './support/test-app.js';

// web-push is replaced: sent messages are recorded, and an endpoint can be made to answer an error.
const push = vi.hoisted(() => {
  class WebPushError extends Error {
    constructor(
      message: string,
      readonly statusCode: number,
    ) {
      super(message);
    }
  }
  return { WebPushError, sent: [] as { endpoint: string; message: Record<string, unknown> }[], failWith: new Map<string, number>() };
});
vi.mock('web-push', () => ({
  WebPushError: push.WebPushError,
  setVapidDetails: () => undefined,
  sendNotification: (subscription: { endpoint: string }, payload: string) => {
    const status = push.failWith.get(subscription.endpoint);
    if (status) return Promise.reject(new push.WebPushError('Push service error', status));
    push.sent.push({ endpoint: subscription.endpoint, message: JSON.parse(payload) as Record<string, unknown> });
    return Promise.resolve({ statusCode: 201, body: '', headers: {} });
  },
}));

describe('Push notifications (e2e)', () => {
  let t: TestApp;
  const pw = 'correct horse battery';
  let ann: string, bob: string, annId: string, plannerId: string;
  const today = localDate(new Date(), 'Europe/Brussels');
  const later = addDays(today, 10);
  const endpoint = (name: string) => `https://push.example.test/send/${name}`;
  const subscription = (name: string, auth = 'auth-secret') => ({ endpoint: endpoint(name), expirationTime: null, keys: { p256dh: 'BPublicKeyOfTheBrowser', auth } });
  const rowsOf = (userId: string) => t.db.select().from(s.pushSubscriptions).where(eq(s.pushSubscriptions.userId, userId));
  const change = (kind: DayPlanChange['kind'], routeStopId: string): DayPlanChange => ({
    kind,
    routeStopId,
    projectId: null,
    jobIds: [],
    previousArrival: null,
    plannedArrival: null,
    previousPosition: kind === 'STOP_ADDED' ? null : 0,
    position: kind === 'STOP_REMOVED' ? null : 1,
  });
  const emit = (date: string, changes: DayPlanChange[]) => t.app.get(EventEmitter2).emit(DayPlanChanged.event, new DayPlanChanged(null, annId, date, changes, plannerId));
  const setBundleSeconds = (value: number) => t.db.update(s.settings).set({ value }).where(eq(s.settings.key, 'pushBundleSeconds'));

  beforeAll(async () => {
    process.env.VAPID_PUBLIC_KEY = 'test-public-key';
    process.env.VAPID_PRIVATE_KEY = 'test-private-key';
    process.env.VAPID_SUBJECT = 'mailto:planning@immoboost.be';
    t = await createTestApp();
    annId = (await t.createUser('INSTALLER', { email: 'ann@immoboost.be', password: pw })).id;
    await t.createUser('INSTALLER', { email: 'bob@immoboost.be', password: pw });
    plannerId = (await t.createUser('PLANNER', { email: 'planner@immoboost.be' })).id;
    [ann, bob] = await Promise.all(['ann@immoboost.be', 'bob@immoboost.be'].map((e) => t.signIn(e, pw)));
  }, 60_000);
  afterAll(async () => {
    await t.close();
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
  });
  beforeEach(async () => {
    push.sent.length = 0;
    push.failWith.clear();
    await t.db.delete(s.pushSubscriptions);
  });

  it('subscribes a browser, refreshes it, and unsubscribes it', async () => {
    await t.http().get('/api/push/public-key').expect(401);
    expect((await t.http().get('/api/push/public-key').set('Cookie', ann).expect(200)).body).toEqual({ publicKey: 'test-public-key' });

    await t.http().post('/api/push/subscriptions').set('Cookie', ann).send({ endpoint: 'not a url', keys: { p256dh: 'x', auth: 'y' } }).expect(400);
    await t.http().post('/api/push/subscriptions').set('Cookie', ann).set('User-Agent', 'Phone/1.0').send(subscription('ann-phone')).expect(204);
    await t.http().post('/api/push/subscriptions').set('Cookie', ann).send(subscription('ann-phone', 'new-auth')).expect(204);
    const [row, ...more] = await rowsOf(annId);
    expect(more).toEqual([]);
    expect(row).toMatchObject({ kind: 'webpush', endpoint: endpoint('ann-phone'), p256dh: 'BPublicKeyOfTheBrowser', auth: 'new-auth', lastUsedAt: null });

    await t.http().delete('/api/push/subscriptions').set('Cookie', ann).send({ endpoint: endpoint('ann-phone') }).expect(204);
    expect(await rowsOf(annId)).toEqual([]);
  });

  it("won't let a user remove someone else's subscription", async () => {
    await t.http().post('/api/push/subscriptions').set('Cookie', ann).send(subscription('ann-phone')).expect(204);
    await t.http().delete('/api/push/subscriptions').set('Cookie', bob).send({ endpoint: endpoint('ann-phone') }).expect(404);
    expect(await rowsOf(annId)).toHaveLength(1);
  });

  it('bundles changes to a later day into one notification, once the plans stop changing', async () => {
    await setBundleSeconds(1);
    await t.http().post('/api/push/subscriptions').set('Cookie', ann).send(subscription('ann-phone')).expect(204);

    // A planner at work: a stop added, one moved, and one added and taken out again.
    emit(later, [change('STOP_ADDED', 'stop-a')]);
    emit(later, [change('STOP_RESCHEDULED', 'stop-b')]);
    emit(later, [change('STOP_ADDED', 'stop-c')]);
    emit(later, [change('STOP_REMOVED', 'stop-c')]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(push.sent).toEqual([]);

    await vi.waitFor(() => expect(push.sent).toHaveLength(1), { timeout: 10_000 });
    const [, month, day] = later.split('-');
    expect(push.sent[0]).toEqual({
      endpoint: endpoint('ann-phone'),
      message: {
        title: 'Planning gewijzigd',
        body: expect.stringMatching(new RegExp(`^[A-Z][a-z]+dag ${day}/${month}: 1 stop erbij, 1 verschoven$`)),
        tag: `day-plan-${later}`,
        data: { url: `/my-day?date=${later}` },
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(push.sent).toHaveLength(1);
    expect((await rowsOf(annId))[0].lastUsedAt).toBeInstanceOf(Date);
  });

  it('sends a change to today at once, in the installer’s language', async () => {
    await setBundleSeconds(600);
    await t.db.update(s.users).set({ locale: 'fr' }).where(eq(s.users.id, annId));
    await t.http().post('/api/push/subscriptions').set('Cookie', ann).send(subscription('ann-phone')).expect(204);
    emit(today, [change('STOP_REMOVED', 'stop-a'), change('STOP_REMOVED', 'stop-b')]);
    // Well before the ten minutes of bundling.
    await vi.waitFor(() => expect(push.sent).toHaveLength(1), { timeout: 10_000 });
    expect(push.sent[0].message).toMatchObject({ title: 'Planning modifié', body: expect.stringMatching(/: 2 arrêts en moins$/) });
    await t.db.update(s.users).set({ locale: 'nl' }).where(eq(s.users.id, annId));
  });

  it('tells the installer a plan was published', async () => {
    await setBundleSeconds(0);
    await t.http().post('/api/push/subscriptions').set('Cookie', ann).send(subscription('ann-phone')).expect(204);
    t.app.get(EventEmitter2).emit(DayPlanPublished.event, new DayPlanPublished('plan-id', annId, later, plannerId));
    await vi.waitFor(() => expect(push.sent).toHaveLength(1), { timeout: 10_000 });
    expect(push.sent[0].message).toMatchObject({ title: 'Nieuwe planning', body: expect.stringMatching(/^Je planning voor [a-z]+dag \d\d\/\d\d staat klaar$/) });
  });

  it('removes a subscription the push service says is gone, and keeps the others', async () => {
    await setBundleSeconds(0);
    await t.http().post('/api/push/subscriptions').set('Cookie', ann).send(subscription('ann-old-phone')).expect(204);
    await t.http().post('/api/push/subscriptions').set('Cookie', ann).send(subscription('ann-phone')).expect(204);
    push.failWith.set(endpoint('ann-old-phone'), 410);
    emit(later, [change('STOP_ADDED', 'stop-a')]);
    await vi.waitFor(async () => expect((await rowsOf(annId)).map((r) => r.endpoint)).toEqual([endpoint('ann-phone')]), { timeout: 10_000 });
    expect(push.sent.map((m) => m.endpoint)).toEqual([endpoint('ann-phone')]);
  });

  it('keeps a subscription after another error, and the planning never notices', async () => {
    await setBundleSeconds(0);
    await t.http().post('/api/push/subscriptions').set('Cookie', ann).send(subscription('ann-phone')).expect(204);
    push.failWith.set(endpoint('ann-phone'), 500);
    expect(() => emit(later, [change('STOP_ADDED', 'stop-a')])).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await rowsOf(annId)).toHaveLength(1);
  });
});
