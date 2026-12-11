import { eq, inArray } from 'drizzle-orm';
import type { Tx } from '../db/database.js';
import { routeStopJobs, routeStopLoads, routeStops } from '../db/schema.js';
import type { PlannedStop } from './solver/types.js';
import { zonedInstant } from './zoned-time.js';

export interface RouteToWrite {
  dayPlanId: string;
  date: string;
  timeZone: string;
  stops: readonly PlannedStop[];
  /**
   * Per stop, the id of an existing route stop to reuse (it may come from another plan), so a
   * stop keeps its id when it is moved. The caller makes room first: no stop of the plan may
   * still hold a sequence this route writes. Missing: a new stop is inserted.
   */
  reuse?: readonly (string | undefined)[];
}

/**
 * Writes a day's route: its stops in order with planned times and driving from the previous
 * stop, the jobs at each stop and the loads at warehouse stops. Returns the stop ids in order.
 */
export async function writeRoute(tx: Tx, route: RouteToWrite): Promise<string[]> {
  const at = (seconds: number) => zonedInstant(route.date, Math.round(seconds), route.timeZone);
  const reused = (route.reuse ?? []).filter((id): id is string => !!id);
  if (reused.length > 0) {
    await tx.delete(routeStopJobs).where(inArray(routeStopJobs.routeStopId, reused));
    await tx.delete(routeStopLoads).where(inArray(routeStopLoads.routeStopId, reused));
  }

  const ids: string[] = [];
  for (const [sequence, stop] of route.stops.entries()) {
    const values = {
      dayPlanId: route.dayPlanId,
      sequence,
      type: stop.type,
      projectId: stop.projectId ?? null,
      warehouseId: stop.warehouseId ?? null,
      breakId: stop.breakId ?? null,
      plannedArrival: at(stop.arrival),
      plannedDeparture: at(stop.departure),
      driveSecondsFromPrevious: Math.round(stop.driveSeconds),
      distanceMetersFromPrevious: Math.round(stop.distanceMeters),
    };
    const existing = route.reuse?.[sequence];
    let id: string;
    if (existing) {
      await tx.update(routeStops).set(values).where(eq(routeStops.id, existing));
      id = existing;
    } else {
      [{ id }] = await tx.insert(routeStops).values(values).returning({ id: routeStops.id });
    }
    ids.push(id);
    if (stop.jobIds.length > 0) {
      await tx.insert(routeStopJobs).values(stop.jobIds.map((jobId, i) => ({ routeStopId: id, jobId, sequence: i })));
    }
    const loads = Object.entries(stop.loads);
    if (loads.length > 0) {
      await tx.insert(routeStopLoads).values(loads.map(([itemId, quantity]) => ({ routeStopId: id, itemId, quantity })));
    }
  }
  return ids;
}
