import { createBrowserRouter, Navigate } from 'react-router';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { StructurePage } from './features/org/StructurePage';
import { ComingSoon, NotFound } from './features/placeholder/ComingSoon';
import { PlatformPage } from './features/platform/PlatformPage';
import { useMe } from './hooks/useMe';
import { AppShell } from './layouts/AppShell';
import { ALL_NAV_ITEMS } from './layouts/nav';

/** O super-admin sem organizações vai direto para a administração da plataforma. */
function Home() {
  const { data: me } = useMe();
  if (me && me.user.isSuperAdmin && me.organizations.length === 0) return <Navigate to="/platform" replace />;
  return <DashboardPage />;
}

const IMPLEMENTED = new Set(['/', '/structure']);

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <Home /> },
      { path: 'structure', element: <StructurePage /> },
      { path: 'platform', element: <PlatformPage /> },
      ...ALL_NAV_ITEMS.filter((i) => !IMPLEMENTED.has(i.to)).map((i) => ({ path: i.to.slice(1), element: <ComingSoon /> })),
      { path: '*', element: <NotFound /> },
    ],
  },
]);
