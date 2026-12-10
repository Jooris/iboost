import { describe, expect, it } from 'vitest';
import { netChanges, type RecordedChange } from './unseen-changes.js';

const at = (hhmm: string) => new Date(`2026-12-14T${hhmm}:00Z`);
let clock = 0;
const change = (kind: RecordedChange['kind'], stop: string, before: [string, number] | null, after: [string, number] | null): RecordedChange => ({
  kind,
  routeStopId: stop,
  projectId: `p-${stop}`,
  jobIds: [`j-${stop}`],
  previousArrival: before && at(before[0]),
  previousPosition: before && before[1],
  plannedArrival: after && at(after[0]),
  position: after && after[1],
  createdAt: new Date(Date.UTC(2026, 11, 10, 8, clock++)),
});
const summary = (list: RecordedChange[]) =>
  netChanges(list).map((c) => `${c.kind} ${c.routeStopId} ${c.previousArrival?.toISOString().slice(11, 16) ?? '-'}→${c.plannedArrival?.toISOString().slice(11, 16) ?? '-'}`);

describe('netChanges', () => {
  it('keeps single changes, in the order of the plan, removed stops last', () => {
    expect(
      summary([
        change('STOP_REMOVED', 'a', ['09:00', 0], null),
        change('STOP_RESCHEDULED', 'b', ['10:00', 1], ['09:00', 0]),
        change('STOP_ADDED', 'c', null, ['10:30', 1]),
      ]),
    ).toEqual(['STOP_RESCHEDULED b 10:00→09:00', 'STOP_ADDED c -→10:30', 'STOP_REMOVED a 09:00→-']);
  });

  it('folds several changes of one stop into one, from what was seen to what is now', () => {
    expect(summary([change('STOP_ADDED', 'a', null, ['10:00', 0]), change('STOP_RESCHEDULED', 'a', ['10:00', 0], ['11:00', 1])])).toEqual(['STOP_ADDED a -→11:00']);
    expect(summary([change('STOP_RESCHEDULED', 'a', ['09:00', 0], ['10:00', 1]), change('STOP_RESCHEDULED', 'a', ['10:00', 1], ['11:00', 2])])).toEqual([
      'STOP_RESCHEDULED a 09:00→11:00',
    ]);
    expect(summary([change('STOP_RESCHEDULED', 'a', ['09:00', 0], ['10:00', 1]), change('STOP_REMOVED', 'a', ['10:00', 1], null)])).toEqual(['STOP_REMOVED a 09:00→-']);
    expect(summary([change('STOP_REMOVED', 'a', ['09:00', 0], null), change('STOP_ADDED', 'a', null, ['13:00', 2])])).toEqual(['STOP_RESCHEDULED a 09:00→13:00']);
  });

  it('drops what cancels out', () => {
    expect(summary([change('STOP_ADDED', 'a', null, ['10:00', 0]), change('STOP_REMOVED', 'a', ['10:00', 0], null)])).toEqual([]);
    expect(summary([change('STOP_RESCHEDULED', 'a', ['09:00', 0], ['10:00', 1]), change('STOP_RESCHEDULED', 'a', ['10:00', 1], ['09:00', 0])])).toEqual([]);
  });

  it('reads the changes in the order they were made, whatever order they come in', () => {
    const added = change('STOP_ADDED', 'a', null, ['10:00', 0]);
    const removed = change('STOP_REMOVED', 'a', ['10:00', 0], null);
    expect(summary([removed, added])).toEqual([]);
  });
});
