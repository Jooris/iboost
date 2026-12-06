import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './support/test-app.js';

describe('Address search (e2e)', () => {
  let t: TestApp;
  const pw = 'correct horse battery';
  let installer: string;
  const kerkstraat = { label: 'Kerkstraat 12, 9000 Gent', street: 'Kerkstraat', houseNumber: '12', postalCode: '9000', city: 'Gent', location: { lat: 51.05, lng: 3.71 } };

  beforeAll(async () => {
    t = await createTestApp();
    await t.createUser('INSTALLER', { email: 'i1@immoboost.be', password: pw });
    installer = await t.signIn('i1@immoboost.be', pw);
    t.geocoder.results = [kerkstraat];
  }, 60_000);

  afterAll(() => t.close());

  it('is only for signed-in users', async () => {
    await t.http().get('/api/geocoding/status').expect(401);
    await t.http().get('/api/geocoding/search?q=kerkstraat').expect(401);
  });

  it('says whether address search is set up', async () => {
    const res = await t.http().get('/api/geocoding/status').set('Cookie', installer).expect(200);
    expect(res.body).toEqual({ available: true });
  });

  it('suggests addresses in the user’s language unless another is asked', async () => {
    const res = await t.http().get('/api/geocoding/search?q=kerkstraat 12').set('Cookie', installer).expect(200);
    expect(res.body).toEqual([kerkstraat]);
    await t.http().get('/api/geocoding/search?q=rue haute&lang=fr&limit=3&lat=50.84&lng=4.35').set('Cookie', installer).expect(200);

    expect(t.geocoder.searches.slice(-2)).toEqual([
      { query: 'kerkstraat 12', options: { locale: 'nl', limit: 6, near: undefined } },
      { query: 'rue haute', options: { locale: 'fr', limit: 3, near: { lat: 50.84, lng: 4.35 } } },
    ]);
  });

  it('refuses searches too short to be useful', async () => {
    await t.http().get('/api/geocoding/search?q=ke').set('Cookie', installer).expect(400);
    await t.http().get('/api/geocoding/search?q=kerk&limit=50').set('Cookie', installer).expect(400);
  });
});
