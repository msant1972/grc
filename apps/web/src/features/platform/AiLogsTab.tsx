import { useQuery } from '@tanstack/react-query';
import { ScrollText } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody } from '../../components/ui/card';
import { Dialog, DrawerContent } from '../../components/ui/dialog';
import { Input, Select } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { api } from '../../lib/api';
import { fmtDateTime } from '../../lib/org-api';

interface LogRow {
  id: string;
  createdAt: string;
  kind: 'POLICY_ANALYSIS' | 'POLICY_DRAFT' | 'TEST';
  organizationId: string | null;
  organizationName: string | null;
  holdingName: string | null;
  policyCode: string | null;
  templateCode: string | null;
  requestedByEmail: string | null;
  provider: string | null;
  modelRequested: string | null;
  modelUsed: string | null;
  reasoningEnabled: boolean;
  reasoningEffort: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  reasoningTokens: number | null;
  costUsd: number | null;
  latencyMs: number | null;
  status: 'OK' | 'ERROR';
  httpStatus: number | null;
  error: string | null;
}
interface LogDetail extends LogRow {
  aiRequestId: string | null;
  finishReason: string | null;
  requestMessages: { role: string; content: string }[] | null;
  responseText: string | null;
  reasoningText: string | null;
}
interface LogList {
  items: LogRow[];
  total: number;
  page: number;
  pageSize: number;
  companies: { id: string; name: string }[];
}

const KIND: Record<LogRow['kind'], string> = {
  POLICY_ANALYSIS: 'Análise',
  POLICY_DRAFT: 'Rascunho',
  TEST: 'Teste de ligação',
};
const usd4 = (v: number | null) => (v === null ? '—' : `$${v.toFixed(4)}`);
const latency = (ms: number | null) =>
  ms === null ? '—' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
const PAGE_SIZE = 50;

