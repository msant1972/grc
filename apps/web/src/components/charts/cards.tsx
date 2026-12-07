import { ArrowRight, ChevronDown, ChevronUp, History } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { cn, greeting } from '../../lib/utils';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { ScoreBar } from '../compliance';
import { EChart, axisStyle, baseOption, fmtMonth, useChartTheme } from './EChart';
import { ScoreGauge } from './gauges';
import { fmtDelta, LEVEL_TEXT, lk, type DashboardFramework } from '../../features/reporting/types';
import type { Level } from '../../features/frameworks/types';

/** C3 — Banner de boas-vindas (variante de auditor com estatísticas); pode ser recolhido (preferência local). */
export function WelcomeBanner({
  name,
  quote,
  auditor,
  children,
}: {
  name?: string;
  quote?: string;
  auditor?: Record<string, number> | null;
  children?: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('vciso.banner.collapsed') === '1');
  const toggle = () => {
    localStorage.setItem('vciso.banner.collapsed', collapsed ? '0' : '1');
    setCollapsed(!collapsed);
  };
  return (
    <section className="rounded-lg bg-primary px-6 py-4 text-white">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-lg font-semibold">
          {greeting()}
          {name ? `, ${name}` : ''}
        </p>
        <div className="flex items-center gap-3">
          {!collapsed && quote && (
            <p className="hidden max-w-xl text-sm text-white/85 italic md:block">“{quote}”</p>
          )}
          <button
            type="button"
            onClick={toggle}
            className="rounded p-1 text-white/80 hover:bg-white/10"
            aria-label={collapsed ? 'Expandir banner' : 'Recolher banner'}
          >
            {collapsed ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
          </button>
        </div>
      </div>
      {!collapsed && auditor && (
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          {[
            ['Auditorias em aberto', auditor.open_audits],
            ['Pedidos em aberto', auditor.requests_open],
            ['A requerer ação', auditor.requests_returned],
            ['Submetidos', auditor.requests_submitted],
            ['Aceites', auditor.requests_accepted],
            ['Tarefas em curso', auditor.tasks_in_progress],
          ].map(([l, v]) => (
            <div key={l as string} className="flex items-baseline gap-1.5">
              <dt className="text-white/75">{l}</dt>
              <dd className="font-mono font-semibold">{v ?? 0}</dd>
            </div>
          ))}
        </dl>
      )}
      {!collapsed && children}
    </section>
  );
}

const TONES = {
  level: '',
  blue: 'bg-primary-soft text-primary dark:text-blue-300',
  amber: 'bg-warning-soft text-level-3-text',
  red: 'bg-critical-soft text-level-1-text',
  green: 'bg-success-soft text-level-5-text',
} as const;
const LEVEL_SOFT: Record<string, string> = {
  '5': 'bg-success-soft',
  '4': 'bg-success-soft',
  '3': 'bg-warning-soft',
  '2': 'bg-high-soft',
  '1': 'bg-critical-soft',
  na: 'bg-muted',
};

/** C4 — Cartão de KPI colorido com delta e drill-down opcional. */
export function KpiTile({
  label,
  value,
  tone,
  level,
  delta,
  to,
  hint,
}: {
  label: string;
  value: ReactNode;
  tone: keyof typeof TONES;
  level?: Level;
  delta?: string | null;
  to?: string;
  hint?: string;
}) {
  const body = (
    <div
      className={cn(
        'h-full rounded-lg px-4 py-3 transition-shadow',
        tone === 'level' ? cn(LEVEL_SOFT[lk(level)], LEVEL_TEXT[lk(level)]) : TONES[tone],
        to && 'hover:shadow-md',
      )}
    >
      <div className="text-xs font-medium text-fg-secondary">{label}</div>
      <div className="mt-1 font-mono text-[28px] leading-tight font-semibold tabular-nums">{value}</div>
      {(delta || hint) && (
        <div className="mt-0.5 text-xs text-fg-secondary">{delta ? `${delta} vs. mês anterior` : hint}</div>
      )}
    </div>
  );
  return to ? (
    <Link to={to} className="block rounded-lg focus-visible:outline-2">
      {body}
    </Link>
  ) : (
    body
  );
}

/** Linha de evolução mensal com meta tracejada e ponto final destacado (usada em C2). */
export function TrendLine({
  points,
  target,
  height = 110,
  label,
  max = 100,
}: {
  points: { month: string; score: number | null }[];
  target?: number | null;
  height?: number;
  label: string;
  max?: number;
}) {
  const t = useChartTheme();
  const option = useMemo(() => {
    const ax = axisStyle(t);
    const last = points.length - 1;
    return {
      ...baseOption(t),
      grid: { left: 30, right: 10, top: 10, bottom: 20 },
      tooltip: {
        ...baseOption(t).tooltip,
        trigger: 'axis',
        valueFormatter: (v: number | null) =>
          v == null ? 'sem dados' : `${v.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}%`,
      },
      xAxis: {
        type: 'category',
        data: points.map((p) => fmtMonth(p.month)),
        ...ax,
        splitLine: { show: false },
      },
      yAxis: { type: 'value', min: 0, max, interval: max / 2, ...ax },
      series: [
        {
          name: label,
          type: 'line',
          data: points.map((p, i) => ({ value: p.score, symbolSize: i === last ? 9 : 0 })),
          showSymbol: true,
          symbol: 'circle',
          connectNulls: true,
          lineStyle: { width: 2, color: t.primary },
          itemStyle: { color: t.primary, borderColor: t.surface, borderWidth: 2 },
          markLine:
            target != null
              ? {
                  symbol: 'none',
                  silent: true,
                  label: { show: false },
                  lineStyle: { color: t.fgMuted, type: 'dashed', width: 1 },
                  data: [{ yAxis: target }],
                }
              : undefined,
        },
      ],
    };
  }, [t, points, target, label, max]);
  return <EChart option={option} height={height} ariaLabel={`Evolução mensal de ${label}`} />;
}

const relTime = (iso: string | null) => {
  if (!iso) return null;
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days < 1) return 'hoje';
  if (days < 31) return `há ${days} dia${days === 1 ? '' : 's'}`;
  const m = Math.floor(days / 30);
  return `há ${m} ${m === 1 ? 'mês' : 'meses'}`;
};

