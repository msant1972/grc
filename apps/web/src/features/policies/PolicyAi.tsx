import { useMutation, useQuery } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Markdown } from '../../components/Markdown';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Textarea } from '../../components/ui/input';
import { ErrorText, Spinner } from '../../components/ui/misc';
import { fmtDateTime, orgApi } from '../../lib/org-api';
import type { ScopeEntry } from '../frameworks/types';

type Kind = 'POLICY_ANALYSIS' | 'POLICY_DRAFT';
interface AiRequest {
  id: string;
  kind: Kind;
  status: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED';
  model: string | null;
  costUsd: string | null;
  error: string | null;
  appliedVersionId: string | null;
  createdAt: string;
  resultMarkdown?: string | null;
  resultJson?: Analysis | null;
}
interface Analysis {
  summary: string;
  score: number;
  coveredRequirements: string[];
  gaps: {
    requirementCode: string;
    issue: string;
    recommendation: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  }[];
  inconsistencies: string[];
  suggestedText?: string | null;
}

const SEVERITY = { LOW: 'neutral', MEDIUM: 'warning', HIGH: 'high', CRITICAL: 'critical' } as const;
const STATUS: Record<AiRequest['status'], string> = {
  QUEUED: 'Em fila',
  RUNNING: 'A processar',
  DONE: 'Concluído',
  FAILED: 'Falhou',
};

