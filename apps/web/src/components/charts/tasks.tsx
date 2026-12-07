import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, CalendarDays, Download, Repeat } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { download } from '../../lib/api';
import { orgApi } from '../../lib/org-api';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { Tabs } from '../ui/tabs';
import { SEVERITY_BG, type TaskItem } from '../../features/reporting/types';

const SEV_TEXT: Record<string, string> = {
  CRITICAL: 'text-level-1-text',
  HIGH: 'text-level-2-text',
  MEDIUM: 'text-level-3-text',
  LOW: 'text-level-4-text',
};
const SEV_LABEL: Record<string, string> = {
  CRITICAL: 'Críticas',
  HIGH: 'Altas',
  MEDIUM: 'Médias',
  LOW: 'Baixas',
  RECURRING: 'Recorrentes',
};

/** C15 — Tarefas em aberto (Recorrentes / Próximas / Críticas); em atraso com fundo crítico suave. */
export function OpenTasksList({
  data,
}: {
  data: { recurring: TaskItem[]; upcoming: TaskItem[]; critical: TaskItem[] };
}) {
  const [tab, setTab] = useState<'upcoming' | 'recurring' | 'critical'>('upcoming');
  const list = data[tab];
  return (
    <div className="flex h-full flex-col">
      <Tabs
        tabs={[
          { id: 'recurring', label: 'Recorrentes' },
          { id: 'upcoming', label: 'Próximas' },
          { id: 'critical', label: 'Críticas' },
        ]}
        active={tab}
        onChange={setTab}
      />
      <ul className="mt-2 max-h-72 flex-1 divide-y divide-border overflow-y-auto">
        {list.map((t) => (
          <li key={`${t.kind}-${t.id}`}>
            <Link
              to={t.link}
              className={cn(
                'flex items-start gap-2.5 px-1 py-2 text-sm hover:bg-muted',
                t.overdue && 'bg-critical-soft',
              )}
            >
              {t.recurrence ? (
                <Repeat className="mt-0.5 size-4 shrink-0 text-primary" aria-label="Recorrente" />
              ) : (
                <AlertTriangle
                  className={cn('mt-0.5 size-4 shrink-0', SEV_TEXT[t.severity] ?? 'text-fg-muted')}
                  aria-label={`Severidade ${t.severity}`}
                />
              )}
              <span className="line-clamp-2 flex-1 text-fg">
                {t.kind === 'AUDIT_REQUEST' && <span className="mr-1 text-xs text-fg-muted">[PBC]</span>}
                {t.title}
              </span>
              <span
                className={cn(
                  'flex shrink-0 items-center gap-1 text-xs tabular-nums',
                  t.overdue ? 'font-medium text-critical' : 'text-fg-muted',
                )}
              >
                <CalendarDays className="size-3.5" aria-hidden />
                {t.dueDate ? new Date(t.dueDate).toLocaleDateString('pt-PT') : '—'}
              </span>
            </Link>
          </li>
        ))}
        {!list.length && <li className="py-8 text-center text-sm text-fg-muted">Nada nesta lista.</li>}
      </ul>
    </div>
  );
}

/** C16 — Progresso de tarefas por severidade, com rodapé e ligação à lista. */
export function TaskProgressBySeverity({
  rows,
  totalOpen,
}: {
  rows: { key: string; total: number; done: number; open: number; pct: number | null }[];
  totalOpen: number;
}) {
  return (
    <div className="flex h-full flex-col">
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.key}>
            <Link to={r.key === 'RECURRING' ? '/tasks' : `/tasks?severity=${r.key}`} className="group block">
              <div className="mb-1 flex items-center justify-between text-sm">
                <span className="font-medium text-fg">{SEV_LABEL[r.key] ?? r.key}</span>
                <span className="flex items-center gap-1 text-xs text-fg-secondary">
                  {r.pct === null ? 'sem tarefas' : `${Math.round(r.pct)}% concluído`}
                  <ArrowRight className="size-3 opacity-0 transition-opacity group-hover:opacity-100" />
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-muted">
                <div
                  className={cn('h-full rounded-full', SEVERITY_BG[r.key as 'CRITICAL'] ?? 'bg-primary')}
                  style={{ width: `${r.pct ?? 0}%` }}
                />
              </div>
              <div className="mt-0.5 text-[11px] text-fg-muted">
                {r.open} tarefa{r.open === 1 ? '' : 's'} em aberto de {r.total}
              </div>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-auto flex items-center justify-between border-t border-border pt-2 text-sm">
        <span className="text-fg-secondary">
          <span className="font-mono font-semibold text-fg">{totalOpen}</span> em aberto
        </span>
        <Button size="sm" variant="ghost" asChild>
          <Link to="/tasks">
            Ver Tarefas <ArrowRight />
          </Link>
        </Button>
      </div>
    </div>
  );
}

interface RunRow {
  id: string;
  status: string;
  title: string | null;
  error: string | null;
}

/**
 * C17 — "Descarregar Relatório": pede o PDF da vista (DASHBOARD_SNAPSHOT, gerado pelo worker com hash) e descarrega-o
 * quando fica pronto; o worker também envia uma notificação.
 */
export function DownloadReportButton({
  orgId,
  view,
  frameworkCode,
}: {
  orgId: string;
  view: 'entity' | 'group';
  frameworkCode?: string;
}) {
  const qc = useQueryClient();
  const [runId, setRunId] = useState<string | null>(null);
  const request = useMutation({
    mutationFn: () =>
      orgApi<{ id: string }>(`/organizations/${orgId}/reports/dashboard-snapshot`, {
        method: 'POST',
        body: frameworkCode ? { view, frameworkCode } : { view },
      }),
    onSuccess: (r) => setRunId(r.id),
  });
  const runs = useQuery({
    queryKey: ['report-runs', orgId],
    queryFn: () => orgApi<RunRow[]>(`/organizations/${orgId}/report-runs`),
    enabled: !!runId,
    refetchInterval: (q) => {
      const r = q.state.data?.find((x) => x.id === runId);
      return r && (r.status === 'COMPLETED' || r.status === 'FAILED') ? false : 1500;
    },
  });
  const run = runs.data?.find((x) => x.id === runId);
  useEffect(() => {
    if (run?.status === 'COMPLETED' && runId) {
      setRunId(null);
      void download(
        `/organizations/${orgId}/report-runs/${run.id}/download`,
        `${run.title ?? 'dashboard'}.pdf`,
      );
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    }
  }, [run, runId, orgId, qc]);
  const busy = request.isPending || (!!runId && run?.status !== 'FAILED');
  return (
    <div className="flex items-center gap-2">
      {(run?.status === 'FAILED' || request.error) && (
        <span className="text-xs text-critical">
          {run?.error ?? request.error?.message ?? 'Falhou a geração'}
        </span>
      )}
      <Button onClick={() => request.mutate()} loading={busy} disabled={busy}>
        {!busy && <Download />} {busy ? 'A gerar PDF…' : 'Descarregar Relatório'}
      </Button>
    </div>
  );
}
