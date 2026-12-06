import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Inbox, Lock, Plus, ShieldQuestion } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input, Select, Textarea } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { Tabs } from '../../components/ui/tabs';
import { useActiveOrg, usePermissions } from '../../hooks/useMe';
import { usePeople } from '../../hooks/usePeople';
import { download } from '../../lib/api';
import { fmtDateTime, fromLocalInput, MANAGE_SCOPES, orgApi, toLocalInput } from '../../lib/org-api';
import { cn } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import { fmtDate } from '../vciso/types';

type Tab = 'ropa' | 'dpia' | 'dsr';
type Level = 'LOW' | 'MEDIUM' | 'HIGH';

interface Activity {
  id: string;
  name: string;
  role: 'CONTROLLER' | 'JOINT_CONTROLLER' | 'PROCESSOR';
  purposes: string;
  lawfulBasis: string;
  dataSubjectCategories: string[];
  personalDataCategories: string[];
  specialCategories: boolean;
  retentionPeriod: string;
  recipients: string[] | null;
  dpiaScreening: Record<string, boolean>;
  dpiaRequired: boolean | null;
  screening: { required: boolean; wp248Count: number; reason: string };
  dpia: { id: string; status: string; residualRisk: Level } | null;
  dpiaGap: boolean;
  vendorCount: number;
  vendorsWithoutDpa: number;
  ownerName: string | null;
}
interface Dpia {
  id: string;
  title: string | null;
  processingActivityId: string;
  activityName: string;
  necessityAssessment: string;
  risksToRights: { risk: string; likelihood: Level; severity: Level }[];
  mitigationMeasures: string;
  residualRisk: Level;
  dpoOpinion: string | null;
  dpoOpinionAt: string | null;
  priorConsultationRequired: boolean;
  status: 'DRAFT' | 'IN_REVIEW' | 'APPROVED' | 'REQUIRES_REVIEW';
  approvedByName: string | null;
  approvedAt: string | null;
  nextReviewDate: string | null;
}
interface DsrRow {
  id: string;
  requestType: string;
  requesterReference: string;
  receivedAt: string;
  identityVerifiedAt: string | null;
  effectiveDueAt: string;
  extendedDueAt: string | null;
  status: 'RECEIVED' | 'VERIFYING' | 'IN_PROGRESS' | 'COMPLETED' | 'REJECTED';
  daysLeft: number | null;
  overdue: boolean;
  assigneeName: string | null;
}
interface DsrDetail extends DsrRow {
  dueAt: string;
  extensionReason: string | null;
  responseSummary: string | null;
  assigneeId: string | null;
  requesterDetails: { name?: string; email?: string; phone?: string; address?: string; notes?: string };
}

const LAWFUL = {
  CONSENT: 'Consentimento',
  CONTRACT: 'Execução de contrato',
  LEGAL_OBLIGATION: 'Obrigação jurídica',
  VITAL_INTERESTS: 'Interesses vitais',
  PUBLIC_TASK: 'Interesse público',
  LEGITIMATE_INTERESTS: 'Interesses legítimos',
};
const ROLE = {
  CONTROLLER: 'Responsável',
  JOINT_CONTROLLER: 'Responsável conjunto',
  PROCESSOR: 'Subcontratante',
};
const LEVEL = {
  LOW: ['Baixo', 'success'],
  MEDIUM: ['Médio', 'warning'],
  HIGH: ['Elevado', 'critical'],
} as const;
const DPIA_STATUS = {
  DRAFT: ['Rascunho', 'neutral'],
  IN_REVIEW: ['Em revisão', 'warning'],
  APPROVED: ['Aprovada', 'success'],
  REQUIRES_REVIEW: ['A rever', 'high'],
} as const;
const DSR_TYPES = {
  ACCESS: 'Acesso (Art. 15.º)',
  RECTIFICATION: 'Retificação (Art. 16.º)',
  ERASURE: 'Apagamento (Art. 17.º)',
  RESTRICTION: 'Limitação (Art. 18.º)',
  PORTABILITY: 'Portabilidade (Art. 20.º)',
  OBJECTION: 'Oposição (Art. 21.º)',
  AUTOMATED_DECISION: 'Decisões automatizadas (Art. 22.º)',
};
const DSR_STATUS = {
  RECEIVED: ['Recebido', 'neutral'],
  VERIFYING: ['A verificar identidade', 'warning'],
  IN_PROGRESS: ['Em curso', 'primary'],
  COMPLETED: ['Concluído', 'success'],
  REJECTED: ['Recusado', 'neutral'],
} as const;

