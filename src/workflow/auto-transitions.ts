import { deadlineFor, localDate, type WorkCalendar } from './working-days.js';

export interface AutoTransition {
  fromStatusId: string;
  toStatusId: string;
  autoAfterWorkingDays: number;
}

/** The automatic transition out of a status: the one that comes first if several are configured. */
export function autoTransitionFrom(
  statusId: string,
  transitions: readonly AutoTransition[],
): AutoTransition | undefined {
  return transitions
    .filter((t) => t.fromStatusId === statusId)
    .sort((a, b) => a.autoAfterWorkingDays - b.autoAfterWorkingDays)[0];
}

/**
 * Whether a job that entered its status at `enteredAt` is due for an automatic change after
 * `workingDays` working days: from the start of that day in the business calendar on.
 */
export function isAutoTransitionDue(enteredAt: Date, workingDays: number, now: Date, calendar: WorkCalendar): boolean {
  return deadlineFor(workingDays, enteredAt, calendar) <= localDate(now, calendar.timeZone);
}
