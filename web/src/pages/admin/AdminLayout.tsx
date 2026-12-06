import { NavLink, Outlet } from 'react-router';
import { useUser } from '../../auth/auth-context';
import { useI18n } from '../../i18n/i18n-context';
import { adminSectionsFor } from './admin-shared';

export function AdminLayout() {
  const user = useUser();
  const { t } = useI18n();
  return (
    <div className="admin">
      <nav className="admin-nav" aria-label={t('nav.admin')}>
        {adminSectionsFor(user.role).map((s) => (
          <NavLink key={s.path} to={`/admin/${s.path}`} className={({ isActive }) => (isActive ? 'active' : undefined)}>
            {t(s.key)}
          </NavLink>
        ))}
      </nav>
      <div className="admin-content">
        <Outlet />
      </div>
    </div>
  );
}
