import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Copy,
  Globe,
  KeyRound,
  ListPlus,
  Plus,
  Radar,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { EChart, axisStyle, baseOption, fmtMonth, useChartTheme } from '../../components/charts/EChart';
import { SecurityRating, SeverityCounters, SeverityTrend } from '../../components/charts/security';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input, Select } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { Tabs } from '../../components/ui/tabs';
import { useActiveOrg, usePermissions } from '../../hooks/useMe';
import { fmtDateTime, MANAGE_SCOPES, orgApi } from '../../lib/org-api';
import { cn } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import {
  FACTOR_LABELS,
  FINDING_SEVERITY_LABELS,
  LEVEL_TEXT,
  levelOfRating,
  lk,
  SEVERITIES,
  SEVERITY_BG,
  type Factor,
  type FindingSeverity,
  type Rating,
} from './types';

type Tab = 'overview' | 'findings' | 'assets' | 'connectors';
type FindingStatus = 'OPEN' | 'ACCEPTED' | 'RESOLVED' | 'FALSE_POSITIVE';
const STATUS_LABELS: Record<FindingStatus, string> = {
  OPEN: 'Em aberto',
  ACCEPTED: 'Risco aceite',
  RESOLVED: 'Resolvido',
  FALSE_POSITIVE: 'Falso positivo',
};
const STATUS_TONES = {
  OPEN: 'critical',
  ACCEPTED: 'warning',
  RESOLVED: 'success',
  FALSE_POSITIVE: 'neutral',
} as const;
const ASSET_TYPES = {
  DOMAIN: 'Domínio',
  SUBDOMAIN: 'Subdomínio',
  WEB_APP: 'Aplicação web',
  IP: 'Endereço IP',
} as const;

interface Summary {
  rating: Rating;
  severityTrend: ({ month: string } & Record<FindingSeverity, number>)[];
  ratingTrend: ({ month: string } & Record<string, number | null>)[];
  lastFindingAt: string | null;
  sources: string[];
}
interface Finding {
  id: string;
  factor: Factor;
  severity: FindingSeverity;
  source: string;
  checkCode: string;
  title: string;
  details: Record<string, unknown> | null;
  recommendation: string | null;
  status: FindingStatus;
  statusReason: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
  assetId: string | null;
  asset: string | null;
  controlCode: string | null;
  controlTitle: string | null;
  statusChangedBy: string | null;
  hasTask: boolean;
}
interface Asset {
  id: string;
  assetType: keyof typeof ASSET_TYPES;
  value: string;
  vendorId: string | null;
  vendorName: string | null;
  ownershipVerifiedAt: string | null;
  activeScanAuthorized: boolean;
  isActive: boolean;
  notes: string | null;
  lastScanAt: string | null;
  lastScanError: string | null;
  openFindings: number;
  challenge: { name: string; value: string } | null;
}
interface Connector {
  id: string;
  name: string;
  sourceCode: string;
  defaultFactor: Factor | null;
  tokenPrefix: string;
  isActive: boolean;
  expiresAt: string;
  lastReceivedAt: string | null;
  receivedCount: number;
  createdBy: string | null;
}

