import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import type { Locale, Role } from '../api/types';
import { useAuth, useUser } from '../auth/auth-context';
import { isImmo, isOffice } from '../auth/roles';
import { adminSectionsFor, useTestDataEnabled } from '../pages/admin/admin-shared';
import { useApprovals } from '../pages/approvals';
import { useI18n } from '../i18n/i18n-context';
import type { MessageKey } from '../i18n/messages';
import { useUnseenPlans } from './plan-changes';
import { PhoneDialog } from './Contacts';
import { PushButton } from './PushButton';
import { PushProvider } from './PushProvider';
import { ThemeToggle } from './ThemeToggle';

type MenuItem = { to: string; key: MessageKey; icon: string };

/** The main menu of each role: immo company, installer, or office (planner and administrator). */
function menuFor(role: Role): MenuItem[] {
  if (isImmo(role))
    return [
      { to: '/projects', key: 'nav.projects', icon: '🏠' },
      { to: '/approvals', key: 'nav.approvals', icon: '✅' },
      { to: '/invoices', key: 'nav.invoices', icon: '🧾' },
    ];
  if (role === 'INSTALLER') return [{ to: '/my-day', key: 'nav.myDay', icon: '📅' }];
  return [
    { to: '/planning', key: 'nav.planning', icon: '📅' },
    { to: '/review', key: 'nav.review', icon: '🔎' },
    { to: '/jobs', key: 'nav.jobs', icon: '🧰' },
    { to: '/projects', key: 'nav.projects', icon: '🗂️' },
  ];
}

const linkClass = ({ isActive }: { isActive: boolean }) => (isActive ? 'nav-item active' : 'nav-item');

const ADMIN_OPEN_KEY = 'sidebar.adminOpen';

const isAdminPath = (path: string) => path === '/admin' || path.startsWith('/admin/');

