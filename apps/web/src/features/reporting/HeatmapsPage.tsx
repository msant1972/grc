import { useQuery } from '@tanstack/react-query';
import { Grid3x3 } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { DownloadReportButton } from '../../components/charts/tasks';
import { StatusBadge, StrengthBadge } from '../../components/compliance';
import { Badge } from '../../components/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { DrawerContent, Dialog } from '../../components/ui/dialog';
import { Input, Select } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { Tabs } from '../../components/ui/tabs';
import { useActiveOrg, usePermissions } from '../../hooks/useMe';
import { api } from '../../lib/api';
import { orgApi } from '../../lib/org-api';
import { cn } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import type { CatalogFramework, ControlStatus, Level, MappingStrength } from '../frameworks/types';
import { STATUS_LABELS } from '../frameworks/types';
import { PageHeader } from '../placeholder/ComingSoon';
import { LEVEL_BG, lk } from './types';

type View = 'domain-entity' | 'control-status' | 'framework-entity' | 'coverage' | 'domain-time';
const VIEWS: { id: View; label: string; needsFw: boolean; group: boolean; history: boolean }[] = [
  { id: 'domain-entity', label: 'Domínio × Entidade', needsFw: true, group: true, history: true },
  { id: 'framework-entity', label: 'Referencial × Entidade', needsFw: false, group: true, history: true },
  { id: 'control-status', label: 'Controlo × Estado', needsFw: true, group: false, history: false },
  { id: 'coverage', label: 'Cobertura entre referenciais', needsFw: false, group: false, history: false },
  { id: 'domain-time', label: 'Domínio × Tempo', needsFw: true, group: false, history: false },
];

interface Cell {
  score: number | null;
  level: Level;
  belowTarget?: boolean;
  inScope?: boolean;
  target?: number;
}
interface Matrix {
  view: View;
  framework?: { code: string; shortName: string; isPivot?: boolean };
  asOf?: string | null;
  target?: number;
  rows: { code: string; title?: string; shortName?: string }[];
  columns: {
    id?: string;
    name?: string;
    code?: string;
    shortName?: string;
    month?: string;
    inScope?: boolean;
    nis2Classification?: string | null;
  }[];
  cells: Cell[][];
}
interface ControlStatusView {
  view: 'control-status';
  framework: { code: string; shortName: string; isPivot: boolean };
  score: number | null;
  target: number;
  groups: {
    code: string;
    title: string;
    score: number | null;
    items: {
      id: string;
      code: string;
      title: string;
      tscCategory: string | null;
      score: number | null;
      level: Level;
      status: ControlStatus | 'NOT_APPLICABLE' | null;
      needsReview: boolean;
      hasException: boolean;
      controls: {
        controlId: string;
        code: string | null;
        title: string | null;
        status: ControlStatus;
        isApplicable: boolean;
        strength: MappingStrength | null;
      }[];
    }[];
  }[];
}

const fmt = (s: number | null) => (s === null ? '—' : `${Math.round(s)}`);
const monthLabel = (m: string) => {
  const [y, mo] = m.split('-');
  return new Date(Number(y), Number(mo) - 1, 1).toLocaleDateString('pt-PT', {
    month: 'short',
    year: '2-digit',
  });
};