/** Superfície de ataque externa (secção 4.12): rating 0–850, problemas, ativos verificados e conectores. */
export function ExposurePage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const { data: perms } = usePermissions();
  const p = perms?.permissions['exposure.manage'];
  const canManage = !!p?.scopes.some((s) => MANAGE_SCOPES.includes(s));
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab | null) ?? (params.get('severity') ? 'findings' : 'overview');

  if (perms && !p?.read)
    return (
      <Card>
        <EmptyState icon={Radar} title="Sem acesso à superfície de ataque" />
      </Card>
    );
  return (
    <div className="space-y-6">
      <PageHeader
        title="Superfície de ataque"
        subtitle={`${org?.name ?? ''} · Verificações passivas a ativos com controlo provado e resultados de conectores autorizados.`}
      />
      <Tabs
        tabs={[
          { id: 'overview', label: 'Visão geral' },
          { id: 'findings', label: 'Problemas' },
          { id: 'assets', label: 'Ativos externos' },
          { id: 'connectors', label: 'Conectores', show: canManage },
        ]}
        active={tab}
        onChange={(t) => setParams({ tab: t }, { replace: true })}
      />
      {orgId && tab === 'overview' && <Overview orgId={orgId} />}
      {orgId && tab === 'findings' && (
        <Findings orgId={orgId} canManage={canManage} initialSeverity={params.get('severity')} />
      )}
      {orgId && tab === 'assets' && <Assets orgId={orgId} canManage={canManage} />}
      {orgId && tab === 'connectors' && canManage && <Connectors orgId={orgId} />}
    </div>
  );
}

function Overview({ orgId }: { orgId: string }) {
  const q = useQuery({
    queryKey: ['exposure-summary', orgId],
    queryFn: () => orgApi<Summary>(`/organizations/${orgId}/exposure/summary`),
  });
  if (q.isLoading) return <Spinner className="mx-auto my-16 block" />;
  if (q.error) return <ErrorText>{q.error.message}</ErrorText>;
  const d = q.data!;
  if (!d.rating.assets && !d.sources.length)
    return (
      <Card>
        <EmptyState
          icon={Globe}
          title="Sem ativos externos"
          action={
            <Button asChild>
              <Link to="/exposure?tab=assets">Registar domínios</Link>
            </Button>
          }
        >
          Registe os domínios e aplicações web da entidade e prove o controlo com um registo DNS TXT. A
          plataforma faz apenas verificações passivas (DNS, certificados, cabeçalhos HTTP).
        </EmptyState>
      </Card>
    );
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Rating de segurança externa</CardTitle>
          <span className="text-xs text-fg-muted">
            Fontes:{' '}
            {d.sources
              .map((s) => (s === 'INTERNAL_PASSIVE' ? 'verificação passiva interna' : s))
              .join(', ') || '—'}
          </span>
        </CardHeader>
        <CardBody>
          <SecurityRating rating={d.rating} />
        </CardBody>
      </Card>
      <SeverityCounters counts={d.rating.bySeverity} to={(s) => `/exposure?tab=findings&severity=${s}`} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Problemas em aberto por mês</CardTitle>
          </CardHeader>
          <CardBody>
            <SeverityTrend data={d.severityTrend} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Evolução do rating por fator</CardTitle>
          </CardHeader>
          <CardBody>
            <RatingTrend data={d.ratingTrend} />
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Problemas com maior impacto no rating</CardTitle>
          <Button size="sm" variant="ghost" asChild>
            <Link to="/exposure?tab=findings">Ver todos</Link>
          </Button>
        </CardHeader>
        <ul className="divide-y divide-border">
          {d.rating.topIssues.map((i) => (
            <li key={i.id} className="flex items-start gap-3 px-5 py-3 text-sm">
              <span
                className={cn('mt-1.5 size-2 shrink-0 rounded-full', SEVERITY_BG[i.severity])}
                aria-hidden
              />
              <div className="flex-1">
                <div className="text-fg">
                  {i.title}{' '}
                  <span className="text-xs text-fg-muted">
                    · {FACTOR_LABELS[i.factor]}
                    {i.asset && ` · ${i.asset}`}
                  </span>
                </div>
                {i.recommendation && <div className="text-xs text-fg-secondary">{i.recommendation}</div>}
              </div>
              <Badge tone="neutral">−{i.penalty} pts</Badge>
            </li>
          ))}
          {!d.rating.topIssues.length && (
            <li className="px-5 py-6 text-center text-sm text-fg-muted">Sem problemas em aberto.</li>
          )}
        </ul>
      </Card>
    </div>
  );
}

