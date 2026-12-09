import { Outlet } from 'react-router';

/** The frame of the administration pages. Their sections are in the sidebar (components/Layout.tsx). */
export function AdminLayout() {
  return (
    <div className="admin-content">
      <Outlet />
    </div>
  );
}