/** Privacidade (secção 4.7): RoPA (Art. 30.º), AIPD (Art. 35.º) e pedidos de titulares (Art. 12.º–22.º). */
export function PrivacyPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const { data: perms } = usePermissions();
  const isDpo = !!perms?.permissions['privacy.manage']?.scopes.some((s) => MANAGE_SCOPES.includes(s));
  const canApprove = !!perms?.permissions['policies.local.approve']?.scopes.some((s) =>
    MANAGE_SCOPES.includes(s),
  );
  const canAuthorDpia =
    isDpo || !!perms?.permissions['risks.edit']?.scopes.some((s) => MANAGE_SCOPES.includes(s));
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) ?? 'ropa';
  return (
    <div className="space-y-6">
      <PageHeader
        title="Privacidade"
        subtitle={`${org?.name ?? ''} · Registo das atividades de tratamento, avaliações de impacto e pedidos de titulares (RGPD).`}
      />
      <Tabs<Tab>
        tabs={[
          { id: 'ropa', label: 'Atividades de tratamento (RoPA)' },
          { id: 'dpia', label: 'Avaliações de impacto (AIPD)' },
          { id: 'dsr', label: 'Pedidos de titulares' },
        ]}
        active={tab}
        onChange={(t) => setParams({ tab: t })}
      />
      {orgId && tab === 'ropa' && <RopaTab orgId={orgId} isDpo={isDpo} canAuthorDpia={canAuthorDpia} />}
      {orgId && tab === 'dpia' && (
        <DpiaTab orgId={orgId} isDpo={isDpo} canApprove={canApprove} canAuthor={canAuthorDpia} />
      )}
      {orgId && tab === 'dsr' && <DsrTab orgId={orgId} isDpo={isDpo} openId={params.get('id')} />}
    </div>
  );
}

