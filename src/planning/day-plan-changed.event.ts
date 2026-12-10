/** One change to a published day plan, as stored in day_plan_changes. */
export interface DayPlanChange {
  kind: 'STOP_ADDED' | 'STOP_REMOVED' | 'STOP_RESCHEDULED';
  routeStopId: string | null;
  projectId: string | null;
  jobIds: string[];
  previousArrival: Date | null;
  plannedArrival: Date | null;
  previousPosition: number | null;
  position: number | null;
}

/**
 * Emitted (after the transaction commits) when the planner changed a published day plan by
 * hand. This is the one place "the plan changed" comes from: PlanEditsService records the
 * changes (day_plan_changes, which the in-app notice reads against day_plans.installer_seen_at)
 * and emits this. A push notification hooks in here with `@OnEvent(DayPlanChanged.event)`.
 */
export class DayPlanChanged {
  static readonly event = 'day-plan.changed';

  constructor(
    /** Null when the plan was removed: its last stop was taken out. */
    readonly dayPlanId: string | null,
    readonly installerId: string,
    readonly date: string,
    readonly changes: readonly DayPlanChange[],
    readonly changedById: string,
  ) {}
}
