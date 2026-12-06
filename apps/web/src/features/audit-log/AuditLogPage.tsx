import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Download, ScrollText } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Card, CardHeader, CardTitle } from '../../components/ui/card';
import { Input, Select } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { useActiveOrg } from '../../hooks/useMe';
import { download } from '../../lib/api';
import { fmtDateTime, orgApi } from '../../lib/org-api';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';

interface LogItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  ipAddress: string | null;
  payloadDiff: { before?: unknown; after?: unknown } | null;
  createdAt: string;
}
interface LogPage {
  total: number;
  page: number;
  pageSize: number;
  items: LogItem[];
  entityTypes: string[];
}

const PAGE = 50;

/** Trilho de auditoria imutável (audit_logs): consulta, filtros e exportação (secção 4.8). */
export function AuditLogPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const [f, setF] = useState({ entityType: '', action: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]);
  const q = useQuery({
    queryKey: ['audit-logs', orgId, qs.toString(), page],
    queryFn: () =>
      orgApi<LogPage>(`/organizations/${orgId}/audit-logs?${qs.toString()}&page=${page}&pageSize=${PAGE}`),
    enabled: !!orgId,
    placeholderData: keepPreviousData,
  });
  const exp = useMutation({
    mutationFn: () =>
      download(
        `/organizations/${orgId}/audit-logs/export?${qs.toString()}`,
        `trilho-auditoria-${new Date().toISOString().slice(0, 10)}.csv`,
      ),
  });
  const set = (patch: Partial<typeof f>) => {
    setF({ ...f, ...patch });
    setPage(1);
  };
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE)) : 1;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Trilho de auditoria"
        subtitle={`${org?.name ?? ''} · Registo imutável de todas as alterações, aprovações e acessos a evidências.`}
        actions={
          <Button variant="secondary" loading={exp.isPending} onClick={() => exp.mutate()}>
            <Download /> Exportar CSV
          </Button>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>
            Registos {q.data && <span className="font-normal text-fg-secondary">({q.data.total})</span>}
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Tipo de entidade"
              className="h-8 w-48 text-xs"
              value={f.entityType}
              onChange={(e) => set({ entityType: e.target.value })}
            >
              <option value="">Todas as entidades</option>
              {q.data?.entityTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
            <Input
              aria-label="Ação"
              placeholder="Ação contém…"
              className="h-8 w-40 text-xs"
              value={f.action}
              onChange={(e) => set({ action: e.target.value })}
            />
            <Input
              aria-label="Desde"
              type="date"
              className="h-8 w-36 text-xs"
              value={f.from}
              onChange={(e) => set({ from: e.target.value })}
            />
            <Input
              aria-label="Até"
              type="date"
              className="h-8 w-36 text-xs"
              value={f.to}
              onChange={(e) => set({ to: e.target.value })}
            />
          </div>
        </CardHeader>
        <ErrorText>{(q.error ?? exp.error)?.message}</ErrorText>
        {q.isLoading && <Spinner className="mx-auto my-10 block" />}
        {q.data?.items.length === 0 && (
          <EmptyState icon={ScrollText} title="Sem registos">
            Nenhum registo corresponde aos filtros.
          </EmptyState>
        )}
        {!!q.data?.items.length && (
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-fg-secondary">
              <tr>
                <th className="w-8" />
                <th className="px-3 py-2 font-medium">Data/hora</th>
                <th className="px-3 py-2 font-medium">Utilizador</th>
                <th className="px-3 py-2 font-medium">Ação</th>
                <th className="px-3 py-2 font-medium">Entidade</th>
                <th className="px-3 py-2 font-medium">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {q.data.items.map((i) => (
                <Fragment key={i.id}>
                  <tr
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() => setOpen(open === i.id ? null : i.id)}
                  >
                    <td className="pl-3 text-fg-muted">
                      {i.payloadDiff &&
                        (open === i.id ? (
                          <ChevronDown className="size-4" />
                        ) : (
                          <ChevronRight className="size-4" />
                        ))}
                    </td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap tabular-nums">
                      {fmtDateTime(i.createdAt)}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {i.userName ?? i.userEmail ?? <span className="text-fg-muted">sistema</span>}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{i.action}</td>
                    <td className="px-3 py-2 text-xs">
                      {i.entityType} <span className="font-mono text-fg-muted">{i.entityId.slice(0, 8)}</span>
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-fg-muted">{i.ipAddress ?? '—'}</td>
                  </tr>
                  {open === i.id && i.payloadDiff && (
                    <tr>
                      <td />
                      <td colSpan={5} className="px-3 pb-3">
                        <div className="grid gap-2 lg:grid-cols-2">
                          {(['before', 'after'] as const).map((k) => (
                            <div key={k}>
                              <div className="mb-1 text-xs font-medium text-fg-secondary">
                                {k === 'before' ? 'Antes' : 'Depois'}
                              </div>
                              <pre className="max-h-64 overflow-auto rounded bg-muted p-2 text-[11px]">
                                {i.payloadDiff?.[k] == null ? '—' : JSON.stringify(i.payloadDiff[k], null, 2)}
                              </pre>
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
        {q.data && q.data.total > PAGE && (
          <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3 text-xs">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Anterior
            </Button>
            <span className="tabular-nums">
              Página {page} de {pages}
            </span>
            <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Seguinte
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
