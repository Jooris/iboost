import { useCallback, useMemo, useState, type ReactNode } from 'react';
import type { Locale } from '../api/types';
import { browserLocale, I18nContext, type I18n } from './i18n-context';
import { messages } from './messages';

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(browserLocale);
  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    document.documentElement.lang = l;
  }, []);

  const value = useMemo<I18n>(() => {
    const intlLocale = { nl: 'nl-BE', fr: 'fr-BE', en: 'en-GB' }[locale];
    return {
      locale,
      setLocale,
      t: (key, values) => {
        const text = messages[locale][key] ?? messages.en[key] ?? key;
        return values ? text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? `{${k}}`)) : text;
      },
      label: (labels) => (labels ? labels[locale] || labels.nl || labels.en || '' : ''),
      date: (value, options = { weekday: 'short', day: 'numeric', month: 'short' }) => {
        // Plain dates (YYYY-MM-DD) are calendar days, not instants: format them in UTC.
        const d = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : new Date(value);
        const utc = typeof value === 'string' && value.length === 10;
        return new Intl.DateTimeFormat(intlLocale, { ...options, ...(utc && { timeZone: 'UTC' }) }).format(d);
      },
      time: (value) => new Intl.DateTimeFormat(intlLocale, { hour: '2-digit', minute: '2-digit' }).format(new Date(value)),
    };
  }, [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
