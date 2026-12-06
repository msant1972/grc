import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { Card } from '../../components/ui/card';
import { ErrorText, Spinner } from '../../components/ui/misc';
import { useActiveOrg, usePermission, usePermissions } from '../../hooks/useMe';
import { api } from '../../lib/api';
import { cn } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import { MatrixTab } from './MatrixTab';
import { RollupTab } from './RollupTab';
import { ScopeTab } from './ScopeTab';
import type { CatalogFramework, ScopeEntry } from './types';

type Tab = 'scope' | 'matrix' | 'group';

/** Referenciais & Matriz (Fase 3): âmbito por entidade, matriz de rastreabilidade cruzada e consolidado do grupo. */
export function FrameworksPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const [params, setParams] = useSearchParams();
  const scopePerm = usePermission('frameworks.scope');
  const riskPerm = usePermission('risks.edit');
  const groupPerm = usePermission('dashboards.group.view');
  const { data: perms } = usePermissions();
  const canCascade = !!perms?.permissions['frameworks.scope'].scopes.includes('GROUP');

  const scope = useQuery({
    queryKey: ['fw-scope', orgId],
    queryFn: () => api<ScopeEntry[]>(`/organizations/${orgId}/frameworks`, { tenant: false }),
    enabled: !!orgId,
  });
  const catalog = useQuery({
    queryKey: ['fw-catalog'],
    queryFn: () => api<CatalogFramework[]>('/frameworks', { tenant: false }),
    staleTime: 10 * 60_000,
  });

  const showGroup = groupPerm.read && org?.orgType !== 'BUSINESS_UNIT';
  const tab: Tab = (params.get('tab') as Tab) ?? 'scope';
  const activeTab: Tab = tab === 'group' && !showGroup ? 'scope' : tab;
  const scoped = scope.data ?? [];
  const fwParam = params.get('fw');
  const matrixFw = scoped.some((s) => s.framework.code === fwParam)
    ? fwParam!
    : (scoped.find((s) => !s.framework.isPivot) ?? scoped[0])?.framework.code;
  const groupFw = catalog.data?.some((f) => f.code === fwParam) ? fwParam! : (catalog.data?.[0]?.code ?? '');

  const go = (t: Tab, fw?: string) => {
    const next = new URLSearchParams(params);
    next.set('tab', t);
    if (fw) next.set('fw', fw);
    setParams(next, { replace: true });
  };

  const tabs: { id: Tab; label: string; show: boolean }[] = [
    { id: 'scope', label: 'Âmbito', show: true },
    { id: 'matrix', label: 'Matriz de rastreabilidade', show: true },
    { id: 'group', label: 'Consolidado do grupo', show: showGroup },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Referenciais & Matriz"
        subtitle={`${org?.name ?? ''} · ISO/IEC 27001:2022 como pivô, com NIS2, SOC 2 e RGPD mapeados («implementar uma vez, cumprir muitas»).`}
      />
      <div className="flex gap-1 border-b border-border" role="tablist">
        {tabs
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={activeTab === t.id}
              onClick={() => go(t.id)}
              className={cn(
                '-mb-px border-b-2 px-4 py-2 text-sm transition-colors',
                activeTab === t.id
                  ? 'border-primary font-medium text-fg'
                  : 'border-transparent text-fg-secondary hover:text-fg',
              )}
            >
              {t.label}
            </button>
          ))}
      </div>

      {(scope.isLoading || catalog.isLoading) && (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      )}
      {(scope.error || catalog.error) && <ErrorText>{(scope.error ?? catalog.error)!.message}</ErrorText>}

      {orgId && scope.data && catalog.data && (
        <>
          {activeTab === 'scope' && (
            <ScopeTab
              orgId={orgId}
              scope={scoped}
              catalog={catalog.data}
              canWrite={scopePerm.write}
              canCascade={canCascade}
              onOpenMatrix={(code) => go('matrix', code)}
            />
          )}
          {activeTab === 'matrix' &&
            (matrixFw ? (
              <MatrixTab
                orgId={orgId}
                scope={scoped}
                framework={matrixFw}
                onFramework={(code) => go('matrix', code)}
                canEditControls={riskPerm.write}
              />
            ) : (
              <Card className="p-6 text-sm text-fg-secondary">
                Ative pelo menos um referencial no separador «Âmbito» para ver a matriz.
              </Card>
            ))}
          {activeTab === 'group' && showGroup && (
            <RollupTab
              orgId={orgId}
              catalog={catalog.data}
              framework={groupFw}
              onFramework={(code) => go('group', code)}
            />
          )}
        </>
      )}
    </div>
  );
}
