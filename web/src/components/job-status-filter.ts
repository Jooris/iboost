import type { ConfigRow, JobPhase } from '../api/types';

/** The phases of a job, in the order they happen. */
export const JOB_PHASES: JobPhase[] = ['REQUESTED', 'PLANNED', 'IN_PROGRESS', 'WORK_DONE', 'ACCEPTED', 'INVOICED', 'CANCELLED'];

/** Quick choices: each selects every active status of these phases. */
export const PRESETS = {
  open: ['REQUESTED', 'PLANNED', 'IN_PROGRESS'],
  toPlan: ['REQUESTED'],
  review: ['WORK_DONE'],
  toInvoice: ['ACCEPTED'],
} satisfies Record<string, JobPhase[]>;
export type Preset = keyof typeof PRESETS;
export const DEFAULT_PRESET: Preset = 'open';

/** Where the last choice is kept, for when the list is opened without ?status=. */
export const STATUS_FILTER_KEY = 'jobs.statusFilter';

/** Active statuses grouped per phase, phases in order, statuses by sortOrder; empty phases left out. */
export function groupByPhase(statuses: ConfigRow[]): { phase: JobPhase; statuses: ConfigRow[] }[] {
  return JOB_PHASES.map((phase) => ({
    phase,
    statuses: statuses.filter((s) => s.active && s.phase === phase).sort((a, b) => a.sortOrder - b.sortOrder),
  })).filter((g) => g.statuses.length > 0);
}

/** The ids of the active statuses a quick choice stands for. */
export function presetIds(statuses: ConfigRow[], preset: Preset): string[] {
  const phases: string[] = PRESETS[preset];
  return statuses.filter((s) => s.active && phases.includes(s.phase ?? '')).map((s) => s.id);
}

/** The quick choice that selects exactly `selected`, if any. */
export function matchingPreset(statuses: ConfigRow[], selected: string[]): Preset | undefined {
  const chosen = new Set(selected);
  return (Object.keys(PRESETS) as Preset[]).find((p) => {
    const ids = presetIds(statuses, p);
    return ids.length > 0 && ids.length === chosen.size && ids.every((id) => chosen.has(id));
  });
}

/** `a,b,c` → ids; an empty value is an empty choice. */
export function parseIds(value: string): string[] {
  return value.split(',').filter(Boolean);
}

export function readStoredFilter(): string | null {
  try {
    return localStorage.getItem(STATUS_FILTER_KEY);
  } catch {
    return null;
  }
}

export function storeFilter(value: string) {
  try {
    localStorage.setItem(STATUS_FILTER_KEY, value);
  } catch {
    // Private mode: the address still holds the choice.
  }
}