function readAdminOpen(): boolean {
  try {
    return localStorage.getItem(ADMIN_OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

const initials =(u: { firstName: string; lastName: string }) => `${u.firstName.charAt(0)}${u.lastName.charAt(0)}`.toUpperCase();

/**
 * The shell of every signed-in page: a sidebar with the user, the menu of their role and the
 * administration sections they may open. On a narrow screen the sidebar folds into a menu button.
 */
export function Layout() {
  const user = useUser();
  const { signOut } = useAuth();
  const { t, locale, setLocale } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);

  // Another page opened, by the menu or any other link: fold the menu away again (narrow screens
  // only show it on demand). Adjusted while rendering, as React advises, rather than in an effect.
  // The administration group: folded by default, open on an administration page; a choice the
  // user makes with its button is remembered.
  const [adminOpen, setAdminOpen] = useState(() => isAdminPath(pathname) || readAdminOpen());
  const toggleAdmin = () => {
    const next = !adminOpen;
    setAdminOpen(next);
    try {
      localStorage.setItem(ADMIN_OPEN_KEY, next ? '1' : '0');
    } catch {
      // Private mode: the choice lasts as long as the page.
    }
  };

  const [shownPath, setShownPath] = useState(pathname);
  if (shownPath !== pathname) {
    setShownPath(pathname);
    setOpen(false);
    if (isAdminPath(pathname)) setAdminOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const testData = useTestDataEnabled(user.role);
  const admin = adminSectionsFor(user.role, { testData });
  // An installer's published plans the planner changed and they haven't seen: a count by "My day".
  const unseen = useUnseenPlans(user.role === 'INSTALLER').length;
  // How many jobs wait for the immo user's approval: a count by the inbox.
  const approvals = useApprovals(user.role, { enabled: isImmo(user.role) }).rows.length;
  /** The count shown next to a menu entry, with what it means for a screen reader. */
  const countFor = (to: string): { n: number; text: string } | null =>
    to === '/my-day' ? { n: unseen, text: t('nav.unseen', { n: unseen }) } : to === '/approvals' ? { n: approvals, text: t('approvals.count', { n: approvals }) } : null;

  // Push matters to the office (an installer closed their day) and to the installer (their plan changed).
  const pushFor = isOffice(user.role) || user.role === 'INSTALLER';

  return (
    <PushProvider enabled={pushFor}>
      <div className={`shell${open ? ' menu-open' : ''}`}>
        <header className="mobile-bar">
          <button type="button" className="icon-button menu-button" aria-expanded={open} aria-controls="sidebar" aria-label={t('nav.menu')} onClick={() => setOpen((o) => !o)}>
            <span aria-hidden="true">☰</span>
            {unseen > 0 && <span className="nav-dot" aria-hidden="true" />}
          </button>
          <NavLink to="/" className="brand">
            <img src="/favicon.svg" alt="" width={26} height={26} />
            <span>ImmoBoost</span>
          </NavLink>
          <PushButton planner={isOffice(user.role)} className="mobile-only" />
        </header>

        <aside id="sidebar" className="sidebar">
          <NavLink to="/" className="brand">
            <img src="/favicon.svg" alt="" width={28} height={28} />
            <span>ImmoBoost</span>
          </NavLink>

          <div className="user-box">
            <div className="avatar" aria-hidden="true">
              {initials(user)}
            </div>
            <div className="user-box-text">
              <strong className="user-name">
                {user.firstName} {user.lastName}
              </strong>
              <span className="user-role">{t(`role.${user.role}`)}</span>
              <button type="button" className="btn btn-link small user-phone" onClick={() => setPhoneOpen(true)}>
                📞 {user.phone || t('contacts.addPhone')}
              </button>
            </div>
          </div>
          {phoneOpen && <PhoneDialog onClose={() => setPhoneOpen(false)} />}
          <div className="user-tools">
            <select aria-label={t('common.language')} value={locale} onChange={(e) => setLocale(e.target.value as Locale)} className="locale">
              <option value="nl">NL</option>
              <option value="fr">FR</option>
              <option value="en">EN</option>
            </select>
            <ThemeToggle />
            <PushButton planner={isOffice(user.role)} className="desktop-only" />
            <button
              type="button"
              className="btn btn-ghost small"
              onClick={async () => {
                await signOut();
                navigate('/sign-in');
              }}
            >
              {t('auth.signOut')}
            </button>
          </div>

          <nav className="side-nav" aria-label={t('nav.main')}>
            {menuFor(user.role).map((item) => {
              const count = countFor(item.to);
              return (
                <NavLink key={item.to} to={item.to} className={linkClass}>
                  <span className="nav-icon" aria-hidden="true">
                    {item.icon}
                  </span>
                  {t(item.key)}
                  {count && count.n > 0 && (
                    <span className="nav-count" title={count.text}>
                      <span aria-hidden="true">{count.n}</span>
                      <span className="visually-hidden">{count.text}</span>
                    </span>
                  )}
                </NavLink>
              );
            })}
          </nav>

          {admin.length > 0 && (
            <nav className="side-nav" aria-label={t('nav.admin')}>
              <h2 className="side-nav-heading">
                <button
                  type="button"
                  className="side-nav-toggle"
                  aria-expanded={adminOpen}
                  aria-controls="side-nav-admin"
                  aria-label={t(adminOpen ? 'nav.adminClose' : 'nav.adminOpen')}
                  onClick={toggleAdmin}
                >
                  <span aria-hidden="true">⚙️</span> {t('nav.admin')}
                  <span className="side-nav-caret" aria-hidden="true">
                    {adminOpen ? '▾' : '▸'}
                  </span>
                </button>
              </h2>
              <div id="side-nav-admin" className={`side-nav-group${adminOpen ? '' : ' collapsed'}`} inert={!adminOpen} aria-hidden={!adminOpen}>
                <div className="side-nav-group-inner">
                  {admin.map((s) => (
                    <NavLink key={s.path} to={`/admin/${s.path}`} className={linkClass}>
                      {t(s.key)}
                    </NavLink>
                  ))}
                </div>
              </div>
            </nav>
          )}
        </aside>

        <div className="sidebar-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />

        <main className="content">
          <Outlet />
        </main>
      </div>
    </PushProvider>
  );
}
