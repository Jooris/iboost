import type { DayPlanChange } from './day-plan-changed.event.js';

/** A recorded change (a row of day_plan_changes), with when it was made. */
export type RecordedChange = DayPlanChange & { createdAt: Date };

/**
 * Folds the changes since the installer last looked into one per stop: added then moved is
 * still "added" (at its last time), moved twice is one move from the first time to the last,
 * taken out then put back is a move, and added then taken out again, or moved back to where
 * it was, is nothing at all. Ordered by the stop's place now (removed stops at the end).
 */
export function netChanges<T extends RecordedChange>(changes: readonly T[]): T[] {
  const byStop = new Map<string, T>();
  const sorted = [...changes].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  for (const [i, change] of sorted.entries()) {
    const key = change.routeStopId ?? `change-${i}`;
    const first = byStop.get(key);
    if (!first) {
      byStop.set(key, { ...change });
      continue;
    }
    // From the state the installer saw (first's "before") to the state now (change's "after").
    const seenBefore = first.kind !== 'STOP_ADDED';
    const thereNow = change.kind !== 'STOP_REMOVED';
    if (!seenBefore && !thereNow) {
      byStop.delete(key);
      continue;
    }
    byStop.set(key, {
      ...change,
      kind: !seenBefore ? 'STOP_ADDED' : !thereNow ? 'STOP_REMOVED' : 'STOP_RESCHEDULED',
      previousArrival: first.previousArrival,
      previousPosition: first.previousPosition,
    });
  }
  return [...byStop.values()]
    .filter((c) => c.kind !== 'STOP_RESCHEDULED' || c.previousPosition !== c.position || c.previousArrival?.getTime() !== c.plannedArrival?.getTime())
    .sort((a, b) => (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER));
}
