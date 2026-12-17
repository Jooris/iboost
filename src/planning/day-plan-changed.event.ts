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
 * and emits this. The push notification (src/notifications) hooks in here with
 * `@OnEvent(DayPlanChanged.event)`.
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

/**
 * Emitted (after the transaction commits) when the planner published a day plan: the installer
 * has a new plan for that day. Publishing again after taking the plan back emits it again.
 */
export class DayPlanPublished {
  static readonly event = 'day-plan.published';

  constructor(
    readonly dayPlanId: string,
    readonly installerId: string,
    readonly date: string,
    /** Null when the nightly job published it. */
    readonly publishedById: string | null,
  ) {}
}

/**
 * Emitted (after the transaction commits) when an installer closed their working day: work still
 * open went back to be planned. The planner is told to review the installer's next day plan.
 */
export class DayPlanClosed {
  static readonly event = 'day-plan.closed';

  constructor(
    readonly dayPlanId: string,
    readonly installerId: string,
    readonly date: string,
    /** Jobs that were still open and went back to be planned. */
    readonly openJobIds: readonly string[],
    /** The installer's next day plan (or next working day) the planner should review. */
    readonly reviewDate: string,
    /** Null when the nightly job closed it. */
    readonly closedById: string | null,
  ) {}
}
