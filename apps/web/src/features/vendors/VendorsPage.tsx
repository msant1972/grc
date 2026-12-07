import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Truck } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent, DrawerContent } from '../../components/ui/dialog';
import { Field, Input, Select, Textarea } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { useActiveOrg, usePermissions } from '../../hooks/useMe';
import { usePeople } from '../../hooks/usePeople';
import { download } from '../../lib/api';
import { MANAGE_SCOPES, orgApi } from '../../lib/org-api';
import { cn } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import { fmtDate } from '../vciso/types';

type Tier = 'TIER_1_CRITICAL' | 'TIER_2_HIGH' | 'TIER_3_STANDARD';
type VStatus = 'ONBOARDING' | 'ACTIVE' | 'UNDER_REVIEW' | 'OFFBOARDED';
type Answer = 'YES' | 'PARTIAL' | 'NO' | 'NA';
interface ClauseState {
  present: boolean;
  hours?: number | null;
  notes?: string | null;
}

interface VendorRow {
  id: string;
  name: string;
  serviceCategory: string;
  tier: Tier;
  inherentRiskScore: number;
  residualRiskScore: number | null;
  dataAccessLevel: number;
  operationalDependency: number;
  networkAccess: number;
  processesPersonalData: boolean;
  isGroupShared: boolean;
  hasIso27001: boolean;
  hasSoc2: boolean;
  status: VStatus;
  nextReviewDate: string | null;
  ownerUserId: string | null;
  ownerName: string | null;
  orgName: string;
  inherited: boolean;
  reviewOverdue: boolean;
  contractGaps: number;
  assuranceExpiring: number;
  assuranceExpired: number;
  contactEmail: string | null;
  contractClausesStatus: Record<string, ClauseState>;
  doraIctProvider?: boolean;
  doraServiceType?: string | null;
  doraSupportsCriticalFunction?: boolean;
  doraSupportedFunction?: string | null;
  doraProviderLei?: string | null;
  doraProviderCountry?: string | null;
  doraDataLocation?: string | null;
  doraContractReference?: string | null;
  doraContractStart?: string | null;
  doraContractEnd?: string | null;
  doraIntragroup?: boolean;
  doraSubstitutability?: 'EASY' | 'DIFFICULT' | 'IMPOSSIBLE' | null;
  doraExitPlanTestedAt?: string | null;
}
interface Subcontractor {
  id: string;
  name: string;
  serviceDescription: string;
  country: string | null;
  supportsCriticalFunction: boolean;
}
interface DoraRegister {
  arrangements: {
    vendorId: string;
    provider: string;
    supportsCriticalFunction: boolean;
    clauseGaps: number;
  }[];
  concentration: {
    activeArrangements: number;
    criticalArrangements: number;
    topProviderCriticalSharePct: number;
    providers: {
      provider: string;
      arrangements: number;
      critical: number;
      sharePct: number;
      criticalSharePct: number;
    }[];
    hardToSubstitute: { provider: string; function: string | null; substitutability: string }[];
  };
  gaps: {
    missingLei: number;
    missingCriticalFunction: number;
    exitPlanNotTested: number;
    withClauseGaps: number;
    contractEnded: number;
  };
}
const DORA_SERVICE_TYPES: Record<string, string> = {
  CLOUD_IAAS: 'Cloud — IaaS',
  CLOUD_PAAS: 'Cloud — PaaS',
  CLOUD_SAAS: 'Cloud — SaaS',
  DATA_CENTRE_HOSTING: 'Centro de dados / alojamento',
  SOFTWARE_LICENCE: 'Licenciamento de software',
  NETWORK_TELECOM: 'Redes e telecomunicações',
  SECURITY_SERVICES: 'Serviços de segurança',
  PAYMENT_PROCESSING: 'Processamento de pagamentos',
  DATA_ANALYTICS: 'Dados e análise',
  MANAGED_SERVICES: 'Serviços geridos',
  OTHER: 'Outro',
};
interface Report {
  id: string;
  reportType: string;
  issuer: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  validUntil: string | null;
  opinion: string | null;
  exceptionsNoted: string | null;
  cuecs: { description: string; implemented: boolean }[];
}
interface Assessment {
  id: string;
  questionnaireName: string;
  responses: { answers?: Record<string, Answer>; notes?: string | null };
  calculatedScore: string | null;
  completedAt: string | null;
  reviewedByName: string | null;
  createdAt: string;
}
interface VendorDetail extends VendorRow {
  notificationHoursRequired: number;
  contract: {
    required: string[];
    gaps: { key: string; label: string; reason: string }[];
    clauses: { key: string; label: string; required: boolean }[];
  };
  assessments: Assessment[];
  assuranceReports: Report[];
  questionnaire: { key: string; text: string; weight: number }[];
  reviewMonths: number;
  doraEntity?: boolean;
  subcontractors?: Subcontractor[];
  can: { manage: boolean };
}

