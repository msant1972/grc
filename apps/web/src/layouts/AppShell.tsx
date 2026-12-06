import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { CrisisBanner } from '../components/CrisisBanner';
import { StepUpDialog } from '../components/StepUpDialog';
import { Spinner } from '../components/ui/misc';
import { useMe } from '../hooks/useMe';
import { useTheme } from '../hooks/useTheme';
import { useTenant } from '../stores/session';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';

/** Shell autenticado: Sidebar retrátil + Topbar fixa + banner de crise + conteúdo. */
export function AppShell() {
  const { data: me, isLoading } = useMe();
  const activeOrgId = useTenant((s) => s.activeOrgId);
  const setActiveOrg = useTenant((s) => s.setActiveOrg);
  useTheme();

  // Garante uma organização ativa válida (a primeira acessível, normalmente a de topo).
  useEffect(() => {
    if (!me) return;
    const valid = me.organizations.some((o) => o.id === activeOrgId);
    if (!valid) setActiveOrg(me.organizations[0]?.id ?? null);
  }, [me, activeOrgId, setActiveOrg]);

  if (isLoading || !me) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );
  }

  return (
    <div className="flex h-full">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <CrisisBanner />
        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1600px] px-6 py-6">
            <Outlet />
          </div>
        </main>
      </div>
      <StepUpDialog />
    </div>
  );
}
