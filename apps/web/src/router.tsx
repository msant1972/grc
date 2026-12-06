import { createBrowserRouter, Navigate } from 'react-router';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { FrameworksPage } from './features/frameworks/FrameworksPage';
import { GovernancePage } from './features/governance/GovernancePage';
import { IncidentsPage } from './features/incidents/IncidentsPage';
import { PoliciesPage } from './features/policies/PoliciesPage';
import { PrivacyPage } from './features/privacy/PrivacyPage';
import { VendorsPage } from './features/vendors/VendorsPage';
import { EvidencePage } from './features/evidence/EvidencePage';
import { AuditsPage } from './features/audits/AuditsPage';
import { AuditLogPage } from './features/audit-log/AuditLogPage';
import { AssetsPage } from './features/risks/AssetsPage';
import { ExceptionsPage } from './features/risks/ExceptionsPage';
import { RisksPage } from './features/risks/RisksPage';
import { SoaPage } from './features/soa/SoaPage';
import { TasksPage } from './features/vciso/TasksPage';
import { VcisoPage } from './features/vciso/VcisoPage';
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

const IMPLEMENTED = new Set([
  '/',
  '/structure',
  '/frameworks',
  '/vciso',
  '/assets',
  '/risks',
  '/risk-quantification',
  '/soa',
  '/tasks',
  '/policies',
  '/governance',
  '/incidents',
  '/privacy',
  '/vendors',
  '/evidence',
  '/audits',
  '/audit-log',
]);

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <Home /> },
      { path: 'structure', element: <StructurePage /> },
      { path: 'platform', element: <PlatformPage /> },
      { path: 'frameworks', element: <FrameworksPage /> },
      { path: 'vciso', element: <VcisoPage /> },
      { path: 'assets', element: <AssetsPage /> },
      { path: 'risks', element: <RisksPage /> },
      { path: 'risk-quantification', element: <ExceptionsPage /> },
      { path: 'soa', element: <SoaPage /> },
      { path: 'tasks', element: <TasksPage /> },
      { path: 'policies', element: <PoliciesPage /> },
      { path: 'governance', element: <GovernancePage /> },
      { path: 'incidents', element: <IncidentsPage /> },
      { path: 'privacy', element: <PrivacyPage /> },
      { path: 'vendors', element: <VendorsPage /> },
      { path: 'evidence', element: <EvidencePage /> },
      { path: 'audits', element: <AuditsPage /> },
      { path: 'audit-log', element: <AuditLogPage /> },
      ...ALL_NAV_ITEMS.filter((i) => !IMPLEMENTED.has(i.to)).map((i) => ({
        path: i.to.slice(1),
        element: <ComingSoon />,
      })),
      { path: '*', element: <NotFound /> },
    ],
  },
]);
