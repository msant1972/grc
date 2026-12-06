import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, ClipboardList, ListChecks, Plus, Route } from 'lucide-react';
import { useMemo, useState } from 'react';
import { StatusBadge } from '../../components/compliance';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input, Select } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner, Tooltip } from '../../components/ui/misc';
import { api } from '../../lib/api';
import { cn } from '../../lib/utils';
import type { ScopeEntry } from '../frameworks/types';
import { fmtDate, type AssessmentDetail, type AssessmentSummary } from './types';

const orgApi = <T,>(path: string, opts: Parameters<typeof api>[1] = {}) =>
  api<T>(path, { ...opts, tenant: false });

const MATURITY_BG = ['bg-level-1', 'bg-level-1', 'bg-level-2', 'bg-level-3', 'bg-level-4', 'bg-level-5'];

/** Diagnósticos de maturidade (CMMI 0–5) com questionário guiado e grelha por controlo. */
export function AssessmentsTab({
  orgId,
  canWrite,
  selected,
  onSelect,
  onRoadmap,
}: {
  orgId: string;
  canWrite: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onRoadmap: () => void;
}) {
  const list = useQuery({
    queryKey: ['assessments', orgId],
    queryFn: () => orgApi<AssessmentSummary[]>(`/organizations/${orgId}/assessments`),
  });
  const [creating, setCreating] = useState(false);

  if (selected)
    return (
      <AssessmentDetailView
        orgId={orgId}
        id={selected}
        canWrite={canWrite}
        onBack={() => onSelect(null)}
        onRoadmap={onRoadmap}
      />
    );
  if (list.isLoading) return <Spinner className="mx-auto my-16 block" />;
  if (list.error) return <ErrorText>{list.error.message}</ErrorText>;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Diagnósticos de maturidade</CardTitle>
        {canWrite && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus /> Novo diagnóstico
          </Button>
        )}
      </CardHeader>
      {list.data!.length === 0 ? (
        <EmptyState icon={ClipboardList} title="Ainda não há diagnósticos">
          Um questionário em linguagem de negócio (24 perguntas) avalia a maturidade de 0 a 5 e gera o plano
          de remediação.
        </EmptyState>
      ) : (
        <table className="w-full text-sm">
          <thead className="border-b border-border text-left text-xs text-fg-secondary">
            <tr>
              <th className="px-5 py-2 font-medium">Diagnóstico</th>
              <th className="px-3 py-2 font-medium">Referencial</th>
              <th className="px-3 py-2 font-medium">Estado</th>
              <th className="px-3 py-2 text-right font-medium">Respostas</th>
              <th className="px-3 py-2 text-right font-medium">Maturidade média</th>
              <th className="px-3 py-2 text-right font-medium">Alvo</th>
              <th className="px-5 py-2 text-right font-medium">Tarefas</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {list.data!.map((a) => (
              <tr key={a.id} className="cursor-pointer hover:bg-muted/50" onClick={() => onSelect(a.id)}>
                <td className="px-5 py-3">
                  <div className="font-medium text-fg">{a.title}</div>
                  <div className="text-xs text-fg-muted">{fmtDate(a.createdAt)}</div>
                </td>
                <td className="px-3 py-3 text-fg-secondary">{a.frameworkName}</td>
                <td className="px-3 py-3">
                  {a.status === 'COMPLETED' ? (
                    <Badge tone="success">Concluído</Badge>
                  ) : (
                    <Badge tone="warning">Em curso</Badge>
                  )}
                </td>
                <td className="px-3 py-3 text-right tabular-nums">{a.responses}</td>
                <td className="px-3 py-3 text-right tabular-nums">{a.averageMaturity?.toFixed(1) ?? '—'}</td>
                <td className="px-3 py-3 text-right tabular-nums">{a.targetMaturity}</td>
                <td className="px-5 py-3 text-right tabular-nums">{a.tasks}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {creating && (
        <CreateDialog
          orgId={orgId}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            onSelect(id);
          }}
        />
      )}
    </Card>
  );
}

function CreateDialog({
  orgId,
  onClose,
  onCreated,
}: {
  orgId: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const qc = useQueryClient();
  const scope = useQuery({
    queryKey: ['fw-scope', orgId],
    queryFn: () => orgApi<ScopeEntry[]>(`/organizations/${orgId}/frameworks`),
  });
  const [framework, setFramework] = useState('');
  const [title, setTitle] = useState(
    `Diagnóstico ${new Date().toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' })}`,
  );
  const [target, setTarget] = useState(3);
  const fw = framework || scope.data?.[0]?.framework.code || '';
  const m = useMutation({
    mutationFn: () =>
      orgApi<AssessmentDetail>(`/organizations/${orgId}/assessments`, {
        method: 'POST',
        body: { framework: fw, title, targetMaturity: target },
      }),
    onSuccess: (a) => {
      void qc.invalidateQueries({ queryKey: ['assessments', orgId] });
      onCreated(a.id);
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Novo diagnóstico"
        description="Avalia os controlos do referencial em âmbito (os referenciais regulatórios avaliam os controlos ISO mapeados)."
      >
        <div className="space-y-4">
          <Field label="Referencial" htmlFor="as-fw">
            <Select id="as-fw" value={fw} onChange={(e) => setFramework(e.target.value)}>
              {scope.data?.map((s) => (
                <option key={s.framework.code} value={s.framework.code}>
                  {s.framework.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Título" htmlFor="as-title">
            <Input id="as-title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field
            label="Maturidade alvo (CMMI)"
            htmlFor="as-target"
            hint="3 = Definido: documentado, aprovado e aplicado."
          >
            <Select id="as-target" value={target} onChange={(e) => setTarget(Number(e.target.value))}>
              {[1, 2, 3, 4, 5].map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={m.isPending}
              disabled={!fw || title.trim().length < 3}
              onClick={() => m.mutate()}
            >
              Criar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function LevelPicker({
  value,
  onChange,
  disabled,
  scale,
  label,
}: {
  value: number | null | undefined;
  onChange: (v: number) => void;
  disabled?: boolean;
  scale: AssessmentDetail['scale'];
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex overflow-hidden rounded-md border border-border"
    >
      {scale.map((s) => (
        <Tooltip key={s.level} content={`${s.level} · ${s.label}: ${s.description}`}>
          <button
            type="button"
            role="radio"
            aria-checked={value === s.level}
            aria-label={`${s.level} — ${s.label}`}
            disabled={disabled}
            onClick={() => onChange(s.level)}
            className={cn(
              'size-8 border-r border-border text-xs font-semibold tabular-nums last:border-r-0 disabled:cursor-not-allowed',
              value === s.level
                ? cn(MATURITY_BG[s.level], 'text-white')
                : 'bg-surface text-fg-secondary hover:bg-muted',
            )}
          >
            {s.level}
          </button>
        </Tooltip>
      ))}
    </div>
  );
}

function AssessmentDetailView({
  orgId,
  id,
  canWrite,
  onBack,
  onRoadmap,
}: {
  orgId: string;
  id: string;
  canWrite: boolean;
  onBack: () => void;
  onRoadmap: () => void;
}) {
  const qc = useQueryClient();
  const key = ['assessment', orgId, id];
  const q = useQuery({
    queryKey: key,
    queryFn: () => orgApi<AssessmentDetail>(`/organizations/${orgId}/assessments/${id}`),
  });
  const [view, setView] = useState<'questions' | 'grid'>('questions');
  const [message, setMessage] = useState<string>();

  const save = useMutation({
    mutationFn: (body: object) =>
      orgApi<AssessmentDetail>(`/organizations/${orgId}/assessments/${id}/answers`, { method: 'PUT', body }),
    onSuccess: (d) => qc.setQueryData(key, d),
  });
  const complete = useMutation({
    mutationFn: () =>
      orgApi<AssessmentDetail & { controlsUpdated: number }>(
        `/organizations/${orgId}/assessments/${id}/complete`,
        { method: 'POST' },
      ),
    onSuccess: (d) => {
      qc.setQueryData(key, d);
      void qc.invalidateQueries({ queryKey: ['assessments', orgId] });
      setMessage(
        `Diagnóstico concluído: ${d.controlsUpdated} controlos com o estado de implementação atualizado.`,
      );
    },
  });
  const roadmap = useMutation({
    mutationFn: () =>
      orgApi<{ created: number; replaced: number; kept: number }>(
        `/organizations/${orgId}/assessments/${id}/roadmap`,
        { method: 'POST' },
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tasks', orgId] });
      void qc.invalidateQueries({ queryKey: ['assessments', orgId] });
      onRoadmap();
    },
  });

  const byDomain = useMemo(() => {
    const m = new Map<string, AssessmentDetail['items']>();
    for (const i of q.data?.items ?? []) m.set(i.domain, [...(m.get(i.domain) ?? []), i]);
    return [...m];
  }, [q.data]);
  const questionsByDomain = useMemo(() => {
    const m = new Map<string, AssessmentDetail['questions']>();
    for (const x of q.data?.questions ?? []) m.set(x.domain, [...(m.get(x.domain) ?? []), x]);
    return [...m];
  }, [q.data]);

  if (q.isLoading) return <Spinner className="mx-auto my-16 block" />;
  if (q.error) return <ErrorText>{q.error.message}</ErrorText>;
  const d = q.data!;
  const editable = canWrite && d.status === 'IN_PROGRESS';
  const pct = d.progress.total ? Math.round((d.progress.answered / d.progress.total) * 100) : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft /> Diagnósticos
        </Button>
        <h2 className="text-base font-semibold text-fg">{d.title}</h2>
        <Badge tone="primary">{d.framework.shortName}</Badge>
        {d.status === 'COMPLETED' ? (
          <Badge tone="success">Concluído {fmtDate(d.completedAt)}</Badge>
        ) : (
          <Badge tone="warning">Em curso</Badge>
        )}
        <div className="ml-auto flex gap-2">
          {editable && (
            <Button
              variant="secondary"
              size="sm"
              disabled={!d.progress.answered}
              loading={complete.isPending}
              onClick={() => {
                if (
                  confirm(
                    'Concluir o diagnóstico? As respostas ficam fechadas e o estado dos controlos é pré-preenchido.',
                  )
                )
                  complete.mutate();
              }}
            >
              <CheckCircle2 /> Concluir
            </Button>
          )}
          {canWrite && (
            <Button
              size="sm"
              disabled={!d.progress.answered}
              loading={roadmap.isPending}
              onClick={() => roadmap.mutate()}
            >
              <Route /> Gerar plano de remediação
            </Button>
          )}
        </div>
      </div>
      <ErrorText>{(save.error ?? complete.error ?? roadmap.error)?.message}</ErrorText>
      {message && <p className="rounded-md bg-success-soft px-3 py-2 text-sm text-success">{message}</p>}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <div className="text-xs text-fg-secondary">Progresso</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">{pct}%</div>
          <div className="mt-2 h-1.5 rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-1 text-xs text-fg-muted">
            {d.progress.answered} de {d.progress.total} controlos
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-fg-secondary">Maturidade média</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">
            {d.averageMaturity?.toFixed(1) ?? '—'}
          </div>
          <div className="text-xs text-fg-muted">Alvo: {d.targetMaturity}</div>
        </Card>
        <Card className="p-4 text-xs text-fg-secondary">
          <div className="mb-1 font-medium text-fg">Escala CMMI</div>
          {d.scale.map((s) => (
            <div key={s.level}>
              <span className="font-semibold tabular-nums">{s.level}</span> {s.label}
            </div>
          ))}
        </Card>
      </div>

      <div className="flex gap-1 border-b border-border" role="tablist">
        {(
          [
            ['questions', 'Questionário guiado', ListChecks],
            ['grid', 'Grelha por controlo', ClipboardList],
          ] as const
        ).map(([v, label, Icon]) => (
          <button
            key={v}
            role="tab"
            aria-selected={view === v}
            onClick={() => setView(v)}
            className={cn(
              '-mb-px flex items-center gap-1.5 border-b-2 px-4 py-2 text-sm',
              view === v
                ? 'border-primary font-medium text-fg'
                : 'border-transparent text-fg-secondary hover:text-fg',
            )}
          >
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </div>

      {view === 'questions' &&
        (d.questions.length === 0 ? (
          <Card className="p-6 text-sm text-fg-secondary">
            Este referencial não tem questionário guiado: use a grelha por controlo.
          </Card>
        ) : (
          questionsByDomain.map(([domain, qs]) => (
            <Card key={domain}>
              <CardHeader>
                <CardTitle>{domain}</CardTitle>
              </CardHeader>
              <CardBody className="divide-y divide-border p-0">
                {qs.map((x) => (
                  <div key={x.id} className="grid gap-3 px-5 py-4 lg:grid-cols-[1fr_auto]">
                    <div>
                      <p className="text-sm text-fg">{x.question}</p>
                      <p className="mt-1 text-xs text-fg-muted">
                        Controlos: {x.controls.join(', ')} · Evidências: {x.evidence.join('; ')}
                      </p>
                    </div>
                    <LevelPicker
                      label={x.question}
                      scale={d.scale}
                      value={d.answers[x.id]}
                      disabled={!editable || save.isPending}
                      onChange={(v) => save.mutate({ answers: { [x.id]: v } })}
                    />
                  </div>
                ))}
              </CardBody>
            </Card>
          ))
        ))}

      {view === 'grid' &&
        byDomain.map(([domain, items]) => (
          <Card key={domain}>
            <CardHeader>
              <CardTitle>{domain}</CardTitle>
              <span className="text-xs text-fg-muted">
                {items.filter((i) => i.currentMaturity !== null).length}/{items.length}
              </span>
            </CardHeader>
            <table className="w-full text-sm">
              <tbody className="divide-y divide-border">
                {items.map((i) => (
                  <tr key={i.controlId} className={cn(!i.isApplicable && 'opacity-50')}>
                    <td className="w-24 px-5 py-2 font-mono text-xs text-fg-secondary">{i.code}</td>
                    <td className="px-3 py-2">{i.title}</td>
                    <td className="px-3 py-2">
                      {i.isApplicable ? <StatusBadge status={i.status} /> : <Badge>Não aplicável</Badge>}
                    </td>
                    <td className="px-5 py-2 text-right">
                      <LevelPicker
                        label={`${i.code} ${i.title}`}
                        scale={d.scale}
                        value={i.currentMaturity}
                        disabled={!editable || save.isPending}
                        onChange={(v) =>
                          save.mutate({ responses: [{ controlId: i.controlId, currentMaturity: v }] })
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ))}
    </div>
  );
}
