import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Route, User } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';
import { Select } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { usePermissions } from '../../hooks/useMe';
import { api } from '../../lib/api';
import { cn } from '../../lib/utils';
import { useSession } from '../../stores/session';
import {
  fmtDate,
  SEVERITY_LABELS,
  SEVERITY_TONES,
  TASK_STATUS_LABELS,
  WAVES,
  type RemediationTask,
  type TaskStatus,
} from './types';

const orgApi = <T,>(path: string, opts: Parameters<typeof api>[1] = {}) =>
  api<T>(path, { ...opts, tenant: false });
const MANAGE = ['FULL', 'GROUP', 'LOCAL', 'SUBTREE', 'CHILDREN_ONLY'];

/** Plano de remediação em 3 vagas (secção 4.2); também usado na página Tarefas. */
export function RoadmapTab({ orgId, onlyMine = false }: { orgId: string; onlyMine?: boolean }) {
  const qc = useQueryClient();
  const userId = useSession((s) => s.user?.id);
  const { data: perms } = usePermissions();
  const scopes = perms?.permissions['risks.edit'].scopes ?? [];
  const manage = scopes.some((s) => MANAGE.includes(s));
  const assigned = scopes.includes('ASSIGNED');
  const [status, setStatus] = useState<TaskStatus | ''>('');
  const [mine, setMine] = useState(onlyMine);

  const tasks = useQuery({
    queryKey: ['tasks', orgId, status],
    queryFn: () =>
      orgApi<RemediationTask[]>(
        `/organizations/${orgId}/remediation-tasks${status ? `?status=${status}` : ''}`,
      ),
  });
  const owners = useQuery({
    queryKey: ['assignable-owners', orgId],
    queryFn: () =>
      orgApi<{ id: string; fullName: string }[]>(`/organizations/${orgId}/controls/assignable-owners`),
    enabled: manage,
    staleTime: 5 * 60_000,
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: object }) =>
      orgApi<RemediationTask>(`/organizations/${orgId}/remediation-tasks/${id}`, { method: 'PATCH', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks', orgId] }),
  });

  if (tasks.isLoading) return <Spinner className="mx-auto my-16 block" />;
  if (tasks.error) return <ErrorText>{tasks.error.message}</ErrorText>;
  const all = (tasks.data ?? []).filter((t) => !mine || t.assigneeId === userId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Select
          aria-label="Filtrar por estado"
          className="w-44"
          value={status}
          onChange={(e) => setStatus(e.target.value as TaskStatus | '')}
        >
          <option value="">Todos os estados</option>
          {Object.entries(TASK_STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <label className="flex items-center gap-2 text-sm text-fg-secondary">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Só as minhas
          tarefas
        </label>
        <span className="ml-auto text-xs text-fg-muted">
          Prioridade = W<sub>reg</sub>×0,40 + W<sub>risco</sub>×0,35 + lacuna de maturidade×0,25
        </span>
      </div>
      <ErrorText>{update.error?.message}</ErrorText>
      {all.length === 0 ? (
        <Card>
          <EmptyState icon={Route} title="Sem tarefas de remediação">
            Conclua um diagnóstico de maturidade e gere o plano de remediação para preencher as três vagas.
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-3">
          {WAVES.map((w) => {
            const list = all.filter((t) => t.wave === w.id);
            const done = list.filter((t) => t.status === 'DONE').length;
            return (
              <section
                key={w.id}
                aria-label={w.title}
                className="flex flex-col gap-3 rounded-lg bg-muted/40 p-3"
              >
                <header className="px-1">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-fg">{w.title}</h3>
                    <span className="text-xs text-fg-secondary tabular-nums">
                      {done}/{list.length}
                    </span>
                  </div>
                  <p className="text-xs text-fg-secondary">{w.subtitle}</p>
                </header>
                {list.map((t) => {
                  const canEdit = manage || (assigned && t.assigneeId === userId);
                  const overdue =
                    t.dueDate && t.status !== 'DONE' && t.dueDate < new Date().toISOString().slice(0, 10);
                  return (
                    <Card key={t.id} className={cn('space-y-2 p-3', t.status === 'DONE' && 'opacity-60')}>
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-medium text-fg">{t.title}</p>
                        <Badge tone={SEVERITY_TONES[t.severity]}>{SEVERITY_LABELS[t.severity]}</Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-secondary">
                        <span className="tabular-nums">Prioridade {t.priorityScore.toFixed(1)}</span>
                        {t.currentMaturity !== null && (
                          <span className="tabular-nums">
                            Maturidade {t.currentMaturity} → {t.targetMaturity}
                          </span>
                        )}
                        <span
                          className={cn('flex items-center gap-1', overdue && 'font-medium text-critical')}
                        >
                          <CalendarClock className="size-3" /> {fmtDate(t.dueDate)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {manage ? (
                          <Select
                            aria-label="Responsável"
                            className="h-8 flex-1 text-xs"
                            value={t.assigneeId ?? ''}
                            onChange={(e) =>
                              update.mutate({ id: t.id, body: { assigneeId: e.target.value || null } })
                            }
                          >
                            <option value="">Sem responsável</option>
                            {owners.data?.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.fullName}
                              </option>
                            ))}
                          </Select>
                        ) : (
                          <span className="flex flex-1 items-center gap-1 text-xs text-fg-secondary">
                            <User className="size-3" /> {t.assigneeName ?? 'Sem responsável'}
                          </span>
                        )}
                        <Select
                          aria-label="Estado"
                          className="h-8 w-32 text-xs"
                          value={t.status}
                          disabled={!canEdit}
                          onChange={(e) => update.mutate({ id: t.id, body: { status: e.target.value } })}
                        >
                          {Object.entries(TASK_STATUS_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </Select>
                      </div>
                    </Card>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
