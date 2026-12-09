import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider';
import { ThemeToggle } from '../components/ThemeToggle';
import { applyTheme, currentTheme, THEME_STORAGE_KEY } from '../theme';

/** Pretends the system prefers dark (or light), with a way to change it later. */
function systemPrefers(dark: boolean) {
  const listeners = new Set<() => void>();
  const query = { matches: dark, addEventListener: (_: string, l: () => void) => listeners.add(l), removeEventListener: (_: string, l: () => void) => listeners.delete(l) };
  vi.stubGlobal('matchMedia', () => query);
  return (next: boolean) => {
    query.matches = next;
    listeners.forEach((l) => l());
  };
}

describe('theme', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.theme;
  });

  it('follows the system when nothing was chosen', () => {
    systemPrefers(true);
    applyTheme();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('is light without matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(currentTheme()).toBe('light');
  });

  it('remembers the choice of the toggle, over the system', async () => {
    systemPrefers(true);
    applyTheme();
    render(
      <I18nProvider>
        <ThemeToggle />
      </I18nProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: /Lichte versie/ }));

    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(screen.getByRole('button', { name: /Donkere versie/ })).toBeInTheDocument();
  });

  it('changes along with the system until the user chooses', async () => {
    const change = systemPrefers(false);
    applyTheme();
    render(
      <I18nProvider>
        <ThemeToggle />
      </I18nProvider>,
    );
    expect(screen.getByRole('button', { name: /Donkere versie/ })).toBeInTheDocument();

    change(true);

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(await screen.findByRole('button', { name: /Lichte versie/ })).toBeInTheDocument();
  });
});
