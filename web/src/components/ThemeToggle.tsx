import { useI18n } from '../i18n/i18n-context';
import { useTheme, type Theme } from '../theme';

/** Switches between light and dark. It names the theme it switches to. */
export function ThemeToggle({ className }: { className?: string }) {
  const { t } = useI18n();
  const { theme, toggle } = useTheme();
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  return (
    <button type="button" className={`btn btn-ghost small theme-toggle ${className ?? ''}`} onClick={toggle} title={t('theme.toggle')}>
      <span aria-hidden="true">{next === 'light' ? '☀' : '☾'}</span>
      {t(next === 'light' ? 'theme.light' : 'theme.dark')}
    </button>
  );
}
