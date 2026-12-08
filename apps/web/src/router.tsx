import { lazy, Suspense, type ComponentType, type ReactElement } from 'react';
import { createBrowserRouter, Navigate } from 'react-router';
import { Spinner } from './components/ui/misc';
import { ComingSoon, NotFound } from './features/placeholder/ComingSoon';
import { useMe } from './hooks/useMe';
import { AppShell } from './layouts/AppShell';
import { ALL_NAV_ITEMS } from './layouts/nav';

/** Carregamento diferido por página: cada módulo (e o ECharts) só é descarregado quando é aberto. */
function page<M extends Record<string, unknown>>(load: () => Promise<M>, name: keyof M) {
  const C = lazy(async () => ({ default: (await load())[name] as ComponentType }));
  return (
    <Suspense fallback={<Spinner className="mx-auto my-24 block" />}>
      <C />
    </Suspense>
  );
}

const Dashboard = lazy(async () => ({
  default: (await import('./features/dashboard/DashboardPage')).DashboardPage,
}));

/** O super-admin sem organizações vai direto para a administração da plataforma. */
function Home() {
  const { data: me } = useMe();
  if (me && me.user.isSuperAdmin && me.organizations.length === 0) return <Navigate to="/platform" replace />;
  return (
    <Suspense fallback={<Spinner className="mx-auto my-24 block" />}>
      <Dashboard />
    </Suspense>
  );
}

const ROUTES: Record<string, ReactElement> = {
  structure: page(() => import('./features/org/StructurePage'), 'StructurePage'),
  platform: page(() => import('./features/platform/PlatformPage'), 'PlatformPage'),
  'platform/policy-templates': page(
    () => import('./features/platform/PolicyTemplatesPage'),
    'PolicyTemplatesPage',
  ),
  'platform/ai': page(() => import('./features/platform/AiSettingsPage'), 'AiSettingsPage'),
  frameworks: page(() => import('./features/frameworks/FrameworksPage'), 'FrameworksPage'),
  rjc: page(() => import('./features/rjc/RjcPage'), 'RjcPage'),
  qnrcs: page(() => import('./features/qnrcs/QnrcsPage'), 'QnrcsPage'),
  resilience: page(() => import('./features/resilience/ResiliencePage'), 'ResiliencePage'),
  heatmaps: page(() => import('./features/reporting/HeatmapsPage'), 'HeatmapsPage'),
  vciso: page(() => import('./features/vciso/VcisoPage'), 'VcisoPage'),
  assets: page(() => import('./features/risks/AssetsPage'), 'AssetsPage'),
  risks: page(() => import('./features/risks/RisksPage'), 'RisksPage'),
  'risk-quantification': page(() => import('./features/risks/ExceptionsPage'), 'ExceptionsPage'),
  soa: page(() => import('./features/soa/SoaPage'), 'SoaPage'),
  tasks: page(() => import('./features/vciso/TasksPage'), 'TasksPage'),
  policies: page(() => import('./features/policies/PoliciesPage'), 'PoliciesPage'),
  governance: page(() => import('./features/governance/GovernancePage'), 'GovernancePage'),
  incidents: page(() => import('./features/incidents/IncidentsPage'), 'IncidentsPage'),
  privacy: page(() => import('./features/privacy/PrivacyPage'), 'PrivacyPage'),
  vendors: page(() => import('./features/vendors/VendorsPage'), 'VendorsPage'),
  exposure: page(() => import('./features/reporting/ExposurePage'), 'ExposurePage'),
  evidence: page(() => import('./features/evidence/EvidencePage'), 'EvidencePage'),
  audits: page(() => import('./features/audits/AuditsPage'), 'AuditsPage'),
  reports: page(() => import('./features/reporting/ReportsPage'), 'ReportsPage'),
  'audit-log': page(() => import('./features/audit-log/AuditLogPage'), 'AuditLogPage'),
};

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <Home /> },
      ...Object.entries(ROUTES).map(([path, element]) => ({ path, element })),
      ...ALL_NAV_ITEMS.filter((i) => i.to !== '/' && !(i.to.slice(1) in ROUTES)).map((i) => ({
        path: i.to.slice(1),
        element: <ComingSoon />,
      })),
      { path: '*', element: <NotFound /> },
    ],
  },
]);
