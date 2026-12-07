import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, Dices, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { fmtEur } from '../../components/charts/EChart';
import { BenchmarkBar, FinancialImpact, LossHistogram } from '../../components/charts/risk';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input, Select } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { fmtDateTime, orgApi } from '../../lib/org-api';
import { cn } from '../../lib/utils';

type Scenario = 'RANSOMWARE' | 'PROCESS_OUTAGE' | 'DATA_BREACH' | 'OTHER';
const SCENARIOS: Record<Scenario, string> = {
  RANSOMWARE: 'Ransomware',
  PROCESS_OUTAGE: 'Interrupção de processo',
  DATA_BREACH: 'Violação de dados',
  OTHER: 'Outro',
};
interface Triple {
  min: number;
  likely: number;
  max: number;
}
interface Quant {
  id: string;
  title: string;
  scenario: Scenario;
  riskId: string | null;
  riskTitle: string | null;
  businessProcessId: string | null;
  businessProcessName: string | null;
  assumptions: {
    annualTurnoverEur: number | null;
    revenueDependencyPct: number;
    downtimeDays: Triple | null;
    responseCostEur: Triple;
    reputationalLossEur: Triple;
    personalData: boolean;
    resolved?: {
      annualTurnoverEur: number;
      turnoverSource: string;
      downtimeDays: Triple;
      downtimeSource: string;
      bia: { process: string; rtoHours: number; mtpdHours: number } | null;
    };
  };
  lossMinEur: number | null;
  lossLikelyEur: number | null;
  lossMaxEur: number | null;
  p10: number | null;
  p50: number | null;
  p90: number | null;
  dailyRevenueLossEur: number | null;
  reputationalLossEur: number | null;
  ransomwareSusceptibility: number | null;
  simulation: {
    iterations: number;
    seed: number;
    mean: number;
    histogram: { from: number; to: number; count: number }[];
    fineCaps: { regime: string; capEur: number; basis: string }[];
  } | null;
  calculatedAt: string | null;
  createdBy: string | null;
  toleranceEur: number | null;
  aboveTolerance: boolean;
}
interface Susceptibility {
  index: number | null;
  externalComponent: number;
  contributors: {
    code: string;
    title: string;
    status: string;
    gap: number;
    contribution: number;
    reductionIfImplemented: number;
  }[];
  sector: string | null;
  benchmark: { value: number; source: string; year: number } | null;
  relativePct: number | null;
}

const STATUS_PT: Record<string, string> = {
  IMPLEMENTED: 'Implementado',
  NEEDS_REVIEW: 'Em revisão',
  IN_PROGRESS: 'Em curso',
  NOT_STARTED: 'Não iniciado',
  NOT_APPLICABLE: 'Não aplicável',
};

