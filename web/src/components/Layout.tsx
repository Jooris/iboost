import { NavLink, Outlet, useNavigate } from 'react-router';
import type { Locale } from '../api/types';
import { useAuth, useUser } from '../auth/auth-context';
import { isImmo } from '../auth/roles';
import { adminSectionsFor } from '../pages/admin/admin-shared';
import { useI18n } from '../i18n/i18n-context';
import type { MessageKey } from '../i18n/messages';
import { ThemeToggle } from './ThemeToggle';

export function Layout() {
  const user = useUser();
  const { signOut } = useAuth();
  const { t, locale, setLocale } = useI18n();
  const navigate = useNavigate();

  const links: [string, MessageKey][] = isImmo(user.role)
    ? [['/projects', 'nav.projects']]
    : user.role === 'INSTALLER'
      ? [['/my-day', 'nav.myDay']]
      : [
          ['/planning', 'nav.planning'],
          ['/jobs', 'nav.jobs'],
          ['/projects', 'nav.projects'],
        ];
  if (adminSectionsFor(user.role).length > 0) links.push(['/admin', 'nav.admin']);

  return (
    <div className="shell">
      <header className="topbar">
        <NavLink to="/" className="brand">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          <span>ImmoBoost</span>
        </NavLink>
        <nav className="nav">
          {links.map(([to, key]) => (
            <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : undefined)}>
              {t(key)}
            </NavLink>
          ))}
        </nav>
        <div className="topbar-end">
          {/* For now in the top bar; step 2 of the rebuild moves it to the sidebar. */}
          <ThemeToggle />
          <select aria-label={t('common.language')} value={locale} onChange={(e) => setLocale(e.target.value as Locale)} className="locale">
            <option value="nl">NL</option>
            <option value="fr">FR</option>
            <option value="en">EN</option>
          </select>
          <span className="user-name">{user.firstName}</span>
          <button
            type="button"
            className="btn btn-link"
            onClick={async () => {
              await signOut();
              navigate('/sign-in');
            }}
          >
            {t('auth.signOut')}
          </button>
        </div>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
