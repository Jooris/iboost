import type { DayPlan, LatLng } from '../api/types';

export interface MapMarker {
  position: LatLng;
  label?: string;
  kind?: 'job' | 'home' | 'warehouse' | 'pin';
  /** Reported by MapView's onMarkerClick. */
  id?: string;
  /** Drawn larger and outlined: the one picked in a list next to the map. */
  selected?: boolean;
  /** Shown on hover. */
  title?: string;
}

/** A link that opens turn-by-turn navigation on the phone. */
export const navigationUrl = (p: LatLng) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;

/** The same, in Waze. */
export const wazeUrl = (p: LatLng) => `https://waze.com/ul?ll=${p.lat},${p.lng}&navigate=yes`;

const samePlace = (a: LatLng, b: LatLng) => a.lat === b.lat && a.lng === b.lng;

/**
 * Map markers and route line of a day plan: jobs numbered in order, warehouses "W", and the
 * installer's home "H", where the day starts and ends (one marker when both are the same place).
 */
export function planGeometry(plan: DayPlan): { markers: MapMarker[]; route: LatLng[] } {
  const markers: MapMarker[] = [];
  const route: LatLng[] = [];
  let n = 0;
  for (const stop of plan.stops) {
    const atHome = stop.type === 'START' || stop.type === 'END';
    const p = atHome ? (plan.home ?? stop.warehouse?.location) : (stop.project?.location ?? stop.warehouse?.location);
    if (!p) continue;
    route.push(p);
    if (stop.type === 'JOB') markers.push({ position: p, kind: 'job', label: String(++n) });
    else if (!atHome) markers.push({ position: p, kind: 'warehouse', label: 'W' });
    else if (!markers.some((m) => m.kind === 'home' && samePlace(m.position, p))) markers.push({ position: p, kind: 'home', label: 'H' });
  }
  return { markers, route };
}
