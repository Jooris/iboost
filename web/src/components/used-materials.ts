import type { JobItemLine } from '../api/types';

/** One line of the installer's checklist when finishing a job. */
export interface UsedLine {
  itemId: string;
  sku: string;
  name: string;
  direction: 'OUT' | 'IN';
  /** What the plan said; 0 for a material the installer added. */
  planned: number;
  /** What the installer says they used or brought back (when checked). */
  quantity: number;
  /** Unchecked: not used, sent as 0. */
  checked: boolean;
}

/** What the API takes with the status change: every line, an unchecked one as 0. */
export type UsedItem = { itemId: string; direction: 'OUT' | 'IN'; quantity: number };

/** The materials of a job (tools don't count: they stay in the van). */
export const materialsOf = (items: JobItemLine[]) => items.filter((i) => i.kind === 'MATERIAL');

/** The checklist filled in with the plan, or with what the installer confirmed before (work redone). */
export function planDraft(items: JobItemLine[]): UsedLine[] {
  return materialsOf(items).map((i) => {
    const used = i.usedQuantity ?? i.quantity;
    return { itemId: i.itemId, sku: i.sku, name: i.name, direction: i.direction, planned: i.quantity, quantity: used > 0 ? used : i.quantity || 1, checked: used > 0 };
  });
}

export const usedQuantity = (l: UsedLine) => (l.checked ? l.quantity : 0);

export const usedItems = (lines: UsedLine[]): UsedItem[] => lines.map((l) => ({ itemId: l.itemId, direction: l.direction, quantity: usedQuantity(l) }));

/** Where the checklist is kept until the installer confirms, so closing the dialog by accident loses nothing. */
const storageKey = (jobId: string) => `used-items:${jobId}`;

export function loadDraft(jobId: string): UsedLine[] | null {
  try {
    const raw = sessionStorage.getItem(storageKey(jobId));
    return raw ? (JSON.parse(raw) as UsedLine[]) : null;
  } catch {
    return null;
  }
}

export function saveDraft(jobId: string, lines: UsedLine[]) {
  try {
    sessionStorage.setItem(storageKey(jobId), JSON.stringify(lines));
  } catch {
    // Private mode or full: the checklist still works, it just isn't kept.
  }
}

export function clearDraft(jobId: string) {
  try {
    sessionStorage.removeItem(storageKey(jobId));
  } catch {
    // Nothing kept, nothing to clear.
  }
}

/** The confirmed lines that differ from the plan. */
export const deviations = (items: JobItemLine[]) => items.filter((i) => i.usedQuantity != null && i.usedQuantity !== i.quantity);

/** "Betonblok 4 → 3", a line of a deviation. */
export const deviationText = (i: { name: string; quantity: number; usedQuantity?: number | null }) => `${i.name} ${formatQuantity(i.quantity)} → ${formatQuantity(i.usedQuantity ?? 0)}`;

export const formatQuantity = (n: number) => String(Math.round(n * 100) / 100);
