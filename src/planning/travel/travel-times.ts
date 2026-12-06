import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { LatLng } from '../../common/geo.js';

export interface TravelMatrix {
  /** Seconds from point a to point b (Infinity when there is no road). */
  durations: number[][];
  /** Metres from point a to point b. */
  distances: number[][];
}

/** Travel times between points, by road. */
export abstract class TravelTimes {
  abstract matrix(points: LatLng[]): Promise<TravelMatrix>;
}

/**
 * Road travel times from a self-hosted OSRM server (OpenStreetMap data): its table service,
 * asked in blocks so no request goes over the server's table size limit.
 */
export class OsrmTravelTimes extends TravelTimes {
  constructor(
    private readonly baseUrl: string,
    private readonly blockSize = 100,
  ) {
    super();
  }

  async matrix(points: LatLng[]): Promise<TravelMatrix> {
    const n = points.length;
    const durations = Array.from({ length: n }, () => Array.from({ length: n }, () => 0));
    const distances = Array.from({ length: n }, () => Array.from({ length: n }, () => 0));
    const half = Math.max(1, Math.floor(this.blockSize / 2));
    for (let s = 0; s < n; s += half) {
      for (let d = 0; d < n; d += half) {
        const sources = range(s, Math.min(n, s + half));
        const destinations = range(d, Math.min(n, d + half));
        const ids = [...new Set([...sources, ...destinations])];
        const at = new Map(ids.map((id, i) => [id, i]));
        const coordinates = ids.map((i) => `${points[i].lng.toFixed(6)},${points[i].lat.toFixed(6)}`).join(';');
        const url =
          `${this.baseUrl.replace(/\/$/, '')}/table/v1/driving/${coordinates}` +
          `?sources=${sources.map((i) => at.get(i)).join(';')}` +
          `&destinations=${destinations.map((i) => at.get(i)).join(';')}&annotations=duration,distance`;
        const body = await this.fetchTable(url);
        sources.forEach((from, si) =>
          destinations.forEach((to, di) => {
            durations[from][to] = body.durations[si][di] ?? Infinity;
            distances[from][to] = body.distances[si][di] ?? Infinity;
          }),
        );
      }
    }
    return { durations, distances };
  }

  private async fetchTable(url: string): Promise<{ durations: (number | null)[][]; distances: (number | null)[][] }> {
    let response: Response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    } catch (error) {
      throw new ServiceUnavailableException('The route server is not reachable', { cause: error });
    }
    const body = (await response.json().catch(() => null)) as { code?: string; message?: string; durations?: (number | null)[][]; distances?: (number | null)[][] } | null;
    if (!response.ok || body?.code !== 'Ok' || !body.durations || !body.distances) {
      throw new ServiceUnavailableException(`The route server refused the request: ${body?.message ?? response.status}`);
    }
    return { durations: body.durations, distances: body.distances };
  }
}

/**
 * Estimates from straight-line distance, for development and tests without a route server:
 * the distance times a detour factor, at an average speed.
 */
export class StraightLineTravelTimes extends TravelTimes {
  constructor(
    private readonly detourFactor = 1.3,
    private readonly kmPerHour = 50,
  ) {
    super();
  }

  async matrix(points: LatLng[]): Promise<TravelMatrix> {
    const distances = points.map((a) => points.map((b) => Math.round(haversineMeters(a, b) * this.detourFactor)));
    const durations = distances.map((row) => row.map((m) => Math.round(m / ((this.kmPerHour * 1000) / 3600))));
    return { durations, distances };
  }
}

export function haversineMeters(a: LatLng, b: LatLng) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

/** OSRM when OSRM_URL is set; otherwise straight-line estimates (with a warning). */
export const travelTimesProvider = {
  provide: TravelTimes,
  inject: [ConfigService],
  useFactory: (config: ConfigService): TravelTimes => {
    const url = config.get<string>('OSRM_URL');
    if (url) return new OsrmTravelTimes(url);
    new Logger('Planning').warn('OSRM_URL is not set: travel times are straight-line estimates');
    return new StraightLineTravelTimes();
  },
};