/** Heatmaps de cumprimento (secção 4.11) com a escala --level-* e valor numérico em cada célula. */
export function HeatmapsPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const { data: perms } = usePermissions();
  const [params, setParams] = useSearchParams();
  const view = (params.get('view') as View | null) ?? 'domain-entity';
  const meta = VIEWS.find((v) => v.id === view) ?? VIEWS[0]!;
  const [nis2, setNis2] = useState('');
  const [asOf, setAsOf] = useState('');
  const [months, setMonths] = useState(12);
  const catalog = useQuery({
    queryKey: ['fw-catalog'],
    queryFn: () => api<CatalogFramework[]>('/frameworks', { tenant: false }),
    staleTime: 10 * 60_000,
  });
  const fw = params.get('fw') ?? catalog.data?.find((f) => f.isPivot)?.code ?? catalog.data?.[0]?.code ?? '';
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    n.set(k, v);
    setParams(n, { replace: true });
  };

  const qs = new URLSearchParams();
  if (meta.needsFw && fw) qs.set('framework', fw);
  if (meta.group && nis2) qs.set('nis2', nis2);
  if (meta.history && asOf) qs.set('asOf', asOf);
  if (view === 'domain-time') qs.set('months', String(months));
  const q = useQuery({
    queryKey: ['heatmap', orgId, view, qs.toString()],
    queryFn: () => orgApi<Matrix | ControlStatusView>(`/organizations/${orgId}/heatmaps/${view}?${qs}`),
    enabled: !!orgId && (!meta.needsFw || !!fw) && !!perms?.permissions['heatmaps.entity.view']?.read,
    retry: false,
  });

  if (perms && !perms.permissions['heatmaps.entity.view']?.read)
    return (
      <Card>
        <EmptyState icon={Grid3x3} title="Sem acesso aos heatmaps" />
      </Card>
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Heatmaps de cumprimento"
        subtitle={`${org?.name ?? ''} · Onde está o atraso, por domínio, entidade, referencial e ao longo do tempo.`}
        actions={
          orgId && (
            <DownloadReportButton orgId={orgId} view="entity" frameworkCode={meta.needsFw ? fw : undefined} />
          )
        }
      />
      <Tabs
        tabs={VIEWS.map((v) => ({ id: v.id, label: v.label }))}
        active={view}
        onChange={(v) => set('view', v)}
      />
      <div className="flex flex-wrap items-end gap-3">
        {meta.needsFw && (
          <label className="text-xs text-fg-secondary">
            Referencial
            <Select className="mt-1 h-8 w-52 text-xs" value={fw} onChange={(e) => set('fw', e.target.value)}>
              {catalog.data?.map((f) => (
                <option key={f.code} value={f.code}>
                  {f.shortName}
                </option>
              ))}
            </Select>
          </label>
        )}
        {meta.group && (
          <label className="text-xs text-fg-secondary">
            Classificação NIS2
            <Select className="mt-1 h-8 w-44 text-xs" value={nis2} onChange={(e) => setNis2(e.target.value)}>
              <option value="">Todas as entidades</option>
              <option value="ESSENTIAL">Essenciais</option>
              <option value="IMPORTANT">Importantes</option>
              <option value="OUT_OF_SCOPE">Fora de âmbito</option>
            </Select>
          </label>
        )}
        {meta.history && (
          <label className="text-xs text-fg-secondary">
            À data de (histórico)
            <Input
              type="date"
              className="mt-1 h-8 w-40 text-xs"
              value={asOf}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setAsOf(e.target.value)}
            />
          </label>
        )}
        {view === 'domain-time' && (
          <label className="text-xs text-fg-secondary">
            Período
            <Select
              className="mt-1 h-8 w-32 text-xs"
              value={months}
              onChange={(e) => setMonths(Number(e.target.value))}
            >
              {[6, 12, 18, 24].map((m) => (
                <option key={m} value={m}>
                  {m} meses
                </option>
              ))}
            </Select>
          </label>
        )}
        <Legend />
      </div>

      {q.isLoading && <Spinner className="mx-auto my-16 block" />}
      <ErrorText>{q.error?.message}</ErrorText>
      {q.data && q.data.view === 'control-status' && <ControlStatusGrid data={q.data as ControlStatusView} />}
      {q.data && q.data.view !== 'control-status' && <MatrixTable data={q.data as Matrix} />}
    </div>
  );
}

function Legend() {
  return (
    <div
      className="ml-auto flex flex-wrap items-center gap-2 text-[11px] text-fg-secondary"
      aria-label="Legenda da escala"
    >
      {(['1', '2', '3', '4', '5'] as const).map((l, i) => (
        <span key={l} className="flex items-center gap-1">
          <span className={cn('size-3 rounded-sm', LEVEL_BG[l])} />
          {['0–19', '20–39', '40–59', '60–79', '80–100'][i]}
        </span>
      ))}
      <span className="flex items-center gap-1">
        <span className="size-3 rounded-sm border-2 border-fg" /> abaixo da meta
      </span>
    </div>
  );
}

