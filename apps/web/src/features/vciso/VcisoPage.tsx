import { useSearchParams } from 'react-router';
import { usePermission } from '../../hooks/useMe';
import { useActiveOrg } from '../../hooks/useMe';
import { cn } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import { RoadmapTab } from './RoadmapTab';
import { AssessmentsTab } from './AssessmentsTab';
import { Nis2Tab } from './Nis2Tab';

type Tab = 'nis2' | 'assessments' | 'roadmap';

/** Plano vCISO (Fase 4): enquadramento NIS2, diagnóstico de maturidade e plano de remediação em 3 vagas. */
export function VcisoPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const scope = usePermission('frameworks.scope');
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) ?? 'nis2';
  const go = (t: Tab, extra: Record<string, string | null> = {}) => {
    const next = new URLSearchParams(params);
    next.set('tab', t);
    for (const [k, v] of Object.entries(extra)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  const tabs: { id: Tab; label: string }[] = [
    { id: 'nis2', label: 'Enquadramento NIS2' },
    { id: 'assessments', label: 'Diagnóstico de maturidade' },
    { id: 'roadmap', label: 'Plano de remediação' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Plano vCISO"
        subtitle={`${org?.name ?? ''} · Enquadramento regulatório, diagnóstico CMMI e roadmap priorizado em 30/90/180 dias.`}
      />
      <div className="flex gap-1 border-b border-border" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => go(t.id, { assessment: null })}
            className={cn(
              '-mb-px border-b-2 px-4 py-2 text-sm transition-colors',
              tab === t.id
                ? 'border-primary font-medium text-fg'
                : 'border-transparent text-fg-secondary hover:text-fg',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {orgId && tab === 'nis2' && <Nis2Tab key={orgId} orgId={orgId} canWrite={scope.write} />}
      {orgId && tab === 'assessments' && (
        <AssessmentsTab
          key={orgId}
          orgId={orgId}
          canWrite={scope.write}
          selected={params.get('assessment')}
          onSelect={(id) => go('assessments', { assessment: id })}
          onRoadmap={() => go('roadmap', { assessment: null })}
        />
      )}
      {orgId && tab === 'roadmap' && <RoadmapTab key={orgId} orgId={orgId} />}
    </div>
  );
}
