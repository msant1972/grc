import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText, Plus, ShieldCheck, Siren } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent, DrawerContent } from '../../components/ui/dialog';
import { Field, Input, Select, Textarea } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { useActiveOrg, usePermissions } from '../../hooks/useMe';
import { download } from '../../lib/api';
import { fmtDateTime, fromLocalInput, orgApi, toLocalInput } from '../../lib/org-api';
import { cn, formatCountdown } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';

type Severity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
type Status = 'OPEN' | 'CONTAINED' | 'RESOLVED' | 'CLOSED';
type Urgency = 'GREEN' | 'YELLOW' | 'RED';

interface IncidentRow {
  id: string;
  organizationId: string;
  organizationName: string;
  title: string;
  severity: Severity;
  status: Status;
  isNis2Significant: boolean;
  isDoraMajor?: boolean;
  isPersonalDataBreach: boolean;
  detectedAt: string;
  pendingSubmissions: number;
  nextDeadline: { stage: string; regime: string; dueAt: string; urgency: Urgency } | null;
}

interface Submission {
  id: string;
  regime: 'NIS2' | 'GDPR' | 'DORA';
  stage: string;
  recipient: string;
  dueAt: string | null;
  submittedAt: string | null;
  submittedByName: string | null;
  sha256Hash: string | null;
  externalReference: string | null;
  delayJustification: string | null;
  note: string | null;
  urgency: Urgency | null;
  late: boolean;
  delayNotices?: {
    id: string;
    informedAt: string;
    reason: string;
    externalReference: string | null;
    expectedSubmissionAt: string | null;
    afterDeadline: boolean;
  }[];
}

interface TimelineEntry {
  id: string;
  entryType: string;
  content: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  createdByName: string | null;
}

interface IncidentDetail extends Omit<
  IncidentRow,
  'organizationName' | 'pendingSubmissions' | 'nextDeadline'
> {
  description: string;
  awareAt: string | null;
  impactEndedAt: string | null;
  resolvedAt: string | null;
  triagedAt: string | null;
  significanceCriteria: {
    severeDisruption?: boolean;
    financialLoss?: boolean;
    considerableDamage?: boolean;
    notes?: string;
  };
  gdprRiskLevel: 'UNLIKELY' | 'RISK' | 'HIGH_RISK' | null;
  gdprRole: 'CONTROLLER' | 'PROCESSOR';
  maliciousSuspected: boolean | null;
  crossBorderImpact: boolean | null;
  affectedUsers: number | null;
  geographicScope: string | null;
  recoveryEstimate: string | null;
  weeklyReportsRequestedAt: string | null;
  classification: string | null;
  regulatoryProfile: 'PT' | 'EU';
  trustServiceProvider: boolean;
  nis2Applies: boolean;
  doraApplies?: boolean;
  doraEntity?: boolean;
  isDoraMajor?: boolean;
  doraClassifiedAt?: string | null;
  submissions: Submission[];
  timeline: TimelineEntry[];
  can: { manageNis2: boolean; manageGdpr: boolean };
}

export const STAGE_LABELS: Record<string, string> = {
  EARLY_WARNING: 'Alerta precoce',
  NOTIFICATION: 'Notificação de incidente',
  INTERMEDIATE_REPORT: 'Relatório intercalar',
  PROGRESS_REPORT: 'Relatório de progresso',
  END_OF_IMPACT: 'Fim do impacto significativo',
  FINAL_REPORT: 'Relatório final',
  SA_NOTIFICATION: 'Notificação à CNPD',
  SA_SUPPLEMENT: 'Informação complementar à CNPD',
  DATA_SUBJECT_COMMUNICATION: 'Comunicação aos titulares',
  DORA_INITIAL: 'DORA — Notificação inicial',
  DORA_INTERMEDIATE: 'DORA — Relatório intercalar',
  DORA_FINAL: 'DORA — Relatório final',
};
const SEVERITY = {
  LOW: ['Baixa', 'neutral'],
  MEDIUM: ['Média', 'warning'],
  HIGH: ['Alta', 'high'],
  CRITICAL: ['Crítica', 'critical'],
} as const;
const STATUS = {
  OPEN: ['Aberto', 'critical'],
  CONTAINED: ['Contido', 'warning'],
  RESOLVED: ['Resolvido', 'success'],
  CLOSED: ['Encerrado', 'neutral'],
} as const;
const URGENCY_CLASS: Record<Urgency, string> = {
  GREEN: 'bg-success/10 text-success border-success/30',
  YELLOW: 'bg-warning/10 text-warning border-warning/30',
  RED: 'bg-critical/10 text-critical border-critical/40',
};

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