const FACTORS: Factor[] = ['DARK_WEB', 'DNS', 'SSL_TLS', 'NETWORK', 'WEB_APP'];

/** Evolução do rating global (linha) e mini-linhas por fator na cor do nível atual ("Finding Insights", C6). */
function RatingTrend({ data }: { data: Summary['ratingTrend'] }) {
  const t = useChartTheme();
  const line = (key: string, color: string, mini: boolean) => {
    const ax = axisStyle(t);
    return {
      ...baseOption(t),
      grid: mini ? { left: 2, right: 6, top: 6, bottom: 2 } : { left: 40, right: 16, top: 12, bottom: 24 },
      tooltip: { ...baseOption(t).tooltip, trigger: 'axis' },
      xAxis: {
        type: 'category',
        show: !mini,
        data: data.map((d) => fmtMonth(d.month)),
        ...ax,
        splitLine: { show: false },
      },
      yAxis: {
        type: 'value',
        show: !mini,
        min: mini ? undefined : 0,
        max: mini ? undefined : 850,
        interval: 200,
        scale: mini,
        ...ax,
      },
      series: [
        {
          name: key === 'OVERALL' ? 'Global' : FACTOR_LABELS[key as Factor],
          type: 'line',
          data: data.map((d, i) => ({
            value: d[key],
            symbolSize: i === data.length - 1 ? (mini ? 6 : 9) : 0,
          })),
          connectNulls: true,
          symbol: 'circle',
          lineStyle: { width: 2, color },
          itemStyle: { color, borderColor: t.surface, borderWidth: 2 },
          areaStyle: mini ? undefined : { color, opacity: 0.08 },
        },
      ],
    };
  };
  const last = data[data.length - 1];
  const { overall, minis } = useMemo(
    () => ({
      overall: line('OVERALL', t.primary, false),
      minis: Object.fromEntries(
        FACTORS.map((f) => [
          f,
          line(f, t.level[lk(levelOfRating((last?.[f] as number | null) ?? null)) as '1'], true),
        ]),
      ),
    }),
    [t, data], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return (
    <div className="space-y-3">
      <EChart option={overall} height={170} ariaLabel="Evolução do rating externo global" />
      <div className="grid grid-cols-5 gap-2">
        {FACTORS.map((f) => {
          const v = (last?.[f] as number | null | undefined) ?? null;
          const lv = levelOfRating(v);
          return (
            <div key={f} className="rounded-md border border-border px-2 pt-1.5">
              <div className="truncate text-[11px] text-fg-secondary">{FACTOR_LABELS[f]}</div>
              <div className={cn('font-mono text-sm font-semibold', LEVEL_TEXT[lk(lv)])}>{v ?? '—'}</div>
              {v !== null && (
                <EChart option={minis[f]!} height={34} ariaLabel={`Evolução do fator ${FACTOR_LABELS[f]}`} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Findings({
  orgId,
  canManage,
  initialSeverity,
}: {
  orgId: string;
  canManage: boolean;
  initialSeverity: string | null;
}) {
  const qc = useQueryClient();
  const { data: perms } = usePermissions();
  const canAct = canManage || !!perms?.permissions['exposure.manage']?.scopes.includes('ASSIGNED');
  const [status, setStatus] = useState<FindingStatus | 'ALL'>('OPEN');
  const [severity, setSeverity] = useState(initialSeverity ?? '');
  const [factor, setFactor] = useState('');
  const [changing, setChanging] = useState<{ f: Finding; to: FindingStatus } | null>(null);
  const qs = new URLSearchParams({ status });
  if (severity) qs.set('severity', severity);
  if (factor) qs.set('factor', factor);
  const list = useQuery({
    queryKey: ['security-findings', orgId, qs.toString()],
    queryFn: () => orgApi<Finding[]>(`/organizations/${orgId}/security-findings?${qs}`),
  });
  const task = useMutation({
    mutationFn: (id: string) =>
      orgApi<{ id: string }>(`/organizations/${orgId}/security-findings/${id}/task`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['security-findings', orgId] }),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Problemas de segurança</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Select
            aria-label="Estado"
            className="h-8 w-36 text-xs"
            value={status}
            onChange={(e) => setStatus(e.target.value as FindingStatus)}
          >
            <option value="ALL">Todos os estados</option>
            {Object.entries(STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Severidade"
            className="h-8 w-36 text-xs"
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
          >
            <option value="">Todas as severidades</option>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {FINDING_SEVERITY_LABELS[s]}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Fator"
            className="h-8 w-36 text-xs"
            value={factor}
            onChange={(e) => setFactor(e.target.value)}
          >
            <option value="">Todos os fatores</option>
            {FACTORS.map((f) => (
              <option key={f} value={f}>
                {FACTOR_LABELS[f]}
              </option>
            ))}
          </Select>
        </div>
      </CardHeader>
      {list.isLoading && <Spinner className="mx-auto my-10 block" />}
      <ErrorText>{(list.error ?? task.error)?.message}</ErrorText>
      {list.data?.length === 0 && (
        <EmptyState icon={ShieldCheck} title="Sem problemas com estes filtros">
          Os problemas chegam das verificações passivas diárias e dos conectores autorizados.
        </EmptyState>
      )}
      {!!list.data?.length && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-fg-secondary">
              <tr>
                <th className="px-5 py-2 font-medium">Severidade</th>
                <th className="px-3 py-2 font-medium">Problema</th>
                <th className="px-3 py-2 font-medium">Ativo / fonte</th>
                <th className="px-3 py-2 font-medium">Detetado</th>
                <th className="px-3 py-2 font-medium">Estado</th>
                <th className="px-5 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {list.data.map((f) => (
                <tr key={f.id} className="align-top">
                  <td className="px-5 py-3">
                    <span className="flex items-center gap-1.5">
                      <span className={cn('size-2 rounded-full', SEVERITY_BG[f.severity])} aria-hidden />
                      {FINDING_SEVERITY_LABELS[f.severity]}
                    </span>
                  </td>
                  <td className="max-w-md px-3 py-3">
                    <div className="text-fg">{f.title}</div>
                    <div className="text-xs text-fg-muted">
                      {FACTOR_LABELS[f.factor]} · <span className="font-mono">{f.checkCode}</span>
                      {f.controlCode && ` · ${f.controlCode} ${f.controlTitle ?? ''}`}
                    </div>
                    {f.recommendation && (
                      <div className="mt-1 text-xs text-fg-secondary">{f.recommendation}</div>
                    )}
                    {f.statusReason && (
                      <div className="mt-1 text-xs text-fg-secondary italic">
                        Justificação: {f.statusReason}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs">
                    <div className="text-fg">{f.asset ?? '—'}</div>
                    <div className="text-fg-muted">
                      {f.source === 'INTERNAL_PASSIVE' ? 'verificação passiva' : f.source}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-xs text-fg-secondary">
                    {new Date(f.firstSeenAt).toLocaleDateString('pt-PT')}
                    <div className="text-fg-muted">
                      visto {new Date(f.lastSeenAt).toLocaleDateString('pt-PT')}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <Badge tone={STATUS_TONES[f.status]}>{STATUS_LABELS[f.status]}</Badge>
                  </td>
                  <td className="px-5 py-3">
                    {canAct && (
                      <div className="flex flex-wrap justify-end gap-1">
                        {f.status === 'OPEN' ? (
                          <>
                            {canManage && !f.hasTask && (
                              <Button
                                size="sm"
                                variant="secondary"
                                loading={task.isPending && task.variables === f.id}
                                onClick={() => task.mutate(f.id)}
                              >
                                <ListPlus /> Tarefa
                              </Button>
                            )}
                            {f.hasTask && <Badge tone="primary">Com tarefa</Badge>}
                            <Select
                              aria-label="Alterar estado"
                              className="h-8 w-32 text-xs"
                              value=""
                              onChange={(e) =>
                                e.target.value && setChanging({ f, to: e.target.value as FindingStatus })
                              }
                            >
                              <option value="">Tratar…</option>
                              <option value="RESOLVED">Resolvido</option>
                              <option value="ACCEPTED">Aceitar risco</option>
                              <option value="FALSE_POSITIVE">Falso positivo</option>
                            </Select>
                          </>
                        ) : (
                          <Button size="sm" variant="ghost" onClick={() => setChanging({ f, to: 'OPEN' })}>
                            Reabrir
                          </Button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {changing && (
        <StatusDialog orgId={orgId} finding={changing.f} to={changing.to} onClose={() => setChanging(null)} />
      )}
    </Card>
  );
}

function StatusDialog({
  orgId,
  finding,
  to,
  onClose,
}: {
  orgId: string;
  finding: Finding;
  to: FindingStatus;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const needsReason = to === 'ACCEPTED' || to === 'FALSE_POSITIVE';
  const m = useMutation({
    mutationFn: () =>
      orgApi(`/organizations/${orgId}/security-findings/${finding.id}`, {
        method: 'PATCH',
        body: { status: to, reason: reason || null },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['security-findings', orgId] });
      void qc.invalidateQueries({ queryKey: ['exposure-summary', orgId] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`${STATUS_LABELS[to]}: ${finding.title}`}
        description={needsReason ? 'A justificação fica no trilho de auditoria.' : undefined}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label={needsReason ? 'Justificação (obrigatória)' : 'Notas (opcional)'} htmlFor="reason">
            <textarea
              id="reason"
              className="min-h-24 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required={needsReason}
              minLength={needsReason ? 5 : undefined}
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={m.isPending}>
              Confirmar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Copyable({ value }: { value: string }) {
  const [ok, setOk] = useState(false);
  return (
    <span className="inline-flex items-center gap-1">
      <code className="rounded bg-muted px-1.5 py-0.5 text-xs break-all">{value}</code>
      <button
        type="button"
        className="rounded p-1 text-fg-muted hover:bg-muted"
        aria-label="Copiar"
        onClick={() => {
          void navigator.clipboard?.writeText(value);
          setOk(true);
          setTimeout(() => setOk(false), 1500);
        }}
      >
        {ok ? <CheckCircle2 className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      </button>
    </span>
  );
}

function Assets({ orgId, canManage }: { orgId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['external-assets', orgId],
    queryFn: () => orgApi<Asset[]>(`/organizations/${orgId}/external-assets?includeVendors=true`),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['external-assets', orgId] });
  const verify = useMutation({
    mutationFn: (id: string) =>
      orgApi(`/organizations/${orgId}/external-assets/${id}/verify`, { method: 'POST' }),
    onSuccess: () => {
      setMsg('Controlo verificado.');
      void refresh();
    },
  });
  const scan = useMutation({
    mutationFn: (id: string) =>
      orgApi(`/organizations/${orgId}/external-assets/${id}/scan`, { method: 'POST' }),
    onSuccess: () => setMsg('Verificação passiva em fila: os resultados aparecem em alguns segundos.'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => orgApi(`/organizations/${orgId}/external-assets/${id}`, { method: 'DELETE' }),
    onSuccess: () => void refresh(),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Ativos externos</CardTitle>
        {canManage && (
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus /> Registar ativo
          </Button>
        )}
      </CardHeader>
      {msg && <p className="mx-5 mt-3 rounded-md bg-success-soft px-3 py-2 text-sm text-success">{msg}</p>}
      <ErrorText>{(list.error ?? verify.error ?? scan.error ?? remove.error)?.message}</ErrorText>
      {list.isLoading && <Spinner className="mx-auto my-10 block" />}
      {list.data?.length === 0 && (
        <EmptyState icon={Globe} title="Sem ativos registados">
          Registe domínios, subdomínios e aplicações web. Para analisar, publique o registo DNS TXT indicado
          para provar o controlo.
        </EmptyState>
      )}
      <ul className="divide-y divide-border">
        {list.data?.map((a) => (
          <li key={a.id} className="flex flex-wrap items-start gap-4 px-5 py-3 text-sm">
            <div className="min-w-64 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-fg">{a.value}</span>
                <Badge>{ASSET_TYPES[a.assetType]}</Badge>
                {a.vendorName && <Badge tone="accent">Fornecedor: {a.vendorName}</Badge>}
                {a.ownershipVerifiedAt ? (
                  <Badge tone="success">Controlo verificado</Badge>
                ) : (
                  <Badge tone="warning">Por verificar</Badge>
                )}
                {!a.isActive && <Badge>Inativo</Badge>}
              </div>
              {a.notes && <div className="mt-0.5 text-xs text-fg-secondary">{a.notes}</div>}
              {!a.ownershipVerifiedAt && a.challenge && (
                <div className="mt-2 space-y-1 rounded-md bg-muted px-3 py-2 text-xs text-fg-secondary">
                  <div>Publique este registo DNS TXT e carregue em “Verificar”:</div>
                  <div>
                    Nome: <Copyable value={a.challenge.name} />
                  </div>
                  <div>
                    Valor: <Copyable value={a.challenge.value} />
                  </div>
                </div>
              )}
              {!a.ownershipVerifiedAt && a.assetType === 'IP' && (
                <div className="mt-1 text-xs text-fg-secondary">
                  Endereços IP exigem a autorização escrita registada como evidência e só recebem resultados
                  de conectores.
                </div>
              )}
              <div className="mt-1 text-xs text-fg-muted">
                {a.lastScanAt ? `Última verificação ${fmtDateTime(a.lastScanAt)}` : 'Nunca verificado'}
                {a.lastScanError && <span className="text-critical"> · {a.lastScanError}</span>}
                {` · ${a.openFindings} problema${a.openFindings === 1 ? '' : 's'} em aberto`}
              </div>
            </div>
            {canManage && (
              <div className="flex gap-1">
                {!a.ownershipVerifiedAt && !a.vendorId && (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={verify.isPending && verify.variables === a.id}
                    onClick={() => verify.mutate(a.id)}
                  >
                    <ShieldCheck /> Verificar
                  </Button>
                )}
                {(a.ownershipVerifiedAt || a.vendorId) && a.assetType !== 'IP' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={scan.isPending && scan.variables === a.id}
                    onClick={() => scan.mutate(a.id)}
                  >
                    <Radar /> Analisar agora
                  </Button>
                )}
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Remover"
                  onClick={() =>
                    confirm(`Remover ${a.value}? Os problemas associados também são removidos.`) &&
                    remove.mutate(a.id)
                  }
                >
                  <Trash2 />
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {adding && <AssetDialog orgId={orgId} onClose={() => setAdding(false)} />}
    </Card>
  );
}

function AssetDialog({ orgId, onClose }: { orgId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [type, setType] = useState<keyof typeof ASSET_TYPES>('DOMAIN');
  const [value, setValue] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [notes, setNotes] = useState('');
  const [evidenceId, setEvidenceId] = useState('');
  const vendors = useQuery({
    queryKey: ['vendors', orgId],
    queryFn: () =>
      orgApi<{ id: string; name: string; organizationId: string }[]>(`/organizations/${orgId}/vendors`),
  });
  const evidences = useQuery({
    queryKey: ['evidences', orgId],
    queryFn: () =>
      orgApi<{ id: string; title: string; status: string }[]>(`/organizations/${orgId}/evidences`),
    enabled: type === 'IP',
  });
  const m = useMutation({
    mutationFn: () =>
      orgApi<{ id: string; challenge: { name: string; value: string } | null }>(
        `/organizations/${orgId}/external-assets`,
        {
          method: 'POST',
          body: {
            assetType: type,
            value,
            vendorId: vendorId || null,
            notes: notes || null,
            activeScanAuthorized: type === 'IP' && !!evidenceId,
            authorizationEvidenceId: evidenceId || null,
          },
        },
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['external-assets', orgId] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Registar ativo externo"
        description="Só são feitas verificações passivas; nada é analisado sem prova de controlo."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Tipo" htmlFor="a-type">
            <Select id="a-type" value={type} onChange={(e) => setType(e.target.value as 'DOMAIN')}>
              {Object.entries(ASSET_TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Valor"
            htmlFor="a-value"
            hint={
              type === 'WEB_APP'
                ? 'URL completo, ex.: https://portal.exemplo.pt'
                : type === 'IP'
                  ? 'IPv4 ou IPv6'
                  : 'ex.: exemplo.pt'
            }
          >
            <Input id="a-value" value={value} onChange={(e) => setValue(e.target.value)} required />
          </Field>
          <Field
            label="Fornecedor (opcional)"
            htmlFor="a-vendor"
            hint="Ativos de fornecedores recebem só verificações passivas públicas."
          >
            <Select id="a-vendor" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
              <option value="">Da própria entidade</option>
              {vendors.data
                ?.filter((v) => v.organizationId === orgId)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
            </Select>
          </Field>
          {type === 'IP' && (
            <Field label="Evidência da autorização escrita" htmlFor="a-ev">
              <Select id="a-ev" value={evidenceId} onChange={(e) => setEvidenceId(e.target.value)}>
                <option value="">Sem autorização (registo apenas)</option>
                {evidences.data?.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Notas" htmlFor="a-notes">
            <Input id="a-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={m.isPending}>
              Registar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Connectors({ orgId }: { orgId: string }) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['finding-connectors', orgId],
    queryFn: () => orgApi<Connector[]>(`/organizations/${orgId}/finding-connectors`),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['finding-connectors', orgId] });
  const rotate = useMutation({
    mutationFn: (id: string) =>
      orgApi<{ token: string }>(`/organizations/${orgId}/finding-connectors/${id}/rotate`, {
        method: 'POST',
      }),
    onSuccess: (r) => {
      setToken(r.token);
      void refresh();
    },
  });
  const toggle = useMutation({
    mutationFn: (c: Connector) =>
      orgApi(`/organizations/${orgId}/finding-connectors/${c.id}`, {
        method: 'PATCH',
        body: { isActive: !c.isActive },
      }),
    onSuccess: () => void refresh(),
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      orgApi(`/organizations/${orgId}/finding-connectors/${id}`, { method: 'DELETE' }),
    onSuccess: () => void refresh(),
  });
  const endpoint = `${window.location.origin}/api/v1/integrations/webhooks/findings`;
  return (
    <div className="space-y-4">
      {token && (
        <Card className="border-warning">
          <CardBody className="space-y-2 text-sm">
            <p className="font-medium text-fg">Token do conector — mostrado apenas uma vez</p>
            <Copyable value={token} />
            <p className="text-xs text-fg-secondary">
              Guarde-o no cofre de segredos da ferramenta de origem. Só o hash fica na plataforma.
            </p>
            <Button size="sm" variant="secondary" onClick={() => setToken(null)}>
              Já guardei
            </Button>
          </CardBody>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Conectores de entrada</CardTitle>
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus /> Novo conector
          </Button>
        </CardHeader>
        <CardBody className="space-y-1 border-b border-border text-xs text-fg-secondary">
          <p>
            Envie resultados de scanners e serviços de rating com <code>POST</code> para{' '}
            <Copyable value={endpoint} />
          </p>
          <p>
            Cabeçalho <code>Authorization: Bearer vcf_…</code>; corpo{' '}
            <code>
              {'{"findings":[{"severity":"HIGH","checkCode":"CVE-…","title":"…","asset":"exemplo.pt"}]}'}
            </code>{' '}
            (máx. 500 por pedido). Problemas não enviados mantêm-se; use <code>"resolved": true</code> para os
            fechar.
          </p>
        </CardBody>
        <ErrorText>{(list.error ?? rotate.error ?? toggle.error ?? remove.error)?.message}</ErrorText>
        {list.data?.length === 0 && <EmptyState icon={KeyRound} title="Sem conectores" />}
        <ul className="divide-y divide-border">
          {list.data?.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-4 px-5 py-3 text-sm">
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-fg">{c.name}</span>
                  <Badge tone="primary">{c.sourceCode}</Badge>
                  {c.isActive ? <Badge tone="success">Ativo</Badge> : <Badge>Inativo</Badge>}
                  {new Date(c.expiresAt) < new Date() && <Badge tone="critical">Expirado</Badge>}
                </div>
                <div className="text-xs text-fg-muted">
                  Token <span className="font-mono">{c.tokenPrefix}…</span> · expira{' '}
                  {new Date(c.expiresAt).toLocaleDateString('pt-PT')} · {c.receivedCount} receção
                  {c.receivedCount === 1 ? '' : 'ões'}
                  {c.lastReceivedAt && ` · última ${fmtDateTime(c.lastReceivedAt)}`}
                  {c.defaultFactor && ` · fator por omissão ${FACTOR_LABELS[c.defaultFactor]}`}
                </div>
              </div>
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={rotate.isPending && rotate.variables === c.id}
                  onClick={() =>
                    confirm('Gerar um token novo? O atual deixa de funcionar.') && rotate.mutate(c.id)
                  }
                >
                  <RefreshCw /> Rodar token
                </Button>
                <Button size="sm" variant="ghost" onClick={() => toggle.mutate(c)}>
                  {c.isActive ? 'Desativar' : 'Ativar'}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Remover"
                  onClick={() => confirm(`Remover o conector ${c.name}?`) && remove.mutate(c.id)}
                >
                  <Trash2 />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </Card>
      {adding && (
        <ConnectorDialog
          orgId={orgId}
          onClose={() => setAdding(false)}
          onCreated={(t) => {
            setToken(t);
            setAdding(false);
          }}
        />
      )}
    </div>
  );
}

function ConnectorDialog({
  orgId,
  onClose,
  onCreated,
}: {
  orgId: string;
  onClose: () => void;
  onCreated: (token: string) => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [sourceCode, setSourceCode] = useState('');
  const [factor, setFactor] = useState('');
  const [days, setDays] = useState(365);
  const m = useMutation({
    mutationFn: () =>
      orgApi<{ id: string; token: string }>(`/organizations/${orgId}/finding-connectors`, {
        method: 'POST',
        body: { name, sourceCode, defaultFactor: factor || null, expiresInDays: days },
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['finding-connectors', orgId] });
      onCreated(r.token);
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Novo conector de entrada">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Nome" htmlFor="c-name">
            <Input
              id="c-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={3}
            />
          </Field>
          <Field label="Código da origem" htmlFor="c-src" hint="Maiúsculas, ex.: NESSUS, BITSIGHT">
            <Input
              id="c-src"
              value={sourceCode}
              onChange={(e) => setSourceCode(e.target.value.toUpperCase())}
              required
              pattern="[A-Z0-9_]{2,50}"
            />
          </Field>
          <Field label="Fator por omissão" htmlFor="c-factor">
            <Select id="c-factor" value={factor} onChange={(e) => setFactor(e.target.value)}>
              <option value="">Indicado em cada problema</option>
              {FACTORS.map((f) => (
                <option key={f} value={f}>
                  {FACTOR_LABELS[f]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Validade do token (dias)" htmlFor="c-days">
            <Input
              id="c-days"
              type="number"
              min={1}
              max={730}
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={m.isPending}>
              Criar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
