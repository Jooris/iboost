import { useState } from 'react';
import type { Labels } from '../api/types';
import { useI18n } from '../i18n/i18n-context';

/** Form state for an object: the values, and a setter per field. */
export function useFormState<T extends object>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const set = <K extends keyof T>(key: K, value: T[K]) => setValues((v) => ({ ...v, [key]: value }));
  return { values, set, setValues };
}

/** Options from a configurable list, labelled in the current language. */
export function useLabelled() {
  const { label } = useI18n();
  return <T extends { id: string; label: Labels }>(rows: T[]) => rows.map((r) => ({ value: r.id, label: label(r.label) }));
}

export const emptyLabels = (): Labels => ({ nl: '', fr: '', en: '' });
