import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Download, FileBarChart, Gauge, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { EChart, baseOption, useChartTheme } from '../../components/charts/EChart';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input, Select } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { Tabs } from '../../components/ui/tabs';
import { useActiveOrg, usePermissions } from '../../hooks/useMe';
import { usePeople } from '../../hooks/usePeople';
import { download } from '../../lib/api';
import { fmtDateTime, MANAGE_SCOPES, orgApi } from '../../lib/org-api';
import { cn } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import type { CatalogFramework } from '../frameworks/types';
import { api } from '../../lib/api';
import { fmtDelta, fmtKpi, type Kpi } from './types';

type Tab = 'kpis' | 'definitions' | 'runs' | 'settings';
const SCHEDULE_LABELS = {
  WEEKLY: 'Semanal (segunda)',
  MONTHLY: 'Mensal (dia 1)',
  QUARTERLY: 'Trimestral',
  ANNUAL: 'Anual',
} as const;
type Schedule = keyof typeof SCHEDULE_LABELS;
const RUN_STATUS = {
  QUEUED: ['Em fila', 'neutral'],
  RUNNING: ['A gerar', 'primary'],
  COMPLETED: ['Pronto', 'success'],
  FAILED: ['Falhou', 'critical'],
} as const;

interface Template {
  code: string;
  label: string;
  audience: string;
  group?: boolean;
  needsFramework?: boolean;
  formats: ('PDF' | 'CSV' | 'JSON')[];
  allowed: boolean;
}
interface Definition {
  id: string;
  templateCode: string;
  name: string;
  parameters: { frameworkCode?: string; view?: 'entity' | 'group' };
  outputFormat: 'PDF' | 'CSV' | 'JSON';
  schedule: Schedule | null;
  recipients: string[];
  isActive: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  createdBy: string | null;
}
interface Run {
  id: string;
  templateCode: string | null;
  title: string | null;
  outputFormat: string | null;
  status: keyof typeof RUN_STATUS;
  sha256: string | null;
  sizeBytes: number | null;
  dataAsOf: string | null;
  createdAt: string;
  completedAt: string | null;
  error: string | null;
  requestedBy: string | null;
}

/** Relatórios & KPIs (secção 4.10): biblioteca de KPIs/KRIs, modelos agendáveis, execuções com hash e metas. */
export function ReportsPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const { data: perms } = usePermissions();
  const rm = perms?.permissions['reports.manage'];
  const canManage = !!rm?.scopes.some((s) => MANAGE_SCOPES.includes(s));
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab | null) ?? 'kpis';
  return (
    <div className="space-y-6">
      <PageHeader
        title="Relatórios & KPIs"
        subtitle={`${org?.name ?? ''} · Indicadores medidos diariamente, relatórios agendados e histórico de execuções com hash SHA-256.`}
      />
      <Tabs
        tabs={[
          { id: 'kpis', label: 'KPIs & KRIs' },
          { id: 'definitions', label: 'Modelos agendados', show: !!rm?.read },
          { id: 'runs', label: 'Execuções' },
          { id: 'settings', label: 'Metas' },
        ]}
        active={tab}
        onChange={(t) => setParams({ tab: t }, { replace: true })}
      />
      {orgId && tab === 'kpis' && <Kpis orgId={orgId} canManage={canManage} />}
      {orgId && tab === 'definitions' && rm?.read && <Definitions orgId={orgId} canManage={canManage} />}
      {orgId && tab === 'runs' && <Runs orgId={orgId} />}
      {orgId && tab === 'settings' && <Settings orgId={orgId} />}
    </div>
  );
}

const STATUS_STYLE = {
  GREEN: ['bg-success', 'Dentro da meta'],
  AMBER: ['bg-warning', 'Atenção'],
  RED: ['bg-critical', 'Fora da meta'],
  NONE: ['bg-level-na', 'Sem limiares'],
} as const;