function urgencyOf(dueAt: string, now: number): Urgency {
  const left = Date.parse(dueAt) - now;
  return left < 3 * 3_600_000 ? 'RED' : left < 12 * 3_600_000 ? 'YELLOW' : 'GREEN';
}

function Countdown({ dueAt, now }: { dueAt: string; now: number }) {
  const u = urgencyOf(dueAt, now);
  return (
    <span
      className={cn(
        'inline-flex rounded-md border px-2 py-0.5 font-mono text-sm font-semibold tabular-nums',
        URGENCY_CLASS[u],
      )}
    >
      {formatCountdown(Date.parse(dueAt) - now)}
    </span>
  );
}

/** Sala de Crise (secção 4.5): incidentes, triagem NIS2/RGPD e comunicações regulatórias com contadores ao vivo. */
export function IncidentsPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const { data: perms } = usePermissions();
  const canReport =
    !!perms?.permissions['incidents.manage']?.write || !!perms?.permissions['breaches.manage']?.write;
  const hasSubtree = (perms?.permissions['incidents.manage']?.scopes ?? []).includes('GROUP');
  const [subtree, setSubtree] = useState(false);
  const [status, setStatus] = useState<Status | ''>('');
  const [creating, setCreating] = useState(false);
  const [params, setParams] = useSearchParams();
  const openId = params.get('id');

  const list = useQuery({
    queryKey: ['incidents', orgId, status, subtree],
    queryFn: () => {
      const q = new URLSearchParams();
      if (status) q.set('status', status);
      if (subtree) q.set('scope', 'subtree');
      return orgApi<IncidentRow[]>(`/organizations/${orgId}/incidents?${q}`);
    },
    enabled: !!orgId,
    refetchInterval: 60_000,
  });
  const now = useNow(!!list.data?.some((i) => i.nextDeadline));
  const active = list.data?.filter((i) => i.nextDeadline && i.status !== 'CLOSED') ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Incidentes & Violações"
        subtitle={`${org?.name ?? ''} · Sala de crise com prazos NIS2 (CNCS), DORA (autoridade financeira) e RGPD (CNPD) calculados automaticamente.`}
        actions={
          canReport && (
            <Button onClick={() => setCreating(true)}>
              <Plus /> Reportar incidente
            </Button>
          )
        }
      />

      {active.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {active.slice(0, 6).map((i) => (
            <button
              key={i.id}
              type="button"
              onClick={() => setParams({ id: i.id })}
              className={cn(
                'rounded-lg border p-4 text-left transition hover:shadow-md',
                URGENCY_CLASS[urgencyOf(i.nextDeadline!.dueAt, now)],
              )}
            >
              <div className="flex items-center gap-2 text-xs font-medium uppercase">
                <Siren className="size-4" aria-hidden /> {i.nextDeadline!.regime} ·{' '}
                {STAGE_LABELS[i.nextDeadline!.stage]}
              </div>
              <div className="mt-1 truncate font-medium text-fg">{i.title}</div>
              <div className="text-xs text-fg-secondary">{i.organizationName}</div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">
                {formatCountdown(Date.parse(i.nextDeadline!.dueAt) - now)}
              </div>
            </button>
          ))}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Registo de incidentes</CardTitle>
          <div className="flex items-center gap-2">
            {hasSubtree && (
              <label className="flex items-center gap-1.5 text-xs text-fg-secondary">
                <input type="checkbox" checked={subtree} onChange={(e) => setSubtree(e.target.checked)} />{' '}
                Incluir subsidiárias
              </label>
            )}
            <Select
              aria-label="Filtrar por estado"
              className="h-8 w-36 text-xs"
              value={status}
              onChange={(e) => setStatus(e.target.value as Status | '')}
            >
              <option value="">Todos os estados</option>
              {Object.entries(STATUS).map(([k, [l]]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          </div>
        </CardHeader>
        {list.isLoading && <Spinner className="mx-auto my-10 block" />}
        <ErrorText>{list.error?.message}</ErrorText>
        {list.data?.length === 0 && (
          <EmptyState icon={ShieldCheck} title="Sem incidentes registados">
            Reporte qualquer evento de segurança: a triagem determina se é significativo (NIS2) ou uma
            violação de dados pessoais (RGPD) e calcula os prazos de comunicação.
          </EmptyState>
        )}
        {!!list.data?.length && (
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-fg-secondary">
              <tr>
                <th className="px-5 py-2 font-medium">Incidente</th>
                <th className="px-3 py-2 font-medium">Severidade</th>
                <th className="px-3 py-2 font-medium">Regimes</th>
                <th className="px-3 py-2 font-medium">Próximo prazo</th>
                <th className="px-3 py-2 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {list.data.map((i) => (
                <tr
                  key={i.id}
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => setParams({ id: i.id })}
                >
                  <td className="px-5 py-3">
                    <div className="font-medium text-fg">{i.title}</div>
                    <div className="text-xs text-fg-muted">
                      {subtree && `${i.organizationName} · `}Detetado {fmtDateTime(i.detectedAt)}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <Badge tone={SEVERITY[i.severity][1]}>{SEVERITY[i.severity][0]}</Badge>
                  </td>
                  <td className="space-x-1 px-3 py-3">
                    {i.isNis2Significant && <Badge tone="critical">NIS2</Badge>}
                    {i.isDoraMajor && <Badge tone="critical">DORA</Badge>}
                    {i.isPersonalDataBreach && <Badge tone="accent">RGPD</Badge>}
                    {!i.isNis2Significant && !i.isPersonalDataBreach && (
                      <span className="text-xs text-fg-muted">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {i.nextDeadline ? (
                      <div>
                        <Countdown dueAt={i.nextDeadline.dueAt} now={now} />
                        <div className="text-xs text-fg-muted">{STAGE_LABELS[i.nextDeadline.stage]}</div>
                      </div>
                    ) : i.pendingSubmissions ? (
                      <span className="text-xs text-fg-secondary">
                        {i.pendingSubmissions} pendente(s) sem prazo
                      </span>
                    ) : (
                      <span className="text-xs text-fg-muted">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <Badge tone={STATUS[i.status][1]}>{STATUS[i.status][0]}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {orgId && creating && (
        <CreateDialog
          orgId={orgId}
          onClose={() => setCreating(false)}
          onCreated={(id) => setParams({ id })}
        />
      )}
      {orgId && openId && (
        <Dialog open onOpenChange={(o) => !o && setParams({})}>
          <IncidentDrawer
            orgId={list.data?.find((i) => i.id === openId)?.organizationId ?? orgId}
            id={openId}
          />
        </Dialog>
      )}
    </div>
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
  const [f, setF] = useState({
    title: '',
    description: '',
    severity: 'MEDIUM' as Severity,
    detectedAt: toLocalInput(new Date()),
    awareAt: toLocalInput(new Date()),
    isPersonalDataBreach: false,
  });
  const m = useMutation({
    mutationFn: () =>
      orgApi<IncidentDetail>(`/organizations/${orgId}/incidents`, {
        method: 'POST',
        body: { ...f, detectedAt: fromLocalInput(f.detectedAt), awareAt: fromLocalInput(f.awareAt) },
      }),
    onSuccess: (inc) => {
      void qc.invalidateQueries({ queryKey: ['incidents', orgId] });
      onClose();
      onCreated(inc.id);
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Reportar incidente"
        description="O registo é imediato; a triagem regulatória é feita pela equipa de resposta."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Título" htmlFor="inc-title">
            <Input
              id="inc-title"
              value={f.title}
              onChange={(e) => setF({ ...f, title: e.target.value })}
              required
              minLength={3}
            />
          </Field>
          <Field label="Descrição" htmlFor="inc-desc">
            <Textarea
              id="inc-desc"
              rows={3}
              value={f.description}
              onChange={(e) => setF({ ...f, description: e.target.value })}
              required
              minLength={3}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Severidade" htmlFor="inc-sev">
              <Select
                id="inc-sev"
                value={f.severity}
                onChange={(e) => setF({ ...f, severity: e.target.value as Severity })}
              >
                {Object.entries(SEVERITY).map(([k, [l]]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Deteção" htmlFor="inc-det">
              <Input
                id="inc-det"
                type="datetime-local"
                value={f.detectedAt}
                onChange={(e) => setF({ ...f, detectedAt: e.target.value })}
                required
              />
            </Field>
            <Field label="Conhecimento" htmlFor="inc-aware" hint="Início dos prazos.">
              <Input
                id="inc-aware"
                type="datetime-local"
                value={f.awareAt}
                onChange={(e) => setF({ ...f, awareAt: e.target.value })}
              />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.isPersonalDataBreach}
              onChange={(e) => setF({ ...f, isPersonalDataBreach: e.target.checked })}
            />
            Envolve (ou pode envolver) dados pessoais — o DPO será notificado
          </label>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={m.isPending}>
              Reportar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function IncidentDrawer({ orgId, id }: { orgId: string; id: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['incident', orgId, id],
    queryFn: () => orgApi<IncidentDetail>(`/organizations/${orgId}/incidents/${id}`),
  });
  const inc = q.data;
  const now = useNow(!!inc?.submissions.some((s) => s.dueAt && !s.submittedAt));
  const [submitting, setSubmitting] = useState<{ stage: string; due: string | null } | null>(null);
  const [delaying, setDelaying] = useState<{ stage: string } | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['incident', orgId, id] });
    void qc.invalidateQueries({ queryKey: ['incidents'] });
    void qc.invalidateQueries({ queryKey: ['crisis'] });
  };
  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      orgApi(`/organizations/${orgId}/incidents/${id}`, { method: 'PATCH', body }),
    onSuccess: refresh,
  });
  const manage = !!inc && (inc.can.manageNis2 || inc.can.manageGdpr);

  return (
    <DrawerContent
      title={inc?.title ?? 'Incidente'}
      description={inc ? `Detetado ${fmtDateTime(inc.detectedAt)}` : undefined}
    >
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      <ErrorText>{q.error?.message}</ErrorText>
      {inc && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={SEVERITY[inc.severity][1]}>{SEVERITY[inc.severity][0]}</Badge>
            <Badge tone={STATUS[inc.status][1]}>{STATUS[inc.status][0]}</Badge>
            {inc.isNis2Significant && <Badge tone="critical">Significativo NIS2</Badge>}
            {inc.isDoraMajor && <Badge tone="critical">Severo DORA</Badge>}
            {inc.isPersonalDataBreach && <Badge tone="accent">Violação de dados</Badge>}
            <span className="ml-auto text-xs text-fg-muted">
              Entidade {inc.classification ?? 'sem classificação NIS2'} · perfil {inc.regulatoryProfile}
              {inc.trustServiceProvider && ' · prestador de confiança'}
            </span>
          </div>
          <p className="text-sm whitespace-pre-wrap text-fg-secondary">{inc.description}</p>

          {manage && inc.status !== 'CLOSED' && (
            <div className="flex flex-wrap gap-2">
              {inc.status === 'OPEN' && (
                <Button size="sm" variant="secondary" onClick={() => patch.mutate({ status: 'CONTAINED' })}>
                  Marcar contido
                </Button>
              )}
              {!inc.impactEndedAt && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => patch.mutate({ impactEndedAt: new Date().toISOString() })}
                >
                  Registar fim do impacto
                </Button>
              )}
              {(inc.status === 'OPEN' || inc.status === 'CONTAINED') && (
                <Button size="sm" variant="secondary" onClick={() => patch.mutate({ status: 'RESOLVED' })}>
                  Resolver
                </Button>
              )}
              {inc.status === 'RESOLVED' && (
                <Button size="sm" onClick={() => patch.mutate({ status: 'CLOSED' })}>
                  Encerrar
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  void download(
                    `/organizations/${orgId}/incidents/${id}/regulatory-dossier`,
                    `dossie-${id.slice(0, 8)}.json`,
                  )
                }
              >
                <Download /> Dossiê regulatório
              </Button>
            </div>
          )}
          <ErrorText>{patch.error?.message}</ErrorText>

          <section>
            <h3 className="mb-2 text-sm font-semibold text-fg">Comunicações regulatórias</h3>
            {inc.submissions.length === 0 ? (
              <p className="text-sm text-fg-muted">
                Sem comunicações obrigatórias no estado atual da triagem
                {inc.isNis2Significant &&
                  !inc.nis2Applies &&
                  ' (a entidade não está classificada como essencial ou importante)'}
                .
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {inc.submissions.map((s) => (
                  <li key={s.id} className="flex items-start gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-fg">
                        {STAGE_LABELS[s.stage]} <span className="text-xs text-fg-muted">→ {s.recipient}</span>
                      </div>
                      {s.note && <div className="text-xs text-fg-secondary">{s.note}</div>}
                      {s.delayNotices?.map((n) => (
                        <div key={n.id} className="mt-1 text-xs text-fg-secondary">
                          <Badge tone="warning">Aviso de atraso</Badge> enviado {fmtDateTime(n.informedAt)}
                          {n.afterDeadline && ' (após o prazo)'}
                          {n.expectedSubmissionAt && ` · previsão ${fmtDateTime(n.expectedSubmissionAt)}`}
                          {n.externalReference && ` · ref. ${n.externalReference}`} — {n.reason}
                        </div>
                      ))}
                      {s.submittedAt && (
                        <div className="mt-1 text-xs text-fg-secondary">
                          Submetida {fmtDateTime(s.submittedAt)} por {s.submittedByName ?? '—'}
                          {s.externalReference && ` · ref. ${s.externalReference}`}
                          {s.late && (
                            <Badge tone="high" className="ml-1">
                              Fora de prazo
                            </Badge>
                          )}
                          <div className="font-mono text-[10px] break-all text-fg-muted">
                            SHA-256 {s.sha256Hash}
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      {s.submittedAt ? (
                        <Badge tone="success">Submetida</Badge>
                      ) : (
                        <>
                          {s.dueAt ? (
                            <Countdown dueAt={s.dueAt} now={now} />
                          ) : (
                            <span className="text-xs text-fg-muted">sem prazo fixo</span>
                          )}
                          {(s.regime === 'GDPR' ? inc.can.manageGdpr : inc.can.manageNis2) &&
                            !((s.stage === 'FINAL_REPORT' || s.stage === 'DORA_FINAL') && !s.dueAt) && (
                              <div className="mt-1">
                                <Button
                                  size="sm"
                                  onClick={() => setSubmitting({ stage: s.stage, due: s.dueAt })}
                                >
                                  Submeter
                                </Button>
                                {s.regime === 'DORA' && s.dueAt && inc.can.manageNis2 && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="ml-1"
                                    onClick={() => setDelaying({ stage: s.stage })}
                                  >
                                    Avisar atraso
                                  </Button>
                                )}
                              </div>
                            )}
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {inc.status !== 'CLOSED' && (
              <div className="mt-2 flex flex-wrap gap-2">
                {inc.doraApplies && inc.can.manageNis2 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSubmitting({ stage: 'DORA_INTERMEDIATE', due: null })}
                  >
                    + Relatório intercalar DORA (atualização)
                  </Button>
                )}
                {inc.nis2Applies && inc.can.manageNis2 && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setSubmitting({ stage: 'INTERMEDIATE_REPORT', due: null })}
                    >
                      + Relatório intercalar
                    </Button>
                    {inc.regulatoryProfile === 'EU' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSubmitting({ stage: 'PROGRESS_REPORT', due: null })}
                      >
                        + Relatório de progresso
                      </Button>
                    )}
                  </>
                )}
                {inc.isPersonalDataBreach && inc.can.manageGdpr && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSubmitting({ stage: 'SA_SUPPLEMENT', due: null })}
                  >
                    + Informação complementar à CNPD
                  </Button>
                )}
              </div>
            )}
          </section>

          {manage && inc.status !== 'CLOSED' && <TriageForm orgId={orgId} inc={inc} onDone={refresh} />}

          <Timeline orgId={orgId} inc={inc} onDone={refresh} />
        </div>
      )}
      {inc && delaying && (
        <DelayNoticeDialog
          orgId={orgId}
          incidentId={inc.id}
          stage={delaying.stage}
          onClose={() => setDelaying(null)}
          onDone={refresh}
        />
      )}
      {inc && submitting && (
        <SubmitDialog
          orgId={orgId}
          incidentId={inc.id}
          stage={submitting.stage}
          late={!!submitting.due && Date.parse(submitting.due) < Date.now()}
          onClose={() => setSubmitting(null)}
          onDone={refresh}
        />
      )}
    </DrawerContent>
  );
}

function TriageForm({ orgId, inc, onDone }: { orgId: string; inc: IncidentDetail; onDone: () => void }) {
  const c = inc.significanceCriteria ?? {};
  const [f, setF] = useState({
    severeDisruption: !!c.severeDisruption,
    financialLoss: !!c.financialLoss,
    considerableDamage: !!c.considerableDamage,
    maliciousSuspected: !!inc.maliciousSuspected,
    crossBorderImpact: !!inc.crossBorderImpact,
    affectedUsers: inc.affectedUsers?.toString() ?? '',
    geographicScope: inc.geographicScope ?? '',
    recoveryEstimate: inc.recoveryEstimate ?? '',
    weeklyRequested: toLocalInput(inc.weeklyReportsRequestedAt),
    awareAt: toLocalInput(inc.awareAt ?? inc.detectedAt),
    isPersonalDataBreach: inc.isPersonalDataBreach,
    gdprRiskLevel: inc.gdprRiskLevel ?? 'RISK',
    gdprRole: inc.gdprRole,
    doraMajor: !!inc.isDoraMajor,
    doraClassifiedAt: toLocalInput(inc.doraClassifiedAt ?? new Date()),
  });
  const m = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { awareAt: fromLocalInput(f.awareAt) };
      if (inc.can.manageNis2)
        Object.assign(body, {
          criteria: {
            severeDisruption: f.severeDisruption,
            financialLoss: f.financialLoss,
            considerableDamage: f.considerableDamage,
          },
          maliciousSuspected: f.maliciousSuspected,
          crossBorderImpact: f.crossBorderImpact,
          affectedUsers: f.affectedUsers === '' ? null : Number(f.affectedUsers),
          geographicScope: f.geographicScope.trim() || null,
          recoveryEstimate: f.recoveryEstimate.trim() || null,
          weeklyReportsRequestedAt: fromLocalInput(f.weeklyRequested),
        });
      if (inc.can.manageNis2 && inc.doraEntity)
        Object.assign(body, {
          doraMajor: f.doraMajor,
          ...(f.doraMajor ? { doraClassifiedAt: fromLocalInput(f.doraClassifiedAt) } : {}),
        });
      if (inc.can.manageGdpr)
        Object.assign(body, {
          isPersonalDataBreach: f.isPersonalDataBreach,
          gdprRiskLevel: f.isPersonalDataBreach ? f.gdprRiskLevel : null,
          gdprRole: f.gdprRole,
        });
      return orgApi(`/organizations/${orgId}/incidents/${inc.id}/triage`, { method: 'PATCH', body });
    },
    onSuccess: onDone,
  });
  const check = (k: keyof typeof f, label: string, disabled = false) => (
    <label className={cn('flex items-start gap-2 text-sm', disabled && 'opacity-50')}>
      <input
        type="checkbox"
        className="mt-0.5"
        disabled={disabled}
        checked={!!f[k]}
        onChange={(e) => setF({ ...f, [k]: e.target.checked })}
      />
      {label}
    </label>
  );
  return (
    <section className="space-y-3 rounded-md border border-border p-4">
      <h3 className="text-sm font-semibold text-fg">
        Triagem{' '}
        {inc.triagedAt && <span className="font-normal text-fg-muted">· {fmtDateTime(inc.triagedAt)}</span>}
      </h3>
      <Field
        label="Tomada de conhecimento"
        htmlFor="tr-aware"
        hint="Os prazos NIS2 e RGPD contam a partir deste momento."
      >
        <Input
          id="tr-aware"
          type="datetime-local"
          value={f.awareAt}
          onChange={(e) => setF({ ...f, awareAt: e.target.value })}
        />
      </Field>
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-fg-secondary uppercase">
          NIS2 — Art. 23.º, n.º 3 (basta um critério)
        </p>
        {check(
          'severeDisruption',
          'Perturbação operacional grave dos serviços ou perdas financeiras para a entidade',
          !inc.can.manageNis2,
        )}
        {check('financialLoss', 'Prejuízo financeiro considerável', !inc.can.manageNis2)}
        {check(
          'considerableDamage',
          'Danos materiais ou imateriais consideráveis a outras pessoas',
          !inc.can.manageNis2,
        )}
        {check('maliciousSuspected', 'Suspeita de ato ilícito ou malicioso', !inc.can.manageNis2)}
        {check('crossBorderImpact', 'Impacto transfronteiriço', !inc.can.manageNis2)}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Utilizadores afetados (art. 44.º)" htmlFor="tr-users">
          <Input
            id="tr-users"
            type="number"
            min={0}
            disabled={!inc.can.manageNis2}
            value={f.affectedUsers}
            onChange={(e) => setF({ ...f, affectedUsers: e.target.value })}
          />
        </Field>
        <Field label="Distribuição geográfica / zona afetada" htmlFor="tr-geo">
          <Input
            id="tr-geo"
            disabled={!inc.can.manageNis2}
            value={f.geographicScope}
            onChange={(e) => setF({ ...f, geographicScope: e.target.value })}
          />
        </Field>
        <Field label="Estimativa de recuperação total" htmlFor="tr-rec">
          <Input
            id="tr-rec"
            disabled={!inc.can.manageNis2}
            value={f.recoveryEstimate}
            onChange={(e) => setF({ ...f, recoveryEstimate: e.target.value })}
          />
        </Field>
        <Field
          label="Relatórios semanais pedidos pela autoridade em"
          htmlFor="tr-weekly"
          hint="Art. 44.º, n.º 3: só se o incidente continuar após o prazo do relatório final."
        >
          <Input
            id="tr-weekly"
            type="datetime-local"
            disabled={!inc.can.manageNis2}
            value={f.weeklyRequested}
            onChange={(e) => setF({ ...f, weeklyRequested: e.target.value })}
          />
        </Field>
      </div>
      {inc.doraEntity && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-fg-secondary uppercase">
            DORA — incidente de caráter severo relacionado com as TIC (arts. 17.º a 19.º)
          </p>
          {check(
            'doraMajor',
            'Classificar como incidente de caráter severo (substitui as comunicações NIS2)',
            !inc.can.manageNis2,
          )}
          {f.doraMajor && (
            <Field
              label="Classificado em"
              htmlFor="tr-dora-at"
              hint="A notificação inicial vence 4 h após a classificação e, no máximo, 24 h após a tomada de conhecimento (a confirmar)."
            >
              <Input
                id="tr-dora-at"
                type="datetime-local"
                disabled={!inc.can.manageNis2}
                value={f.doraClassifiedAt}
                onChange={(e) => setF({ ...f, doraClassifiedAt: e.target.value })}
              />
            </Field>
          )}
        </div>
      )}
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-fg-secondary uppercase">RGPD — Art. 33.º e 34.º</p>
        {check('isPersonalDataBreach', 'Violação de dados pessoais', !inc.can.manageGdpr)}
        {f.isPersonalDataBreach && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Risco para os titulares" htmlFor="tr-risk">
              <Select
                id="tr-risk"
                disabled={!inc.can.manageGdpr}
                value={f.gdprRiskLevel}
                onChange={(e) => setF({ ...f, gdprRiskLevel: e.target.value as typeof f.gdprRiskLevel })}
              >
                <option value="UNLIKELY">Improvável (sem notificação)</option>
                <option value="RISK">Risco (notificar a CNPD)</option>
                <option value="HIGH_RISK">Risco elevado (CNPD + titulares)</option>
              </Select>
            </Field>
            <Field label="Papel da entidade" htmlFor="tr-role">
              <Select
                id="tr-role"
                disabled={!inc.can.manageGdpr}
                value={f.gdprRole}
                onChange={(e) => setF({ ...f, gdprRole: e.target.value as typeof f.gdprRole })}
              >
                <option value="CONTROLLER">Responsável pelo tratamento</option>
                <option value="PROCESSOR">Subcontratante (avisa o responsável)</option>
              </Select>
            </Field>
          </div>
        )}
      </div>
      <ErrorText>{m.error?.message}</ErrorText>
      <div className="flex justify-end">
        <Button size="sm" loading={m.isPending} onClick={() => m.mutate()}>
          Guardar triagem
        </Button>
      </div>
    </section>
  );
}

function DelayNoticeDialog({
  orgId,
  incidentId,
  stage,
  onClose,
  onDone,
}: {
  orgId: string;
  incidentId: string;
  stage: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [f, setF] = useState({ reason: '', externalReference: '', expected: '', informed: '' });
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/incidents/${incidentId}/delay-notices`, {
        method: 'POST',
        body: {
          stage,
          reason: f.reason,
          externalReference: f.externalReference || undefined,
          informedAt: f.informed ? fromLocalInput(f.informed) : undefined,
          expectedSubmissionAt: f.expected ? fromLocalInput(f.expected) : undefined,
        },
      }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Aviso de atraso: ${STAGE_LABELS[stage]}`}
        description="Regista que a autoridade competente foi informada do atraso (Reg. Delegado (UE) 2025/301, art. 5.º, n.º 4). O aviso é feito fora da plataforma e este registo é imutável."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Motivo do atraso" htmlFor="dn-reason">
            <Textarea
              id="dn-reason"
              rows={3}
              value={f.reason}
              onChange={(e) => setF({ ...f, reason: e.target.value })}
              required
              minLength={3}
            />
          </Field>
          <Field label="Data/hora do aviso" htmlFor="dn-inf" hint="Por omissão, o momento atual.">
            <Input
              id="dn-inf"
              type="datetime-local"
              value={f.informed}
              onChange={(e) => setF({ ...f, informed: e.target.value })}
            />
          </Field>
          <Field label="Submissão prevista" htmlFor="dn-exp">
            <Input
              id="dn-exp"
              type="datetime-local"
              value={f.expected}
              onChange={(e) => setF({ ...f, expected: e.target.value })}
            />
          </Field>
          <Field label="Referência externa" htmlFor="dn-ref">
            <Input
              id="dn-ref"
              value={f.externalReference}
              onChange={(e) => setF({ ...f, externalReference: e.target.value })}
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={m.isPending}>
              Registar aviso
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SubmitDialog({
  orgId,
  incidentId,
  stage,
  late,
  onClose,
  onDone,
}: {
  orgId: string;
  incidentId: string;
  stage: string;
  late: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [f, setF] = useState({ summary: '', measures: '', externalReference: '', delayJustification: '' });
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/incidents/${incidentId}/submissions/${stage}`, {
        method: 'POST',
        body: {
          payload: { summary: f.summary, measures: f.measures },
          externalReference: f.externalReference || null,
          delayJustification: f.delayJustification || null,
        },
      }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Submeter: ${STAGE_LABELS[stage]}`}
        description="O conteúdo fica selado com SHA-256 e não pode ser alterado. É pedida nova verificação MFA."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Resumo comunicado" htmlFor="sub-sum">
            <Textarea
              id="sub-sum"
              rows={4}
              value={f.summary}
              onChange={(e) => setF({ ...f, summary: e.target.value })}
              required
            />
          </Field>
          <Field label="Medidas tomadas / previstas" htmlFor="sub-mea">
            <Textarea
              id="sub-mea"
              rows={3}
              value={f.measures}
              onChange={(e) => setF({ ...f, measures: e.target.value })}
            />
          </Field>
          <Field
            label="Referência externa"
            htmlFor="sub-ref"
            hint="Número atribuído pela autoridade (CNCS/CNPD), se existir."
          >
            <Input
              id="sub-ref"
              value={f.externalReference}
              onChange={(e) => setF({ ...f, externalReference: e.target.value })}
            />
          </Field>
          {late && (
            <Field label="Justificação do atraso" htmlFor="sub-late" hint="Obrigatória: o prazo já terminou.">
              <Textarea
                id="sub-late"
                rows={2}
                value={f.delayJustification}
                onChange={(e) => setF({ ...f, delayJustification: e.target.value })}
                required
              />
            </Field>
          )}
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={m.isPending}>
              <FileText /> Submeter e selar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const ENTRY_LABELS: Record<string, string> = {
  NOTE: 'Nota',
  CONTAINMENT: 'Contenção',
  IOC: 'Indicador de compromisso',
  REGULATORY_SUBMISSION: 'Comunicação',
  DELAY_NOTICE: 'Aviso de atraso',
  STATUS_CHANGE: 'Estado',
};

function Timeline({ orgId, inc, onDone }: { orgId: string; inc: IncidentDetail; onDone: () => void }) {
  const [entryType, setEntryType] = useState('NOTE');
  const [content, setContent] = useState('');
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/incidents/${inc.id}/timeline`, {
        method: 'POST',
        body: { entryType, content },
      }),
    onSuccess: () => {
      setContent('');
      onDone();
    },
  });
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-fg">Linha temporal</h3>
      <ol className="space-y-2 border-l border-border pl-4">
        {inc.timeline.map((t) => (
          <li key={t.id} className="text-sm">
            <div className="text-xs text-fg-muted">
              {fmtDateTime(t.createdAt)} · {ENTRY_LABELS[t.entryType] ?? t.entryType} ·{' '}
              {t.createdByName ?? 'sistema'}
            </div>
            <div className="whitespace-pre-wrap text-fg">{t.content}</div>
          </li>
        ))}
      </ol>
      {inc.status !== 'CLOSED' && (
        <CardBody className="mt-3 space-y-2 rounded-md border border-border p-3">
          <div className="flex gap-2">
            <Select
              aria-label="Tipo de entrada"
              className="w-48"
              value={entryType}
              onChange={(e) => setEntryType(e.target.value)}
            >
              <option value="NOTE">Nota</option>
              <option value="CONTAINMENT">Ação de contenção</option>
              <option value="IOC">Indicador de compromisso</option>
            </Select>
            <Button size="sm" disabled={!content.trim()} loading={m.isPending} onClick={() => m.mutate()}>
              Adicionar
            </Button>
          </div>
          <Textarea
            aria-label="Conteúdo"
            rows={2}
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
          <ErrorText>{m.error?.message}</ErrorText>
        </CardBody>
      )}
    </section>
  );
}