function RopaTab({ orgId, isDpo, canAuthorDpia }: { orgId: string; isDpo: boolean; canAuthorDpia: boolean }) {
  const q = useQuery({
    queryKey: ['ropa', orgId],
    queryFn: () => orgApi<Activity[]>(`/organizations/${orgId}/privacy/activities`),
  });
  const [editing, setEditing] = useState<Activity | 'new' | null>(null);
  const [dpiaFor, setDpiaFor] = useState<Activity | null>(null);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Registo das atividades de tratamento</CardTitle>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void download(`/organizations/${orgId}/privacy/activities/export`, 'ropa.csv')}
          >
            <Download /> CSV
          </Button>
          {isDpo && (
            <Button size="sm" onClick={() => setEditing('new')}>
              <Plus /> Nova atividade
            </Button>
          )}
        </div>
      </CardHeader>
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      <ErrorText>{q.error?.message}</ErrorText>
      {q.data?.length === 0 && (
        <EmptyState icon={Lock} title="Registo vazio">
          Registe cada atividade de tratamento com finalidades, fundamento de licitude, categorias e prazos de
          conservação. A triagem indica quando é obrigatória uma AIPD.
        </EmptyState>
      )}
      {!!q.data?.length && (
        <table className="w-full text-sm">
          <thead className="border-b border-border text-left text-xs text-fg-secondary">
            <tr>
              <th className="px-5 py-2 font-medium">Atividade</th>
              <th className="px-3 py-2 font-medium">Fundamento</th>
              <th className="px-3 py-2 font-medium">Dados</th>
              <th className="px-3 py-2 font-medium">Subcontratantes</th>
              <th className="px-3 py-2 font-medium">AIPD</th>
              <th className="px-5 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {q.data.map((a) => (
              <tr key={a.id} className="align-top">
                <td className="px-5 py-3">
                  <div className="font-medium text-fg">{a.name}</div>
                  <div className="text-xs text-fg-muted">
                    {ROLE[a.role]} · conservação: {a.retentionPeriod}
                  </div>
                </td>
                <td className="px-3 py-3 text-fg-secondary">
                  {LAWFUL[a.lawfulBasis as keyof typeof LAWFUL] ?? a.lawfulBasis}
                </td>
                <td className="px-3 py-3">
                  <div className="text-xs text-fg-secondary">{a.personalDataCategories.join(', ')}</div>
                  {a.specialCategories && <Badge tone="critical">Categorias especiais</Badge>}
                </td>
                <td className="px-3 py-3 text-xs">
                  {a.vendorCount}
                  {a.vendorsWithoutDpa > 0 && (
                    <Badge tone="high" className="ml-1">
                      {a.vendorsWithoutDpa} sem DPA
                    </Badge>
                  )}
                </td>
                <td className="px-3 py-3">
                  {a.dpia ? (
                    <Badge tone={DPIA_STATUS[a.dpia.status as keyof typeof DPIA_STATUS][1]}>
                      {DPIA_STATUS[a.dpia.status as keyof typeof DPIA_STATUS][0]}
                    </Badge>
                  ) : a.dpiaRequired ? (
                    <Badge tone="critical">Obrigatória — em falta</Badge>
                  ) : (
                    <span className="text-xs text-fg-muted">Não obrigatória</span>
                  )}
                  <div className="mt-1 max-w-56 text-[11px] text-fg-muted">{a.screening.reason}</div>
                </td>
                <td className="px-5 py-3 text-right whitespace-nowrap">
                  {isDpo && (
                    <Button size="sm" variant="ghost" onClick={() => setEditing(a)}>
                      Editar
                    </Button>
                  )}
                  {canAuthorDpia && a.dpiaRequired && (!a.dpia || a.dpia.status === 'REQUIRES_REVIEW') && (
                    <Button size="sm" variant="secondary" onClick={() => setDpiaFor(a)}>
                      Iniciar AIPD
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && (
        <ActivityDialog
          orgId={orgId}
          activity={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {dpiaFor && <DpiaDialog orgId={orgId} activity={dpiaFor} onClose={() => setDpiaFor(null)} />}
    </Card>
  );
}

const list = (s: string) =>
  s
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

function ActivityDialog({
  orgId,
  activity,
  onClose,
}: {
  orgId: string;
  activity: Activity | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const criteria = useQuery({
    queryKey: ['dpia-criteria', orgId],
    queryFn: () =>
      orgApi<{ wp248: Record<string, string>; art35_3: Record<string, string> }>(
        `/organizations/${orgId}/privacy/dpia-criteria`,
      ),
    staleTime: Infinity,
  });
  const [f, setF] = useState({
    name: activity?.name ?? '',
    role: activity?.role ?? 'CONTROLLER',
    purposes: activity?.purposes ?? '',
    lawfulBasis: activity?.lawfulBasis ?? 'CONTRACT',
    dataSubjectCategories: activity?.dataSubjectCategories.join(', ') ?? '',
    personalDataCategories: activity?.personalDataCategories.join(', ') ?? '',
    specialCategories: activity?.specialCategories ?? false,
    recipients: activity?.recipients?.join(', ') ?? '',
    retentionPeriod: activity?.retentionPeriod ?? '',
    dpiaScreening: activity?.dpiaScreening ?? ({} as Record<string, boolean>),
  });
  const m = useMutation({
    mutationFn: () => {
      const body = {
        ...f,
        dataSubjectCategories: list(f.dataSubjectCategories),
        personalDataCategories: list(f.personalDataCategories),
        recipients: f.recipients ? list(f.recipients) : null,
      };
      return activity
        ? orgApi(`/organizations/${orgId}/privacy/activities/${activity.id}`, { method: 'PATCH', body })
        : orgApi(`/organizations/${orgId}/privacy/activities`, { method: 'POST', body });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['ropa', orgId] });
      void qc.invalidateQueries({ queryKey: ['dpias', orgId] });
      onClose();
    },
  });
  const crit = (k: string, label: string) => (
    <label key={k} className="flex items-start gap-2 text-xs">
      <input
        type="checkbox"
        className="mt-0.5"
        checked={!!f.dpiaScreening[k]}
        onChange={(e) => setF({ ...f, dpiaScreening: { ...f.dpiaScreening, [k]: e.target.checked } })}
      />
      {label}
    </label>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={activity ? 'Editar atividade de tratamento' : 'Nova atividade de tratamento'}
        className="max-h-[90vh] w-[min(94vw,52rem)] overflow-y-auto"
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Field label="Nome" htmlFor="pa-name">
                <Input id="pa-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
              </Field>
            </div>
            <Field label="Papel" htmlFor="pa-role">
              <Select
                id="pa-role"
                value={f.role}
                onChange={(e) => setF({ ...f, role: e.target.value as Activity['role'] })}
              >
                {Object.entries(ROLE).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Finalidades" htmlFor="pa-purp">
            <Textarea
              id="pa-purp"
              rows={2}
              value={f.purposes}
              onChange={(e) => setF({ ...f, purposes: e.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Fundamento de licitude (Art. 6.º)" htmlFor="pa-basis">
              <Select
                id="pa-basis"
                value={f.lawfulBasis}
                onChange={(e) => setF({ ...f, lawfulBasis: e.target.value })}
              >
                {Object.entries(LAWFUL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Prazo de conservação" htmlFor="pa-ret">
              <Input
                id="pa-ret"
                value={f.retentionPeriod}
                onChange={(e) => setF({ ...f, retentionPeriod: e.target.value })}
              />
            </Field>
            <Field label="Categorias de titulares" htmlFor="pa-subj" hint="Separadas por vírgulas.">
              <Input
                id="pa-subj"
                value={f.dataSubjectCategories}
                onChange={(e) => setF({ ...f, dataSubjectCategories: e.target.value })}
              />
            </Field>
            <Field label="Categorias de dados" htmlFor="pa-data" hint="Separadas por vírgulas.">
              <Input
                id="pa-data"
                value={f.personalDataCategories}
                onChange={(e) => setF({ ...f, personalDataCategories: e.target.value })}
              />
            </Field>
            <Field label="Destinatários" htmlFor="pa-rec">
              <Input
                id="pa-rec"
                value={f.recipients}
                onChange={(e) => setF({ ...f, recipients: e.target.value })}
              />
            </Field>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input
                type="checkbox"
                checked={f.specialCategories}
                onChange={(e) => setF({ ...f, specialCategories: e.target.checked })}
              />
              Categorias especiais (Art. 9.º)
            </label>
          </div>
          <section className="rounded-md border border-border p-3">
            <h4 className="mb-2 text-sm font-semibold text-fg">Triagem de AIPD</h4>
            <p className="mb-2 text-xs text-fg-secondary">
              Obrigatória com um caso do Art. 35.º, n.º 3, ou com dois ou mais critérios WP248.
            </p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {criteria.data && Object.entries(criteria.data.art35_3).map(([k, v]) => crit(k, v))}
              {criteria.data && Object.entries(criteria.data.wp248).map(([k, v]) => crit(k, v))}
            </div>
          </section>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={m.isPending}
              disabled={
                !f.name.trim() ||
                !f.purposes.trim() ||
                !f.retentionPeriod.trim() ||
                !list(f.dataSubjectCategories).length ||
                !list(f.personalDataCategories).length
              }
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

function DpiaDialog({
  orgId,
  activity,
  dpia,
  onClose,
}: {
  orgId: string;
  activity?: Activity;
  dpia?: Dpia;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    title: dpia?.title ?? `AIPD — ${activity?.name ?? ''}`,
    necessityAssessment: dpia?.necessityAssessment ?? '',
    risksText: dpia?.risksToRights.map((r) => r.risk).join('\n') ?? '',
    mitigationMeasures: dpia?.mitigationMeasures ?? '',
    residualRisk: dpia?.residualRisk ?? ('MEDIUM' as Level),
  });
  const m = useMutation({
    mutationFn: () => {
      const body = {
        title: f.title,
        necessityAssessment: f.necessityAssessment,
        risksToRights: f.risksText
          .split('\n')
          .map((r) => r.trim())
          .filter((r) => r.length >= 3)
          .map((risk) => ({ risk, likelihood: 'MEDIUM', severity: 'MEDIUM' })),
        mitigationMeasures: f.mitigationMeasures,
        residualRisk: f.residualRisk,
      };
      return dpia
        ? orgApi(`/organizations/${orgId}/privacy/dpias/${dpia.id}`, { method: 'PATCH', body })
        : orgApi(`/organizations/${orgId}/privacy/dpias`, {
            method: 'POST',
            body: { ...body, processingActivityId: activity!.id },
          });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['dpias', orgId] });
      void qc.invalidateQueries({ queryKey: ['ropa', orgId] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={dpia ? 'Editar AIPD' : 'Nova AIPD'} className="w-[min(94vw,44rem)]">
        <div className="space-y-4">
          <Field label="Título" htmlFor="dp-title">
            <Input id="dp-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          </Field>
          <Field label="Necessidade e proporcionalidade" htmlFor="dp-nec">
            <Textarea
              id="dp-nec"
              rows={3}
              value={f.necessityAssessment}
              onChange={(e) => setF({ ...f, necessityAssessment: e.target.value })}
            />
          </Field>
          <Field label="Riscos para os direitos e liberdades" htmlFor="dp-risks" hint="Um por linha.">
            <Textarea
              id="dp-risks"
              rows={3}
              value={f.risksText}
              onChange={(e) => setF({ ...f, risksText: e.target.value })}
            />
          </Field>
          <Field label="Medidas de mitigação" htmlFor="dp-mit">
            <Textarea
              id="dp-mit"
              rows={3}
              value={f.mitigationMeasures}
              onChange={(e) => setF({ ...f, mitigationMeasures: e.target.value })}
            />
          </Field>
          <Field
            label="Risco residual"
            htmlFor="dp-res"
            hint="Elevado obriga a consulta prévia à CNPD (Art. 36.º)."
          >
            <Select
              id="dp-res"
              value={f.residualRisk}
              onChange={(e) => setF({ ...f, residualRisk: e.target.value as Level })}
            >
              {Object.entries(LEVEL).map(([k, [l]]) => (
                <option key={k} value={k}>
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
              disabled={f.necessityAssessment.trim().length < 3 || f.mitigationMeasures.trim().length < 3}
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

function DpiaTab({
  orgId,
  isDpo,
  canApprove,
  canAuthor,
}: {
  orgId: string;
  isDpo: boolean;
  canApprove: boolean;
  canAuthor: boolean;
}) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['dpias', orgId],
    queryFn: () => orgApi<Dpia[]>(`/organizations/${orgId}/privacy/dpias`),
  });
  const [editing, setEditing] = useState<Dpia | null>(null);
  const [opinionFor, setOpinionFor] = useState<Dpia | null>(null);
  const act = useMutation({
    mutationFn: (path: string) => orgApi(`/organizations/${orgId}/privacy/dpias/${path}`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dpias', orgId] }),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Avaliações de impacto sobre a proteção de dados</CardTitle>
      </CardHeader>
      <ErrorText>{(q.error ?? act.error)?.message}</ErrorText>
      {q.data?.length === 0 && (
        <EmptyState icon={ShieldQuestion} title="Sem AIPD">
          Inicie uma AIPD a partir de uma atividade de tratamento em que a triagem a indique como obrigatória.
        </EmptyState>
      )}
      <ul className="divide-y divide-border">
        {q.data?.map((d) => (
          <li key={d.id} className="space-y-2 px-5 py-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-fg">{d.title ?? d.activityName}</span>
              <Badge tone={DPIA_STATUS[d.status][1]}>{DPIA_STATUS[d.status][0]}</Badge>
              <Badge tone={LEVEL[d.residualRisk][1]}>
                Risco residual {LEVEL[d.residualRisk][0].toLowerCase()}
              </Badge>
              {d.priorConsultationRequired && <Badge tone="critical">Consulta prévia à CNPD</Badge>}
              <span className="ml-auto flex gap-1">
                {canAuthor && (d.status === 'DRAFT' || d.status === 'REQUIRES_REVIEW') && (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(d)}>
                      Editar
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => act.mutate(`${d.id}/submit`)}>
                      Submeter ao DPO
                    </Button>
                  </>
                )}
                {isDpo && d.status === 'IN_REVIEW' && (
                  <Button size="sm" variant="secondary" onClick={() => setOpinionFor(d)}>
                    Parecer do DPO
                  </Button>
                )}
                {canApprove && d.status === 'IN_REVIEW' && (
                  <Button size="sm" disabled={!d.dpoOpinion} onClick={() => act.mutate(`${d.id}/approve`)}>
                    Aprovar (MFA)
                  </Button>
                )}
              </span>
            </div>
            <div className="text-xs text-fg-secondary">Atividade: {d.activityName}</div>
            <div className="grid gap-2 text-xs sm:grid-cols-2">
              <div>
                <div className="font-medium text-fg-secondary">Riscos</div>
                <ul className="list-disc pl-4 text-fg">
                  {d.risksToRights.map((r, i) => (
                    <li key={i}>{r.risk}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="font-medium text-fg-secondary">Mitigação</div>
                <p className="whitespace-pre-wrap text-fg">{d.mitigationMeasures}</p>
              </div>
            </div>
            {d.dpoOpinion && (
              <p className="rounded-md bg-muted/60 p-2 text-xs">
                <strong>Parecer do DPO</strong> ({fmtDateTime(d.dpoOpinionAt)}): {d.dpoOpinion}
              </p>
            )}
            {d.approvedAt && (
              <p className="text-xs text-fg-muted">
                Aprovada por {d.approvedByName} em {fmtDateTime(d.approvedAt)} · próxima revisão{' '}
                {fmtDate(d.nextReviewDate)}
              </p>
            )}
          </li>
        ))}
      </ul>
      {editing && <DpiaDialog orgId={orgId} dpia={editing} onClose={() => setEditing(null)} />}
      {opinionFor && <OpinionDialog orgId={orgId} dpia={opinionFor} onClose={() => setOpinionFor(null)} />}
    </Card>
  );
}

function OpinionDialog({ orgId, dpia, onClose }: { orgId: string; dpia: Dpia; onClose: () => void }) {
  const qc = useQueryClient();
  const [opinion, setOpinion] = useState(dpia.dpoOpinion ?? '');
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/privacy/dpias/${dpia.id}/dpo-opinion`, {
        method: 'PUT',
        body: { opinion },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['dpias', orgId] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Parecer do Encarregado de Proteção de Dados"
        description="Art. 35.º, n.º 2, do RGPD."
      >
        <div className="space-y-4">
          <Textarea
            aria-label="Parecer"
            rows={6}
            value={opinion}
            onChange={(e) => setOpinion(e.target.value)}
          />
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button loading={m.isPending} disabled={opinion.trim().length < 3} onClick={() => m.mutate()}>
              Registar parecer
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DsrTab({ orgId, isDpo, openId }: { orgId: string; isDpo: boolean; openId: string | null }) {
  const q = useQuery({
    queryKey: ['dsr', orgId],
    queryFn: () => orgApi<DsrRow[]>(`/organizations/${orgId}/privacy/requests`),
  });
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(openId);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pedidos de exercício de direitos</CardTitle>
        {isDpo && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus /> Registar pedido
          </Button>
        )}
      </CardHeader>
      <ErrorText>{q.error?.message}</ErrorText>
      {q.data?.length === 0 && (
        <EmptyState icon={Inbox} title="Sem pedidos">
          Prazo de resposta: 1 mês a contar da receção, prorrogável por mais 2 meses com fundamentação
          comunicada ao titular.
        </EmptyState>
      )}
      {!!q.data?.length && (
        <table className="w-full text-sm">
          <thead className="border-b border-border text-left text-xs text-fg-secondary">
            <tr>
              <th className="px-5 py-2 font-medium">Referência</th>
              <th className="px-3 py-2 font-medium">Direito</th>
              <th className="px-3 py-2 font-medium">Recebido</th>
              <th className="px-3 py-2 font-medium">Prazo</th>
              <th className="px-3 py-2 font-medium">Responsável</th>
              <th className="px-3 py-2 font-medium">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {q.data.map((r) => (
              <tr key={r.id} className="cursor-pointer hover:bg-muted/50" onClick={() => setOpen(r.id)}>
                <td className="px-5 py-2.5 font-mono text-xs">{r.requesterReference}</td>
                <td className="px-3 py-2.5">{DSR_TYPES[r.requestType as keyof typeof DSR_TYPES]}</td>
                <td className="px-3 py-2.5 tabular-nums">{fmtDate(r.receivedAt)}</td>
                <td className="px-3 py-2.5">
                  <span className="tabular-nums">{fmtDate(r.effectiveDueAt)}</span>
                  {r.extendedDueAt && (
                    <Badge tone="neutral" className="ml-1">
                      Prorrogado
                    </Badge>
                  )}
                  {r.daysLeft !== null && (
                    <div
                      className={cn(
                        'text-xs',
                        r.overdue
                          ? 'font-medium text-critical'
                          : r.daysLeft <= 5
                            ? 'text-warning'
                            : 'text-fg-muted',
                      )}
                    >
                      {r.overdue ? `vencido há ${-r.daysLeft} dia(s)` : `${r.daysLeft} dia(s)`}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2.5 text-fg-secondary">{r.assigneeName ?? '—'}</td>
                <td className="px-3 py-2.5">
                  <Badge tone={DSR_STATUS[r.status][1]}>{DSR_STATUS[r.status][0]}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {creating && <DsrCreateDialog orgId={orgId} onClose={() => setCreating(false)} />}
      {open && <DsrDialog orgId={orgId} id={open} isDpo={isDpo} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function DsrCreateDialog({ orgId, onClose }: { orgId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const people = usePeople(orgId);
  const [f, setF] = useState({
    requestType: 'ACCESS',
    requesterReference: '',
    name: '',
    email: '',
    phone: '',
    notes: '',
    receivedAt: toLocalInput(new Date()),
    assigneeId: '',
  });
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/privacy/requests`, {
        method: 'POST',
        body: {
          requestType: f.requestType,
          requesterReference: f.requesterReference,
          requesterDetails: {
            name: f.name || null,
            email: f.email || null,
            phone: f.phone || null,
            notes: f.notes || null,
          },
          receivedAt: fromLocalInput(f.receivedAt),
          assigneeId: f.assigneeId || null,
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['dsr', orgId] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Registar pedido de titular"
        description="Os dados identificativos do titular são cifrados e o acesso fica registado na auditoria."
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Direito exercido" htmlFor="dsr-type">
              <Select
                id="dsr-type"
                value={f.requestType}
                onChange={(e) => setF({ ...f, requestType: e.target.value })}
              >
                {Object.entries(DSR_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Referência interna" htmlFor="dsr-ref">
              <Input
                id="dsr-ref"
                value={f.requesterReference}
                onChange={(e) => setF({ ...f, requesterReference: e.target.value })}
                placeholder="DSR-2026-001"
              />
            </Field>
            <Field label="Nome do titular" htmlFor="dsr-name">
              <Input id="dsr-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </Field>
            <Field label="Correio eletrónico" htmlFor="dsr-email">
              <Input
                id="dsr-email"
                type="email"
                value={f.email}
                onChange={(e) => setF({ ...f, email: e.target.value })}
              />
            </Field>
            <Field label="Recebido em" htmlFor="dsr-recv">
              <Input
                id="dsr-recv"
                type="datetime-local"
                value={f.receivedAt}
                onChange={(e) => setF({ ...f, receivedAt: e.target.value })}
              />
            </Field>
            <Field label="Responsável" htmlFor="dsr-assignee">
              <Select
                id="dsr-assignee"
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
          </div>
          <Field label="Notas" htmlFor="dsr-notes">
            <Textarea
              id="dsr-notes"
              rows={2}
              value={f.notes}
              onChange={(e) => setF({ ...f, notes: e.target.value })}
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={m.isPending}
              disabled={f.requesterReference.trim().length < 2}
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

function DsrDialog({
  orgId,
  id,
  isDpo,
  onClose,
}: {
  orgId: string;
  id: string;
  isDpo: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['dsr-detail', orgId, id],
    queryFn: () => orgApi<DsrDetail>(`/organizations/${orgId}/privacy/requests/${id}`),
  });
  const d = q.data;
  const [summary, setSummary] = useState<string | null>(null);
  const [ext, setExt] = useState({ months: 2, reason: '' });
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['dsr-detail', orgId, id] });
    void qc.invalidateQueries({ queryKey: ['dsr', orgId] });
  };
  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      orgApi(`/organizations/${orgId}/privacy/requests/${id}`, { method: 'PATCH', body }),
    onSuccess: done,
  });
  const extend = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/privacy/requests/${id}/extend`, { method: 'POST', body: ext }),
    onSuccess: done,
  });
  const open = d && !['COMPLETED', 'REJECTED'].includes(d.status);
  const response = summary ?? d?.responseSummary ?? '';
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={
          d ? `${d.requesterReference} — ${DSR_TYPES[d.requestType as keyof typeof DSR_TYPES]}` : 'Pedido'
        }
        className="w-[min(94vw,40rem)]"
      >
        {q.isLoading && <Spinner className="mx-auto block" />}
        <ErrorText>{(q.error ?? patch.error ?? extend.error)?.message}</ErrorText>
        {d && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge tone={DSR_STATUS[d.status][1]}>{DSR_STATUS[d.status][0]}</Badge>
              {d.identityVerifiedAt ? (
                <Badge tone="success">Identidade verificada</Badge>
              ) : (
                <Badge tone="warning">Identidade por verificar</Badge>
              )}
              <span className="ml-auto text-xs text-fg-muted">
                Recebido {fmtDateTime(d.receivedAt)} · prazo {fmtDate(d.effectiveDueAt)}
              </span>
            </div>
            <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 rounded-md bg-muted/60 p-3 text-xs">
              <dt className="text-fg-secondary">Nome</dt>
              <dd>{d.requesterDetails.name || '—'}</dd>
              <dt className="text-fg-secondary">Correio eletrónico</dt>
              <dd>{d.requesterDetails.email || '—'}</dd>
              <dt className="text-fg-secondary">Telefone</dt>
              <dd>{d.requesterDetails.phone || '—'}</dd>
              <dt className="text-fg-secondary">Notas</dt>
              <dd className="whitespace-pre-wrap">{d.requesterDetails.notes || '—'}</dd>
            </dl>
            {d.extensionReason && (
              <p className="text-xs text-fg-secondary">Prorrogado: {d.extensionReason}</p>
            )}
            {isDpo && open && (
              <>
                <div className="flex flex-wrap gap-2">
                  {!d.identityVerifiedAt && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        patch.mutate({
                          identityVerified: true,
                          ...(d.status === 'RECEIVED' ? { status: 'VERIFYING' } : {}),
                        })
                      }
                    >
                      Identidade verificada
                    </Button>
                  )}
                  {(d.status === 'RECEIVED' || d.status === 'VERIFYING') && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => patch.mutate({ status: 'IN_PROGRESS' })}
                    >
                      Iniciar tratamento
                    </Button>
                  )}
                </div>
                <Field
                  label="Resposta ao titular"
                  htmlFor="dsr-resp"
                  hint="Obrigatória para concluir ou recusar (com os motivos e o direito de reclamação à CNPD)."
                >
                  <Textarea
                    id="dsr-resp"
                    rows={3}
                    value={response}
                    onChange={(e) => setSummary(e.target.value)}
                  />
                </Field>
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={!response.trim()}
                    onClick={() => patch.mutate({ status: 'REJECTED', responseSummary: response })}
                  >
                    Recusar
                  </Button>
                  {d.status === 'IN_PROGRESS' && (
                    <Button
                      size="sm"
                      disabled={!response.trim() || !d.identityVerifiedAt}
                      onClick={() => patch.mutate({ status: 'COMPLETED', responseSummary: response })}
                    >
                      Concluir
                    </Button>
                  )}
                </div>
                {!d.extendedDueAt && Date.parse(d.dueAt) > Date.now() && (
                  <div className="space-y-2 rounded-md border border-border p-3">
                    <div className="text-xs font-medium text-fg-secondary">
                      Prorrogação (Art. 12.º, n.º 3)
                    </div>
                    <div className="flex gap-2">
                      <Select
                        aria-label="Meses"
                        className="w-28"
                        value={ext.months}
                        onChange={(e) => setExt({ ...ext, months: Number(e.target.value) })}
                      >
                        <option value={1}>+1 mês</option>
                        <option value={2}>+2 meses</option>
                      </Select>
                      <Input
                        aria-label="Fundamentação"
                        placeholder="Fundamentação comunicada ao titular"
                        value={ext.reason}
                        onChange={(e) => setExt({ ...ext, reason: e.target.value })}
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={ext.reason.trim().length < 10}
                        loading={extend.isPending}
                        onClick={() => extend.mutate()}
                      >
                        Prorrogar
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
            {!open && d.responseSummary && (
              <p className="text-xs whitespace-pre-wrap">Resposta: {d.responseSummary}</p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
