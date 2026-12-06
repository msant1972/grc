import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, ClipboardCheck, Download, FileArchive, Plus } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input, Select, Textarea } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { Tabs } from '../../components/ui/tabs';
import { useActiveOrg, useMe, usePermissions } from '../../hooks/useMe';
import { usePeople } from '../../hooks/usePeople';
import { download } from '../../lib/api';
import { MANAGE_SCOPES, fmtDateTime, orgApi } from '../../lib/org-api';
import { cn } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import {
  ControlPicker,
  EV_STATUS,
  type EvidenceRow,
  fmtSize,
  useOrgControls,
} from '../evidence/EvidencePage';
import { PageHeader } from '../placeholder/ComingSoon';
import { fmtDate } from '../vciso/types';

type AuditStatus = 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED';
type ReqStatus = 'OPEN' | 'SUBMITTED' | 'ACCEPTED' | 'RETURNED';
type FindingType = 'MAJOR_NC' | 'MINOR_NC' | 'OBSERVATION' | 'OFI';
type FindingStatus = 'OPEN' | 'CAPA_SUBMITTED' | 'VERIFIED_CLOSED';
type TestResult = 'PENDING' | 'PASSED' | 'PASSED_WITH_EXCEPTIONS' | 'FAILED';
type Tone = 'success' | 'warning' | 'critical' | 'neutral' | 'high' | 'primary' | 'accent';

interface AuditRow {
  id: string;
  title: string;
  auditType: keyof typeof AUDIT_TYPE;
  frameworkId: string;
  framework: string;
  frameworkName: string | null;
  leadAuditorId: string | null;
  leadName: string | null;
  auditFirm: string | null;
  scope: string | null;
  scheduledDate: string;
  periodStart: string | null;
  periodEnd: string | null;
  opinion: string | null;
  conclusion: string | null;
  status: AuditStatus;
  completedAt: string | null;
  requests: { total: number; open: number; submitted: number; accepted: number };
  findings: { total: number; open: number; majorOpen: number };
}
interface AuditDetail extends Omit<AuditRow, 'framework' | 'requests' | 'findings'> {
  framework: { id: string; code: string; name: string } | null;
  lead: { fullName: string; email: string } | null;
  canManage: boolean;
  isAuditor: boolean;
}
interface PbcRequest {
  id: string;
  description: string;
  organizationControlId: string | null;
  code: string | null;
  controlTitle: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  dueDate: string | null;
  status: ReqStatus;
  evidences: { id: string; title: string; status: string | null; sha256Hash: string | null }[];
  submittedAt: string | null;
  submittedBy: string | null;
  submissionNote: string | null;
  reviewedAt: string | null;
  reviewComment: string | null;
  overdue: boolean;
}
interface Finding {
  id: string;
  findingType: FindingType;
  description: string;
  organizationControlId: string | null;
  code: string | null;
  controlTitle: string | null;
  ownerUserId: string | null;
  ownerName: string | null;
  dueDate: string | null;
  status: FindingStatus;
  rootCause: string | null;
  correctiveAction: string | null;
  verificationNotes: string | null;
  overdue: boolean;
}
interface ControlTest {
  id: string;
  organizationControlId: string;
  code: string;
  controlTitle: string;
  framework: string;
  auditId: string | null;
  auditTitle: string | null;
  testType: 'DESIGN' | 'OPERATING_EFFECTIVENESS';
  testProcedure: string;
  controlFrequency: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  populationSize: number | null;
  sampleSize: number | null;
  exceptionsFound: number;
  exceptionsDescription: string | null;
  result: TestResult;
  conclusion: string | null;
  testerName: string | null;
  testedAt: string | null;
  sampleEvidenceIds: string[];
  recommendedSample: { min: number; max: number };
  suggestedResult: TestResult | null;
}
interface Programme {
  year: number;
  cycleMonths: number;
  overdueFindings: number;
  overdueRequests: number;
  frameworks: {
    framework: { id: string; code: string; name: string | null };
    since: string;
    total: number;
    covered: number;
    ratio: number;
    neverTested: number;
    uncovered: { id: string; code: string; title: string; lastTestedAt: string | null }[];
    audits: { id: string; title: string; auditType: string; status: AuditStatus; scheduledDate: string }[];
    alerts: string[];
  }[];
}
interface Coverage {
  window: { start: string; end: string };
  summary: {
    controls: number;
    fullyCovered: number;
    withGaps: number;
    withoutFrequency: number;
    overallRatio: number;
  };
  controls: {
    organizationControlId: string;
    code: string;
    title: string;
    mappedFrom: string | null;
    frequency: string | null;
    frequencyMissing: boolean;
    expected: number;
    covered: number;
    ratio: number;
    missingCount: number;
    missing: string[];
    evidenceCount: number;
    toeResult: TestResult | null;
  }[];
}
interface Run {
  id: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  reportType: string;
  parameters: { frameworkId?: string; auditId?: string | null };
  sha256Hash: string | null;
  fileSizeBytes: number | null;
  createdAt: string;
  completedAt: string | null;
  error: string | null;
  requesterName: string | null;
}

const AUDIT_TYPE = {
  INTERNAL_GROUP: 'Interna (grupo)',
  INTERNAL_LOCAL: 'Interna',
  EXTERNAL_CERTIFICATION: 'Certificação',
  SOC2_TYPE_I: 'SOC 2 Tipo I',
  SOC2_TYPE_II: 'SOC 2 Tipo II',
  REGULATORY_INSPECTION: 'Inspeção regulatória',
} as const;
const AUDIT_STATUS: Record<AuditStatus, [string, Tone]> = {
  PLANNED: ['Planeada', 'neutral'],
  IN_PROGRESS: ['Em curso', 'primary'],
  COMPLETED: ['Concluída', 'success'],
};
const REQ_STATUS: Record<ReqStatus, [string, Tone]> = {
  OPEN: ['Em aberto', 'neutral'],
  SUBMITTED: ['Entregue', 'primary'],
  ACCEPTED: ['Aceite', 'success'],
  RETURNED: ['Devolvido', 'high'],
};
const FINDING: Record<FindingType, [string, Tone]> = {
  MAJOR_NC: ['NC maior', 'critical'],
  MINOR_NC: ['NC menor', 'high'],
  OBSERVATION: ['Observação', 'warning'],
  OFI: ['Oportunidade de melhoria', 'primary'],
};
const FINDING_STATUS: Record<FindingStatus, [string, Tone]> = {
  OPEN: ['Em aberto', 'neutral'],
  CAPA_SUBMITTED: ['Correção submetida', 'primary'],
  VERIFIED_CLOSED: ['Fechada', 'success'],
};
const RESULT: Record<TestResult, [string, Tone]> = {
  PENDING: ['Por concluir', 'neutral'],
  PASSED: ['Eficaz', 'success'],
  PASSED_WITH_EXCEPTIONS: ['Eficaz com exceções', 'warning'],
  FAILED: ['Ineficaz', 'critical'],
};
const FREQ: Record<string, string> = {
  CONTINUOUS: 'Contínuo',
  DAILY: 'Diário',
  WEEKLY: 'Semanal',
  MONTHLY: 'Mensal',
  QUARTERLY: 'Trimestral',
  ANNUAL: 'Anual',
  AD_HOC: 'Pontual',
};
const OPINION: Record<string, string> = {
  UNQUALIFIED: 'Sem reservas',
  QUALIFIED: 'Com reservas',
  ADVERSE: 'Adversa',
  DISCLAIMER: 'Escusa de opinião',
};
const pct = (r: number) => `${Math.round(r * 100)}%`;
const BIG = 'w-[min(94vw,42rem)] max-h-[92vh] overflow-y-auto';

function Bar({ ratio, className }: { ratio: number; className?: string }) {
  return (
    <div className={cn('h-2 w-full overflow-hidden rounded-full bg-muted', className)}>
      <div
        className={cn(
          'h-full rounded-full',
          ratio >= 0.9 ? 'bg-success' : ratio >= 0.6 ? 'bg-warning' : 'bg-critical',
        )}
        style={{ width: `${Math.max(2, Math.round(ratio * 100))}%` }}
      />
    </div>
  );
}

function useManage() {
  const { data: perms } = usePermissions();
  const scopes = perms?.permissions['audits.manage']?.scopes ?? [];
  const pack = !!perms?.permissions['auditpack.export']?.scopes.some((s) => MANAGE_SCOPES.includes(s));
  return {
    manage: scopes.some((s) => MANAGE_SCOPES.includes(s)),
    fullRead: scopes.some((s) => s !== 'ASSIGNED') || pack,
    pack,
  };
}

