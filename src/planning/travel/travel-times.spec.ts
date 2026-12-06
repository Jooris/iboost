import { afterEach, describe, expect, it, vi } from 'vitest';
import { haversineMeters, OsrmTravelTimes, StraightLineTravelTimes } from './travel-times.js';

const points = Array.from({ length: 5 }, (_, i) => ({ lat: 51, lng: 4 + i / 100 }));

describe('OsrmTravelTimes', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks the table in blocks and puts the answers in place', async () => {
    const urls: string[] = [];
    // A fake OSRM: travel time = 100 × |index difference|, distance = 10 × that.
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      const u = new URL(url);
      const coords = u.pathname.split('/').at(-1)!.split(';').map((c) => Math.round((Number(c.split(',')[0]) - 4) * 100));
      const sources = u.searchParams.get('sources')!.split(';').map((i) => coords[Number(i)]);
      const destinations = u.searchParams.get('destinations')!.split(';').map((i) => coords[Number(i)]);
      const durations = sources.map((a) => destinations.map((b) => (a === 4 && b === 0 ? null : 100 * Math.abs(a - b))));
      return Response.json({ code: 'Ok', durations, distances: durations.map((r) => r.map((d) => (d === null ? null : d * 10))) });
    });
    const m = await new OsrmTravelTimes('http://osrm.test/', 4).matrix(points);
    expect(urls).toHaveLength(9); // blocks of 2 sources × 2 destinations over 5 points
    expect(urls[0]).toMatch(/^http:\/\/osrm\.test\/table\/v1\/driving\/4\.000000,51\.000000;4\.010000,51\.000000\?sources=0;1&destinations=0;1&annotations=duration,distance$/);
    expect(m.durations[1][3]).toBe(200);
    expect(m.distances[3][1]).toBe(2000);
    expect(m.durations[4][0]).toBe(Infinity);
  });

  it('reports an unreachable server as unavailable', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed');
    });
    await expect(new OsrmTravelTimes('http://osrm.test').matrix(points)).rejects.toThrow('not reachable');
  });
});

describe('StraightLineTravelTimes', () => {
  it('estimates from the distance as the crow flies', async () => {
    const a = { lat: 51.2194, lng: 4.4025 }; // Antwerp
    const b = { lat: 51.0543, lng: 3.7174 }; // Ghent
    expect(haversineMeters(a, b) / 1000).toBeCloseTo(51, 0);
    const m = await new StraightLineTravelTimes(1.3, 50).matrix([a, b]);
    expect(m.durations[0][1]).toBeCloseTo((51_000 * 1.3) / (50 / 3.6), -2);
    expect(m.durations[1][1]).toBe(0);
  });
});