const TIER = {
  TIER_1_CRITICAL: ['Crítico', 'critical'],
  TIER_2_HIGH: ['Elevado', 'high'],
  TIER_3_STANDARD: ['Normal', 'neutral'],
} as const;
const STATUS = {
  ONBOARDING: 'Em integração',
  ACTIVE: 'Ativo',
  UNDER_REVIEW: 'Em revisão',
  OFFBOARDED: 'Desvinculado',
};
const REPORT_TYPES = {
  SOC2_TYPE_I: 'SOC 2 Tipo I',
  SOC2_TYPE_II: 'SOC 2 Tipo II',
  ISO27001_CERTIFICATE: 'Certificado ISO 27001',
  ISO27701_CERTIFICATE: 'Certificado ISO 27701',
  PENTEST: 'Teste de intrusão',
  OTHER: 'Outro',
};
const DIMS = [
  ['dataAccessLevel', 'Acesso a dados', 'Sem dados → dados sensíveis em volume'],
  ['operationalDependency', 'Dependência operacional', 'Substituível → serviço crítico sem alternativa'],
  ['networkAccess', 'Acesso à rede/sistemas', 'Nenhum → acesso privilegiado permanente'],
] as const;

/** Espelho de vendor-tiering.ts para a pré-visualização no formulário. */
function previewTier(d: number[]): Tier {
  const sum = d.reduce((a, b) => a + b, 0);
  if (d.some((x) => x === 5) || sum >= 12) return 'TIER_1_CRITICAL';
  return sum >= 8 ? 'TIER_2_HIGH' : 'TIER_3_STANDARD';
}
const riskTone = (s: number | null) =>
  s === null ? 'neutral' : s >= 16 ? 'critical' : s >= 10 ? 'high' : s >= 5 ? 'warning' : 'success';