function Sparkline({ kpi }: { kpi: Kpi }) {
  const t = useChartTheme();
  const option = useMemo(
    () => ({
      ...baseOption(t),
      grid: { left: 2, right: 6, top: 6, bottom: 2 },
      tooltip: {
        ...baseOption(t).tooltip,
        trigger: 'axis',
        valueFormatter: (v: number | null) => fmtKpi(v, kpi.unit),
      },
      xAxis: { type: 'category', show: false, data: kpi.trend.map((p) => p.month) },
      yAxis: { type: 'value', show: false, scale: true },
      series: [
        {
          type: 'line',
          name: kpi.name,
          data: kpi.trend.map((p, i) => ({ value: p.value, symbolSize: i === kpi.trend.length - 1 ? 7 : 0 })),
          symbol: 'circle',
          connectNulls: true,
          lineStyle: { width: 2, color: t.primary },
          itemStyle: { color: t.primary, borderColor: t.surface, borderWidth: 2 },
          areaStyle: { color: t.primary, opacity: 0.08 },
        },
      ],
    }),
    [t, kpi],
  );
  return <EChart option={option} height={44} ariaLabel={`Tendência de ${kpi.name}`} />;
}

function Kpis({ orgId, canManage }: { orgId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Kpi | 'new' | null>(null);
  const q = useQuery({
    queryKey: ['kpis', orgId],
    queryFn: () => orgApi<Kpi[]>(`/organizations/${orgId}/kpis?months=12`),
  });
  const remove = useMutation({
    mutationFn: (id: string) => orgApi(`/organizations/${orgId}/kpi-definitions/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['kpis', orgId] }),
  });
  if (q.isLoading) return <Spinner className="mx-auto my-16 block" />;
  const groups = [
    ['KPI', 'Indicadores de desempenho (KPI)'],
    ['KRI', 'Indicadores de risco (KRI)'],
  ] as const;
  return (
    <div className="space-y-6">
      <ErrorText>{(q.error ?? remove.error)?.message}</ErrorText>
      {canManage && (
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus /> KPI personalizado
          </Button>
        </div>
      )}
      {groups.map(([kind, title]) => {
        const list = q.data?.filter((k) => k.kind === kind) ?? [];
        if (!list.length) return null;
        return (
          <section key={kind}>
            <h2 className="mb-3 text-sm font-semibold text-fg">{title}</h2>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {list.map((k) => {
                const [bg, label] = STATUS_STYLE[k.status];
                const d = fmtDelta(k.delta, k.unit === 'percent' ? ' p.p.' : '');
                const good = k.delta === null || k.delta === 0 ? null : k.delta > 0 === k.higherIsBetter;
                return (
                  <Card key={k.id} className="flex flex-col">
                    <div className="flex items-start justify-between gap-2 px-4 pt-3">
                      <div
                        className="text-xs font-medium text-fg-secondary"
                        title={k.description ?? undefined}
                      >
                        {k.name}
                        {k.custom && (
                          <Badge tone="accent" className="ml-1">
                            Personalizado
                          </Badge>
                        )}
                      </div>
                      <span className="flex items-center gap-1 text-[11px] text-fg-muted" title={label}>
                        <span className={cn('size-2.5 rounded-full', bg)} aria-hidden />
                        {label}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2 px-4">
                      <span className="font-mono text-2xl font-semibold tabular-nums text-fg">
                        {fmtKpi(k.value, k.unit)}
                      </span>
                      {d && (
                        <span
                          className={cn(
                            'font-mono text-xs',
                            good === null ? 'text-fg-muted' : good ? 'text-success' : 'text-critical',
                          )}
                        >
                          {d}
                        </span>
                      )}
                    </div>
                    <div className="px-2">
                      <Sparkline kpi={k} />
                    </div>
                    <div className="mt-auto flex items-center justify-between border-t border-border px-4 py-1.5 text-[11px] text-fg-muted">
                      <span>
                        {k.greenThreshold !== null
                          ? `Verde ${k.higherIsBetter ? '≥' : '≤'} ${fmtKpi(k.greenThreshold, k.unit)} · vermelho ${k.higherIsBetter ? '<' : '>'} ${fmtKpi(k.redThreshold, k.unit)}`
                          : 'Sem limiares'}
                      </span>
                      {k.custom && canManage && (
                        <span className="flex">
                          <button
                            type="button"
                            className="rounded p-1 hover:bg-muted"
                            aria-label="Editar"
                            onClick={() => setEditing(k)}
                          >
                            <Pencil className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            className="rounded p-1 hover:bg-muted"
                            aria-label="Remover"
                            onClick={() => confirm(`Remover ${k.name}?`) && remove.mutate(k.id)}
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </span>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          </section>
        );
      })}
      {editing && (
        <KpiDialog orgId={orgId} kpi={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function KpiDialog({ orgId, kpi, onClose }: { orgId: string; kpi: Kpi | null; onClose: () => void }) {
  const qc = useQueryClient();
  const defs = useQuery({
    queryKey: ['kpi-definitions', orgId],
    queryFn: () =>
      orgApi<{ queryKeys: { key: string; label: string }[] }>(`/organizations/${orgId}/kpi-definitions`),
  });
  const [f, setF] = useState({
    code: kpi?.code ?? '',
    name: kpi?.name ?? '',
    kind: kpi?.kind ?? 'KPI',
    queryKey: kpi?.queryKey ?? 'COMPLIANCE_OVERALL',
    unit: kpi?.unit ?? 'percent',
    green: kpi?.greenThreshold?.toString() ?? '',
    red: kpi?.redThreshold?.toString() ?? '',
    higherIsBetter: kpi?.higherIsBetter ?? true,
    description: kpi?.description ?? '',
  });
  const set = (k: keyof typeof f, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));
  const m = useMutation({
    mutationFn: () => {
      const body = {
        name: f.name,
        kind: f.kind,
        queryKey: f.queryKey,
        unit: f.unit,
        greenThreshold: f.green === '' ? null : Number(f.green),
        redThreshold: f.red === '' ? null : Number(f.red),
        higherIsBetter: f.higherIsBetter,
        description: f.description || null,
      };
      return kpi
        ? orgApi(`/organizations/${orgId}/kpi-definitions/${kpi.id}`, { method: 'PATCH', body })
        : orgApi(`/organizations/${orgId}/kpi-definitions`, {
            method: 'POST',
            body: { ...body, code: f.code },
          });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['kpis', orgId] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={kpi ? `Editar ${kpi.name}` : 'Novo KPI personalizado'}
        description="Calculado pela plataforma a partir de uma métrica do catálogo (sem SQL livre)."
      >
        <form
          className="grid grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          {!kpi && (
            <div className="col-span-2">
              <Field label="Código" htmlFor="k-code" hint="Maiúsculas, ex.: ISO_IMPLEMENTED_TARGET">
                <Input
                  id="k-code"
                  value={f.code}
                  onChange={(e) => set('code', e.target.value.toUpperCase())}
                  required
                  pattern="[A-Z][A-Z0-9_]{2,49}"
                />
              </Field>
            </div>
          )}
          <div className="col-span-2">
            <Field label="Nome" htmlFor="k-name">
              <Input
                id="k-name"
                value={f.name}
                onChange={(e) => set('name', e.target.value)}
                required
                minLength={3}
              />
            </Field>
          </div>
          <Field label="Tipo" htmlFor="k-kind">
            <Select id="k-kind" value={f.kind} onChange={(e) => set('kind', e.target.value)}>
              <option value="KPI">KPI</option>
              <option value="KRI">KRI</option>
            </Select>
          </Field>
          <Field label="Unidade" htmlFor="k-unit">
            <Select id="k-unit" value={f.unit} onChange={(e) => set('unit', e.target.value)}>
              <option value="percent">Percentagem</option>
              <option value="count">Contagem</option>
              <option value="hours">Horas</option>
              <option value="rating">Rating (0–850)</option>
              <option value="score10">Pontuação (0–10)</option>
            </Select>
          </Field>
          <div className="col-span-2">
            <Field label="Métrica" htmlFor="k-q">
              <Select id="k-q" value={f.queryKey} onChange={(e) => set('queryKey', e.target.value)}>
                {defs.data?.queryKeys.map((q) => (
                  <option key={q.key} value={q.key}>
                    {q.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Limiar verde" htmlFor="k-g">
            <Input
              id="k-g"
              type="number"
              step="any"
              value={f.green}
              onChange={(e) => set('green', e.target.value)}
            />
          </Field>
          <Field label="Limiar vermelho" htmlFor="k-r">
            <Input
              id="k-r"
              type="number"
              step="any"
              value={f.red}
              onChange={(e) => set('red', e.target.value)}
            />
          </Field>
          <label className="col-span-2 flex items-center gap-2 text-sm text-fg">
            <input
              type="checkbox"
              checked={f.higherIsBetter}
              onChange={(e) => set('higherIsBetter', e.target.checked)}
            />
            Mais é melhor
          </label>
          <div className="col-span-2">
            <Field label="Descrição" htmlFor="k-d">
              <Input id="k-d" value={f.description} onChange={(e) => set('description', e.target.value)} />
            </Field>
          </div>
          <div className="col-span-2">
            <ErrorText>{m.error?.message}</ErrorText>
          </div>
          <div className="col-span-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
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

function Definitions({ orgId, canManage }: { orgId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Definition | 'new' | null>(null);
  const [, setParams] = useSearchParams();
  const templates = useQuery({
    queryKey: ['report-templates', orgId],
    queryFn: () => orgApi<Template[]>(`/organizations/${orgId}/report-templates`),
  });
  const list = useQuery({
    queryKey: ['report-definitions', orgId],
    queryFn: () => orgApi<Definition[]>(`/organizations/${orgId}/report-definitions`),
  });
  const run = useMutation({
    mutationFn: (id: string) =>
      orgApi(`/organizations/${orgId}/report-definitions/${id}/run`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['report-runs', orgId] });
      setParams({ tab: 'runs' }, { replace: true });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      orgApi(`/organizations/${orgId}/report-definitions/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['report-definitions', orgId] }),
  });
  const label = (code: string) => templates.data?.find((t) => t.code === code)?.label ?? code;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Modelos de relatório</CardTitle>
        {canManage && (
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus /> Novo relatório
          </Button>
        )}
      </CardHeader>
      <ErrorText>{(list.error ?? run.error ?? remove.error)?.message}</ErrorText>
      {list.isLoading && <Spinner className="mx-auto my-10 block" />}
      {list.data?.length === 0 && (
        <EmptyState icon={FileBarChart} title="Sem relatórios configurados">
          Crie um relatório a partir dos modelos (administração, NIS2, SOC 2, privacidade, fornecedores,
          rating, ransomware) e agende-o.
        </EmptyState>
      )}
      <ul className="divide-y divide-border">
        {list.data?.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-4 px-5 py-3 text-sm">
            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-fg">{d.name}</span>
                <Badge>{d.outputFormat}</Badge>
                {d.schedule ? (
                  <Badge tone="primary">
                    <CalendarClock className="size-3" /> {SCHEDULE_LABELS[d.schedule]}
                  </Badge>
                ) : (
                  <Badge>A pedido</Badge>
                )}
                {!d.isActive && <Badge tone="warning">Inativo</Badge>}
              </div>
              <div className="text-xs text-fg-muted">
                {label(d.templateCode)}
                {d.parameters.frameworkCode && ` · ${d.parameters.frameworkCode}`}
                {d.nextRunAt && d.isActive && ` · próxima ${fmtDateTime(d.nextRunAt)}`}
                {d.lastRunAt && ` · última ${fmtDateTime(d.lastRunAt)}`}
                {` · ${d.recipients.length} destinatário${d.recipients.length === 1 ? '' : 's'}`}
                {d.createdBy && ` · por ${d.createdBy}`}
              </div>
            </div>
            {canManage && (
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={run.isPending && run.variables === d.id}
                  onClick={() => run.mutate(d.id)}
                >
                  <Play /> Gerar agora
                </Button>
                <Button size="icon" variant="ghost" aria-label="Editar" onClick={() => setEditing(d)}>
                  <Pencil />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Remover"
                  onClick={() => confirm(`Remover ${d.name}?`) && remove.mutate(d.id)}
                >
                  <Trash2 />
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing && templates.data && (
        <DefinitionDialog
          orgId={orgId}
          def={editing === 'new' ? null : editing}
          templates={templates.data}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  );
}

function DefinitionDialog({
  orgId,
  def,
  templates,
  onClose,
}: {
  orgId: string;
  def: Definition | null;
  templates: Template[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const people = usePeople(orgId);
  const catalog = useQuery({
    queryKey: ['fw-catalog'],
    queryFn: () => api<CatalogFramework[]>('/frameworks', { tenant: false }),
    staleTime: 600_000,
  });
  const allowed = templates.filter((t) => t.allowed);
  const [code, setCode] = useState(def?.templateCode ?? allowed[0]?.code ?? '');
  const tpl = templates.find((t) => t.code === code);
  const [name, setName] = useState(def?.name ?? '');
  const [format, setFormat] = useState<string>(def?.outputFormat ?? 'PDF');
  const [schedule, setSchedule] = useState<string>(def?.schedule ?? '');
  const [fw, setFw] = useState(def?.parameters.frameworkCode ?? '');
  const [view, setView] = useState(def?.parameters.view ?? 'entity');
  const [recipients, setRecipients] = useState<string[]>(def?.recipients ?? []);
  const [active, setActive] = useState(def?.isActive ?? true);
  const m = useMutation({
    mutationFn: () => {
      const parameters: Record<string, string> = {};
      if (tpl?.needsFramework && fw) parameters.frameworkCode = fw;
      if (code === 'DASHBOARD_SNAPSHOT') parameters.view = view;
      const body = {
        name,
        parameters,
        outputFormat: format,
        schedule: schedule || null,
        recipients,
        isActive: active,
      };
      return def
        ? orgApi(`/organizations/${orgId}/report-definitions/${def.id}`, { method: 'PATCH', body })
        : orgApi(`/organizations/${orgId}/report-definitions`, {
            method: 'POST',
            body: { ...body, templateCode: code },
          });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['report-definitions', orgId] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={def ? 'Editar relatório' : 'Novo relatório'} className="w-[min(92vw,36rem)]">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Modelo" htmlFor="d-tpl" hint={tpl ? `Público: ${tpl.audience}` : undefined}>
            <Select
              id="d-tpl"
              value={code}
              disabled={!!def}
              onChange={(e) => {
                setCode(e.target.value);
                const t = templates.find((x) => x.code === e.target.value);
                if (t && !t.formats.includes(format as 'PDF')) setFormat(t.formats[0]!);
              }}
            >
              {(def ? templates : allowed).map((t) => (
                <option key={t.code} value={t.code}>
                  {t.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Nome" htmlFor="d-name">
            <Input
              id="d-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={3}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Formato" htmlFor="d-fmt">
              <Select id="d-fmt" value={format} onChange={(e) => setFormat(e.target.value)}>
                {tpl?.formats.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Agendamento" htmlFor="d-sched" hint="Gerado às 06:00 UTC">
              <Select id="d-sched" value={schedule} onChange={(e) => setSchedule(e.target.value)}>
                <option value="">Só a pedido</option>
                {Object.entries(SCHEDULE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {tpl?.needsFramework && (
            <Field label="Referencial" htmlFor="d-fw">
              <Select id="d-fw" value={fw} onChange={(e) => setFw(e.target.value)} required>
                <option value="">Escolha…</option>
                {catalog.data?.map((f) => (
                  <option key={f.code} value={f.code}>
                    {f.shortName}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {code === 'DASHBOARD_SNAPSHOT' && (
            <Field label="Vista" htmlFor="d-view">
              <Select id="d-view" value={view} onChange={(e) => setView(e.target.value as 'entity')}>
                <option value="entity">Entidade</option>
                <option value="group">Consolidado do grupo</option>
              </Select>
            </Field>
          )}
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-fg">
              Destinatários (notificados quando fica pronto)
            </legend>
            <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-border p-2">
              {people.data?.map((p) => (
                <label key={p.id} className="flex items-center gap-2 text-sm text-fg">
                  <input
                    type="checkbox"
                    checked={recipients.includes(p.id)}
                    onChange={(e) =>
                      setRecipients((r) => (e.target.checked ? [...r, p.id] : r.filter((x) => x !== p.id)))
                    }
                  />
                  {p.fullName} <span className="text-xs text-fg-muted">{p.email}</span>
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-fg-muted">
              Só recebem quem tem permissão para o modelo; os restantes são ignorados.
            </p>
          </fieldset>
          <label className="flex items-center gap-2 text-sm text-fg">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Ativo
          </label>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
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

function Runs({ orgId }: { orgId: string }) {
  const [dlErr, setDlErr] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['report-runs', orgId],
    queryFn: () => orgApi<Run[]>(`/organizations/${orgId}/report-runs`),
    refetchInterval: (s) =>
      s.state.data?.some((r) => r.status === 'QUEUED' || r.status === 'RUNNING') ? 2000 : false,
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Execuções</CardTitle>
        <span className="text-xs text-fg-muted">
          Ficheiros guardados com hash SHA-256 (cadeia de custódia)
        </span>
      </CardHeader>
      <ErrorText>{(q.error?.message ?? dlErr) || undefined}</ErrorText>
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      {q.data?.length === 0 && <EmptyState icon={FileBarChart} title="Sem relatórios gerados" />}
      {!!q.data?.length && (
        <table className="w-full text-sm">
          <thead className="border-b border-border text-left text-xs text-fg-secondary">
            <tr>
              <th className="px-5 py-2 font-medium">Relatório</th>
              <th className="px-3 py-2 font-medium">Pedido</th>
              <th className="px-3 py-2 font-medium">Estado</th>
              <th className="px-3 py-2 font-medium">SHA-256</th>
              <th className="px-5 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {q.data.map((r) => {
              const [label, tone] = RUN_STATUS[r.status] ?? [r.status, 'neutral'];
              return (
                <tr key={r.id}>
                  <td className="px-5 py-2.5">
                    <div className="text-fg">{r.title}</div>
                    <div className="text-xs text-fg-muted">
                      {r.outputFormat}
                      {r.sizeBytes != null &&
                        ` · ${(r.sizeBytes / 1024).toLocaleString('pt-PT', { maximumFractionDigits: 0 })} KB`}
                      {r.dataAsOf && ` · dados de ${fmtDateTime(r.dataAsOf)}`}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-fg-secondary">
                    {fmtDateTime(r.createdAt)}
                    <div className="text-fg-muted">{r.requestedBy ?? 'agendamento'}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge tone={tone}>{label}</Badge>
                    {r.error && <div className="mt-1 max-w-56 text-xs text-critical">{r.error}</div>}
                  </td>
                  <td
                    className="px-3 py-2.5 font-mono text-[11px] text-fg-muted"
                    title={r.sha256 ?? undefined}
                  >
                    {r.sha256 ? `${r.sha256.slice(0, 16)}…` : '—'}
                  </td>
                  <td className="px-5 py-2.5 text-right">
                    {r.status === 'COMPLETED' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          download(
                            `/organizations/${orgId}/report-runs/${r.id}/download`,
                            `${r.title ?? 'relatorio'}.${(r.outputFormat ?? 'pdf').toLowerCase()}`,
                          ).catch((e: Error) => setDlErr(e.message))
                        }
                      >
                        <Download /> Descarregar
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function Settings({ orgId }: { orgId: string }) {
  const qc = useQueryClient();
  const { data: perms } = usePermissions();
  const canReports = !!perms?.permissions['reports.manage']?.scopes.some((s) => MANAGE_SCOPES.includes(s));
  const canQuant = !!perms?.permissions['riskquant.manage']?.scopes.some((s) => MANAGE_SCOPES.includes(s));
  const q = useQuery({
    queryKey: ['reporting-settings', orgId],
    queryFn: () =>
      orgApi<{ complianceTarget: number; lossToleranceEur: number | null }>(
        `/organizations/${orgId}/reporting-settings`,
      ),
  });
  const [target, setTarget] = useState<string | null>(null);
  const [tolerance, setTolerance] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => {
      const body: Record<string, number | null> = {};
      if (target !== null) body.complianceTarget = Number(target);
      if (tolerance !== null && canQuant) body.lossToleranceEur = tolerance === '' ? null : Number(tolerance);
      return orgApi(`/organizations/${orgId}/reporting-settings`, { method: 'PATCH', body });
    },
    onSuccess: () => {
      setTarget(null);
      setTolerance(null);
      void qc.invalidateQueries({ queryKey: ['reporting-settings', orgId] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['dashboard-group'] });
    },
  });
  if (q.isLoading) return <Spinner className="mx-auto my-10 block" />;
  const editable = canReports || canQuant;
  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>Metas da entidade</CardTitle>
        <Gauge className="size-4 text-fg-muted" />
      </CardHeader>
      <CardBody>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field
            label="Meta mínima de cumprimento (%)"
            htmlFor="s-target"
            hint="Linha tracejada nos dashboards e heatmaps do grupo."
          >
            <Input
              id="s-target"
              type="number"
              min={0}
              max={100}
              disabled={!editable}
              value={target ?? String(q.data?.complianceTarget ?? '')}
              onChange={(e) => setTarget(e.target.value)}
            />
          </Field>
          <Field
            label="Tolerância a perdas (€)"
            htmlFor="s-tol"
            hint="Perda provável acima deste valor fica a vermelho na quantificação (C8). Sem valor, herda da entidade-mãe."
          >
            <Input
              id="s-tol"
              type="number"
              min={0}
              step={1000}
              disabled={!canQuant}
              value={tolerance ?? (q.data?.lossToleranceEur == null ? '' : String(q.data.lossToleranceEur))}
              onChange={(e) => setTolerance(e.target.value)}
            />
          </Field>
          <ErrorText>{(q.error ?? m.error)?.message}</ErrorText>
          {editable && (
            <Button type="submit" loading={m.isPending} disabled={target === null && tolerance === null}>
              Guardar
            </Button>
          )}
        </form>
      </CardBody>
    </Card>
  );
}
