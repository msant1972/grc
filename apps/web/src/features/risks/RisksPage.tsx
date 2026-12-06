import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Gavel, Link2, Plus, ShieldAlert, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent, DrawerContent } from '../../components/ui/dialog';
import { Field, Input, Select } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { useActiveOrg, usePermissions } from '../../hooks/useMe';
import { api } from '../../lib/api';
import { cn } from '../../lib/utils';
import { useSession, useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import {
  IMPACT_LABELS,
  LIKELIHOOD_LABELS,
  RISK_LEVEL_LABELS,
  RISK_LEVEL_TONES,
  RISK_STATUS_LABELS,
  riskLevelOf,
  STRATEGY_LABELS,
  type Asset,
  type Heatmap,
  type Risk,
  type RiskDetail,
  type RiskLevel,
  type Soa,
} from './types';

const orgApi = <T,>(path: string, opts: Parameters<typeof api>[1] = {}) =>
  api<T>(path, { ...opts, tenant: false });
const MANAGE = ['FULL', 'GROUP', 'LOCAL', 'SUBTREE', 'CHILDREN_ONLY'];

const LEVEL_CELL: Record<RiskLevel, string> = {
  LOW: 'bg-level-5/80',
  MEDIUM: 'bg-level-3/80',
  HIGH: 'bg-level-2/85',
  CRITICAL: 'bg-level-1/90',
};

type View = 'inherent' | 'residual';

/** Gestão de Riscos (Fase 4): heatmap 5×5 interativo, registo, tratamento e aceitação formal. */
export function RisksPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const { data: perms } = usePermissions();
  const scopes = perms?.permissions['risks.edit'].scopes ?? [];
  const manage = scopes.some((s) => MANAGE.includes(s));
  const [view, setView] = useState<View>('residual');
  const [cell, setCell] = useState<{ l: number; i: number } | null>(null);
  const [level, setLevel] = useState<RiskLevel | ''>('');
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const heat = useQuery({
    queryKey: ['risk-heatmap', orgId],
    queryFn: () => orgApi<Heatmap>(`/organizations/${orgId}/risks/heatmap`),
    enabled: !!orgId,
  });
  const qs = new URLSearchParams({ view });
  if (cell) {
    qs.set('likelihood', String(cell.l));
    qs.set('impact', String(cell.i));
  }
  if (level) qs.set('level', level);
  const list = useQuery({
    queryKey: ['risks', orgId, qs.toString()],
    queryFn: () => orgApi<Risk[]>(`/organizations/${orgId}/risks?${qs}`),
    enabled: !!orgId,
  });

  const grid = heat.data ? heat.data[view] : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Gestão de Riscos"
        subtitle={`${org?.name ?? ''} · Matriz 5×5 (probabilidade × impacto), tratamento e aceitação (ISO/IEC 27001:2022, 6.1.3).`}
        actions={
          manage && (
            <Button onClick={() => setCreating(true)}>
              <Plus /> Novo risco
            </Button>
          )
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,30rem)_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Heatmap de risco</CardTitle>
            <div
              className="inline-flex rounded-md border border-border p-0.5 text-xs"
              role="tablist"
              aria-label="Vista do heatmap"
            >
              {(['inherent', 'residual'] as const).map((v) => (
                <button
                  key={v}
                  role="tab"
                  aria-selected={view === v}
                  onClick={() => {
                    setView(v);
                    setCell(null);
                  }}
                  className={cn(
                    'rounded px-2.5 py-1',
                    view === v ? 'bg-primary text-white' : 'text-fg-secondary hover:text-fg',
                  )}
                >
                  {v === 'inherent' ? 'Inerente' : 'Residual'}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardBody>
            {heat.isLoading && <Spinner className="mx-auto block" />}
            <ErrorText>{heat.error?.message}</ErrorText>
            {grid && heat.data && (
              <>
                <div className="flex gap-2">
                  <div className="flex w-5 items-center justify-center">
                    <span className="-rotate-90 text-xs whitespace-nowrap text-fg-secondary">
                      Probabilidade
                    </span>
                  </div>
                  <div className="flex-1">
                    <div
                      className="grid grid-cols-[auto_repeat(5,minmax(0,1fr))] gap-1"
                      role="grid"
                      aria-label="Matriz de risco 5×5"
                    >
                      {[5, 4, 3, 2, 1].map((l) => (
                        <div key={l} role="row" className="contents">
                          <div
                            className="flex items-center justify-end pr-1 text-xs text-fg-secondary"
                            title={LIKELIHOOD_LABELS[l]}
                          >
                            {l}
                          </div>
                          {[1, 2, 3, 4, 5].map((i) => {
                            const n = grid[l - 1]![i - 1]!;
                            const score = l * i;
                            const lvl = riskLevelOf(score);
                            const selected = cell?.l === l && cell?.i === i;
                            const above = score > heat.data.appetiteThreshold;
                            return (
                              <button
                                key={i}
                                role="gridcell"
                                aria-selected={selected}
                                aria-label={`Probabilidade ${l} (${LIKELIHOOD_LABELS[l]}), impacto ${i} (${IMPACT_LABELS[i]}): ${n} riscos, nível ${RISK_LEVEL_LABELS[lvl]}`}
                                onClick={() => setCell(selected ? null : { l, i })}
                                className={cn(
                                  'relative flex aspect-square items-center justify-center rounded-md text-sm font-semibold text-white transition',
                                  LEVEL_CELL[lvl],
                                  n === 0 && 'opacity-45',
                                  selected && 'ring-2 ring-fg ring-offset-2 ring-offset-surface',
                                  'hover:opacity-100 hover:brightness-110',
                                )}
                              >
                                {n > 0 ? n : ''}
                                {above && (
                                  <span
                                    className="absolute top-1 right-1 size-1.5 rounded-full bg-white/80"
                                    aria-hidden
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ))}
                      <div />
                      {[1, 2, 3, 4, 5].map((i) => (
                        <div
                          key={i}
                          className="text-center text-xs text-fg-secondary"
                          title={IMPACT_LABELS[i]}
                        >
                          {i}
                        </div>
                      ))}
                    </div>
                    <div className="mt-1 text-center text-xs text-fg-secondary">Impacto</div>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2 text-xs">
                  {(Object.keys(RISK_LEVEL_LABELS) as RiskLevel[]).map((l) => (
                    <button
                      key={l}
                      onClick={() => setLevel(level === l ? '' : l)}
                      aria-pressed={level === l}
                      className={cn(
                        'rounded-full',
                        level === l && 'ring-2 ring-primary ring-offset-1 ring-offset-surface',
                      )}
                    >
                      <Badge tone={RISK_LEVEL_TONES[l]}>
                        {RISK_LEVEL_LABELS[l]}: {heat.data.byLevel[l]}
                      </Badge>
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-xs text-fg-muted">
                  Apetite de risco: pontuação ≤ {heat.data.appetiteThreshold}. As células com ponto
                  excedem-no: a aceitação exige também o CISO da Holding.
                </p>
              </>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              Registo de riscos
              {cell && (
                <span className="ml-2 text-xs font-normal text-fg-secondary">
                  P{cell.l} × I{cell.i} ({view === 'inherent' ? 'inerente' : 'residual'})
                </span>
              )}
            </CardTitle>
            {(cell || level) && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setCell(null);
                  setLevel('');
                }}
              >
                <X /> Limpar filtros
              </Button>
            )}
          </CardHeader>
          {list.isLoading && <Spinner className="mx-auto my-10 block" />}
          <ErrorText>{list.error?.message}</ErrorText>
          {list.data?.length === 0 && (
            <EmptyState
              icon={ShieldAlert}
              title={cell || level ? 'Sem riscos neste filtro' : 'Sem riscos registados'}
            >
              Identifique ameaças aos ativos, avalie probabilidade e impacto (1–5) e defina o tratamento.
            </EmptyState>
          )}
          {!!list.data?.length && (
            <table className="w-full text-sm">
              <thead className="border-b border-border text-left text-xs text-fg-secondary">
                <tr>
                  <th className="px-5 py-2 font-medium">Risco</th>
                  <th className="px-3 py-2 text-center font-medium">Inerente</th>
                  <th className="px-3 py-2 text-center font-medium">Residual</th>
                  <th className="px-3 py-2 font-medium">Tratamento</th>
                  <th className="px-5 py-2 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {list.data.map((r) => (
                  <tr key={r.id} className="cursor-pointer hover:bg-muted/50" onClick={() => setOpen(r.id)}>
                    <td className="px-5 py-3">
                      <div className="font-medium text-fg">{r.title}</div>
                      <div className="text-xs text-fg-muted">
                        {[r.assetName, r.ownerName].filter(Boolean).join(' · ') || '—'}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-center">
                      <ScorePill score={r.inherentScore} />
                    </td>
                    <td className="px-3 py-3 text-center">
                      {r.residualScore ? <ScorePill score={r.residualScore} /> : '—'}
                    </td>
                    <td className="px-3 py-3 text-fg-secondary">
                      {r.treatmentStrategy ? STRATEGY_LABELS[r.treatmentStrategy] : '—'}
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap gap-1">
                        <Badge
                          tone={
                            r.status === 'ACCEPTED'
                              ? 'success'
                              : r.status === 'CLOSED'
                                ? 'neutral'
                                : 'primary'
                          }
                        >
                          {RISK_STATUS_LABELS[r.status]}
                        </Badge>
                        {r.pendingHoldingApproval && <Badge tone="warning">Aguarda Holding</Badge>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      {orgId && open && <RiskDrawer orgId={orgId} id={open} manage={manage} onClose={() => setOpen(null)} />}
      {orgId && creating && <RiskDialog orgId={orgId} risk={null} onClose={() => setCreating(false)} />}
    </div>
  );
}

function ScorePill({ score }: { score: number }) {
  const l = riskLevelOf(score);
  return (
    <span className="inline-flex items-center gap-1" title={RISK_LEVEL_LABELS[l]}>
      <Badge tone={RISK_LEVEL_TONES[l]} className="tabular-nums">
        {score}
      </Badge>
    </span>
  );
}

function useInvalidateRisks(orgId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['risks', orgId] });
    void qc.invalidateQueries({ queryKey: ['risk', orgId] });
    void qc.invalidateQueries({ queryKey: ['risk-heatmap', orgId] });
  };
}

function RiskDrawer({
  orgId,
  id,
  manage,
  onClose,
}: {
  orgId: string;
  id: string;
  manage: boolean;
  onClose: () => void;
}) {
  const userId = useSession((s) => s.user?.id);
  const { data: perms } = usePermissions();
  const isHoldingCiso = !!perms?.roles.includes('HOLDING_CISO');
  const invalidate = useInvalidateRisks(orgId);
  const q = useQuery({
    queryKey: ['risk', orgId, id],
    queryFn: () => orgApi<RiskDetail>(`/organizations/${orgId}/risks/${id}`),
  });
  const [editing, setEditing] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [linking, setLinking] = useState(false);
  const approve = useMutation({
    mutationFn: () => orgApi(`/organizations/${orgId}/risks/${id}/holding-approval`, { method: 'POST' }),
    onSuccess: invalidate,
  });
  const del = useMutation({
    mutationFn: () => orgApi(`/organizations/${orgId}/risks/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      invalidate();
      onClose();
    },
  });
  const r = q.data;
  const isOwner = !!r && r.ownerUserId === userId;
  const canEdit = manage || isOwner;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DrawerContent
        title={r?.title ?? 'Risco'}
        description={r?.assetName ? `Ativo: ${r.assetName}` : undefined}
      >
        {q.isLoading && <Spinner className="mx-auto block" />}
        <ErrorText>{(q.error ?? approve.error ?? del.error)?.message}</ErrorText>
        {r && (
          <div className="space-y-6 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <Card className="p-3">
                <div className="text-xs text-fg-secondary">Inerente</div>
                <div className="mt-1 flex items-center gap-2">
                  <ScorePill score={r.inherentScore} />
                  <span className="text-xs text-fg-muted">
                    P{r.inherentLikelihood} × I{r.inherentImpact}
                  </span>
                </div>
              </Card>
              <Card className="p-3">
                <div className="text-xs text-fg-secondary">Residual</div>
                <div className="mt-1 flex items-center gap-2">
                  {r.residualScore ? (
                    <>
                      <ScorePill score={r.residualScore} />
                      <span className="text-xs text-fg-muted">
                        P{r.residualLikelihood} × I{r.residualImpact}
                      </span>
                    </>
                  ) : (
                    <span className="text-fg-muted">Por avaliar</span>
                  )}
                </div>
              </Card>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              <dt className="text-fg-secondary">Estado</dt>
              <dd className="flex flex-wrap gap-1">
                <Badge tone={r.status === 'ACCEPTED' ? 'success' : 'primary'}>
                  {RISK_STATUS_LABELS[r.status]}
                </Badge>
                {r.aboveAppetite && <Badge tone="high">Acima do apetite</Badge>}
                {r.pendingHoldingApproval && <Badge tone="warning">Aguarda aprovação da Holding</Badge>}
              </dd>
              <dt className="text-fg-secondary">Proprietário</dt>
              <dd>{r.ownerName ?? '—'}</dd>
              <dt className="text-fg-secondary">Estratégia</dt>
              <dd>{r.treatmentStrategy ? STRATEGY_LABELS[r.treatmentStrategy] : '—'}</dd>
              <dt className="text-fg-secondary">Ameaça</dt>
              <dd className="whitespace-pre-line">{r.threatDescription ?? '—'}</dd>
              <dt className="text-fg-secondary">Plano de tratamento</dt>
              <dd className="whitespace-pre-line">{r.treatmentPlan ?? '—'}</dd>
              {r.acceptedBy && (
                <>
                  <dt className="text-fg-secondary">Aceitação</dt>
                  <dd>
                    {r.acceptedByName} em {new Date(r.acceptedAt!).toLocaleDateString('pt-PT')}
                    {r.holdingApprovedByName && ` · aprovada pela Holding (${r.holdingApprovedByName})`}
                    <p className="mt-1 text-xs text-fg-secondary">{r.acceptanceJustification}</p>
                  </dd>
                </>
              )}
            </dl>

            <section>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-medium text-fg">Controlos mitigadores ({r.linkedControls.length})</h3>
                {canEdit && (
                  <Button size="sm" variant="ghost" onClick={() => setLinking(true)}>
                    <Link2 /> Gerir
                  </Button>
                )}
              </div>
              {r.linkedControls.length === 0 ? (
                <p className="text-xs text-fg-muted">
                  Nenhum controlo ligado. Os riscos ligados elevam a prioridade no plano de remediação.
                </p>
              ) : (
                <ul className="space-y-1">
                  {r.linkedControls.map((c) => (
                    <li key={c.organizationControlId} className="flex gap-2">
                      <span className="w-16 shrink-0 font-mono text-xs text-fg-secondary">{c.code}</span>
                      <span>{c.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div className="flex flex-wrap gap-2 border-t border-border pt-4">
              {canEdit && (
                <Button variant="secondary" onClick={() => setEditing(true)}>
                  Editar avaliação
                </Button>
              )}
              {isOwner && r.status !== 'ACCEPTED' && r.status !== 'CLOSED' && !r.pendingHoldingApproval && (
                <Button variant="secondary" onClick={() => setAccepting(true)}>
                  <CheckCircle2 /> Aceitar risco
                </Button>
              )}
              {isHoldingCiso && r.pendingHoldingApproval && (
                <Button loading={approve.isPending} onClick={() => approve.mutate()}>
                  <Gavel /> Aprovar aceitação (Holding)
                </Button>
              )}
              {manage && (
                <Button
                  variant="ghost"
                  className="ml-auto text-critical"
                  onClick={() => confirm('Remover este risco?') && del.mutate()}
                >
                  <Trash2 /> Remover
                </Button>
              )}
            </div>
          </div>
        )}
        {r && editing && (
          <RiskDialog orgId={orgId} risk={r} ownerOnly={!manage} onClose={() => setEditing(false)} />
        )}
        {r && accepting && <AcceptDialog orgId={orgId} risk={r} onClose={() => setAccepting(false)} />}
        {r && linking && <LinkControlsDialog orgId={orgId} risk={r} onClose={() => setLinking(false)} />}
      </DrawerContent>
    </Dialog>
  );
}

function RiskDialog({
  orgId,
  risk,
  ownerOnly = false,
  onClose,
}: {
  orgId: string;
  risk: Risk | null;
  ownerOnly?: boolean;
  onClose: () => void;
}) {
  const invalidate = useInvalidateRisks(orgId);
  const assets = useQuery({
    queryKey: ['assets', orgId],
    queryFn: () => orgApi<Asset[]>(`/organizations/${orgId}/assets`),
  });
  const owners = useQuery({
    queryKey: ['assignable-owners', orgId],
    queryFn: () =>
      orgApi<{ id: string; fullName: string }[]>(`/organizations/${orgId}/controls/assignable-owners`),
    staleTime: 5 * 60_000,
  });
  const [f, setF] = useState({
    title: risk?.title ?? '',
    threatDescription: risk?.threatDescription ?? '',
    assetId: risk?.assetId ?? '',
    inherentLikelihood: risk?.inherentLikelihood ?? 3,
    inherentImpact: risk?.inherentImpact ?? 3,
    residualLikelihood: risk?.residualLikelihood ?? 0,
    residualImpact: risk?.residualImpact ?? 0,
    treatmentStrategy:
      risk?.treatmentStrategy && risk.treatmentStrategy !== 'ACCEPT' ? risk.treatmentStrategy : '',
    treatmentPlan: risk?.treatmentPlan ?? '',
    ownerUserId: risk?.ownerUserId ?? '',
    status: risk && risk.status !== 'ACCEPTED' ? risk.status : 'OPEN',
  });
  const hasResidual = f.residualLikelihood > 0 && f.residualImpact > 0;
  const m = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        title: f.title,
        threatDescription: f.threatDescription || null,
        assetId: f.assetId || null,
        inherentLikelihood: f.inherentLikelihood,
        inherentImpact: f.inherentImpact,
        residualLikelihood: hasResidual ? f.residualLikelihood : null,
        residualImpact: hasResidual ? f.residualImpact : null,
        treatmentPlan: f.treatmentPlan || null,
      };
      if (f.treatmentStrategy || !risk || risk.treatmentStrategy !== 'ACCEPT')
        body.treatmentStrategy = f.treatmentStrategy || null;
      if (!ownerOnly) body.ownerUserId = f.ownerUserId || null;
      if (!risk || risk.status !== 'ACCEPTED' || f.status !== 'OPEN') body.status = f.status;
      return risk
        ? orgApi(`/organizations/${orgId}/risks/${risk.id}`, { method: 'PATCH', body })
        : orgApi(`/organizations/${orgId}/risks`, { method: 'POST', body });
    },
    onSuccess: () => {
      invalidate();
      onClose();
    },
  });
  const levelSelect = (
    k: 'inherentLikelihood' | 'inherentImpact' | 'residualLikelihood' | 'residualImpact',
    labels: string[],
    optional = false,
  ) => (
    <Select id={`rk-${k}`} value={f[k]} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })}>
      {optional && <option value={0}>—</option>}
      {[1, 2, 3, 4, 5].map((v) => (
        <option key={v} value={v}>
          {v} · {labels[v]}
        </option>
      ))}
    </Select>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={risk ? 'Editar risco' : 'Novo risco'}
        description={
          risk?.status === 'ACCEPTED'
            ? 'Alterar a avaliação ou a estratégia revoga a aceitação.'
            : 'Pontuação = probabilidade × impacto (1–25).'
        }
        className="w-[min(94vw,40rem)]"
      >
        <form
          className="max-h-[72vh] space-y-4 overflow-y-auto pr-1"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Título" htmlFor="rk-title">
            <Input
              id="rk-title"
              value={f.title}
              onChange={(e) => setF({ ...f, title: e.target.value })}
              required
              minLength={3}
            />
          </Field>
          <Field label="Ameaça / cenário" htmlFor="rk-threat">
            <textarea
              id="rk-threat"
              rows={2}
              value={f.threatDescription}
              onChange={(e) => setF({ ...f, threatDescription: e.target.value })}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Ativo" htmlFor="rk-asset">
              <Select
                id="rk-asset"
                value={f.assetId}
                onChange={(e) => setF({ ...f, assetId: e.target.value })}
              >
                <option value="">—</option>
                {assets.data?.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Proprietário do risco" htmlFor="rk-owner">
              <Select
                id="rk-owner"
                value={f.ownerUserId}
                disabled={ownerOnly}
                onChange={(e) => setF({ ...f, ownerUserId: e.target.value })}
              >
                <option value="">—</option>
                {owners.data?.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.fullName}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Probabilidade inerente" htmlFor="rk-inherentLikelihood">
              {levelSelect('inherentLikelihood', LIKELIHOOD_LABELS)}
            </Field>
            <Field label="Impacto inerente" htmlFor="rk-inherentImpact">
              {levelSelect('inherentImpact', IMPACT_LABELS)}
            </Field>
            <Field label="Probabilidade residual" htmlFor="rk-residualLikelihood">
              {levelSelect('residualLikelihood', LIKELIHOOD_LABELS, true)}
            </Field>
            <Field label="Impacto residual" htmlFor="rk-residualImpact">
              {levelSelect('residualImpact', IMPACT_LABELS, true)}
            </Field>
          </div>
          <p className="text-xs text-fg-secondary">
            Inerente: {f.inherentLikelihood * f.inherentImpact} (
            {RISK_LEVEL_LABELS[riskLevelOf(f.inherentLikelihood * f.inherentImpact)]})
            {hasResidual &&
              ` · Residual: ${f.residualLikelihood * f.residualImpact} (${RISK_LEVEL_LABELS[riskLevelOf(f.residualLikelihood * f.residualImpact)]})`}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Estratégia de tratamento"
              htmlFor="rk-strategy"
              hint="A aceitação faz-se com «Aceitar risco»."
            >
              <Select
                id="rk-strategy"
                value={f.treatmentStrategy}
                onChange={(e) =>
                  setF({ ...f, treatmentStrategy: e.target.value as typeof f.treatmentStrategy })
                }
              >
                <option value="">—</option>
                <option value="MITIGATE">Mitigar</option>
                <option value="TRANSFER">Transferir</option>
                <option value="AVOID">Evitar</option>
              </Select>
            </Field>
            <Field label="Estado" htmlFor="rk-status">
              <Select
                id="rk-status"
                value={f.status}
                onChange={(e) => setF({ ...f, status: e.target.value as typeof f.status })}
              >
                <option value="OPEN">Aberto</option>
                <option value="IN_TREATMENT">Em tratamento</option>
                <option value="CLOSED">Fechado</option>
              </Select>
            </Field>
          </div>
          <Field label="Plano de tratamento" htmlFor="rk-plan">
            <textarea
              id="rk-plan"
              rows={3}
              value={f.treatmentPlan}
              onChange={(e) => setF({ ...f, treatmentPlan: e.target.value })}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={m.isPending}>
              Guardar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AcceptDialog({ orgId, risk, onClose }: { orgId: string; risk: Risk; onClose: () => void }) {
  const invalidate = useInvalidateRisks(orgId);
  const [justification, setJ] = useState('');
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/risks/${risk.id}/accept`, { method: 'POST', body: { justification } }),
    onSuccess: () => {
      invalidate();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Aceitar o risco"
        description={
          risk.aboveAppetite
            ? `Pontuação ${risk.score} acima do apetite de risco: depois da sua aceitação, fica a aguardar a aprovação do CISO da Holding.`
            : 'Como proprietário do risco, aceita formalmente o risco residual (ISO/IEC 27001:2022, 6.1.3 f).'
        }
      >
        <div className="space-y-4">
          <Field label="Fundamentação" htmlFor="acc-j" hint="Mínimo 20 caracteres.">
            <textarea
              id="acc-j"
              rows={4}
              value={justification}
              onChange={(e) => setJ(e.target.value)}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={m.isPending}
              disabled={justification.trim().length < 20}
              onClick={() => m.mutate()}
            >
              Aceitar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function LinkControlsDialog({
  orgId,
  risk,
  onClose,
}: {
  orgId: string;
  risk: RiskDetail;
  onClose: () => void;
}) {
  const invalidate = useInvalidateRisks(orgId);
  const soa = useQuery({
    queryKey: ['soa', orgId],
    queryFn: () => orgApi<Soa>(`/organizations/${orgId}/soa`),
  });
  const [selected, setSelected] = useState<Set<string>>(
    new Set(risk.linkedControls.map((c) => c.organizationControlId)),
  );
  const [filter, setFilter] = useState('');
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/risks/${risk.id}/controls`, {
        method: 'PUT',
        body: { organizationControlIds: [...selected] },
      }),
    onSuccess: () => {
      invalidate();
      onClose();
    },
  });
  const controls = (soa.data?.controls ?? []).filter(
    (c) =>
      c.organizationControlId &&
      (`${c.code} ${c.title}`.toLowerCase().includes(filter.toLowerCase()) ||
        selected.has(c.organizationControlId)),
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Controlos mitigadores"
        description="Controlos do Anexo A da ISO/IEC 27001 instanciados na entidade."
        className="w-[min(94vw,40rem)]"
      >
        <div className="space-y-3">
          <Input
            placeholder="Filtrar por código ou título…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label="Filtrar controlos"
          />
          {soa.isLoading && <Spinner className="mx-auto block" />}
          <ErrorText>{soa.error?.message}</ErrorText>
          <ul className="max-h-[50vh] divide-y divide-border overflow-y-auto rounded-md border border-border">
            {controls.map((c) => (
              <li key={c.code}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/50">
                  <input
                    type="checkbox"
                    checked={selected.has(c.organizationControlId!)}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(c.organizationControlId!);
                      else next.delete(c.organizationControlId!);
                      setSelected(next);
                    }}
                  />
                  <span className="w-14 font-mono text-xs text-fg-secondary">{c.code}</span>
                  <span>{c.title}</span>
                </label>
              </li>
            ))}
          </ul>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex items-center justify-end gap-2">
            <span className="mr-auto text-xs text-fg-secondary">{selected.size} selecionados</span>
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button loading={m.isPending} onClick={() => m.mutate()}>
              Guardar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