/** Botões "Analisar com IA" / "Gerar rascunho com IA" e histórico dos pedidos da política. */
export function PolicyAiPanel({
  orgId,
  policyId,
  onApplied,
  blockedBy,
}: {
  orgId: string;
  policyId: string;
  onApplied: () => void;
  /** Impedimento quando há uma versão em revisão ou aprovada por publicar. */
  blockedBy?: string;
}) {
  const status = useQuery({
    queryKey: ['ai-status', orgId],
    queryFn: () => orgApi<{ enabled: boolean }>(`/organizations/${orgId}/ai/status`),
  });
  const [dialog, setDialog] = useState<Kind | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const history = useQuery({
    queryKey: ['ai-requests', orgId, policyId],
    queryFn: () => orgApi<AiRequest[]>(`/organizations/${orgId}/policies/${policyId}/ai/requests`),
    enabled: !!status.data?.enabled,
    refetchInterval: (q) =>
      q.state.data?.some((r) => r.status === 'QUEUED' || r.status === 'RUNNING') ? 3000 : false,
  });
  // Quando um pedido em curso termina (p.ex. rascunho de um template), atualiza a política.
  const wasPending = useRef(false);
  const pending = !!history.data?.some((r) => r.status === 'QUEUED' || r.status === 'RUNNING');
  useEffect(() => {
    if (wasPending.current && !pending) onApplied();
    wasPending.current = pending;
  }, [pending, onApplied]);
  if (!status.data?.enabled) return null;
  return (
    <section className="space-y-3 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles className="size-4 text-primary" aria-hidden />
        <span className="text-sm font-medium text-fg">Assistente de IA</span>
        <span className="flex-1" />
        <Button size="sm" variant="secondary" onClick={() => setDialog('POLICY_ANALYSIS')}>
          Analisar com IA
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setDialog('POLICY_DRAFT')}>
          Gerar rascunho com IA
        </Button>
      </div>
      {history.data && history.data.length > 0 && (
        <ul className="divide-y divide-border text-sm">
          {history.data.map((r) => (
            <li key={r.id} className="flex items-center gap-2 py-1.5">
              <span className="flex-1">
                {r.kind === 'POLICY_ANALYSIS' ? 'Análise' : 'Rascunho'} · {fmtDateTime(r.createdAt)}
                {r.model && <span className="text-xs text-fg-muted"> · {r.model}</span>}
                {r.costUsd && (
                  <span className="text-xs text-fg-muted"> · ${Number(r.costUsd).toFixed(4)}</span>
                )}
              </span>
              <Badge tone={r.status === 'DONE' ? 'success' : r.status === 'FAILED' ? 'critical' : 'neutral'}>
                {STATUS[r.status]}
              </Badge>
              {(r.status === 'DONE' || r.status === 'FAILED') && (
                <Button size="sm" variant="ghost" onClick={() => setOpen(r.id)}>
                  Ver
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {dialog && (
        <RequestDialog
          orgId={orgId}
          policyId={policyId}
          kind={dialog}
          onClose={() => setDialog(null)}
          onCreated={(id) => {
            setDialog(null);
            void history.refetch();
            void id;
          }}
        />
      )}
      {open && (
        <ResultDialog
          orgId={orgId}
          policyId={policyId}
          rid={open}
          blockedBy={blockedBy}
          onClose={() => setOpen(null)}
          onApplied={() => {
            void history.refetch();
            onApplied();
          }}
        />
      )}
    </section>
  );
}

function RequestDialog({
  orgId,
  policyId,
  kind,
  onClose,
  onCreated,
}: {
  orgId: string;
  policyId: string;
  kind: Kind;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const fw = useQuery({
    queryKey: ['frameworks-scope', orgId],
    queryFn: () => orgApi<ScopeEntry[]>(`/organizations/${orgId}/frameworks`),
  });
  const [picked, setPicked] = useState<string[] | null>(null);
  const [instructions, setInstructions] = useState('');
  const selected = picked ?? fw.data?.map((e) => e.framework.code) ?? [];
  const m = useMutation({
    mutationFn: () =>
      orgApi<{ id: string }>(
        `/organizations/${orgId}/policies/${policyId}/ai/${kind === 'POLICY_ANALYSIS' ? 'analyze' : 'draft'}`,
        { method: 'POST', body: { frameworkCodes: selected, instructions: instructions || undefined } },
      ),
    onSuccess: (r) => onCreated(r.id),
  });
  const analysis = kind === 'POLICY_ANALYSIS';
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={analysis ? 'Analisar política com IA' : 'Gerar rascunho com IA'}
        description="O texto da política e os requisitos selecionados são enviados ao OpenRouter. O resultado é uma sugestão e exige revisão humana."
      >
        <div className="space-y-4">
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium text-fg">Referenciais a cobrir</legend>
            {fw.isLoading && <Spinner />}
            {fw.data?.length === 0 && (
              <p className="text-xs text-fg-muted">
                A entidade ainda não adotou referenciais; será usada a ISO/IEC 27001:2022 como boa prática.
              </p>
            )}
            {fw.data?.map((e) => (
              <label key={e.framework.code} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--color-primary)]"
                  checked={selected.includes(e.framework.code)}
                  onChange={(ev) =>
                    setPicked(
                      ev.target.checked
                        ? [...selected, e.framework.code]
                        : selected.filter((x) => x !== e.framework.code),
                    )
                  }
                />
                {e.framework.name}
              </label>
            ))}
          </fieldset>
          <Field label="Instruções adicionais (opcional)" htmlFor="ai-instr">
            <Textarea
              id="ai-instr"
              rows={3}
              maxLength={4000}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button loading={m.isPending} onClick={() => m.mutate()}>
              {analysis ? 'Analisar' : 'Gerar'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ResultDialog({
  orgId,
  policyId,
  rid,
  onClose,
  onApplied,
  blockedBy,
}: {
  orgId: string;
  policyId: string;
  rid: string;
  onClose: () => void;
  onApplied: () => void;
  blockedBy?: string;
}) {
  const q = useQuery({
    queryKey: ['ai-request', rid],
    queryFn: () => orgApi<AiRequest>(`/organizations/${orgId}/policies/${policyId}/ai/requests/${rid}`),
  });
  const apply = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/policies/${policyId}/ai/requests/${rid}/apply`, { method: 'POST' }),
    onSuccess: () => {
      onApplied();
      onClose();
    },
  });
  const r = q.data;
  const a = r?.resultJson;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={r?.kind === 'POLICY_DRAFT' ? 'Rascunho gerado' : 'Análise da política'}
        className="w-[min(92vw,52rem)]"
      >
        {q.isLoading && <Spinner className="mx-auto my-8 block" />}
        <ErrorText>{q.error?.message ?? r?.error ?? apply.error?.message}</ErrorText>
        {r?.status === 'DONE' && r.kind === 'POLICY_ANALYSIS' && (
          <div className="space-y-4">
            {a ? (
              <>
                <p className="text-sm">
                  <strong>Cobertura estimada: {Math.round(a.score)}%.</strong> {a.summary}
                </p>
                {a.gaps.length > 0 && (
                  <table className="w-full text-left text-sm">
                    <thead className="text-xs text-fg-muted">
                      <tr>
                        <th className="py-1 pr-2">Gravidade</th>
                        <th className="pr-2">Requisito</th>
                        <th>Lacuna e recomendação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {a.gaps.map((g, i) => (
                        <tr key={i} className="border-t border-border align-top">
                          <td className="py-1.5 pr-2">
                            <Badge tone={SEVERITY[g.severity]}>{g.severity}</Badge>
                          </td>
                          <td className="pr-2 font-mono text-xs">{g.requirementCode || '—'}</td>
                          <td>
                            {g.issue}
                            <div className="text-xs text-fg-secondary">→ {g.recommendation}</div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {a.inconsistencies.length > 0 && (
                  <div>
                    <h4 className="text-sm font-semibold">Incoerências</h4>
                    <ul className="list-disc pl-5 text-sm">
                      {a.inconsistencies.map((x, i) => (
                        <li key={i}>{x}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {a.suggestedText && (
                  <div>
                    <h4 className="text-sm font-semibold">Texto sugerido</h4>
                    <div className="max-h-80 overflow-auto rounded-md border border-border p-4">
                      <Markdown>{a.suggestedText}</Markdown>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="max-h-96 overflow-auto rounded-md border border-border p-4">
                <Markdown>{r.resultMarkdown ?? ''}</Markdown>
              </div>
            )}
          </div>
        )}
        {r?.status === 'DONE' && r.kind === 'POLICY_DRAFT' && (
          <div className="space-y-3">
            <div className="max-h-[28rem] overflow-auto rounded-md border border-border p-4">
              <Markdown>{r.resultMarkdown ?? ''}</Markdown>
            </div>
            {blockedBy && <p className="text-xs text-warning">{blockedBy}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                Fechar
              </Button>
              <Button
                variant="secondary"
                onClick={() => void navigator.clipboard?.writeText(r.resultMarkdown ?? '')}
              >
                Copiar texto
              </Button>
              <Button
                loading={apply.isPending}
                disabled={!!r.appliedVersionId || !!blockedBy}
                onClick={() => apply.mutate()}
              >
                {r.appliedVersionId ? 'Já utilizado' : 'Usar como rascunho'}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface TemplateOption {
  id: string;
  code: string;
  name: string;
}

/** Dentro do editor de versões: gera o texto com IA (opcionalmente a partir de um template) e entrega-o ao editor, sem criar versão. */
export function VersionAiAssist({
  orgId,
  policyId,
  policyTemplateId,
  hasContent,
  onResult,
}: {
  orgId: string;
  policyId: string;
  policyTemplateId?: string | null;
  hasContent: boolean;
  onResult: (markdown: string) => void;
}) {
  const status = useQuery({
    queryKey: ['ai-status', orgId],
    queryFn: () => orgApi<{ enabled: boolean }>(`/organizations/${orgId}/ai/status`),
  });
  const templates = useQuery({
    queryKey: ['policy-templates', orgId],
    queryFn: () => orgApi<TemplateOption[]>(`/organizations/${orgId}/policy-templates`),
  });
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [instructions, setInstructions] = useState('');
  const [rid, setRid] = useState<string | null>(null);
  const chosen = templateId ?? policyTemplateId ?? '';
  const start = useMutation({
    mutationFn: () =>
      orgApi<{ id: string }>(`/organizations/${orgId}/policies/${policyId}/ai/draft`, {
        method: 'POST',
        body: { templateId: chosen || undefined, instructions: instructions || undefined },
      }),
    onSuccess: (r) => setRid(r.id),
  });
  const req = useQuery({
    queryKey: ['ai-request', rid],
    queryFn: () => orgApi<AiRequest>(`/organizations/${orgId}/policies/${policyId}/ai/requests/${rid}`),
    enabled: !!rid,
    refetchInterval: (q) =>
      q.state.data?.status === 'QUEUED' || q.state.data?.status === 'RUNNING' ? 2500 : false,
  });
  const delivered = useRef<string | null>(null);
  useEffect(() => {
    const r = req.data;
    if (r?.status === 'DONE' && r.resultMarkdown && delivered.current !== r.id) {
      delivered.current = r.id;
      onResult(r.resultMarkdown);
    }
  }, [req.data, onResult]);
  if (!status.data?.enabled) return null;
  const running = start.isPending || req.data?.status === 'QUEUED' || req.data?.status === 'RUNNING';
  return (
    <section className="space-y-2 rounded-md border border-border p-3">
      <div className="flex items-center gap-2 text-sm font-medium text-fg">
        <Sparkles className="size-4 text-primary" aria-hidden /> Gerar texto com IA
      </div>
      <p className="text-xs text-fg-secondary">
        Usa o prompt do template e o perfil da entidade
        {hasContent ? '; o texto gerado substitui o conteúdo do editor (reveja antes de guardar).' : '.'}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Template" htmlFor="va-tpl">
          <select
            id="va-tpl"
            className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm text-fg"
            value={chosen}
            onChange={(e) => setTemplateId(e.target.value)}
          >
            <option value="">— Sem template (prompt genérico) —</option>
            {templates.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.code} — {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Instruções adicionais" htmlFor="va-instr">
          <input
            id="va-instr"
            maxLength={4000}
            className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm text-fg"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
          />
        </Field>
      </div>
      <ErrorText>{start.error?.message ?? req.data?.error ?? undefined}</ErrorText>
      <div className="flex items-center justify-end gap-2">
        {running && <span className="text-xs text-fg-muted">A gerar… pode demorar alguns minutos.</span>}
        <Button size="sm" variant="secondary" loading={running} onClick={() => start.mutate()}>
          Gerar com IA
        </Button>
      </div>
    </section>
  );
}