/** Auditorias e garantia (secção 4.8): PBC, constatações e CAPA, testes ToD/ToE, janelas SOC 2 e pacote de auditoria. */
export function AuditsPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const { manage, fullRead, pack } = useManage();
  const [params, setParams] = useSearchParams();
  const id = params.get('id');
  const tab = (params.get('tab') ?? 'audits') as 'audits' | 'programme' | 'tests' | 'pack';
  const [creating, setCreating] = useState(false);
  const go = (p: Record<string, string>) => setParams(p);
  if (!orgId) return null;
  if (id) return <AuditDetailView orgId={orgId} id={id} onBack={() => go({})} />;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Auditorias"
        subtitle={`${org?.name ?? ''} · Programa de auditoria interna (ISO 27001 9.2), certificação, SOC 2 e inspeções.`}
        actions={
          manage && (
            <Button onClick={() => setCreating(true)}>
              <Plus /> Nova auditoria
            </Button>
          )
        }
      />
      <Tabs
        tabs={[
          { id: 'audits', label: 'Auditorias' },
          { id: 'programme', label: 'Programa e cobertura', show: fullRead },
          { id: 'tests', label: 'Testes de controlos' },
          { id: 'pack', label: 'Pacote de auditoria', show: pack },
        ]}
        active={tab}
        onChange={(t) => go(t === 'audits' ? {} : { tab: t })}
      />
      {tab === 'audits' && <AuditList orgId={orgId} onOpen={(a) => go({ id: a })} />}
      {tab === 'programme' && <ProgrammeView orgId={orgId} onOpen={(a) => go({ id: a })} />}
      {tab === 'tests' && <TestsList orgId={orgId} />}
      {tab === 'pack' && <PackView orgId={orgId} />}
      {creating && (
        <AuditDialog orgId={orgId} onClose={() => setCreating(false)} onSaved={(a) => go({ id: a })} />
      )}
    </div>
  );
}

function useFrameworks(orgId: string) {
  return useQuery({
    queryKey: ['audit-programme', orgId, 36],
    queryFn: () => orgApi<Programme>(`/organizations/${orgId}/audit-programme`),
  });
}

