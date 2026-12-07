import { useSyncExternalStore } from 'react';

/**
 * Light or dark. The user's choice is kept in localStorage; without one, the theme follows
 * the system (prefers-color-scheme) and changes along with it.
 * The resolved theme is set as <html data-theme="…">, which styles.css reads.
 */
export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'immoboost.theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';
/** The browser bar colour (PWA), per theme: the sidebar colour. */
const THEME_COLOR: Record<Theme, string> = { light: '#ffffff', dark: '#15181b' };

const listeners = new Set<() => void>();

function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function systemTheme(): Theme {
  return typeof matchMedia === 'function' && matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
}

/** The theme in use: the stored choice, or the system's. */
export function currentTheme(): Theme {
  return storedTheme() ?? systemTheme();
}

/** Puts the current theme on <html>. Call once before the first render, so nothing flashes. */
export function applyTheme(theme: Theme = currentTheme()) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
}

/** Chooses a theme and remembers it; `null` forgets the choice and follows the system again. */
export function setTheme(theme: Theme | null) {
  try {
    if (theme) localStorage.setItem(THEME_STORAGE_KEY, theme);
    else localStorage.removeItem(THEME_STORAGE_KEY);
  } catch {
    // Private mode or storage full: the choice holds until the page reloads.
  }
  applyTheme(theme ?? currentTheme());
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const media = typeof matchMedia === 'function' ? matchMedia(DARK_QUERY) : null;
  const onSystemChange = () => {
    if (storedTheme()) return;
    applyTheme();
    listener();
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key !== THEME_STORAGE_KEY) return;
    applyTheme();
    listener();
  };
  media?.addEventListener('change', onSystemChange);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    media?.removeEventListener('change', onSystemChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** The theme in use, and a way to change it. */
export function useTheme(): { theme: Theme; setTheme: (theme: Theme | null) => void; toggle: () => void } {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => 'light' as Theme);
  return { theme, setTheme, toggle: () => setTheme(theme === 'dark' ? 'light' : 'dark') };
}
