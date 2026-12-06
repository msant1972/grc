import { useActiveOrg, usePermissions } from '../../hooks/useMe';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import { RoadmapTab } from './RoadmapTab';

/** Tarefas: plano de remediação por vaga (os pedidos de auditoria e controlos recorrentes chegam nas fases 5–6). */
export function TasksPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const { data: perms } = usePermissions();
  const scopes = perms?.permissions['risks.edit'].scopes ?? [];
  const onlyAssigned =
    scopes.includes('ASSIGNED') && !scopes.some((s) => ['FULL', 'GROUP', 'LOCAL'].includes(s));
  return (
    <div className="space-y-6">
      <PageHeader
        title="Tarefas"
        subtitle={`${org?.name ?? ''} · Tarefas de remediação priorizadas em 3 vagas (30/90/180 dias).`}
      />
      {orgId && perms && <RoadmapTab key={orgId} orgId={orgId} onlyMine={onlyAssigned} />}
    </div>
  );
}
