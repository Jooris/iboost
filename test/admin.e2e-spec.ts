import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './support/test-app.js';

describe('Configuration, companies and users (e2e)', () => {
  let t: TestApp;
  let admin: string, planner: string, installer: string;
  const pw = 'correct horse battery';

  beforeAll(async () => {
    t = await createTestApp();
    await t.createUser('ADMIN', { email: 'admin@immoboost.be', password: pw });
    await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: pw });
    await t.createUser('INSTALLER', { email: 'installer@immoboost.be', password: pw });
    admin = await t.signIn('admin@immoboost.be', pw);
    planner = await t.signIn('planner@immoboost.be', pw);
    installer = await t.signIn('installer@immoboost.be', pw);
  }, 60_000);
  afterAll(() => t.close());

  describe('configuration', () => {
    it('gives every signed-in user the whole configuration', async () => {
      const res = await t.http().get('/api/config').set('Cookie', installer).expect(200);
      expect(res.body.lists['job-statuses']).toHaveLength(9);
      expect(res.body.lists['advertisement-types'].find((a: { code: string }) => a.code === 'BILLBOARD')).toMatchObject({
        stickerApplicable: true,
        label: { nl: 'Werfbord', fr: 'Panneau', en: 'Billboard' },
      });
      expect(res.body.settings.vatPercent).toBe(21);
    });

    it('lets only an admin change it', async () => {
      const body = { code: 'TRAILER', label: { nl: 'Aanhangwagen', fr: 'Remorque', en: 'Trailer' }, stickerApplicable: true };
      await t.http().post('/api/config/lists/advertisement-types').set('Cookie', planner).send(body).expect(403);
      const res = await t.http().post('/api/config/lists/advertisement-types').set('Cookie', admin).send(body).expect(201);
      expect(res.body).toMatchObject({ code: 'TRAILER', stickerApplicable: true, active: true });
      await t.http().post('/api/config/lists/advertisement-types').set('Cookie', admin).send(body).expect(409);
    });

    it('validates per list', async () => {
      await t
        .http()
        .post('/api/config/lists/job-statuses')
        .set('Cookie', admin)
        .send({ code: 'on hold', label: { nl: 'x', fr: 'x', en: 'x' }, phase: 'NOPE' })
        .expect(400);
      await t.http().get('/api/config/lists/unknown-list').set('Cookie', admin).expect(400);
    });

    it('moves the default instead of losing it', async () => {
      const urgencies = (await t.http().get('/api/config/lists/urgencies').set('Cookie', admin)).body as {
        id: string;
        code: string;
        isDefault: boolean;
      }[];
      const normal = urgencies.find((u) => u.code === 'NORMAL')!;
      const high = urgencies.find((u) => u.code === 'HIGH')!;
      await t.http().patch(`/api/config/lists/urgencies/${normal.id}`).set('Cookie', admin).send({ isDefault: false }).expect(409);
      await t.http().patch(`/api/config/lists/urgencies/${high.id}`).set('Cookie', admin).send({ isDefault: true }).expect(200);
      const after = (await t.http().get('/api/config/lists/urgencies').set('Cookie', admin)).body as typeof urgencies;
      expect(after.filter((u) => u.isDefault).map((u) => u.code)).toEqual(['HIGH']);
      await t.http().patch(`/api/config/lists/urgencies/${normal.id}`).set('Cookie', admin).send({ isDefault: true }).expect(200);
    });

    it('makes the first status of a new phase its default', async () => {
      // Rename the default "Requested" status: codes and labels are free.
      const statuses = (await t.http().get('/api/config/lists/job-statuses').set('Cookie', admin)).body as { id: string; code: string }[];
      const requested = statuses.find((s) => s.code === 'REQUESTED')!;
      const res = await t
        .http()
        .patch(`/api/config/lists/job-statuses/${requested.id}`)
        .set('Cookie', admin)
        .send({ label: { nl: 'Nieuw', fr: 'Nouveau', en: 'New' } })
        .expect(200);
      expect(res.body).toMatchObject({ code: 'REQUESTED', isDefaultForPhase: true, label: { en: 'New' } });
    });

    it('refuses to delete what is in use, and the default', async () => {
      const statuses = (await t.http().get('/api/config/lists/job-statuses').set('Cookie', admin)).body as { id: string; code: string }[];
      // VALIDATED is used by transitions; REQUESTED is a default.
      await t.http().delete(`/api/config/lists/job-statuses/${statuses.find((s) => s.code === 'VALIDATED')!.id}`).set('Cookie', admin).expect(409);
      await t.http().delete(`/api/config/lists/job-statuses/${statuses.find((s) => s.code === 'REQUESTED')!.id}`).set('Cookie', admin).expect(409);
    });

    it('changes settings with validation', async () => {
      await t.http().put('/api/config/settings/vatPercent').set('Cookie', admin).send({ value: 'lots' }).expect(400);
      await t.http().put('/api/config/settings/unknown').set('Cookie', admin).send({ value: 1 }).expect(404);
      await t.http().put('/api/config/settings/workingWeekdays').set('Cookie', admin).send({ value: [1, 2, 3, 4, 5, 6] }).expect(200);
      const settings = (await t.http().get('/api/config/settings').set('Cookie', planner)).body;
      expect(settings.workingWeekdays).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('configures automatic transitions', async () => {
      const transitions = (await t.http().get('/api/config/job-status-transitions').set('Cookie', admin)).body as {
        id: string;
        autoAfterWorkingDays: number | null;
      }[];
      const auto = transitions.find((x) => x.autoAfterWorkingDays !== null)!;
      expect(auto.autoAfterWorkingDays).toBe(5);
      const res = await t.http().patch(`/api/config/job-status-transitions/${auto.id}`).set('Cookie', admin).send({ autoAfterWorkingDays: 3 }).expect(200);
      expect(res.body.autoAfterWorkingDays).toBe(3);
    });
  });

  describe('companies and users', () => {
    let companyId: string;
    let immoAdmin: string;

    it('lets an admin create an immo company and invite its admin', async () => {
      const company = await t
        .http()
        .post('/api/immo-companies')
        .set('Cookie', admin)
        .send({ name: 'Immo Zuid', street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' })
        .expect(201);
      companyId = company.body.id;
      const user = await t
        .http()
        .post('/api/users')
        .set('Cookie', admin)
        .send({ email: 'Anna@ImmoZuid.be', firstName: 'Anna', lastName: 'Peeters', role: 'IMMO_ADMIN', immoCompanyId: companyId, locale: 'fr' })
        .expect(201);
      expect(user.body).toMatchObject({ email: 'anna@immozuid.be', hasPassword: false, immoCompanyId: companyId });
      await expect.poll(() => t.mails.find((m) => m.to === 'anna@immozuid.be')?.subject, { timeout: 5000 }).toBe('Votre compte ImmoBoost');
      const mail = t.mails.find((m) => m.to === 'anna@immozuid.be')!;
      const token = new URL(/https?:\S+/.exec(mail.text)![0]).searchParams.get('token');
      await t.http().post('/api/auth/password/set').send({ token, password: pw }).expect(204);
      immoAdmin = await t.signIn('anna@immozuid.be', pw);
    });

    it('refuses an immo user without a company, and duplicate emails', async () => {
      await t.http().post('/api/users').set('Cookie', admin).send({ email: 'x@y.be', firstName: 'X', lastName: 'Y', role: 'IMMO_AGENT' }).expect(400);
      await t
        .http()
        .post('/api/users')
        .set('Cookie', admin)
        .send({ email: 'anna@immozuid.be', firstName: 'A', lastName: 'P', role: 'IMMO_AGENT', immoCompanyId: companyId })
        .expect(409);
    });

    it('lets an immo company admin manage only their own company', async () => {
      const agent = await t
        .http()
        .post('/api/users')
        .set('Cookie', immoAdmin)
        .send({ email: 'bart@immozuid.be', firstName: 'Bart', lastName: 'Claes', role: 'IMMO_AGENT', immoCompanyId: '00000000-0000-4000-8000-000000000000' })
        .expect(201);
      expect(agent.body.immoCompanyId).toBe(companyId); // forced to their own company
      await t.http().post('/api/users').set('Cookie', immoAdmin).send({ email: 'p@x.be', firstName: 'P', lastName: 'X', role: 'PLANNER' }).expect(403);

      const list = (await t.http().get('/api/users').set('Cookie', immoAdmin).expect(200)).body as { email: string }[];
      expect(list.map((u) => u.email).sort()).toEqual(['anna@immozuid.be', 'bart@immozuid.be']);
      const companies = (await t.http().get('/api/immo-companies').set('Cookie', immoAdmin).expect(200)).body;
      expect(companies).toHaveLength(1);

      await t.http().patch(`/api/immo-companies/${companyId}`).set('Cookie', immoAdmin).send({ brandColor: '#aa0000' }).expect(200);
      await t.http().patch(`/api/immo-companies/${companyId}`).set('Cookie', immoAdmin).send({ name: 'Other' }).expect(403);
    });

    it('keeps installers out of user and company data', async () => {
      await t.http().get('/api/users').set('Cookie', installer).expect(403);
      await t.http().get('/api/immo-companies').set('Cookie', installer).expect(403);
    });

    it('signs a deactivated user out everywhere', async () => {
      const users = (await t.http().get('/api/users?role=IMMO_ADMIN').set('Cookie', admin)).body as { id: string }[];
      await t.http().patch(`/api/users/${users[0].id}`).set('Cookie', admin).send({ active: false }).expect(200);
      await t.http().get('/api/auth/me').set('Cookie', immoAdmin).expect(401);
    });
  });
});