function AuditList({ orgId, onOpen }: { orgId: string; onOpen: (id: string) => void }) {
  const q = useQuery({
    queryKey: ['audits', orgId],
    queryFn: () => orgApi<AuditRow[]>(`/organizations/${orgId}/audits`),
  });
  return (
    <Card>
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      <ErrorText>{q.error?.message}</ErrorText>
      {q.data?.length === 0 && (
        <EmptyState icon={ClipboardCheck} title="Sem auditorias">
          Planeie as auditorias internas, de certificação e SOC 2; os pedidos do auditor (PBC) e as
          constatações ficam associados a cada uma.
        </EmptyState>
      )}
      {!!q.data?.length && (
        <table className="w-full text-sm">
          <thead className="border-b border-border text-left text-xs text-fg-secondary">
            <tr>
              <th className="px-5 py-2 font-medium">Auditoria</th>
              <th className="px-3 py-2 font-medium">Data</th>
              <th className="px-3 py-2 font-medium">Estado</th>
              <th className="px-3 py-2 font-medium">Pedidos (PBC)</th>
              <th className="px-3 py-2 font-medium">Constatações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {q.data.map((a) => (
              <tr key={a.id} className="cursor-pointer hover:bg-muted/50" onClick={() => onOpen(a.id)}>
                <td className="px-5 py-3">
                  <div className="font-medium text-fg">{a.title}</div>
                  <div className="text-xs text-fg-muted">
                    {AUDIT_TYPE[a.auditType]} · {a.frameworkName ?? a.framework}
                    {a.leadName && ` · auditor líder ${a.leadName}`}
                    {a.auditFirm && ` · ${a.auditFirm}`}
                  </div>
                </td>
                <td className="px-3 py-3 tabular-nums">
                  {fmtDate(a.scheduledDate)}
                  {a.periodStart && (
                    <div className="text-xs text-fg-muted">
                      período {fmtDate(a.periodStart)} – {fmtDate(a.periodEnd)}
                    </div>
                  )}
                </td>
                <td className="px-3 py-3">
                  <Badge tone={AUDIT_STATUS[a.status][1]}>{AUDIT_STATUS[a.status][0]}</Badge>
                </td>
                <td className="px-3 py-3 text-xs">
                  {a.requests.total ? (
                    <>
                      <Bar ratio={a.requests.accepted / a.requests.total} className="mb-1 w-28" />
                      {a.requests.accepted}/{a.requests.total} aceites
                      {a.requests.submitted > 0 && ` · ${a.requests.submitted} por rever`}
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="space-x-1 px-3 py-3">
                  {a.findings.majorOpen > 0 && <Badge tone="critical">{a.findings.majorOpen} NC maior</Badge>}
                  {a.findings.open > 0 ? (
                    <Badge tone="high">{a.findings.open} em aberto</Badge>
                  ) : a.findings.total ? (
                    <Badge tone="success">Fechadas</Badge>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function AuditDialog({
  orgId,
  audit,
  onClose,
  onSaved,
}: {
  orgId: string;
  audit?: AuditDetail;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const qc = useQueryClient();
  const fws = useFrameworks(orgId);
  const people = usePeople(orgId);
  const [f, setF] = useState({
    title: audit?.title ?? '',
    auditType: audit?.auditType ?? ('INTERNAL_LOCAL' as keyof typeof AUDIT_TYPE),
    frameworkId: audit?.frameworkId ?? '',
    leadAuditorId: audit?.leadAuditorId ?? '',
    auditFirm: audit?.auditFirm ?? '',
    scope: audit?.scope ?? '',
    scheduledDate: audit?.scheduledDate ?? '',
    periodStart: audit?.periodStart ?? '',
    periodEnd: audit?.periodEnd ?? '',
  });
  const m = useMutation({
    mutationFn: () => {
      const common = {
        title: f.title,
        leadAuditorId: f.leadAuditorId || null,
        auditFirm: f.auditFirm || null,
        scope: f.scope || null,
        scheduledDate: f.scheduledDate,
        periodStart: f.periodStart || null,
        periodEnd: f.periodEnd || null,
      };
      return audit
        ? orgApi<AuditDetail>(`/organizations/${orgId}/audits/${audit.id}`, { method: 'PATCH', body: common })
        : orgApi<AuditDetail>(`/organizations/${orgId}/audits`, {
            method: 'POST',
            body: { ...common, auditType: f.auditType, frameworkId: f.frameworkId },
          });
    },
    onSuccess: (a) => {
      void qc.invalidateQueries({ queryKey: ['audits', orgId] });
      void qc.invalidateQueries({ queryKey: ['audit', orgId, a.id] });
      onClose();
      onSaved?.(a.id);
    },
  });
  const soc2 = f.auditType.startsWith('SOC2');
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={audit ? 'Editar auditoria' : 'Nova auditoria'} className={BIG}>
        <div className="space-y-4">
          <Field label="Título" htmlFor="au-title">
            <Input id="au-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          </Field>
          {!audit && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tipo" htmlFor="au-type">
                <Select
                  id="au-type"
                  value={f.auditType}
                  onChange={(e) => setF({ ...f, auditType: e.target.value as keyof typeof AUDIT_TYPE })}
                >
                  {Object.entries(AUDIT_TYPE).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Referencial" htmlFor="au-fw">
                <Select
                  id="au-fw"
                  value={f.frameworkId}
                  onChange={(e) => setF({ ...f, frameworkId: e.target.value })}
                >
                  <option value="">—</option>
                  {fws.data?.frameworks.map((x) => (
                    <option key={x.framework.id} value={x.framework.id}>
                      {x.framework.name ?? x.framework.code}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Auditor líder (papel de auditor)" htmlFor="au-lead">
              <Select
                id="au-lead"
                value={f.leadAuditorId}
                onChange={(e) => setF({ ...f, leadAuditorId: e.target.value })}
              >
                <option value="">—</option>
                {people.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Entidade auditora externa" htmlFor="au-firm">
              <Input
                id="au-firm"
                value={f.auditFirm}
                onChange={(e) => setF({ ...f, auditFirm: e.target.value })}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Data" htmlFor="au-date">
              <Input
                id="au-date"
                type="date"
                value={f.scheduledDate}
                onChange={(e) => setF({ ...f, scheduledDate: e.target.value })}
              />
            </Field>
            <Field label={soc2 ? 'Início da janela' : 'Início do período'} htmlFor="au-ps">
              <Input
                id="au-ps"
                type="date"
                value={f.periodStart}
                onChange={(e) => setF({ ...f, periodStart: e.target.value })}
              />
            </Field>
            <Field label={soc2 ? 'Fim da janela' : 'Fim do período'} htmlFor="au-pe">
              <Input
                id="au-pe"
                type="date"
                value={f.periodEnd}
                onChange={(e) => setF({ ...f, periodEnd: e.target.value })}
              />
            </Field>
          </div>
          {f.auditType === 'SOC2_TYPE_II' && (
            <p className="text-xs text-fg-secondary">
              SOC 2 Tipo II: janela de observação de 3 a 12 meses; a plataforma verifica se cada controlo
              recorrente tem evidência em todas as ocorrências esperadas.
            </p>
          )}
          <Field label="Âmbito" htmlFor="au-scope">
            <Textarea
              id="au-scope"
              rows={3}
              value={f.scope}
              onChange={(e) => setF({ ...f, scope: e.target.value })}
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={m.isPending}
              disabled={f.title.trim().length < 3 || !f.scheduledDate || (!audit && !f.frameworkId)}
              onClick={() => m.mutate()}
            >
              Guardar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type DetailTab = 'summary' | 'pbc' | 'findings' | 'tests' | 'coverage';

function AuditDetailView({ orgId, id, onBack }: { orgId: string; id: string; onBack: () => void }) {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const { fullRead } = useManage();
  const tab = (params.get('tab') ?? 'summary') as DetailTab;
  const q = useQuery({
    queryKey: ['audit', orgId, id],
    queryFn: () => orgApi<AuditDetail>(`/organizations/${orgId}/audits/${id}`),
  });
  const a = q.data;
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState<{ opinion: string; conclusion: string } | null>(null);
  const status = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      orgApi(`/organizations/${orgId}/audits/${id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['audit', orgId, id] });
      void qc.invalidateQueries({ queryKey: ['audits', orgId] });
    },
  });
  const del = useMutation({
    mutationFn: () => orgApi(`/organizations/${orgId}/audits/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['audits', orgId] });
      onBack();
    },
  });
  return (
    <div className="space-y-6">
      <div>
        <button
          type="button"
          onClick={onBack}
          className="mb-2 inline-flex items-center gap-1 text-sm text-fg-secondary hover:text-fg"
        >
          <ArrowLeft className="size-4" /> Auditorias
        </button>
        <PageHeader
          title={a?.title ?? 'Auditoria'}
          subtitle={
            a
              ? `${AUDIT_TYPE[a.auditType]} · ${a.framework?.name ?? ''} · ${fmtDate(a.scheduledDate)}${a.lead ? ` · auditor líder ${a.lead.fullName}` : ''}`
              : undefined
          }
          actions={
            a && (
              <div className="flex items-center gap-2">
                <Badge tone={AUDIT_STATUS[a.status][1]}>{AUDIT_STATUS[a.status][0]}</Badge>
                {a.canManage && a.status !== 'COMPLETED' && (
                  <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                    Editar
                  </Button>
                )}
              </div>
            )
          }
        />
      </div>
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      <ErrorText>{(q.error ?? status.error ?? del.error)?.message}</ErrorText>
      {a && (
        <>
          <Tabs
            tabs={[
              { id: 'summary', label: 'Resumo' },
              { id: 'pbc', label: 'Pedidos (PBC)' },
              { id: 'findings', label: 'Constatações' },
              { id: 'tests', label: 'Testes' },
              {
                id: 'coverage',
                label: a.auditType === 'SOC2_TYPE_II' ? 'Janela SOC 2' : 'Cobertura do período',
                show: !!a.periodStart && fullRead,
              },
            ]}
            active={tab}
            onChange={(t) => setParams({ id, ...(t === 'summary' ? {} : { tab: t }) })}
          />
          {tab === 'summary' && (
            <Card>
              <CardBody className="space-y-4 text-sm">
                {a.scope && (
                  <div>
                    <div className="text-xs font-medium text-fg-secondary">Âmbito</div>
                    <p className="whitespace-pre-wrap">{a.scope}</p>
                  </div>
                )}
                <dl className="grid grid-cols-[10rem_1fr] gap-y-1 text-sm">
                  <dt className="text-fg-muted">Período auditado</dt>
                  <dd>{a.periodStart ? `${fmtDate(a.periodStart)} – ${fmtDate(a.periodEnd)}` : '—'}</dd>
                  <dt className="text-fg-muted">Entidade auditora</dt>
                  <dd>{a.auditFirm ?? 'Auditoria interna'}</dd>
                  <dt className="text-fg-muted">Opinião</dt>
                  <dd>{a.opinion ? OPINION[a.opinion] : '—'}</dd>
                  <dt className="text-fg-muted">Concluída em</dt>
                  <dd>{fmtDateTime(a.completedAt)}</dd>
                </dl>
                {a.conclusion && (
                  <div>
                    <div className="text-xs font-medium text-fg-secondary">Conclusão</div>
                    <p className="whitespace-pre-wrap">{a.conclusion}</p>
                  </div>
                )}
                {a.canManage && (
                  <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                    {a.status === 'PLANNED' && (
                      <>
                        <Button size="sm" onClick={() => status.mutate({ status: 'IN_PROGRESS' })}>
                          Iniciar auditoria
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-critical"
                          onClick={() => window.confirm('Remover a auditoria planeada?') && del.mutate()}
                        >
                          Remover
                        </Button>
                      </>
                    )}
                    {a.status === 'IN_PROGRESS' && (
                      <Button
                        size="sm"
                        onClick={() => setF({ opinion: a.opinion ?? '', conclusion: a.conclusion ?? '' })}
                      >
                        Concluir auditoria
                      </Button>
                    )}
                    {a.status === 'COMPLETED' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => status.mutate({ status: 'IN_PROGRESS' })}
                      >
                        Reabrir
                      </Button>
                    )}
                  </div>
                )}
              </CardBody>
            </Card>
          )}
          {tab === 'pbc' && <PbcView orgId={orgId} audit={a} />}
          {tab === 'findings' && <FindingsView orgId={orgId} audit={a} />}
          {tab === 'tests' && <TestsList orgId={orgId} audit={a} />}
          {tab === 'coverage' && <CoverageView orgId={orgId} auditId={a.id} />}
        </>
      )}
      {a && editing && <AuditDialog orgId={orgId} audit={a} onClose={() => setEditing(false)} />}
      {a && f && (
        <Dialog open onOpenChange={(o) => !o && setF(null)}>
          <DialogContent
            title="Concluir auditoria"
            description="Todos os pedidos PBC têm de estar aceites ou removidos."
          >
            <div className="space-y-4">
              {a.auditType.startsWith('SOC2') && (
                <Field label="Opinião do auditor" htmlFor="au-op">
                  <Select
                    id="au-op"
                    value={f.opinion}
                    onChange={(e) => setF({ ...f, opinion: e.target.value })}
                  >
                    <option value="">—</option>
                    {Object.entries(OPINION).map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Field label="Conclusão" htmlFor="au-concl">
                <Textarea
                  id="au-concl"
                  rows={4}
                  value={f.conclusion}
                  onChange={(e) => setF({ ...f, conclusion: e.target.value })}
                />
              </Field>
              <ErrorText>{status.error?.message}</ErrorText>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setF(null)}>
                  Cancelar
                </Button>
                <Button
                  loading={status.isPending}
                  onClick={() =>
                    status.mutate(
                      {
                        status: 'COMPLETED',
                        conclusion: f.conclusion || null,
                        ...(f.opinion ? { opinion: f.opinion } : {}),
                      },
                      { onSuccess: () => setF(null) },
                    )
                  }
                >
                  Concluir
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// PBC
// ---------------------------------------------------------------------------
function PbcView({ orgId, audit }: { orgId: string; audit: AuditDetail }) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const q = useQuery({
    queryKey: ['pbc', orgId, audit.id],
    queryFn: () => orgApi<PbcRequest[]>(`/organizations/${orgId}/audits/${audit.id}/requests`),
  });
  const [creating, setCreating] = useState(false);
  const [submitting, setSubmitting] = useState<PbcRequest | null>(null);
  const [reviewing, setReviewing] = useState<PbcRequest | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['pbc', orgId, audit.id] });
    void qc.invalidateQueries({ queryKey: ['audits', orgId] });
  };
  const del = useMutation({
    mutationFn: (r: PbcRequest) =>
      orgApi(`/organizations/${orgId}/audits/${audit.id}/requests/${r.id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  const canCreate = (audit.canManage || audit.isAuditor) && audit.status !== 'COMPLETED';
  return (
    <Card>
      <CardHeader>
        <CardTitle>Lista de pedidos do auditor (PBC)</CardTitle>
        {canCreate && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus /> Novo pedido
          </Button>
        )}
      </CardHeader>
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      <ErrorText>{(q.error ?? del.error)?.message}</ErrorText>
      {q.data?.length === 0 && <p className="px-5 pb-5 text-sm text-fg-muted">Sem pedidos.</p>}
      <ul className="divide-y divide-border">
        {q.data?.map((r) => {
          const mine = r.assigneeId === me?.user.id;
          return (
            <li key={r.id} className="space-y-2 px-5 py-4 text-sm">
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-fg">{r.description}</div>
                  <div className="text-xs text-fg-muted">
                    {r.code && `${r.code} · `}
                    {r.assigneeName ? `Responsável: ${r.assigneeName}` : 'Sem responsável'}
                    {r.dueDate && (
                      <span className={cn(r.overdue && 'font-medium text-critical')}>
                        {' '}
                        · prazo {fmtDate(r.dueDate)}
                      </span>
                    )}
                  </div>
                </div>
                <Badge tone={REQ_STATUS[r.status][1]}>{REQ_STATUS[r.status][0]}</Badge>
              </div>
              {r.evidences.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {r.evidences.map((e) => (
                    <a
                      key={e.id}
                      href={`/evidence?id=${e.id}`}
                      className="rounded border border-border px-2 py-0.5 text-xs hover:bg-muted"
                    >
                      {e.title}
                    </a>
                  ))}
                </div>
              )}
              {r.submissionNote && (
                <p className="text-xs text-fg-secondary">Nota da entrega: {r.submissionNote}</p>
              )}
              {r.reviewComment && (
                <p
                  className={cn(
                    'rounded px-2 py-1 text-xs',
                    r.status === 'RETURNED' ? 'bg-high-soft text-high' : 'bg-muted',
                  )}
                >
                  Auditor: {r.reviewComment}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {(mine || audit.canManage) &&
                  (r.status === 'OPEN' || r.status === 'RETURNED') &&
                  audit.status !== 'COMPLETED' && (
                    <Button size="sm" onClick={() => setSubmitting(r)}>
                      Entregar evidências
                    </Button>
                  )}
                {audit.isAuditor && r.status === 'SUBMITTED' && r.submittedBy !== me?.user.id && (
                  <Button size="sm" onClick={() => setReviewing(r)}>
                    Rever entrega
                  </Button>
                )}
                {canCreate && r.status === 'OPEN' && !r.evidences.length && (
                  <Button size="sm" variant="ghost" className="text-critical" onClick={() => del.mutate(r)}>
                    Remover
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {creating && (
        <RequestDialog
          orgId={orgId}
          auditId={audit.id}
          onClose={() => setCreating(false)}
          onSaved={refresh}
        />
      )}
      {submitting && (
        <SubmitDialog
          orgId={orgId}
          auditId={audit.id}
          req={submitting}
          onClose={() => setSubmitting(null)}
          onSaved={refresh}
        />
      )}
      {reviewing && (
        <ReviewDialog
          orgId={orgId}
          auditId={audit.id}
          req={reviewing}
          onClose={() => setReviewing(null)}
          onSaved={refresh}
        />
      )}
    </Card>
  );
}

function RequestDialog({
  orgId,
  auditId,
  onClose,
  onSaved,
}: {
  orgId: string;
  auditId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const controls = useOrgControls(orgId);
  const people = usePeople(orgId);
  const [f, setF] = useState({ description: '', assigneeId: '', dueDate: '' });
  const [ctl, setCtl] = useState<string[]>([]);
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/audits/${auditId}/requests`, {
        method: 'POST',
        body: {
          description: f.description,
          assigneeId: f.assigneeId || null,
          dueDate: f.dueDate || null,
          organizationControlId: ctl[0] ?? null,
        },
      }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Novo pedido ao auditado" className={BIG}>
        <div className="space-y-4">
          <Field label="Pedido" htmlFor="rq-desc">
            <Textarea
              id="rq-desc"
              rows={3}
              value={f.description}
              onChange={(e) => setF({ ...f, description: e.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Responsável" htmlFor="rq-as">
              <Select
                id="rq-as"
                value={f.assigneeId}
                onChange={(e) => setF({ ...f, assigneeId: e.target.value })}
              >
                <option value="">—</option>
                {people.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Prazo" htmlFor="rq-due">
              <Input
                id="rq-due"
                type="date"
                value={f.dueDate}
                onChange={(e) => setF({ ...f, dueDate: e.target.value })}
              />
            </Field>
          </div>
          <div>
            <div className="mb-1 text-sm font-medium">Controlo (opcional)</div>
            {controls.data && <ControlPicker controls={controls.data} value={ctl} onChange={setCtl} single />}
          </div>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={m.isPending}
              disabled={f.description.trim().length < 5}
              onClick={() => m.mutate()}
            >
              Criar pedido
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Escolha de evidências válidas (as do controlo do pedido primeiro). */
function EvidenceChooser({
  orgId,
  controlId,
  value,
  onChange,
}: {
  orgId: string;
  controlId?: string | null;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const q = useQuery({
    queryKey: ['evidences', orgId, null],
    queryFn: () => orgApi<EvidenceRow[]>(`/organizations/${orgId}/evidences`),
  });
  const [f, setF] = useState('');
  const list = (q.data ?? [])
    .filter((e) => e.status === 'VALID' || e.status === 'EXPIRING_SOON')
    .filter((e) => !f || e.title.toLowerCase().includes(f.toLowerCase()))
    .sort(
      (a, b) =>
        Number(b.controls.some((c) => c.organizationControlId === controlId)) -
        Number(a.controls.some((c) => c.organizationControlId === controlId)),
    );
  return (
    <div className="rounded-md border border-border">
      <Input
        aria-label="Filtrar evidências"
        placeholder="Filtrar evidências válidas…"
        className="h-8 rounded-b-none border-0 border-b text-xs"
        value={f}
        onChange={(e) => setF(e.target.value)}
      />
      {q.isLoading && <Spinner className="mx-auto my-4 block" />}
      <ul className="max-h-56 overflow-y-auto text-xs">
        {list.map((e) => (
          <li key={e.id}>
            <label className="flex cursor-pointer items-start gap-2 px-3 py-1.5 hover:bg-muted/50">
              <input
                type="checkbox"
                checked={value.includes(e.id)}
                onChange={(x) =>
                  onChange(x.target.checked ? [...value, e.id] : value.filter((v) => v !== e.id))
                }
              />
              <span className="flex-1">
                {e.title}
                <span className="text-fg-muted">
                  {' '}
                  ·{' '}
                  {e.controls.length
                    ? e.controls
                        .slice(0, 4)
                        .map((c) => c.code)
                        .join(', ') + (e.controls.length > 4 ? ` +${e.controls.length - 4}` : '')
                    : 'sem controlo'}{' '}
                  · {fmtDate(e.validFrom)}
                </span>
              </span>
              <Badge tone={EV_STATUS[e.status][1]}>{EV_STATUS[e.status][0]}</Badge>
            </label>
          </li>
        ))}
        {q.data && !list.length && (
          <li className="px-3 py-2 text-fg-muted">Sem evidências válidas. Carregue-as primeiro no cofre.</li>
        )}
      </ul>
    </div>
  );
}

function SubmitDialog({
  orgId,
  auditId,
  req,
  onClose,
  onSaved,
}: {
  orgId: string;
  auditId: string;
  req: PbcRequest;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [ids, setIds] = useState<string[]>(req.evidences.map((e) => e.id));
  const [note, setNote] = useState('');
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/audits/${auditId}/requests/${req.id}/submit`, {
        method: 'POST',
        body: { evidenceIds: ids, note: note || null },
      }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Entregar evidências" description={req.description} className={BIG}>
        <div className="space-y-4">
          {req.reviewComment && req.status === 'RETURNED' && (
            <p className="rounded bg-high-soft px-3 py-2 text-xs text-high">Devolvido: {req.reviewComment}</p>
          )}
          <EvidenceChooser
            orgId={orgId}
            controlId={req.organizationControlId}
            value={ids}
            onChange={setIds}
          />
          <Field label="Nota para o auditor" htmlFor="sb-note">
            <Textarea id="sb-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button loading={m.isPending} disabled={!ids.length} onClick={() => m.mutate()}>
              Entregar ({ids.length})
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ReviewDialog({
  orgId,
  auditId,
  req,
  onClose,
  onSaved,
}: {
  orgId: string;
  auditId: string;
  req: PbcRequest;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [comment, setComment] = useState('');
  const m = useMutation({
    mutationFn: (decision: 'ACCEPT' | 'RETURN') =>
      orgApi(`/organizations/${orgId}/audits/${auditId}/requests/${req.id}/review`, {
        method: 'POST',
        body: { decision, comment: comment || null },
      }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Rever entrega" description={req.description} className={BIG}>
        <div className="space-y-4 text-sm">
          <ul className="divide-y divide-border rounded-md border border-border">
            {req.evidences.map((e) => (
              <li key={e.id} className="flex items-center gap-2 px-3 py-2 text-xs">
                <span className="flex-1">{e.title}</span>
                <span className="font-mono text-fg-muted">{e.sha256Hash?.slice(0, 12)}…</span>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Descarregar ${e.title}`}
                  onClick={() => void download(`/organizations/${orgId}/evidences/${e.id}/download`, e.title)}
                >
                  <Download />
                </Button>
              </li>
            ))}
          </ul>
          {req.submissionNote && <p className="text-xs text-fg-secondary">Nota: {req.submissionNote}</p>}
          <Field label="Comentário (obrigatório para devolver)" htmlFor="rv-c">
            <Textarea id="rv-c" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              disabled={comment.trim().length < 5}
              loading={m.isPending && m.variables === 'RETURN'}
              onClick={() => m.mutate('RETURN')}
            >
              Devolver
            </Button>
            <Button loading={m.isPending && m.variables === 'ACCEPT'} onClick={() => m.mutate('ACCEPT')}>
              Aceitar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Constatações
// ---------------------------------------------------------------------------
function FindingsView({ orgId, audit }: { orgId: string; audit: AuditDetail }) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const q = useQuery({
    queryKey: ['findings', orgId, audit.id],
    queryFn: () => orgApi<Finding[]>(`/organizations/${orgId}/audits/${audit.id}/findings`),
  });
  const [creating, setCreating] = useState(false);
  const [capa, setCapa] = useState<Finding | null>(null);
  const [verifying, setVerifying] = useState<Finding | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['findings', orgId, audit.id] });
    void qc.invalidateQueries({ queryKey: ['audits', orgId] });
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>Constatações e ações corretivas</CardTitle>
        {(audit.canManage || audit.isAuditor) && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus /> Nova constatação
          </Button>
        )}
      </CardHeader>
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      <ErrorText>{q.error?.message}</ErrorText>
      {q.data?.length === 0 && <p className="px-5 pb-5 text-sm text-fg-muted">Sem constatações.</p>}
      <ul className="divide-y divide-border">
        {q.data?.map((f) => {
          const owner = f.ownerUserId === me?.user.id;
          const informative = f.findingType === 'OBSERVATION' || f.findingType === 'OFI';
          return (
            <li key={f.id} className="space-y-2 px-5 py-4 text-sm">
              <div className="flex flex-wrap items-start gap-2">
                <Badge tone={FINDING[f.findingType][1]}>{FINDING[f.findingType][0]}</Badge>
                <div className="min-w-0 flex-1">
                  <div className="text-fg">{f.description}</div>
                  <div className="text-xs text-fg-muted">
                    {f.code && `${f.code} · `}
                    {f.ownerName ? `Responsável: ${f.ownerName}` : 'Sem responsável'}
                    {f.dueDate && (
                      <span className={cn(f.overdue && 'font-medium text-critical')}>
                        {' '}
                        · prazo {fmtDate(f.dueDate)}
                      </span>
                    )}
                  </div>
                </div>
                <Badge tone={FINDING_STATUS[f.status][1]}>{FINDING_STATUS[f.status][0]}</Badge>
              </div>
              {(f.rootCause || f.correctiveAction) && (
                <dl className="grid grid-cols-[8rem_1fr] gap-x-2 gap-y-1 rounded bg-muted/50 px-3 py-2 text-xs">
                  <dt className="text-fg-muted">Causa raiz</dt>
                  <dd>{f.rootCause ?? '—'}</dd>
                  <dt className="text-fg-muted">Ação corretiva</dt>
                  <dd>{f.correctiveAction ?? '—'}</dd>
                </dl>
              )}
              {f.verificationNotes && (
                <p className="text-xs text-fg-secondary">Verificação: {f.verificationNotes}</p>
              )}
              <div className="flex flex-wrap gap-2">
                {(owner || audit.canManage) && f.status === 'OPEN' && !informative && (
                  <Button size="sm" onClick={() => setCapa(f)}>
                    Submeter ação corretiva
                  </Button>
                )}
                {audit.isAuditor &&
                  (f.status === 'CAPA_SUBMITTED' || (informative && f.status === 'OPEN')) && (
                    <Button size="sm" variant="secondary" onClick={() => setVerifying(f)}>
                      Verificar
                    </Button>
                  )}
              </div>
            </li>
          );
        })}
      </ul>
      {creating && (
        <FindingDialog
          orgId={orgId}
          auditId={audit.id}
          onClose={() => setCreating(false)}
          onSaved={refresh}
        />
      )}
      {capa && (
        <CapaDialog
          orgId={orgId}
          auditId={audit.id}
          f={capa}
          onClose={() => setCapa(null)}
          onSaved={refresh}
        />
      )}
      {verifying && (
        <VerifyDialog
          orgId={orgId}
          auditId={audit.id}
          f={verifying}
          onClose={() => setVerifying(null)}
          onSaved={refresh}
        />
      )}
    </Card>
  );
}

function FindingDialog({
  orgId,
  auditId,
  onClose,
  onSaved,
}: {
  orgId: string;
  auditId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const controls = useOrgControls(orgId);
  const people = usePeople(orgId);
  const [f, setF] = useState({
    findingType: 'MINOR_NC' as FindingType,
    description: '',
    ownerUserId: '',
    dueDate: '',
  });
  const [ctl, setCtl] = useState<string[]>([]);
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/audits/${auditId}/findings`, {
        method: 'POST',
        body: {
          ...f,
          ownerUserId: f.ownerUserId || null,
          dueDate: f.dueDate || null,
          organizationControlId: ctl[0] ?? null,
        },
      }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Nova constatação" className={BIG}>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Classificação" htmlFor="fd-type">
              <Select
                id="fd-type"
                value={f.findingType}
                onChange={(e) => setF({ ...f, findingType: e.target.value as FindingType })}
              >
                {Object.entries(FINDING).map(([k, [l]]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Responsável" htmlFor="fd-owner">
              <Select
                id="fd-owner"
                value={f.ownerUserId}
                onChange={(e) => setF({ ...f, ownerUserId: e.target.value })}
              >
                <option value="">—</option>
                {people.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Prazo (vazio = padrão)" htmlFor="fd-due">
              <Input
                id="fd-due"
                type="date"
                value={f.dueDate}
                onChange={(e) => setF({ ...f, dueDate: e.target.value })}
              />
            </Field>
          </div>
          <p className="text-xs text-fg-secondary">
            Prazo padrão da correção: NC maior 90 dias, NC menor 180 dias. Uma NC maior coloca o controlo em
            revisão.
          </p>
          <Field label="Descrição (requisito, evidência objetiva e desvio)" htmlFor="fd-desc">
            <Textarea
              id="fd-desc"
              rows={4}
              value={f.description}
              onChange={(e) => setF({ ...f, description: e.target.value })}
            />
          </Field>
          <div>
            <div className="mb-1 text-sm font-medium">Controlo (opcional)</div>
            {controls.data && <ControlPicker controls={controls.data} value={ctl} onChange={setCtl} single />}
          </div>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={m.isPending}
              disabled={f.description.trim().length < 5}
              onClick={() => m.mutate()}
            >
              Registar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CapaDialog({
  orgId,
  auditId,
  f,
  onClose,
  onSaved,
}: {
  orgId: string;
  auditId: string;
  f: Finding;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [x, setX] = useState({ rootCause: f.rootCause ?? '', correctiveAction: f.correctiveAction ?? '' });
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/audits/${auditId}/findings/${f.id}/capa`, { method: 'POST', body: x }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Ação corretiva (CAPA)" description={f.description} className={BIG}>
        <div className="space-y-4">
          <Field label="Análise de causa raiz" htmlFor="cp-root">
            <Textarea
              id="cp-root"
              rows={3}
              value={x.rootCause}
              onChange={(e) => setX({ ...x, rootCause: e.target.value })}
            />
          </Field>
          <Field label="Ação corretiva (e preventiva)" htmlFor="cp-act">
            <Textarea
              id="cp-act"
              rows={3}
              value={x.correctiveAction}
              onChange={(e) => setX({ ...x, correctiveAction: e.target.value })}
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={m.isPending}
              disabled={x.rootCause.trim().length < 5 || x.correctiveAction.trim().length < 5}
              onClick={() => m.mutate()}
            >
              Submeter para verificação
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function VerifyDialog({
  orgId,
  auditId,
  f,
  onClose,
  onSaved,
}: {
  orgId: string;
  auditId: string;
  f: Finding;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [notes, setNotes] = useState('');
  const m = useMutation({
    mutationFn: (decision: 'CLOSE' | 'REOPEN') =>
      orgApi(`/organizations/${orgId}/audits/${auditId}/findings/${f.id}/verify`, {
        method: 'POST',
        body: { decision, notes: notes || null },
      }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Verificar eficácia da correção" description={f.description} className={BIG}>
        <div className="space-y-4">
          <Field label="Notas da verificação" htmlFor="vf-n">
            <Textarea id="vf-n" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            {f.status === 'CAPA_SUBMITTED' && (
              <Button
                variant="secondary"
                disabled={notes.trim().length < 5}
                onClick={() => m.mutate('REOPEN')}
              >
                Devolver
              </Button>
            )}
            <Button loading={m.isPending} onClick={() => m.mutate('CLOSE')}>
              Fechar constatação
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Testes de controlos
// ---------------------------------------------------------------------------
function TestsList({ orgId, audit }: { orgId: string; audit?: AuditDetail }) {
  const qc = useQueryClient();
  const { manage } = useManage();
  const [params] = useSearchParams();
  const highlight = params.get('test');
  const q = useQuery({
    queryKey: ['control-tests', orgId, audit?.id ?? null],
    queryFn: () =>
      orgApi<ControlTest[]>(`/organizations/${orgId}/control-tests${audit ? `?auditId=${audit.id}` : ''}`),
  });
  const [creating, setCreating] = useState(false);
  const [concluding, setConcluding] = useState<ControlTest | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['control-tests', orgId] });
  const del = useMutation({
    mutationFn: (t: ControlTest) =>
      orgApi(`/organizations/${orgId}/control-tests/${t.id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Testes de desenho (ToD) e de eficácia operacional (ToE)</CardTitle>
        {manage && (!audit || audit.status !== 'COMPLETED') && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus /> Novo teste
          </Button>
        )}
      </CardHeader>
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      <ErrorText>{(q.error ?? del.error)?.message}</ErrorText>
      {q.data?.length === 0 && <p className="px-5 pb-5 text-sm text-fg-muted">Sem testes registados.</p>}
      {!!q.data?.length && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-fg-secondary">
              <tr>
                <th className="px-5 py-2 font-medium">Controlo e procedimento</th>
                <th className="px-3 py-2 font-medium">Tipo</th>
                <th className="px-3 py-2 font-medium">Amostra</th>
                <th className="px-3 py-2 font-medium">Resultado</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {q.data.map((t) => (
                <tr key={t.id} className={cn(highlight === t.id && 'bg-primary-soft/40')}>
                  <td className="px-5 py-3">
                    <div className="font-medium">
                      {t.code} <span className="font-normal text-fg-secondary">{t.controlTitle}</span>
                    </div>
                    <div className="text-xs text-fg-muted">{t.testProcedure}</div>
                    {!audit && t.auditTitle && (
                      <div className="text-xs text-fg-muted">Auditoria: {t.auditTitle}</div>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs">
                    {t.testType === 'DESIGN' ? 'Desenho' : 'Eficácia operacional'}
                    {t.controlFrequency && <div className="text-fg-muted">{FREQ[t.controlFrequency]}</div>}
                    {t.periodStart && (
                      <div className="text-fg-muted">
                        {fmtDate(t.periodStart)} – {fmtDate(t.periodEnd)}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs tabular-nums">
                    {t.sampleSize ?? '—'} de {t.populationSize ?? '?'}
                    <div className="text-fg-muted">
                      recomendado{' '}
                      {t.recommendedSample.min === t.recommendedSample.max
                        ? t.recommendedSample.min
                        : `${t.recommendedSample.min}–${t.recommendedSample.max}`}
                    </div>
                    {t.exceptionsFound > 0 && (
                      <div className="text-high">{t.exceptionsFound} exceção(ões)</div>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs">
                    <Badge tone={RESULT[t.result][1]}>{RESULT[t.result][0]}</Badge>
                    {t.testerName && (
                      <div className="mt-1 text-fg-muted">
                        {t.testerName} · {fmtDate(t.testedAt)}
                      </div>
                    )}
                  </td>
                  <td className="space-x-1 px-3 py-3 text-right whitespace-nowrap">
                    {manage && t.result === 'PENDING' && (
                      <>
                        <Button size="sm" onClick={() => setConcluding(t)}>
                          Registar resultado
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-critical"
                          onClick={() => del.mutate(t)}
                        >
                          Remover
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && (
        <TestDialog orgId={orgId} audit={audit} onClose={() => setCreating(false)} onSaved={refresh} />
      )}
      {concluding && (
        <ConcludeDialog orgId={orgId} t={concluding} onClose={() => setConcluding(null)} onSaved={refresh} />
      )}
    </Card>
  );
}

function TestDialog({
  orgId,
  audit,
  onClose,
  onSaved,
}: {
  orgId: string;
  audit?: AuditDetail;
  onClose: () => void;
  onSaved: () => void;
}) {
  const controls = useOrgControls(orgId);
  const { data: me } = useMe();
  const [ctl, setCtl] = useState<string[]>([]);
  const [f, setF] = useState({
    testType: 'OPERATING_EFFECTIVENESS' as ControlTest['testType'],
    testProcedure: '',
    periodStart: audit?.periodStart ?? '',
    periodEnd: audit?.periodEnd ?? '',
    sampleSize: '',
  });
  const toe = f.testType === 'OPERATING_EFFECTIVENESS';
  const guide = useQuery({
    queryKey: ['sample-guide', orgId, ctl[0], f.periodStart, f.periodEnd],
    queryFn: () =>
      orgApi<{
        frequency: string | null;
        population: number | null;
        recommended: { min: number; max: number };
      }>(
        `/organizations/${orgId}/control-tests/sample-guide?organizationControlId=${ctl[0]}${f.periodStart && f.periodEnd ? `&periodStart=${f.periodStart}&periodEnd=${f.periodEnd}` : ''}`,
      ),
    enabled: !!ctl[0],
  });
  const own = controls.data?.find((c) => c.id === ctl[0])?.ownerUserId === me?.user.id;
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/control-tests`, {
        method: 'POST',
        body: {
          organizationControlId: ctl[0],
          auditId: audit?.id ?? null,
          testType: f.testType,
          testProcedure: f.testProcedure,
          periodStart: f.periodStart || null,
          periodEnd: f.periodEnd || null,
          sampleSize: f.sampleSize ? Number(f.sampleSize) : null,
        },
      }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Novo teste de controlo" className={BIG}>
        <div className="space-y-4">
          <div>
            <div className="mb-1 text-sm font-medium">Controlo</div>
            {controls.data && <ControlPicker controls={controls.data} value={ctl} onChange={setCtl} single />}
            {own && (
              <p className="mt-1 text-xs text-critical">
                É o responsável deste controlo: não o pode testar (independência).
              </p>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_9rem_9rem]">
            <Field label="Tipo de teste" htmlFor="ts-type">
              <Select
                id="ts-type"
                value={f.testType}
                onChange={(e) => setF({ ...f, testType: e.target.value as ControlTest['testType'] })}
              >
                <option value="OPERATING_EFFECTIVENESS">Eficácia operacional (ToE)</option>
                <option value="DESIGN">Desenho (ToD)</option>
              </Select>
            </Field>
            <Field label="Início" htmlFor="ts-ps">
              <Input
                id="ts-ps"
                type="date"
                value={f.periodStart}
                onChange={(e) => setF({ ...f, periodStart: e.target.value })}
              />
            </Field>
            <Field label="Fim" htmlFor="ts-pe">
              <Input
                id="ts-pe"
                type="date"
                value={f.periodEnd}
                onChange={(e) => setF({ ...f, periodEnd: e.target.value })}
              />
            </Field>
          </div>
          {guide.data && (
            <p className="rounded bg-muted/60 px-3 py-2 text-xs">
              Frequência:{' '}
              <strong>{guide.data.frequency ? FREQ[guide.data.frequency] : 'não definida'}</strong>
              {guide.data.population !== null && (
                <>
                  {' '}
                  · população esperada no período: <strong>{guide.data.population}</strong>
                </>
              )}{' '}
              · amostra recomendada:{' '}
              <strong>
                {guide.data.recommended.min === guide.data.recommended.max
                  ? guide.data.recommended.min
                  : `${guide.data.recommended.min}–${guide.data.recommended.max}`}
              </strong>
            </p>
          )}
          <Field label="Procedimento de teste" htmlFor="ts-proc">
            <Textarea
              id="ts-proc"
              rows={3}
              placeholder={
                toe
                  ? 'Ex.: selecionar aleatoriamente N ocorrências e inspecionar o registo de aprovação…'
                  : 'Ex.: inspeção da política e entrevista ao responsável…'
              }
              value={f.testProcedure}
              onChange={(e) => setF({ ...f, testProcedure: e.target.value })}
            />
          </Field>
          <Field label="Dimensão da amostra (vazio = mínimo recomendado)" htmlFor="ts-ss">
            <Input
              id="ts-ss"
              type="number"
              min={0}
              value={f.sampleSize}
              onChange={(e) => setF({ ...f, sampleSize: e.target.value })}
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={m.isPending}
              disabled={
                !ctl[0] ||
                own ||
                f.testProcedure.trim().length < 5 ||
                (toe && (!f.periodStart || !f.periodEnd))
              }
              onClick={() => m.mutate()}
            >
              Criar teste
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ConcludeDialog({
  orgId,
  t,
  onClose,
  onSaved,
}: {
  orgId: string;
  t: ControlTest;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState({
    sampleSize: String(t.sampleSize ?? ''),
    exceptionsFound: '0',
    exceptionsDescription: '',
    result: '' as TestResult | '',
    conclusion: '',
  });
  const [ids, setIds] = useState<string[]>(t.sampleEvidenceIds);
  const exc = Number(f.exceptionsFound || 0);
  const sample = Number(f.sampleSize || 0);
  const suggested: TestResult =
    exc <= 0
      ? 'PASSED'
      : t.testType === 'DESIGN'
        ? 'FAILED'
        : sample >= 20 && exc === 1
          ? 'PASSED_WITH_EXCEPTIONS'
          : 'FAILED';
  const result = (f.result || suggested) as TestResult;
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/control-tests/${t.id}`, {
        method: 'PATCH',
        body: {
          sampleSize: f.sampleSize ? sample : null,
          exceptionsFound: exc,
          exceptionsDescription: f.exceptionsDescription || null,
          result,
          conclusion: f.conclusion,
          sampleEvidenceIds: ids,
        },
      }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Resultado do teste — ${t.code}`}
        description="Depois de registado, o resultado é imutável."
        className={BIG}
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Amostra" htmlFor="cc-s">
              <Input
                id="cc-s"
                type="number"
                min={0}
                value={f.sampleSize}
                onChange={(e) => setF({ ...f, sampleSize: e.target.value })}
              />
            </Field>
            <Field label="Exceções" htmlFor="cc-e">
              <Input
                id="cc-e"
                type="number"
                min={0}
                value={f.exceptionsFound}
                onChange={(e) => setF({ ...f, exceptionsFound: e.target.value })}
              />
            </Field>
            <Field label="Resultado" htmlFor="cc-r">
              <Select
                id="cc-r"
                value={result}
                onChange={(e) => setF({ ...f, result: e.target.value as TestResult })}
              >
                {(['PASSED', 'PASSED_WITH_EXCEPTIONS', 'FAILED'] as const).map((r) => (
                  <option key={r} value={r}>
                    {RESULT[r][0]}
                    {r === suggested ? ' (sugerido)' : ''}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {exc > 0 && (
            <Field label="Descrição das exceções" htmlFor="cc-ed">
              <Textarea
                id="cc-ed"
                rows={2}
                value={f.exceptionsDescription}
                onChange={(e) => setF({ ...f, exceptionsDescription: e.target.value })}
              />
            </Field>
          )}
          <div>
            <div className="mb-1 text-sm font-medium">
              Evidências da amostra ({ids.length})
              {t.testType === 'OPERATING_EFFECTIVENESS' && ' — obrigatórias'}
            </div>
            <EvidenceChooser
              orgId={orgId}
              controlId={t.organizationControlId}
              value={ids}
              onChange={setIds}
            />
          </div>
          <Field label="Conclusão" htmlFor="cc-c">
            <Textarea
              id="cc-c"
              rows={3}
              value={f.conclusion}
              onChange={(e) => setF({ ...f, conclusion: e.target.value })}
            />
          </Field>
          {result === 'FAILED' && (
            <p className="text-xs text-critical">
              Um teste ineficaz coloca o controlo em revisão e notifica o responsável.
            </p>
          )}
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={m.isPending}
              disabled={
                !f.conclusion.trim() ||
                (exc > 0 && !f.exceptionsDescription.trim()) ||
                (t.testType === 'OPERATING_EFFECTIVENESS' && !ids.length)
              }
              onClick={() => m.mutate()}
            >
              Registar resultado
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Cobertura da janela (SOC 2 Type II)
// ---------------------------------------------------------------------------
function CoverageView({ orgId, auditId }: { orgId: string; auditId: string }) {
  const q = useQuery({
    queryKey: ['coverage', orgId, auditId],
    queryFn: () => orgApi<Coverage>(`/organizations/${orgId}/audits/${auditId}/soc2-coverage`),
  });
  const [onlyGaps, setOnlyGaps] = useState(true);
  const c = q.data;
  const rows = c?.controls.filter((r) => !onlyGaps || r.ratio < 1) ?? [];
  return (
    <div className="space-y-4">
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      <ErrorText>{q.error?.message}</ErrorText>
      {c && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            {[
              ['Cobertura global', pct(c.summary.overallRatio)],
              ['Controlos sem lacunas', `${c.summary.fullyCovered}/${c.summary.controls}`],
              ['Controlos com lacunas', String(c.summary.withGaps)],
              ['Sem frequência definida', String(c.summary.withoutFrequency)],
            ].map(([l, v]) => (
              <div key={l} className="rounded-lg border border-border bg-surface p-4">
                <div className="text-xs text-fg-secondary">{l}</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">{v}</div>
              </div>
            ))}
          </div>
          <Card>
            <CardHeader>
              <CardTitle>
                Ocorrências com evidência · {fmtDate(c.window.start)} – {fmtDate(c.window.end)}
              </CardTitle>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={onlyGaps} onChange={(e) => setOnlyGaps(e.target.checked)} />{' '}
                Só lacunas
              </label>
            </CardHeader>
            <p className="px-5 pb-3 text-xs text-fg-secondary">
              Para cada controlo, os períodos esperados pela frequência (semanas, meses, trimestres…) e os que
              têm evidência datada dentro do período. Defina a frequência dos controlos recorrentes para uma
              análise exata.
            </p>
            <table className="w-full text-sm">
              <thead className="border-b border-border text-left text-xs text-fg-secondary">
                <tr>
                  <th className="px-5 py-2 font-medium">Controlo</th>
                  <th className="px-3 py-2 font-medium">Frequência</th>
                  <th className="w-48 px-3 py-2 font-medium">Cobertura</th>
                  <th className="px-3 py-2 font-medium">Períodos sem evidência</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.slice(0, 200).map((r) => (
                  <tr key={r.organizationControlId}>
                    <td className="px-5 py-2">
                      <a
                        href={`/evidence?control=${r.organizationControlId}`}
                        className="font-medium hover:underline"
                      >
                        {r.code}
                      </a>{' '}
                      <span className="text-xs text-fg-secondary">{r.title}</span>
                      {r.mappedFrom && <div className="text-xs text-fg-muted">{r.mappedFrom}</div>}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {r.frequency ? FREQ[r.frequency] : <span className="text-warning">não definida</span>}
                    </td>
                    <td className="px-3 py-2 text-xs tabular-nums">
                      <Bar ratio={r.ratio} className="mb-1" />
                      {r.covered}/{r.expected}
                      {r.toeResult && (
                        <Badge tone={RESULT[r.toeResult][1]} className="ml-2">
                          ToE: {RESULT[r.toeResult][0]}
                        </Badge>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-fg-secondary">
                      {r.missing.join(', ')}
                      {r.missingCount > r.missing.length && ` e mais ${r.missingCount - r.missing.length}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Programa de auditoria interna
// ---------------------------------------------------------------------------
function ProgrammeView({ orgId, onOpen }: { orgId: string; onOpen: (id: string) => void }) {
  const q = useFrameworks(orgId);
  const p = q.data;
  return (
    <div className="space-y-4">
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      <ErrorText>{q.error?.message}</ErrorText>
      {p && (p.overdueFindings > 0 || p.overdueRequests > 0) && (
        <div className="flex items-center gap-2 rounded-md bg-high-soft px-4 py-3 text-sm text-high">
          <AlertTriangle className="size-4" />
          {p.overdueFindings > 0 && `${p.overdueFindings} ação(ões) corretiva(s) em atraso. `}
          {p.overdueRequests > 0 && `${p.overdueRequests} pedido(s) PBC em atraso.`}
        </div>
      )}
      {p?.frameworks.map((f) => (
        <Card key={f.framework.id}>
          <CardHeader>
            <CardTitle>{f.framework.name ?? f.framework.code}</CardTitle>
            <span className="text-xs text-fg-secondary">
              Ciclo de {p.cycleMonths} meses (desde {fmtDate(f.since)})
            </span>
          </CardHeader>
          <CardBody className="space-y-4 text-sm">
            <div className="flex items-center gap-4">
              <div className="w-64">
                <Bar ratio={f.ratio} />
              </div>
              <span className="tabular-nums">
                <strong>{pct(f.ratio)}</strong> dos controlos aplicáveis testados ({f.covered}/{f.total})
              </span>
            </div>
            {f.alerts.length > 0 && (
              <ul className="space-y-1">
                {f.alerts.map((a) => (
                  <li key={a} className="flex items-start gap-2 text-xs text-high">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {a}
                  </li>
                ))}
              </ul>
            )}
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <div className="mb-1 text-xs font-medium text-fg-secondary">Auditorias em {p.year}</div>
                {f.audits.length ? (
                  <ul className="space-y-1">
                    {f.audits.map((a) => (
                      <li key={a.id}>
                        <button
                          type="button"
                          className="text-left text-primary hover:underline"
                          onClick={() => onOpen(a.id)}
                        >
                          {a.title}
                        </button>{' '}
                        <span className="text-xs text-fg-muted">
                          {fmtDate(a.scheduledDate)} · {AUDIT_STATUS[a.status][0]}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-fg-muted">Nenhuma.</p>
                )}
              </div>
              <div>
                <div className="mb-1 text-xs font-medium text-fg-secondary">
                  Controlos por testar no ciclo (mais antigos primeiro)
                </div>
                <ul className="max-h-48 space-y-0.5 overflow-y-auto text-xs">
                  {f.uncovered.slice(0, 50).map((c) => (
                    <li key={c.id}>
                      <span className="font-medium">{c.code}</span> {c.title}
                      <span className="text-fg-muted">
                        {' '}
                        · {c.lastTestedAt ? `último teste ${fmtDate(c.lastTestedAt)}` : 'nunca testado'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </CardBody>
        </Card>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pacote de auditoria
// ---------------------------------------------------------------------------
function PackView({ orgId }: { orgId: string }) {
  const qc = useQueryClient();
  const fws = useFrameworks(orgId);
  const audits = useQuery({
    queryKey: ['audits', orgId],
    queryFn: () => orgApi<AuditRow[]>(`/organizations/${orgId}/audits`),
  });
  const runs = useQuery({
    queryKey: ['report-runs', orgId],
    queryFn: () => orgApi<Run[]>(`/organizations/${orgId}/reports/runs`),
    refetchInterval: (q) =>
      q.state.data?.some((r) => r.status === 'QUEUED' || r.status === 'RUNNING') ? 2500 : false,
  });
  const [sel, setSel] = useState('');
  const m = useMutation({
    mutationFn: () => {
      const [kind, id] = sel.split(':');
      return orgApi(`/organizations/${orgId}/reports/audit-pack`, {
        method: 'POST',
        body: kind === 'audit' ? { auditId: id } : { frameworkId: id },
      });
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['report-runs', orgId] }),
  });
  const dl = useMutation({
    mutationFn: (r: Run) =>
      download(
        `/organizations/${orgId}/reports/runs/${r.id}/download`,
        `pacote-auditoria-${r.createdAt.slice(0, 10)}.zip`,
      ),
  });
  const label = (r: Run) => {
    const a = audits.data?.find((x) => x.id === r.parameters.auditId);
    if (a) return a.title;
    const f = fws.data?.frameworks.find((x) => x.framework.id === r.parameters.frameworkId);
    return f ? (f.framework.name ?? f.framework.code) : 'Pacote de auditoria';
  };
  const STATUS: Record<Run['status'], [string, Tone]> = {
    QUEUED: ['Em fila', 'neutral'],
    RUNNING: ['A gerar', 'primary'],
    COMPLETED: ['Pronto', 'success'],
    FAILED: ['Falhou', 'critical'],
  };
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Gerar pacote de auditoria</CardTitle>
        </CardHeader>
        <CardBody className="space-y-3 text-sm">
          <p className="text-fg-secondary">
            ZIP com sumário executivo, Declaração de Aplicabilidade e registo de riscos (CSV), políticas
            aprovadas, evidências organizadas por código de controlo, pedidos PBC, constatações e testes (se
            escolher uma auditoria) e o ficheiro <code>manifest_integridade.json</code> com o SHA-256 de cada
            ficheiro. É gerado em segundo plano.
          </p>
          <div className="flex flex-wrap gap-2">
            <Select
              aria-label="Âmbito do pacote"
              className="w-96"
              value={sel}
              onChange={(e) => setSel(e.target.value)}
            >
              <option value="">Escolha uma auditoria ou um referencial…</option>
              <optgroup label="Auditorias (inclui PBC, constatações e testes; evidências do período)">
                {audits.data?.map((a) => (
                  <option key={a.id} value={`audit:${a.id}`}>
                    {a.title}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Referenciais (evidências válidas hoje)">
                {fws.data?.frameworks.map((f) => (
                  <option key={f.framework.id} value={`fw:${f.framework.id}`}>
                    {f.framework.name ?? f.framework.code}
                  </option>
                ))}
              </optgroup>
            </Select>
            <Button disabled={!sel} loading={m.isPending} onClick={() => m.mutate()}>
              <FileArchive /> Gerar pacote
            </Button>
          </div>
          <ErrorText>{(m.error ?? dl.error)?.message}</ErrorText>
        </CardBody>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Pacotes gerados</CardTitle>
        </CardHeader>
        {runs.isLoading && <Spinner className="mx-auto my-10 block" />}
        <ErrorText>{runs.error?.message}</ErrorText>
        {runs.data?.length === 0 && (
          <p className="px-5 pb-5 text-sm text-fg-muted">Ainda não foram gerados pacotes.</p>
        )}
        {!!runs.data?.length && (
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-fg-secondary">
              <tr>
                <th className="px-5 py-2 font-medium">Pacote</th>
                <th className="px-3 py-2 font-medium">Estado</th>
                <th className="px-3 py-2 font-medium">SHA-256 do ZIP</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {runs.data
                .filter((r) => r.reportType === 'AUDIT_PACK')
                .map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-3">
                      <div className="font-medium">{label(r)}</div>
                      <div className="text-xs text-fg-muted">
                        {fmtDateTime(r.createdAt)} · {r.requesterName ?? '—'}
                        {r.fileSizeBytes !== null && ` · ${fmtSize(r.fileSizeBytes)}`}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge>
                      {r.error && <div className="text-xs text-critical">{r.error}</div>}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] break-all text-fg-secondary">
                      {r.sha256Hash ?? '—'}
                    </td>
                    <td className="px-3 py-3 text-right">
                      {r.status === 'COMPLETED' && (
                        <Button size="sm" variant="secondary" onClick={() => dl.mutate(r)}>
                          <Download /> ZIP
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