/** Plataforma → AI → IA Logs: todas as chamadas ao LLM, com prompt, resposta, raciocínio, custo e latência. */
export function AiLogsTab() {
  const [f, setF] = useState({ from: '', to: '', organizationId: '', status: '', kind: '', q: '' });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const qs = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
  for (const [k, v] of Object.entries(f)) if (v) qs.set(k, v);
  const q = useQuery({
    queryKey: ['platform-ai-logs', qs.toString()],
    queryFn: () => api<LogList>(`/platform/ai/logs?${qs}`, { tenant: false }),
    placeholderData: (p) => p,
  });
  const set = (patch: Partial<typeof f>) => {
    setF({ ...f, ...patch });
    setPage(1);
  };
  const pages = Math.max(1, Math.ceil((q.data?.total ?? 0) / PAGE_SIZE));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-fg-secondary">
          De
          <Input type="date" aria-label="De" value={f.from} onChange={(e) => set({ from: e.target.value })} />
        </label>
        <label className="text-xs text-fg-secondary">
          Até
          <Input type="date" aria-label="Até" value={f.to} onChange={(e) => set({ to: e.target.value })} />
        </label>
        <Select
          aria-label="Empresa"
          value={f.organizationId}
          onChange={(e) => set({ organizationId: e.target.value })}
        >
          <option value="">Todas as empresas</option>
          {q.data?.companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select aria-label="Tipo" value={f.kind} onChange={(e) => set({ kind: e.target.value })}>
          <option value="">Todos os tipos</option>
          {Object.entries(KIND).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <Select aria-label="Estado" value={f.status} onChange={(e) => set({ status: e.target.value })}>
          <option value="">Todos os estados</option>
          <option value="OK">Sucesso</option>
          <option value="ERROR">Erro</option>
        </Select>
        <Input
          aria-label="Pesquisar"
          placeholder="Pesquisar empresa, política, modelo…"
          className="w-64"
          value={f.q}
          onChange={(e) => set({ q: e.target.value })}
        />
      </div>
      <ErrorText>{q.error?.message}</ErrorText>
      <Card>
        <CardBody className="overflow-x-auto p-0">
          {q.isLoading && <Spinner className="mx-auto my-8 block" />}
          {q.data && q.data.items.length === 0 && (
            <EmptyState icon={ScrollText} title="Sem chamadas registadas">
              Nenhuma chamada corresponde aos filtros.
            </EmptyState>
          )}
          {q.data && q.data.items.length > 0 && (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-fg-muted">
                <tr>
                  <th className="px-3 py-2">Data</th>
                  <th>Empresa</th>
                  <th>Tipo</th>
                  <th>Provider / modelo</th>
                  <th>Thinking</th>
                  <th className="text-right">Tokens (ent./saída/rac.)</th>
                  <th className="text-right">Latência</th>
                  <th className="text-right">Custo</th>
                  <th className="px-3">Estado</th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((r) => (
                  <tr
                    key={r.id}
                    tabIndex={0}
                    className="cursor-pointer border-t border-border hover:bg-muted/50 focus:bg-muted/50"
                    onClick={() => setOpen(r.id)}
                    onKeyDown={(e) => e.key === 'Enter' && setOpen(r.id)}
                  >
                    <td className="px-3 py-2 whitespace-nowrap">{fmtDateTime(r.createdAt)}</td>
                    <td>
                      <div className="font-medium text-fg">{r.organizationName ?? 'Plataforma'}</div>
                      {r.holdingName && r.holdingName !== r.organizationName && (
                        <div className="text-xs text-fg-muted">{r.holdingName}</div>
                      )}
                    </td>
                    <td>
                      {KIND[r.kind]}
                      {(r.policyCode || r.templateCode) && (
                        <div className="text-xs text-fg-muted">
                          {r.policyCode}
                          {r.templateCode ? ` · ${r.templateCode}` : ''}
                        </div>
                      )}
                    </td>
                    <td>
                      <div>{r.modelUsed ?? r.modelRequested ?? '—'}</div>
                      <div className="text-xs text-fg-muted">{r.provider ?? '—'}</div>
                    </td>
                    <td>{r.reasoningEnabled ? `Sim · ${r.reasoningEffort}` : 'Não'}</td>
                    <td className="text-right tabular-nums">
                      {r.promptTokens ?? '—'} / {r.completionTokens ?? '—'} / {r.reasoningTokens ?? '—'}
                    </td>
                    <td className="text-right tabular-nums">{latency(r.latencyMs)}</td>
                    <td className="text-right tabular-nums">{usd4(r.costUsd)}</td>
                    <td className="px-3">
                      <Badge tone={r.status === 'OK' ? 'success' : 'critical'}>
                        {r.status === 'OK' ? 'OK' : `Erro${r.httpStatus ? ` ${r.httpStatus}` : ''}`}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardBody>
      </Card>
      {q.data && (
        <div className="flex items-center justify-between text-sm text-fg-secondary">
          <span>{q.data.total} chamadas</span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Anterior
            </Button>
            <span>
              {page} / {pages}
            </span>
            <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Seguinte
            </Button>
          </div>
        </div>
      )}
      {open && <LogDrawer id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Block({ title, text }: { title: string; text: string | null }) {
  if (!text) return null;
  return (
    <section className="space-y-1">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold text-fg">{title}</h4>
        <Button size="sm" variant="ghost" onClick={() => void navigator.clipboard?.writeText(text)}>
          Copiar
        </Button>
      </div>
      <pre className="max-h-80 overflow-auto rounded-md bg-surface-muted p-3 text-xs whitespace-pre-wrap">
        {text}
      </pre>
    </section>
  );
}

function LogDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({
    queryKey: ['platform-ai-log', id],
    queryFn: () => api<LogDetail>(`/platform/ai/logs/${id}`, { tenant: false }),
  });
  const d = q.data;
  const meta: [string, string][] = d
    ? [
        ['Data', fmtDateTime(d.createdAt)],
        [
          'Empresa',
          d.organizationName
            ? `${d.organizationName}${d.holdingName ? ` (${d.holdingName})` : ''}`
            : 'Plataforma',
        ],
        ['Tipo', KIND[d.kind]],
        ['Política / template', [d.policyCode, d.templateCode].filter(Boolean).join(' · ') || '—'],
        ['Pedido por', d.requestedByEmail ?? '—'],
        ['Provider', d.provider ?? '—'],
        ['Modelo', d.modelUsed ?? d.modelRequested ?? '—'],
        ['Thinking', d.reasoningEnabled ? `Sim, esforço ${d.reasoningEffort}` : 'Não'],
        [
          'Tokens',
          `${d.promptTokens ?? '—'} entrada · ${d.completionTokens ?? '—'} saída · ${d.reasoningTokens ?? '—'} raciocínio`,
        ],
        ['Latência', latency(d.latencyMs)],
        ['Custo', usd4(d.costUsd)],
        ['Fim da resposta', d.finishReason ?? '—'],
      ]
    : [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DrawerContent
        title="Chamada ao LLM"
        description={d ? `${KIND[d.kind]} · ${d.status === 'OK' ? 'sucesso' : 'erro'}` : undefined}
      >
        {q.isLoading && <Spinner className="mx-auto my-8 block" />}
        <ErrorText>{q.error?.message}</ErrorText>
        {d && (
          <div className="space-y-4">
            <dl className="grid grid-cols-[9rem_1fr] gap-y-1.5 text-sm">
              {meta.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-fg-secondary">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            {d.error && <p className="rounded-md bg-critical-soft p-3 text-sm text-critical">{d.error}</p>}
            {d.requestMessages?.map((m, i) => (
              <Block
                key={i}
                title={`Prompt — ${m.role === 'system' ? 'sistema' : m.role === 'user' ? 'utilizador' : m.role}`}
                text={m.content}
              />
            ))}
            {!d.requestMessages && (
              <p className="text-xs text-fg-muted">
                Prompt não disponível (registo anterior a esta funcionalidade ou removido pela retenção de 12
                meses).
              </p>
            )}
            <Block title="Raciocínio" text={d.reasoningText} />
            <Block title="Resposta" text={d.responseText} />
          </div>
        )}
      </DrawerContent>
    </Dialog>
  );
}
