import { createContext, useContext } from 'react';
import type { Labels, Locale } from '../api/types';
import type { MessageKey } from './messages';

export const LOCALES: Locale[] = ['nl', 'fr', 'en'];

/** The browser's language when it is one of ours; Dutch otherwise. */
export function browserLocale(): Locale {
  const lang = (navigator.language || 'nl').slice(0, 2) as Locale;
  return LOCALES.includes(lang) ? lang : 'nl';
}

export interface I18n {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  /** A UI text, with {placeholders} filled in. */
  t: (key: MessageKey, values?: Record<string, string | number>) => string;
  /** A label from the database (types, statuses, …) in the current language. */
  label: (labels: Labels | undefined | null) => string;
  date: (value: string | Date, options?: Intl.DateTimeFormatOptions) => string;
  time: (value: string | Date) => string;
}

export const I18nContext = createContext<I18n | null>(null);

export function useI18n(): I18n {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n outside I18nProvider');
  return context;
}
