import { z } from 'zod';

/** A point as PostGIS stores it (x = longitude, y = latitude). */
export type Point = { x: number; y: number };
/** A point as the API speaks it. */
export type LatLng = { lat: number; lng: number };

export const latLngSchema = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const toLatLng = (p: Point | null): LatLng | null => (p ? { lat: p.y, lng: p.x } : null);

export function toPoint(p: LatLng | null): Point | null;
export function toPoint(p: LatLng | null | undefined): Point | null | undefined;
export function toPoint(p: LatLng | null | undefined): Point | null | undefined {
  return p ? { x: p.lng, y: p.lat } : p;
}

/** Replaces `location` (a PostGIS point) with lat/lng in an API response. */
export const withLatLng = <T extends { location: Point | null }>(row: T) => ({ ...row, location: toLatLng(row.location) });
