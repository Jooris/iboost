import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import type { Role } from './api/types';
import { useAuth } from './auth/auth-context';
import { homeFor } from './auth/roles';
import { Layout } from './components/Layout';
import { Loading } from './components/ui';
import { useI18n } from './i18n/i18n-context';
import { adminSectionsFor, sectionRoles } from './pages/admin/admin-shared';
import { ForgotPasswordPage, SetPasswordPage, SignInPage } from './pages/AuthPages';

// Pages load on first use: installers on 4G don't download the planner's screens.
const page = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] })));
const JobPage = page(() => import('./pages/JobPage'), 'JobPage');
const JobsPage = page(() => import('./pages/JobsPage'), 'JobsPage');
const MyDayPage = page(() => import('./pages/MyDayPage'), 'MyDayPage');
const PlanningPage = page(() => import('./pages/PlanningPage'), 'PlanningPage');
const ProjectDetailPage = page(() => import('./pages/ProjectDetailPage'), 'ProjectDetailPage');
const ProjectNewPage = page(() => import('./pages/ProjectNewPage'), 'ProjectNewPage');
const ProjectsPage = page(() => import('./pages/ProjectsPage'), 'ProjectsPage');
const ReviewPage = page(() => import('./pages/ReviewPage'), 'ReviewPage');
const ApprovalsPage = page(() => import('./pages/ApprovalsPage'), 'ApprovalsPage');
const InvoicesPage = page(() => import('./pages/InvoicesPage'), 'InvoicesPage');
const AdminLayout = page(() => import('./pages/admin/AdminLayout'), 'AdminLayout');
const UsersAdmin = page(() => import('./pages/admin/UsersAdmin'), 'UsersAdmin');
const CompaniesAdmin = page(() => import('./pages/admin/CompaniesAdmin'), 'CompaniesAdmin');
const SchedulesAdmin = page(() => import('./pages/admin/SchedulesAdmin'), 'SchedulesAdmin');
const StockAdmin = page(() => import('./pages/admin/StockAdmin'), 'StockAdmin');
const FleetAdmin = page(() => import('./pages/admin/FleetAdmin'), 'FleetAdmin');
const BillboardsAdmin = page(() => import('./pages/admin/BillboardsAdmin'), 'BillboardsAdmin');
const ItemsAdmin = page(() => import('./pages/admin/CatalogAdmin'), 'ItemsAdmin');
const MethodsAdmin = page(() => import('./pages/admin/CatalogAdmin'), 'MethodsAdmin');
const ListsAdmin = page(() => import('./pages/admin/ConfigAdmin'), 'ListsAdmin');
const TransitionsAdmin = page(() => import('./pages/admin/ConfigAdmin'), 'TransitionsAdmin');
const HolidaysAdmin = page(() => import('./pages/admin/ConfigAdmin'), 'HolidaysAdmin');
const SettingsAdmin = page(() => import('./pages/admin/ConfigAdmin'), 'SettingsAdmin');
const PricingAdmin = page(() => import('./pages/admin/InvoicingAdmin'), 'PricingAdmin');
const InvoicingAdmin = page(() => import('./pages/admin/InvoicingAdmin'), 'InvoicingAdmin');
const NightlyAdmin = page(() => import('./pages/admin/NightlyAdmin'), 'NightlyAdmin');
const TestDataAdmin = page(() => import('./pages/admin/TestDataAdmin'), 'TestDataAdmin');

const ADMIN_PAGES: [string, ComponentType][] = [
  ['users', UsersAdmin],
  ['companies', CompaniesAdmin],
  ['schedules', SchedulesAdmin],
  ['stock', StockAdmin],
  ['fleet', FleetAdmin],
  ['billboards', BillboardsAdmin],
  ['items', ItemsAdmin],
  ['methods', MethodsAdmin],
  ['lists', ListsAdmin],
  ['transitions', TransitionsAdmin],
  ['holidays', HolidaysAdmin],
  ['pricing', PricingAdmin],
  ['invoicing', InvoicingAdmin],
  ['settings', SettingsAdmin],
  ['nightly', NightlyAdmin],
  ['test-data', TestDataAdmin], // TEMPORARY
];

const IMMO: Role[] = ['IMMO_AGENT', 'IMMO_ADMIN'];
const OFFICE: Role[] = ['PLANNER', 'ADMIN'];

/** Signed in (and with one of the roles, if given); otherwise to sign-in or home. */
function RequireAuth({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return children;
}

function Home() {
  const { user } = useAuth();
  return <Navigate to={user ? homeFor(user.role) : '/sign-in'} replace />;
}

/** The first administration section the user may open. */
function AdminHome() {
  const { user } = useAuth();
  const first = user && adminSectionsFor(user.role)[0];
  return <Navigate to={first ? `/admin/${first.path}` : '/'} replace />;
}

function NotFound() {
  const { t } = useI18n();
  return <p className="empty">{t('error.notFound')}</p>;
}

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/sign-in" element={<SignInPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/set-password" element={<SetPasswordPage />} />
        <Route
          element={
            <RequireAuth>
              <Layout />
            </RequireAuth>
          }
        >
          <Route index element={<Home />} />
          <Route path="projects" element={<RequireAuth roles={[...IMMO, ...OFFICE]}><ProjectsPage /></RequireAuth>} />
          <Route path="projects/new" element={<RequireAuth roles={IMMO}><ProjectNewPage /></RequireAuth>} />
          <Route path="projects/:id" element={<RequireAuth roles={[...IMMO, ...OFFICE]}><ProjectDetailPage /></RequireAuth>} />
          <Route path="jobs" element={<RequireAuth roles={OFFICE}><JobsPage /></RequireAuth>} />
          <Route path="jobs/:id" element={<JobPage />} />
          <Route path="review" element={<RequireAuth roles={OFFICE}><ReviewPage /></RequireAuth>} />
          <Route path="approvals" element={<RequireAuth roles={IMMO}><ApprovalsPage /></RequireAuth>} />
          <Route path="invoices" element={<RequireAuth roles={IMMO}><InvoicesPage /></RequireAuth>} />
          <Route path="planning" element={<RequireAuth roles={OFFICE}><PlanningPage /></RequireAuth>} />
          <Route path="my-day" element={<RequireAuth roles={['INSTALLER']}><MyDayPage /></RequireAuth>} />
          <Route path="admin" element={<AdminLayout />}>
            <Route index element={<AdminHome />} />
            {ADMIN_PAGES.map(([path, Page]) => (
              <Route key={path} path={path === 'lists' ? 'lists/:list?' : path} element={<RequireAuth roles={sectionRoles(path)}><Page /></RequireAuth>} />
            ))}
          </Route>
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
