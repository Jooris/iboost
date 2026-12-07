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

/** Map markers and route line of a day plan. */
export function planGeometry(plan: DayPlan): { markers: MapMarker[]; route: LatLng[] } {
  const markers: MapMarker[] = [];
  const route: LatLng[] = [];
  let n = 0;
  for (const stop of plan.stops) {
    const p = stop.project?.location ?? stop.warehouse?.location;
    if (p) {
      route.push(p);
      if (stop.type === 'JOB') markers.push({ position: p, kind: 'job', label: String(++n) });
      else markers.push({ position: p, kind: 'warehouse', label: 'W' });
    }
  }
  return { markers, route };
}