/** Quantificação financeira do risco (secção 4.3): Monte Carlo PERT, C8, C9 e suscetibilidade a ransomware. */
export function QuantificationSection({ orgId, canManage }: { orgId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Quant | 'new' | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['quant', orgId],
    queryFn: () => orgApi<Quant[]>(`/organizations/${orgId}/risk-quantifications`),
  });
  const susc = useQuery({
    queryKey: ['ransomware', orgId],
    queryFn: () => orgApi<Susceptibility>(`/organizations/${orgId}/ransomware-susceptibility`),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['quant', orgId] });
  const sim = useMutation({
    mutationFn: (id: string) =>
      orgApi(`/organizations/${orgId}/risk-quantifications/${id}/simulate`, { method: 'POST' }),
    onSuccess: () => void refresh(),
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      orgApi(`/organizations/${orgId}/risk-quantifications/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setSelId(null);
      void refresh();
    },
  });
  const sel = list.data?.find((q) => q.id === selId) ?? list.data?.[0];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Suscetibilidade a ransomware</CardTitle>
          <span className="text-xs text-fg-muted">
            85% controlos-chave ISO 27001 · 15% exposição externa (crítico/alto)
          </span>
        </CardHeader>
        <CardBody>
          {susc.isLoading && <Spinner className="mx-auto block" />}
          <ErrorText>{susc.error?.message}</ErrorText>
          {susc.data && (
            <div className="grid gap-6 lg:grid-cols-2">
              <BenchmarkBar
                value={susc.data.index}
                benchmark={susc.data.benchmark}
                relativePct={susc.data.relativePct}
                sector={susc.data.sector}
              />
              <table className="w-full text-xs">
                <thead className="text-left text-fg-secondary">
                  <tr>
                    <th className="py-1 font-medium">Controlo</th>
                    <th className="py-1 font-medium">Estado</th>
                    <th className="py-1 text-right font-medium">Redução se implementado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {susc.data.contributors.map((c) => (
                    <tr key={c.code}>
                      <td className="py-1.5">
                        <span className="font-mono text-fg-secondary">{c.code}</span> {c.title}
                      </td>
                      <td className="py-1.5">{STATUS_PT[c.status] ?? c.status}</td>
                      <td
                        className={cn(
                          'py-1.5 text-right font-mono',
                          c.reductionIfImplemented ? 'text-success' : 'text-fg-muted',
                        )}
                      >
                        {c.reductionIfImplemented
                          ? `−${c.reductionIfImplemented.toLocaleString('pt-PT', { maximumFractionDigits: 1 })} p.p.`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td className="py-1.5 text-fg-secondary" colSpan={2}>
                      Exposição externa (problemas críticos/altos em aberto)
                    </td>
                    <td className="py-1.5 text-right font-mono">
                      {susc.data.externalComponent.toLocaleString('pt-PT', { maximumFractionDigits: 1 })} p.p.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Quantificação financeira de cenários</CardTitle>
          {canManage && (
            <Button size="sm" onClick={() => setEditing('new')}>
              <Plus /> Nova quantificação
            </Button>
          )}
        </CardHeader>
        <ErrorText>{(list.error ?? sim.error ?? remove.error)?.message}</ErrorText>
        {list.isLoading && <Spinner className="mx-auto my-10 block" />}
        {list.data?.length === 0 && (
          <EmptyState icon={Calculator} title="Sem cenários quantificados">
            Estime a perda de um cenário (ransomware, interrupção, violação de dados) com 10 000 simulações
            Monte Carlo. Os dias de indisponibilidade vêm da BIA (RTO/MTPD) e o volume de negócios da
            organização.
          </EmptyState>
        )}
        {!!list.data?.length && sel && (
          <div className="grid gap-0 lg:grid-cols-[18rem_minmax(0,1fr)]">
            <ul className="divide-y divide-border border-b border-border lg:border-r lg:border-b-0">
              {list.data.map((q) => (
                <li key={q.id}>
                  <button
                    type="button"
                    onClick={() => setSelId(q.id)}
                    className={cn(
                      'w-full px-5 py-3 text-left text-sm hover:bg-muted',
                      q.id === sel.id && 'bg-primary-soft',
                    )}
                  >
                    <div className="font-medium text-fg">{q.title}</div>
                    <div className="flex items-center gap-2 text-xs text-fg-muted">
                      {SCENARIOS[q.scenario]} ·{' '}
                      <span
                        className={cn('font-mono', q.aboveTolerance ? 'text-critical' : 'text-fg-secondary')}
                      >
                        {fmtEur(q.lossLikelyEur)}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
            <div className="space-y-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-fg">{sel.title}</h3>
                  <p className="text-xs text-fg-secondary">
                    {SCENARIOS[sel.scenario]}
                    {sel.riskTitle && ` · risco: ${sel.riskTitle}`}
                    {sel.businessProcessName && ` · processo: ${sel.businessProcessName}`}
                    {sel.calculatedAt && ` · calculado ${fmtDateTime(sel.calculatedAt)}`}
                    {sel.simulation && ` · semente ${sel.simulation.seed}`}
                  </p>
                </div>
                {canManage && (
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={sim.isPending}
                      onClick={() => sim.mutate(sel.id)}
                    >
                      <Dices /> Simular de novo
                    </Button>
                    <Button size="icon" variant="ghost" aria-label="Editar" onClick={() => setEditing(sel)}>
                      <Pencil />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Remover"
                      onClick={() => confirm(`Remover ${sel.title}?`) && remove.mutate(sel.id)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                )}
              </div>
              <div className="grid gap-6 xl:grid-cols-2">
                <FinancialImpact
                  likely={sel.lossLikelyEur}
                  min={sel.lossMinEur}
                  max={sel.lossMaxEur}
                  p10={sel.p10}
                  p90={sel.p90}
                  daily={sel.dailyRevenueLossEur}
                  reputational={sel.reputationalLossEur}
                  fineCaps={sel.simulation?.fineCaps ?? []}
                  tolerance={sel.toleranceEur}
                />
                {sel.simulation && (
                  <div>
                    <div className="mb-1 text-xs text-fg-secondary">
                      Distribuição de {sel.simulation.iterations.toLocaleString('pt-PT')} simulações · média{' '}
                      {fmtEur(sel.simulation.mean)}
                    </div>
                    <LossHistogram
                      histogram={sel.simulation.histogram}
                      p50={sel.p50}
                      p90={sel.p90}
                      tolerance={sel.toleranceEur}
                      iterations={sel.simulation.iterations}
                    />
                  </div>
                )}
              </div>
              <Assumptions q={sel} />
            </div>
          </div>
        )}
      </Card>
      {editing && (
        <QuantDialog
          orgId={orgId}
          quant={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(id) => setSelId(id)}
        />
      )}
    </div>
  );
}

function Assumptions({ q }: { q: Quant }) {
  const a = q.assumptions;
  const r = a.resolved;
  const t = (x: Triple, f: (n: number) => string) => `${f(x.min)} / ${f(x.likely)} / ${f(x.max)}`;
  const days = (n: number) => `${n.toLocaleString('pt-PT', { maximumFractionDigits: 2 })} d`;
  return (
    <details className="rounded-md border border-border px-4 py-2 text-xs text-fg-secondary">
      <summary className="cursor-pointer text-sm font-medium text-fg">
        Pressupostos (mín. / provável / máx.)
      </summary>
      <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
        <dt>Volume de negócios anual</dt>
        <dd className="font-mono text-fg">
          {fmtEur(r?.annualTurnoverEur ?? a.annualTurnoverEur, false)}{' '}
          {r && <Badge>{r.turnoverSource === 'ORGANIZATION' ? 'da organização' : 'indicado'}</Badge>}
        </dd>
        <dt>Receita dependente</dt>
        <dd className="font-mono text-fg">{a.revenueDependencyPct}%</dd>
        <dt>Indisponibilidade</dt>
        <dd className="font-mono text-fg">
          {r ? t(r.downtimeDays, days) : a.downtimeDays ? t(a.downtimeDays, days) : '—'}{' '}
          {r?.downtimeSource === 'BIA' && r.bia && (
            <Badge tone="primary">
              BIA: RTO {r.bia.rtoHours} h · MTPD {r.bia.mtpdHours} h
            </Badge>
          )}
        </dd>
        <dt>Resposta e recuperação</dt>
        <dd className="font-mono text-fg">{t(a.responseCostEur, (n) => fmtEur(n))}</dd>
        <dt>Perda reputacional</dt>
        <dd className="font-mono text-fg">{t(a.reputationalLossEur, (n) => fmtEur(n))}</dd>
        <dt>Dados pessoais (teto RGPD)</dt>
        <dd className="text-fg">{a.personalData ? 'Sim' : 'Não'}</dd>
      </dl>
    </details>
  );
}

function TripleInput({
  id,
  label,
  value,
  onChange,
  step = 1000,
  unit,
}: {
  id: string;
  label: string;
  value: Triple;
  onChange: (t: Triple) => void;
  step?: number;
  unit: string;
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-fg">
        {label} <span className="text-xs font-normal text-fg-muted">({unit}: mín. / provável / máx.)</span>
      </legend>
      <div className="grid grid-cols-3 gap-2">
        {(['min', 'likely', 'max'] as const).map((k) => (
          <Input
            key={k}
            id={`${id}-${k}`}
            aria-label={`${label} ${k === 'min' ? 'mínimo' : k === 'likely' ? 'provável' : 'máximo'}`}
            type="number"
            min={0}
            step={step}
            value={value[k]}
            onChange={(e) => onChange({ ...value, [k]: Number(e.target.value) })}
            required
          />
        ))}
      </div>
    </fieldset>
  );
}

function QuantDialog({
  orgId,
  quant,
  onClose,
  onSaved,
}: {
  orgId: string;
  quant: Quant | null;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const qc = useQueryClient();
  const risks = useQuery({
    queryKey: ['risks', orgId, 'all'],
    queryFn: () => orgApi<{ id: string; title: string }[]>(`/organizations/${orgId}/risks`),
  });
  const procs = useQuery({
    queryKey: ['bia-processes', orgId],
    queryFn: () =>
      orgApi<{ id: string; name: string; rtoHours: number | null; mtpdHours: number | null }[]>(
        `/organizations/${orgId}/bia/processes`,
      ),
  });
  const a = quant?.assumptions;
  const [title, setTitle] = useState(quant?.title ?? '');
  const [scenario, setScenario] = useState<Scenario>(quant?.scenario ?? 'RANSOMWARE');
  const [riskId, setRiskId] = useState(quant?.riskId ?? '');
  const [bpId, setBpId] = useState(quant?.businessProcessId ?? '');
  const [turnover, setTurnover] = useState(a?.annualTurnoverEur == null ? '' : String(a.annualTurnoverEur));
  const [dep, setDep] = useState(a?.revenueDependencyPct ?? 50);
  const [manualDays, setManualDays] = useState(!!a?.downtimeDays);
  const [days, setDays] = useState<Triple>(a?.downtimeDays ?? { min: 1, likely: 3, max: 7 });
  const [response, setResponse] = useState<Triple>(
    a?.responseCostEur ?? { min: 50_000, likely: 150_000, max: 400_000 },
  );
  const [reput, setReput] = useState<Triple>(
    a?.reputationalLossEur ?? { min: 25_000, likely: 100_000, max: 500_000 },
  );
  const [personal, setPersonal] = useState(a?.personalData ?? false);
  const m = useMutation({
    mutationFn: () => {
      const body = {
        title,
        scenario,
        riskId: riskId || null,
        businessProcessId: bpId || null,
        assumptions: {
          annualTurnoverEur: turnover === '' ? null : Number(turnover),
          revenueDependencyPct: dep,
          downtimeDays: manualDays || !bpId ? days : null,
          responseCostEur: response,
          reputationalLossEur: reput,
          personalData: personal,
        },
      };
      return quant
        ? orgApi<{ id: string }>(`/organizations/${orgId}/risk-quantifications/${quant.id}`, {
            method: 'PATCH',
            body,
          })
        : orgApi<{ id: string }>(`/organizations/${orgId}/risk-quantifications`, { method: 'POST', body });
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['quant', orgId] });
      void qc.invalidateQueries({ queryKey: ['ransomware', orgId] });
      onSaved(r.id);
      onClose();
    },
  });
  const proc = procs.data?.find((p) => p.id === bpId);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={quant ? 'Editar quantificação' : 'Nova quantificação'}
        description="10 000 simulações com distribuições PERT; as coimas são um teto informativo."
        className="max-h-[90vh] w-[min(94vw,40rem)] overflow-y-auto"
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Título" htmlFor="q-title">
            <Input
              id="q-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              minLength={3}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cenário" htmlFor="q-sc">
              <Select id="q-sc" value={scenario} onChange={(e) => setScenario(e.target.value as Scenario)}>
                {Object.entries(SCENARIOS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Risco do registo" htmlFor="q-risk">
              <Select id="q-risk" value={riskId} onChange={(e) => setRiskId(e.target.value)}>
                <option value="">—</option>
                {risks.data?.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field
            label="Processo de negócio (BIA)"
            htmlFor="q-bp"
            hint={
              proc
                ? `RTO ${proc.rtoHours ?? '—'} h · MTPD ${proc.mtpdHours ?? '—'} h → dias mín. = RTO, provável = MTPD, máx. = 2 × MTPD`
                : undefined
            }
          >
            <Select id="q-bp" value={bpId} onChange={(e) => setBpId(e.target.value)}>
              <option value="">Sem processo (indicar dias)</option>
              {procs.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          {bpId && (
            <label className="flex items-center gap-2 text-sm text-fg">
              <input type="checkbox" checked={manualDays} onChange={(e) => setManualDays(e.target.checked)} />{' '}
              Indicar os dias manualmente em vez da BIA
            </label>
          )}
          {(!bpId || manualDays) && (
            <TripleInput
              id="q-days"
              label="Dias de indisponibilidade"
              unit="dias"
              step={0.25}
              value={days}
              onChange={setDays}
            />
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Volume de negócios (€)" htmlFor="q-turn" hint="Vazio = o registado na organização">
              <Input
                id="q-turn"
                type="number"
                min={0}
                step={10000}
                value={turnover}
                onChange={(e) => setTurnover(e.target.value)}
              />
            </Field>
            <Field label="Receita dependente (%)" htmlFor="q-dep">
              <Input
                id="q-dep"
                type="number"
                min={0}
                max={100}
                value={dep}
                onChange={(e) => setDep(Number(e.target.value))}
                required
              />
            </Field>
          </div>
          <TripleInput
            id="q-resp"
            label="Resposta e recuperação"
            unit="€"
            value={response}
            onChange={setResponse}
          />
          <TripleInput id="q-rep" label="Perda reputacional" unit="€" value={reput} onChange={setReput} />
          <label className="flex items-center gap-2 text-sm text-fg">
            <input
              type="checkbox"
              checked={personal || scenario === 'DATA_BREACH'}
              disabled={scenario === 'DATA_BREACH'}
              onChange={(e) => setPersonal(e.target.checked)}
            />{' '}
            Envolve dados pessoais (teto de coima RGPD)
          </label>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={m.isPending}>
              {quant ? 'Recalcular' : 'Calcular'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