function HeatCell({ cell, title }: { cell: Cell; title: string }) {
  if (cell.inScope === false)
    return (
      <td className="p-0.5">
        <div
          className="flex h-10 items-center justify-center rounded bg-muted text-[11px] text-fg-muted"
          title={`${title}: fora de âmbito`}
        >
          n/a
        </div>
      </td>
    );
  const dark = cell.level === 1 || cell.level === 2 || cell.level === 5;
  return (
    <td className="p-0.5">
      <div
        className={cn(
          'flex h-10 w-20 items-center justify-center rounded font-mono text-sm font-semibold tabular-nums',
          LEVEL_BG[lk(cell.level)],
          cell.score === null ? 'text-fg-muted' : dark ? 'text-white' : 'text-slate-900',
          cell.belowTarget && 'ring-2 ring-fg ring-inset',
        )}
        title={`${title}: ${cell.score === null ? 'sem dados' : `${cell.score.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}%`}${cell.belowTarget ? ' (abaixo da meta)' : ''}`}
      >
        {fmt(cell.score)}
      </div>
    </td>
  );
}

function MatrixTable({ data }: { data: Matrix }) {
  const setActiveOrg = useTenant((s) => s.setActiveOrg);
  const colLabel = (c: Matrix['columns'][number]) =>
    c.name ?? c.shortName ?? (c.month ? monthLabel(c.month) : (c.code ?? ''));
  const rowTitle = (r: Matrix['rows'][number]) => r.shortName ?? r.title ?? r.code;
  const rowLabel = rowTitle;
  if (!data.rows.length || !data.columns.length)
    return (
      <Card>
        <EmptyState icon={Grid3x3} title="Sem dados para esta vista">
          O referencial tem de estar no âmbito de pelo menos uma entidade.
        </EmptyState>
      </Card>
    );
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {VIEWS.find((v) => v.id === data.view)?.label}
          {data.framework && ` · ${data.framework.shortName}`}
        </CardTitle>
        <span className="text-xs text-fg-muted">
          {data.asOf ? `Fotografia de ${new Date(data.asOf).toLocaleDateString('pt-PT')}` : 'Valores atuais'}
          {data.target != null && ` · meta ${data.target}%`}
          {data.view === 'coverage' && ' · linhas: referencial implementado → colunas: cobertura obtida'}
        </span>
      </CardHeader>
      <CardBody className="overflow-x-auto">
        <table className="border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-surface" />
              {data.columns.map((c, i) => (
                <th
                  key={c.id ?? c.code ?? c.month ?? i}
                  className="px-1 pb-2 text-center align-bottom font-medium text-fg-secondary"
                >
                  {c.id && data.view !== 'coverage' ? (
                    <button
                      type="button"
                      className="hover:text-primary hover:underline"
                      onClick={() => setActiveOrg(c.id!)}
                      title="Mudar para esta entidade"
                    >
                      {colLabel(c)}
                    </button>
                  ) : (
                    colLabel(c)
                  )}
                  {c.nis2Classification && c.nis2Classification !== 'OUT_OF_SCOPE' && (
                    <div className="mt-0.5">
                      <Badge tone={c.nis2Classification === 'ESSENTIAL' ? 'critical' : 'high'}>
                        {c.nis2Classification === 'ESSENTIAL' ? 'Essencial' : 'Importante'}
                      </Badge>
                    </div>
                  )}
                  {c.inScope === false && (
                    <div className="text-[10px] font-normal text-fg-muted">fora de âmbito</div>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r, i) => (
              <tr key={r.code}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 max-w-64 truncate bg-surface pr-3 text-left font-normal text-fg"
                  title={rowLabel(r)}
                >
                  {rowTitle(r)}
                </th>
                {data.cells[i]!.map((cell, j) => (
                  <HeatCell key={j} cell={cell} title={`${rowLabel(r)} × ${colLabel(data.columns[j]!)}`} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </CardBody>
    </Card>
  );
}

const STATUS_BG: Record<string, string> = {
  IMPLEMENTED: 'bg-level-5 text-white',
  IN_PROGRESS: 'bg-level-3 text-slate-900',
  NEEDS_REVIEW: 'bg-level-2 text-white',
  NOT_STARTED: 'bg-level-1 text-white',
  NOT_APPLICABLE: 'bg-level-na text-slate-700',
};

function ControlStatusGrid({ data }: { data: ControlStatusView }) {
  const [sel, setSel] = useState<ControlStatusView['groups'][number]['items'][number] | null>(null);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Controlo × Estado · {data.framework.shortName}</CardTitle>
        <span className="text-xs text-fg-muted">
          {data.framework.isPivot
            ? 'Cor = estado do controlo'
            : 'Cor = pontuação ponderada dos controlos mapeados'}{' '}
          · contorno tracejado = exceção aprovada
        </span>
      </CardHeader>
      <CardBody className="space-y-4">
        {data.framework.isPivot && (
          <div className="flex flex-wrap gap-3 text-[11px] text-fg-secondary">
            {Object.entries(STATUS_LABELS).map(([k, v]) => (
              <span key={k} className="flex items-center gap-1">
                <span className={cn('size-3 rounded-sm', STATUS_BG[k]?.split(' ')[0])} /> {v}
              </span>
            ))}
          </div>
        )}
        {data.groups.map((g) => (
          <section key={g.code}>
            <h3 className="mb-1.5 text-xs font-medium text-fg-secondary">
              <span className="font-mono">{g.code}</span> {g.title} ·{' '}
              {g.score === null ? '—' : `${Math.round(g.score)}%`}
            </h3>
            <div className="flex flex-wrap gap-1">
              {g.items.map((it) => {
                const cls = data.framework.isPivot
                  ? STATUS_BG[it.status ?? 'NOT_STARTED']
                  : cn(
                      LEVEL_BG[lk(it.status === 'NOT_APPLICABLE' ? null : it.level)],
                      it.level === 3 || it.level === 4 ? 'text-slate-900' : 'text-white',
                    );
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => setSel(it)}
                    className={cn(
                      'rounded px-1.5 py-1 font-mono text-[11px] font-medium hover:opacity-80',
                      cls,
                      it.hasException && 'outline-2 outline-offset-1 outline-fg outline-dashed',
                      it.needsReview && !data.framework.isPivot && 'ring-2 ring-warning',
                    )}
                    title={`${it.code} ${it.title} — ${it.status ? STATUS_LABELS[it.status] : `${fmt(it.score)}%`}`}
                  >
                    {it.code}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </CardBody>
      <Dialog open={!!sel} onOpenChange={(o) => !o && setSel(null)}>
        {sel && (
          <DrawerContent
            title={`${sel.code} ${sel.title}`}
            description={sel.tscCategory ? `Categoria ${sel.tscCategory}` : undefined}
          >
            <div className="space-y-3 text-sm">
              <div className="flex gap-2">
                {sel.status && sel.status !== 'NOT_APPLICABLE' ? (
                  <StatusBadge status={sel.status} />
                ) : (
                  sel.status && <Badge>Não aplicável</Badge>
                )}
                <span className="font-mono">{sel.score === null ? '—' : `${sel.score}%`}</span>
                {sel.hasException && <Badge tone="warning">Exceção aprovada</Badge>}
              </div>
              {!!sel.controls.length && (
                <table className="w-full text-xs">
                  <thead className="text-left text-fg-secondary">
                    <tr>
                      <th className="py-1 font-medium">Controlo</th>
                      <th className="py-1 font-medium">Estado</th>
                      <th className="py-1 font-medium">Peso</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {sel.controls.map((c) => (
                      <tr key={c.controlId}>
                        <td className="py-1">
                          <span className="font-mono">{c.code}</span>{' '}
                          <span className="text-fg-secondary">{c.title}</span>
                        </td>
                        <td className="py-1">
                          <StatusBadge status={c.status} applicable={c.isApplicable} />
                        </td>
                        <td className="py-1">
                          <StrengthBadge strength={c.strength} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </DrawerContent>
        )}
      </Dialog>
    </Card>
  );
}