/** Fornecedores (TPRM, secção 4.6): classificação, cláusulas contratuais NIS2/RGPD, avaliações e relatórios de garantia. */
export function VendorsPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const { data: perms } = usePermissions();
  const canCreate = !!perms?.permissions['risks.edit']?.scopes.some((s) => MANAGE_SCOPES.includes(s));
  const [tier, setTier] = useState<Tier | ''>('');
  const [creating, setCreating] = useState(false);
  const [params, setParams] = useSearchParams();
  const openId = params.get('id');
  const orgInfo = useQuery({
    queryKey: ['org-dora', orgId],
    queryFn: () => orgApi<{ doraEntityType: string | null }>(`/organizations/${orgId}`),
    enabled: !!orgId,
  });
  const dora = orgInfo.data?.doraEntityType === 'FINANCIAL_ENTITY';
  const [register, setRegister] = useState(false);
  const q = useQuery({
    queryKey: ['vendors', orgId, tier],
    queryFn: () => orgApi<VendorRow[]>(`/organizations/${orgId}/vendors${tier ? `?tier=${tier}` : ''}`),
    enabled: !!orgId,
  });
  return (
    <div className="space-y-6">
      <PageHeader
        title="Fornecedores (TPRM)"
        subtitle={`${org?.name ?? ''} · Segurança da cadeia de abastecimento (NIS2 Art. 21.º, n.º 2, al. d); ISO 27001 A.5.19–A.5.22).`}
        actions={
          <div className="flex gap-2">
            {dora && (
              <Button variant="secondary" onClick={() => setRegister(true)}>
                Registo DORA
              </Button>
            )}
            {canCreate && (
              <Button onClick={() => setCreating(true)}>
                <Plus /> Novo fornecedor
              </Button>
            )}
          </div>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>Inventário de fornecedores</CardTitle>
          <Select
            aria-label="Filtrar por classificação"
            className="h-8 w-40 text-xs"
            value={tier}
            onChange={(e) => setTier(e.target.value as Tier | '')}
          >
            <option value="">Todas as classes</option>
            {Object.entries(TIER).map(([k, [l]]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </CardHeader>
        {q.isLoading && <Spinner className="mx-auto my-10 block" />}
        <ErrorText>{q.error?.message}</ErrorText>
        {q.data?.length === 0 && (
          <EmptyState icon={Truck} title="Sem fornecedores">
            Registe os fornecedores de TIC e serviços: a classificação define a frequência de revisão e as
            cláusulas contratuais exigidas.
          </EmptyState>
        )}
        {!!q.data?.length && (
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-fg-secondary">
              <tr>
                <th className="px-5 py-2 font-medium">Fornecedor</th>
                <th className="px-3 py-2 font-medium">Classe</th>
                <th className="px-3 py-2 font-medium">Risco inerente → residual</th>
                <th className="px-3 py-2 font-medium">Garantias</th>
                <th className="px-3 py-2 font-medium">Contrato</th>
                <th className="px-3 py-2 font-medium">Próxima revisão</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {q.data.map((v) => (
                <tr
                  key={v.id}
                  className={cn(
                    'cursor-pointer hover:bg-muted/50',
                    v.status === 'OFFBOARDED' && 'opacity-60',
                  )}
                  onClick={() => setParams({ id: v.id })}
                >
                  <td className="px-5 py-3">
                    <div className="font-medium text-fg">{v.name}</div>
                    <div className="text-xs text-fg-muted">
                      {v.serviceCategory} · {STATUS[v.status]}
                      {v.inherited && ` · partilhado por ${v.orgName}`}
                      {!v.inherited && v.isGroupShared && ' · partilhado com o grupo'}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <Badge tone={TIER[v.tier][1]}>{TIER[v.tier][0]}</Badge>
                  </td>
                  <td className="px-3 py-3 tabular-nums">
                    <Badge tone={riskTone(v.inherentRiskScore)}>{v.inherentRiskScore}</Badge>
                    {' → '}
                    {v.residualRiskScore !== null ? (
                      <Badge tone={riskTone(v.residualRiskScore)}>{v.residualRiskScore}</Badge>
                    ) : (
                      <span className="text-xs text-fg-muted">por avaliar</span>
                    )}
                  </td>
                  <td className="space-x-1 px-3 py-3">
                    {v.hasIso27001 && <Badge tone="success">ISO 27001</Badge>}
                    {v.hasSoc2 && <Badge tone="success">SOC 2</Badge>}
                    {v.assuranceExpiring > 0 && <Badge tone="warning">A expirar</Badge>}
                    {v.assuranceExpired > 0 && <Badge tone="critical">Expirado</Badge>}
                  </td>
                  <td className="px-3 py-3">
                    {v.contractGaps ? (
                      <Badge tone="high">{v.contractGaps} lacuna(s)</Badge>
                    ) : (
                      <Badge tone="success">Conforme</Badge>
                    )}
                  </td>
                  <td
                    className={cn('px-3 py-3 tabular-nums', v.reviewOverdue && 'font-medium text-critical')}
                  >
                    {fmtDate(v.nextReviewDate)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {orgId && register && <RegisterDialog orgId={orgId} onClose={() => setRegister(false)} />}
      {orgId && creating && (
        <VendorDialog
          orgId={orgId}
          dora={dora}
          holding={org?.orgType === 'HOLDING'}
          onClose={() => setCreating(false)}
          onSaved={(id) => setParams({ id })}
        />
      )}
      {orgId && openId && (
        <Dialog open onOpenChange={(o) => !o && setParams({})}>
          <VendorDrawer orgId={orgId} id={openId} holding={org?.orgType === 'HOLDING'} />
        </Dialog>
      )}
    </div>
  );
}

function VendorDialog({
  orgId,
  holding,
  dora = false,
  vendor,
  onClose,
  onSaved,
}: {
  orgId: string;
  holding: boolean;
  dora?: boolean;
  vendor?: VendorDetail;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const qc = useQueryClient();
  const people = usePeople(orgId);
  const [f, setF] = useState({
    name: vendor?.name ?? '',
    serviceCategory: vendor?.serviceCategory ?? '',
    dataAccessLevel: vendor?.dataAccessLevel ?? 1,
    operationalDependency: vendor?.operationalDependency ?? 1,
    networkAccess: vendor?.networkAccess ?? 1,
    processesPersonalData: vendor?.processesPersonalData ?? false,
    isGroupShared: vendor?.isGroupShared ?? false,
    contactEmail: vendor?.contactEmail ?? '',
    ownerUserId: vendor?.ownerUserId ?? '',
    status: vendor?.status ?? ('ONBOARDING' as VStatus),
    doraIctProvider: vendor?.doraIctProvider ?? false,
    doraServiceType: vendor?.doraServiceType ?? '',
    doraSupportsCriticalFunction: vendor?.doraSupportsCriticalFunction ?? false,
    doraSupportedFunction: vendor?.doraSupportedFunction ?? '',
    doraProviderLei: vendor?.doraProviderLei ?? '',
    doraProviderCountry: vendor?.doraProviderCountry ?? '',
    doraDataLocation: vendor?.doraDataLocation ?? '',
    doraContractReference: vendor?.doraContractReference ?? '',
    doraContractStart: vendor?.doraContractStart ?? '',
    doraContractEnd: vendor?.doraContractEnd ?? '',
    doraIntragroup: vendor?.doraIntragroup ?? false,
    doraSubstitutability: vendor?.doraSubstitutability ?? '',
    doraExitPlanTestedAt: vendor?.doraExitPlanTestedAt ?? '',
  });
  const tier = previewTier([f.dataAccessLevel, f.operationalDependency, f.networkAccess]);
  const m = useMutation({
    mutationFn: () => {
      const blank = (v: string) => (v.trim() === '' ? null : v.trim());
      const body = {
        ...f,
        contactEmail: f.contactEmail || null,
        ownerUserId: f.ownerUserId || null,
        doraServiceType: blank(f.doraServiceType),
        doraSupportedFunction: blank(f.doraSupportedFunction),
        doraProviderLei: blank(f.doraProviderLei),
        doraProviderCountry: blank(f.doraProviderCountry),
        doraDataLocation: blank(f.doraDataLocation),
        doraContractReference: blank(f.doraContractReference),
        doraContractStart: blank(f.doraContractStart),
        doraContractEnd: blank(f.doraContractEnd),
        doraSubstitutability: blank(f.doraSubstitutability),
        doraExitPlanTestedAt: blank(f.doraExitPlanTestedAt),
      };
      return vendor
        ? orgApi<VendorDetail>(`/organizations/${orgId}/vendors/${vendor.id}`, { method: 'PATCH', body })
        : orgApi<VendorDetail>(`/organizations/${orgId}/vendors`, { method: 'POST', body });
    },
    onSuccess: (v) => {
      void qc.invalidateQueries({ queryKey: ['vendors', orgId] });
      void qc.invalidateQueries({ queryKey: ['vendor', orgId, v.id] });
      onClose();
      onSaved?.(v.id);
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={vendor ? 'Editar fornecedor' : 'Novo fornecedor'} className="w-[min(94vw,40rem)]">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome" htmlFor="v-name">
              <Input id="v-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </Field>
            <Field label="Serviço" htmlFor="v-cat">
              <Input
                id="v-cat"
                value={f.serviceCategory}
                onChange={(e) => setF({ ...f, serviceCategory: e.target.value })}
                placeholder="Cloud, SaaS, MSP…"
              />
            </Field>
          </div>
          <div className="space-y-3 rounded-md border border-border p-3">
            {DIMS.map(([k, label, hint]) => (
              <div key={k}>
                <label htmlFor={`v-${k}`} className="flex justify-between text-sm">
                  <span className="font-medium">{label}</span>
                  <span className="tabular-nums">{f[k]}</span>
                </label>
                <input
                  id={`v-${k}`}
                  type="range"
                  min={1}
                  max={5}
                  className="w-full"
                  value={f[k]}
                  onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })}
                />
                <div className="text-[11px] text-fg-muted">{hint}</div>
              </div>
            ))}
            <div className="text-sm">
              Classificação: <Badge tone={TIER[tier][1]}>{TIER[tier][0]}</Badge>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Contacto de segurança" htmlFor="v-email">
              <Input
                id="v-email"
                type="email"
                value={f.contactEmail}
                onChange={(e) => setF({ ...f, contactEmail: e.target.value })}
              />
            </Field>
            <Field label="Responsável interno" htmlFor="v-owner">
              <Select
                id="v-owner"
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
            <Field label="Estado" htmlFor="v-status">
              <Select
                id="v-status"
                value={f.status}
                onChange={(e) => setF({ ...f, status: e.target.value as VStatus })}
              >
                {Object.entries(STATUS).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.processesPersonalData}
              onChange={(e) => setF({ ...f, processesPersonalData: e.target.checked })}
            />
            Trata dados pessoais por conta da entidade (subcontratante, Art. 28.º RGPD)
          </label>
          {dora && (
            <div className="space-y-3 rounded-md border border-border p-3">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={f.doraIctProvider}
                  onChange={(e) => setF({ ...f, doraIctProvider: e.target.checked })}
                />
                Serviço de TIC prestado por terceiro (DORA — registo de informação, art. 28.º)
              </label>
              {f.doraIctProvider && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Tipo de serviço de TIC" htmlFor="d-type">
                      <Select
                        id="d-type"
                        value={f.doraServiceType}
                        onChange={(e) => setF({ ...f, doraServiceType: e.target.value })}
                      >
                        <option value="">—</option>
                        {Object.entries(DORA_SERVICE_TYPES).map(([k, l]) => (
                          <option key={k} value={k}>
                            {l}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Função suportada" htmlFor="d-fn">
                      <Input
                        id="d-fn"
                        value={f.doraSupportedFunction}
                        onChange={(e) => setF({ ...f, doraSupportedFunction: e.target.value })}
                      />
                    </Field>
                    <Field label="LEI do prestador" htmlFor="d-lei" hint="20 carateres alfanuméricos">
                      <Input
                        id="d-lei"
                        value={f.doraProviderLei}
                        onChange={(e) => setF({ ...f, doraProviderLei: e.target.value.toUpperCase() })}
                      />
                    </Field>
                    <Field label="País do prestador (ISO)" htmlFor="d-country">
                      <Input
                        id="d-country"
                        maxLength={2}
                        value={f.doraProviderCountry}
                        onChange={(e) => setF({ ...f, doraProviderCountry: e.target.value.toUpperCase() })}
                      />
                    </Field>
                    <Field label="Localização dos dados" htmlFor="d-loc">
                      <Input
                        id="d-loc"
                        value={f.doraDataLocation}
                        onChange={(e) => setF({ ...f, doraDataLocation: e.target.value })}
                      />
                    </Field>
                    <Field label="Referência do contrato" htmlFor="d-ref">
                      <Input
                        id="d-ref"
                        value={f.doraContractReference}
                        onChange={(e) => setF({ ...f, doraContractReference: e.target.value })}
                      />
                    </Field>
                    <Field label="Início do contrato" htmlFor="d-start">
                      <Input
                        id="d-start"
                        type="date"
                        value={f.doraContractStart}
                        onChange={(e) => setF({ ...f, doraContractStart: e.target.value })}
                      />
                    </Field>
                    <Field label="Fim do contrato" htmlFor="d-end">
                      <Input
                        id="d-end"
                        type="date"
                        value={f.doraContractEnd}
                        onChange={(e) => setF({ ...f, doraContractEnd: e.target.value })}
                      />
                    </Field>
                    <Field label="Substituibilidade" htmlFor="d-sub">
                      <Select
                        id="d-sub"
                        value={f.doraSubstitutability}
                        onChange={(e) => setF({ ...f, doraSubstitutability: e.target.value })}
                      >
                        <option value="">—</option>
                        <option value="EASY">Fácil</option>
                        <option value="DIFFICULT">Difícil</option>
                        <option value="IMPOSSIBLE">Impossível</option>
                      </Select>
                    </Field>
                    <Field label="Estratégia de saída testada em" htmlFor="d-exit">
                      <Input
                        id="d-exit"
                        type="date"
                        value={f.doraExitPlanTestedAt}
                        onChange={(e) => setF({ ...f, doraExitPlanTestedAt: e.target.value })}
                      />
                    </Field>
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={f.doraSupportsCriticalFunction}
                      onChange={(e) => setF({ ...f, doraSupportsCriticalFunction: e.target.checked })}
                    />
                    Apoia uma função crítica ou importante (classifica o fornecedor como crítico)
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={f.doraIntragroup}
                      onChange={(e) => setF({ ...f, doraIntragroup: e.target.checked })}
                    />
                    Prestador intragrupo
                  </label>
                </>
              )}
            </div>
          )}
          {holding && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={f.isGroupShared}
                onChange={(e) => setF({ ...f, isGroupShared: e.target.checked })}
              />
              Partilhar com todo o grupo (fornecedor contratado centralmente)
            </label>
          )}
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              loading={m.isPending}
              disabled={f.name.trim().length < 2 || f.serviceCategory.trim().length < 2}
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

function VendorDrawer({ orgId, id, holding }: { orgId: string; id: string; holding: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['vendor', orgId, id],
    queryFn: () => orgApi<VendorDetail>(`/organizations/${orgId}/vendors/${id}`),
  });
  const v = q.data;
  const [editing, setEditing] = useState(false);
  const [assessing, setAssessing] = useState<Assessment | 'new' | null>(null);
  const [reporting, setReporting] = useState(false);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['vendor', orgId, id] });
    void qc.invalidateQueries({ queryKey: ['vendors', orgId] });
  };
  const clauses = useMutation({
    mutationFn: (contractClausesStatus: Record<string, ClauseState>) =>
      orgApi(`/organizations/${orgId}/vendors/${id}`, { method: 'PATCH', body: { contractClausesStatus } }),
    onSuccess: refresh,
  });
  const delReport = useMutation({
    mutationFn: (rid: string) =>
      orgApi(`/organizations/${orgId}/vendors/${id}/assurance-reports/${rid}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  const open = v?.assessments.find((a) => !a.completedAt);
  return (
    <DrawerContent
      title={v?.name ?? 'Fornecedor'}
      description={v ? `${v.serviceCategory} · revisão a cada ${v.reviewMonths} meses` : undefined}
    >
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      <ErrorText>{(q.error ?? clauses.error ?? delReport.error)?.message}</ErrorText>
      {v && (
        <div className="space-y-6 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={TIER[v.tier][1]}>{TIER[v.tier][0]}</Badge>
            <span>
              Risco inerente <strong>{v.inherentRiskScore}</strong> · residual{' '}
              <strong>{v.residualRiskScore ?? '—'}</strong>
            </span>
            {v.inherited && <Badge tone="accent">Partilhado por {v.orgName} (só leitura)</Badge>}
            {v.can.manage && (
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setEditing(true)}>
                Editar
              </Button>
            )}
          </div>
          <p className="text-xs text-fg-secondary">
            Dados {v.dataAccessLevel}/5 · dependência {v.operationalDependency}/5 · rede {v.networkAccess}/5 ·
            próxima revisão {fmtDate(v.nextReviewDate)}
          </p>

          <section>
            <h3 className="mb-2 font-semibold text-fg">Cláusulas contratuais</h3>
            <p className="mb-2 text-xs text-fg-secondary">
              Notificação de incidentes exigida: até {v.notificationHoursRequired} h.
            </p>
            <ul className="divide-y divide-border rounded-md border border-border">
              {v.contract.clauses
                .filter((c) => c.required)
                .map((c) => {
                  const st = v.contractClausesStatus[c.key] ?? { present: false };
                  const gap = v.contract.gaps.find((g) => g.key === c.key);
                  return (
                    <li key={c.key} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label={c.label}
                        disabled={!v.can.manage}
                        checked={st.present}
                        onChange={(e) =>
                          clauses.mutate({
                            ...v.contractClausesStatus,
                            [c.key]: { ...st, present: e.target.checked },
                          })
                        }
                      />
                      <span className="flex-1">{c.label}</span>
                      {c.key === 'INCIDENT_NOTIFICATION' && st.present && (
                        <Input
                          aria-label="Horas contratadas"
                          type="number"
                          className="h-7 w-20"
                          disabled={!v.can.manage}
                          defaultValue={st.hours ?? ''}
                          onBlur={(e) =>
                            clauses.mutate({
                              ...v.contractClausesStatus,
                              [c.key]: { ...st, hours: e.target.value ? Number(e.target.value) : null },
                            })
                          }
                        />
                      )}
                      {gap ? <Badge tone="high">{gap.reason}</Badge> : <Badge tone="success">OK</Badge>}
                    </li>
                  );
                })}
            </ul>
          </section>

          {v.doraEntity && v.doraIctProvider && (
            <SubcontractorsSection orgId={orgId} vendor={v} onChanged={refresh} />
          )}

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-semibold text-fg">Avaliações</h3>
              {v.can.manage && (
                <Button size="sm" variant="secondary" onClick={() => setAssessing(open ?? 'new')}>
                  {open ? 'Continuar avaliação' : 'Nova avaliação'}
                </Button>
              )}
            </div>
            {v.assessments.length === 0 && <p className="text-xs text-fg-muted">Sem avaliações.</p>}
            <ul className="space-y-1">
              {v.assessments.map((a) => (
                <li key={a.id} className="flex items-center gap-2 text-xs">
                  <span className="flex-1">
                    {a.questionnaireName} · {fmtDate(a.completedAt ?? a.createdAt)}
                  </span>
                  <span className="tabular-nums">
                    {a.calculatedScore !== null ? `${Number(a.calculatedScore)}%` : '—'}
                  </span>
                  {a.completedAt ? (
                    <Badge tone="success">Concluída</Badge>
                  ) : (
                    <Badge tone="warning">Em curso</Badge>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-semibold text-fg">Relatórios de garantia</h3>
              {v.can.manage && (
                <Button size="sm" variant="secondary" onClick={() => setReporting(true)}>
                  <Plus /> Relatório
                </Button>
              )}
            </div>
            {v.assuranceReports.length === 0 && (
              <p className="text-xs text-fg-muted">Sem relatórios (SOC 2, ISO 27001, testes de intrusão).</p>
            )}
            <ul className="space-y-2">
              {v.assuranceReports.map((r) => {
                const expired = r.validUntil && r.validUntil < new Date().toISOString().slice(0, 10);
                return (
                  <li key={r.id} className="rounded-md border border-border p-3 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-fg">
                        {REPORT_TYPES[r.reportType as keyof typeof REPORT_TYPES]}
                      </span>
                      {r.issuer && <span className="text-fg-muted">· {r.issuer}</span>}
                      {r.opinion && (
                        <Badge tone={r.opinion === 'UNQUALIFIED' ? 'success' : 'high'}>{r.opinion}</Badge>
                      )}
                      <span className={cn('ml-auto', expired && 'font-medium text-critical')}>
                        válido até {fmtDate(r.validUntil)}
                      </span>
                      {v.can.manage && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => confirm('Remover o relatório?') && delReport.mutate(r.id)}
                        >
                          Remover
                        </Button>
                      )}
                    </div>
                    {r.periodStart && (
                      <div className="text-fg-muted">
                        Período {fmtDate(r.periodStart)} – {fmtDate(r.periodEnd)}
                      </div>
                    )}
                    {r.exceptionsNoted && <div className="mt-1">Exceções: {r.exceptionsNoted}</div>}
                    {r.cuecs.length > 0 && (
                      <div className="mt-1">
                        <div className="font-medium text-fg-secondary">
                          Controlos complementares do cliente (CUEC)
                        </div>
                        <ul className="list-disc pl-4">
                          {r.cuecs.map((c, i) => (
                            <li key={i}>
                              {c.description}{' '}
                              {c.implemented ? '✓' : <Badge tone="warning">por implementar</Badge>}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
      {v && editing && (
        <VendorDialog
          orgId={orgId}
          holding={holding}
          dora={!!v.doraEntity}
          vendor={v}
          onClose={() => setEditing(false)}
        />
      )}
      {v && assessing && (
        <AssessmentDialog
          orgId={orgId}
          vendor={v}
          assessment={assessing === 'new' ? null : assessing}
          onClose={() => setAssessing(null)}
          onDone={refresh}
        />
      )}
      {v && reporting && (
        <ReportDialog orgId={orgId} vendorId={v.id} onClose={() => setReporting(false)} onDone={refresh} />
      )}
    </DrawerContent>
  );
}

function AssessmentDialog({
  orgId,
  vendor,
  assessment,
  onClose,
  onDone,
}: {
  orgId: string;
  vendor: VendorDetail;
  assessment: Assessment | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [answers, setAnswers] = useState<Record<string, Answer>>(assessment?.responses.answers ?? {});
  const [notes, setNotes] = useState(assessment?.responses.notes ?? '');
  const m = useMutation({
    mutationFn: (complete: boolean) => {
      const body = { responses: answers, notes: notes || null, complete };
      return assessment
        ? orgApi(`/organizations/${orgId}/vendors/${vendor.id}/assessments/${assessment.id}`, {
            method: 'PATCH',
            body,
          })
        : orgApi(`/organizations/${orgId}/vendors/${vendor.id}/assessments`, { method: 'POST', body });
    },
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  const LABELS: Record<Answer, string> = { YES: 'Sim', PARTIAL: 'Parcial', NO: 'Não', NA: 'N/A' };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Avaliação — ${vendor.name}`}
        description="A pontuação reduz o risco residual até 60%."
        className="max-h-[90vh] w-[min(94vw,44rem)] overflow-y-auto"
      >
        <div className="space-y-3">
          {vendor.questionnaire.map((qq) => (
            <div
              key={qq.key}
              className="flex flex-wrap items-center gap-2 border-b border-border pb-2 text-sm"
            >
              <span className="min-w-0 flex-1">
                {qq.text} <span className="text-xs text-fg-muted">({qq.weight})</span>
              </span>
              <div className="flex gap-1" role="radiogroup" aria-label={qq.text}>
                {(Object.keys(LABELS) as Answer[]).map((a) => (
                  <button
                    key={a}
                    type="button"
                    role="radio"
                    aria-checked={answers[qq.key] === a}
                    onClick={() => setAnswers({ ...answers, [qq.key]: a })}
                    className={cn(
                      'rounded-md border px-2 py-0.5 text-xs',
                      answers[qq.key] === a
                        ? 'border-primary bg-primary text-white'
                        : 'border-border text-fg-secondary hover:bg-muted',
                    )}
                  >
                    {LABELS[a]}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <Textarea
            aria-label="Notas"
            rows={2}
            placeholder="Notas e evidências recebidas"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              loading={m.isPending && m.variables === false}
              onClick={() => m.mutate(false)}
            >
              Guardar rascunho
            </Button>
            <Button
              loading={m.isPending && m.variables === true}
              disabled={Object.keys(answers).length < vendor.questionnaire.length}
              onClick={() => m.mutate(true)}
            >
              Concluir avaliação
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ReportDialog({
  orgId,
  vendorId,
  onClose,
  onDone,
}: {
  orgId: string;
  vendorId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [f, setF] = useState({
    reportType: 'ISO27001_CERTIFICATE',
    issuer: '',
    periodStart: '',
    periodEnd: '',
    validUntil: '',
    opinion: '',
    exceptionsNoted: '',
    cuecs: '',
  });
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/vendors/${vendorId}/assurance-reports`, {
        method: 'POST',
        body: {
          reportType: f.reportType,
          issuer: f.issuer || null,
          periodStart: f.periodStart || null,
          periodEnd: f.periodEnd || null,
          validUntil: f.validUntil || null,
          opinion: f.opinion || null,
          exceptionsNoted: f.exceptionsNoted || null,
          cuecs: f.cuecs
            .split('\n')
            .map((s) => s.trim())
            .filter((s) => s.length >= 3)
            .map((description) => ({ description, implemented: false })),
        },
      }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  const soc2 = f.reportType.startsWith('SOC2');
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Relatório de garantia" className="w-[min(94vw,40rem)]">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tipo" htmlFor="r-type">
              <Select
                id="r-type"
                value={f.reportType}
                onChange={(e) => setF({ ...f, reportType: e.target.value })}
              >
                {Object.entries(REPORT_TYPES).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Emitente" htmlFor="r-issuer">
              <Input
                id="r-issuer"
                value={f.issuer}
                onChange={(e) => setF({ ...f, issuer: e.target.value })}
              />
            </Field>
            {soc2 && (
              <>
                <Field label="Início do período" htmlFor="r-ps">
                  <Input
                    id="r-ps"
                    type="date"
                    value={f.periodStart}
                    onChange={(e) => setF({ ...f, periodStart: e.target.value })}
                  />
                </Field>
                <Field label="Fim do período" htmlFor="r-pe">
                  <Input
                    id="r-pe"
                    type="date"
                    value={f.periodEnd}
                    onChange={(e) => setF({ ...f, periodEnd: e.target.value })}
                  />
                </Field>
                <Field label="Opinião" htmlFor="r-op">
                  <Select
                    id="r-op"
                    value={f.opinion}
                    onChange={(e) => setF({ ...f, opinion: e.target.value })}
                  >
                    <option value="">—</option>
                    <option value="UNQUALIFIED">Sem reservas</option>
                    <option value="QUALIFIED">Com reservas</option>
                    <option value="ADVERSE">Adversa</option>
                    <option value="DISCLAIMER">Escusa de opinião</option>
                  </Select>
                </Field>
              </>
            )}
            <Field label="Válido até" htmlFor="r-valid">
              <Input
                id="r-valid"
                type="date"
                value={f.validUntil}
                onChange={(e) => setF({ ...f, validUntil: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Exceções / constatações" htmlFor="r-exc">
            <Textarea
              id="r-exc"
              rows={2}
              value={f.exceptionsNoted}
              onChange={(e) => setF({ ...f, exceptionsNoted: e.target.value })}
            />
          </Field>
          {soc2 && (
            <Field label="Controlos complementares do cliente (CUEC)" htmlFor="r-cuec" hint="Um por linha.">
              <Textarea
                id="r-cuec"
                rows={3}
                value={f.cuecs}
                onChange={(e) => setF({ ...f, cuecs: e.target.value })}
              />
            </Field>
          )}
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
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

function SubcontractorsSection({
  orgId,
  vendor,
  onChanged,
}: {
  orgId: string;
  vendor: VendorDetail;
  onChanged: () => void;
}) {
  const [f, setF] = useState({
    name: '',
    serviceDescription: '',
    country: '',
    supportsCriticalFunction: false,
  });
  const add = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/vendors/${vendor.id}/subcontractors`, {
        method: 'POST',
        body: { ...f, country: f.country.trim() || null },
      }),
    onSuccess: () => {
      setF({ name: '', serviceDescription: '', country: '', supportsCriticalFunction: false });
      onChanged();
    },
  });
  const del = useMutation({
    mutationFn: (id: string) =>
      orgApi(`/organizations/${orgId}/vendors/${vendor.id}/subcontractors/${id}`, { method: 'DELETE' }),
    onSuccess: onChanged,
  });
  const subs = vendor.subcontractors ?? [];
  return (
    <section>
      <h3 className="mb-2 font-semibold text-fg">DORA — substituibilidade e subcontratação</h3>
      <p className="mb-2 text-xs text-fg-secondary">
        {vendor.doraSupportsCriticalFunction
          ? 'Apoia uma função crítica ou importante'
          : 'Não apoia funções críticas'}
        {' · '}substituibilidade: {vendor.doraSubstitutability ?? 'não avaliada'}
        {' · '}saída testada: {fmtDate(vendor.doraExitPlanTestedAt ?? null)}
      </p>
      {subs.length === 0 && (
        <p className="text-xs text-fg-muted">Sem subcontratados registados (art. 30.º, n.º 2, al. a)).</p>
      )}
      <ul className="space-y-1">
        {subs.map((s) => (
          <li key={s.id} className="flex items-center gap-2 text-xs">
            <span className="flex-1">
              {s.name} — {s.serviceDescription}
              {s.country && ` (${s.country})`}
            </span>
            {s.supportsCriticalFunction && <Badge tone="high">Função crítica</Badge>}
            {vendor.can.manage && (
              <Button size="sm" variant="ghost" onClick={() => del.mutate(s.id)}>
                Remover
              </Button>
            )}
          </li>
        ))}
      </ul>
      {vendor.can.manage && (
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_4rem_auto]">
          <Input
            aria-label="Nome do subcontratado"
            placeholder="Subcontratado"
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
          <Input
            aria-label="Serviço subcontratado"
            placeholder="Serviço"
            value={f.serviceDescription}
            onChange={(e) => setF({ ...f, serviceDescription: e.target.value })}
          />
          <Input
            aria-label="País"
            placeholder="PT"
            maxLength={2}
            value={f.country}
            onChange={(e) => setF({ ...f, country: e.target.value.toUpperCase() })}
          />
          <Button
            size="sm"
            variant="secondary"
            loading={add.isPending}
            disabled={f.name.trim().length < 2 || f.serviceDescription.trim().length < 2}
            onClick={() => add.mutate()}
          >
            Adicionar
          </Button>
          <label className="col-span-full flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={f.supportsCriticalFunction}
              onChange={(e) => setF({ ...f, supportsCriticalFunction: e.target.checked })}
            />
            Apoia uma função crítica ou importante
          </label>
        </div>
      )}
      <ErrorText>{(add.error ?? del.error)?.message}</ErrorText>
    </section>
  );
}

function RegisterDialog({ orgId, onClose }: { orgId: string; onClose: () => void }) {
  const q = useQuery({
    queryKey: ['dora-register', orgId],
    queryFn: () => orgApi<DoraRegister>(`/organizations/${orgId}/vendors/dora/register`),
  });
  const r = q.data;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Registo de informação DORA (art. 28.º, n.º 3)" className="w-[min(94vw,46rem)]">
        {q.isLoading && <Spinner className="mx-auto my-8 block" />}
        <ErrorText>{q.error?.message}</ErrorText>
        {r && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge tone="neutral">{r.concentration.activeArrangements} acordos ativos</Badge>
              <Badge tone="high">{r.concentration.criticalArrangements} de funções críticas</Badge>
              <Badge tone={r.concentration.topProviderCriticalSharePct > 50 ? 'critical' : 'success'}>
                Maior prestador: {r.concentration.topProviderCriticalSharePct}% das funções críticas
              </Badge>
            </div>
            <section>
              <h3 className="mb-1 font-semibold">Concentração por prestador</h3>
              <ul className="space-y-1 text-xs">
                {r.concentration.providers.slice(0, 8).map((p) => (
                  <li key={p.provider} className="flex gap-2">
                    <span className="flex-1">{p.provider}</span>
                    <span className="tabular-nums">{p.arrangements} acordo(s)</span>
                    <span className="tabular-nums">
                      {p.critical} crítico(s) · {p.criticalSharePct}%
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            {r.concentration.hardToSubstitute.length > 0 && (
              <section>
                <h3 className="mb-1 font-semibold">Funções críticas difíceis de substituir</h3>
                <ul className="list-disc pl-5 text-xs">
                  {r.concentration.hardToSubstitute.map((h, i) => (
                    <li key={i}>
                      {h.provider} — {h.function ?? 'função não indicada'} (
                      {h.substitutability === 'IMPOSSIBLE' ? 'impossível' : 'difícil'})
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section>
              <h3 className="mb-1 font-semibold">Lacunas do registo</h3>
              <ul className="list-disc pl-5 text-xs">
                <li>Sem LEI do prestador: {r.gaps.missingLei}</li>
                <li>Função crítica sem função indicada: {r.gaps.missingCriticalFunction}</li>
                <li>Estratégia de saída por testar (funções críticas): {r.gaps.exitPlanNotTested}</li>
                <li>Acordos com cláusulas do art. 30.º em falta: {r.gaps.withClauseGaps}</li>
                <li>Contratos com data de fim ultrapassada: {r.gaps.contractEnded}</li>
              </ul>
            </section>
            <p className="text-xs text-fg-muted">
              Exportação simplificada para gestão interna; não substitui o formato do ITS para submissão à
              autoridade.
            </p>
          </div>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Fechar
          </Button>
          <Button
            onClick={() =>
              void download(
                `/organizations/${orgId}/vendors/dora/register.csv`,
                'registo-informacao-dora.csv',
              )
            }
          >
            Exportar CSV
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