/** C2 — Cartão "Programa em Curso": gauge, evolução mensal, contagens de controlos e rodapé de atualização. */
export function ProgramCard({ fw, continueTo }: { fw: DashboardFramework; continueTo: string }) {
  const stale = !fw.lastChangeAt || Date.now() - new Date(fw.lastChangeAt).getTime() > 90 * 86_400_000;
  const delta = fmtDelta(fw.delta);
  return (
    <Card className="flex flex-col">
      <div className="flex items-start justify-between gap-2 border-b border-border px-4 py-3">
        <div>
          <div className="text-sm font-semibold text-fg">{fw.shortName}</div>
          <div className="text-xs text-fg-muted">
            {fw.name}
            {fw.startedAt && ` · desde ${new Date(fw.startedAt).toLocaleDateString('pt-PT')}`}
          </div>
        </div>
        {delta && (
          <span className={cn('font-mono text-xs', (fw.delta ?? 0) >= 0 ? 'text-success' : 'text-critical')}>
            {delta}
          </span>
        )}
      </div>
      <div className="px-4 pt-3">
        <ScoreGauge
          value={fw.score}
          size="lg"
          target={fw.targetScore}
          caption={`Pontuação · meta ${fw.targetScore}%`}
        />
        <TrendLine points={fw.trend} target={fw.targetScore} label={fw.shortName} />
        <dl className="mt-2 grid grid-cols-4 gap-1 text-center text-[11px]">
          {(
            [
              ['IMPLEMENTED', 'Implement.', 'text-level-5-text'],
              ['IN_PROGRESS', 'Em curso', 'text-level-3-text'],
              ['NEEDS_REVIEW', 'A rever', 'text-level-2-text'],
              ['NOT_STARTED', 'Por iniciar', 'text-level-1-text'],
            ] as const
          ).map(([k, l, c]) => (
            <div key={k} className="rounded bg-muted px-1 py-1.5">
              <dd className={cn('font-mono text-sm font-semibold', c)}>{fw.counts[k]}</dd>
              <dt className="text-fg-muted">{l}</dt>
            </div>
          ))}
        </dl>
      </div>
      <div
        className={cn(
          'mt-3 flex items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-xs',
          stale ? 'text-level-3-text' : 'text-fg-muted',
        )}
      >
        <span className="flex items-center gap-1.5">
          <History className="size-3.5" aria-hidden />
          {fw.lastChangeAt ? `Atualizado ${relTime(fw.lastChangeAt)}` : 'Sem alterações registadas'}
        </span>
        <Button size="sm" variant="ghost" asChild>
          <Link to={continueTo}>
            Continuar Programa <ArrowRight />
          </Link>
        </Button>
      </div>
    </Card>
  );
}

/** C11 — Lista de cumprimento por referencial (scroll a partir de 4) com "Ver Visão Geral". */
export function FrameworkProgressList({
  items,
}: {
  items: { code: string; shortName: string; score: number | null; level: Level; target?: number | null }[];
}) {
  const navigate = useNavigate();
  return (
    <div className="flex h-full flex-col">
      <ul className="max-h-56 space-y-3 overflow-y-auto pr-1">
        {items.map((f) => (
          <li key={f.code}>
            <div className="mb-1 flex justify-between text-sm">
              <span className="font-medium text-fg">{f.shortName}</span>
              <span className={cn('font-mono text-xs tabular-nums', LEVEL_TEXT[lk(f.level)])}>
                {f.score === null ? '—' : `${Math.round(f.score)}% concluído`}
              </span>
            </div>
            <ScoreBar score={f.score} level={f.level} target={f.target} size="sm" />
          </li>
        ))}
        {!items.length && <li className="text-sm text-fg-muted">Sem referenciais em âmbito.</li>}
      </ul>
      <Button
        size="sm"
        variant="secondary"
        className="mt-auto self-start"
        onClick={() => navigate('/heatmaps')}
      >
        Ver Visão Geral <ArrowRight />
      </Button>
    </div>
  );
}
