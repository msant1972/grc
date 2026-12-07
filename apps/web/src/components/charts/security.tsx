import { ArrowRight } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { EChart, axisStyle, baseOption, fmtMonth, useChartTheme, type ChartTheme } from './EChart';
import { ScoreGauge } from './gauges';
import {
  FACTOR_LABELS,
  FINDING_SEVERITY_LABELS,
  LEVEL_BG,
  LEVEL_TEXT,
  SEVERITIES,
  SEVERITY_BG,
  SEVERITY_LEVEL,
  levelOfRating,
  lk,
  type FindingSeverity,
  type Rating,
} from '../../features/reporting/types';

const sevColor = (t: ChartTheme, s: FindingSeverity) =>
  s === 'INFORMATIONAL' ? t.status.neutral : t.level[SEVERITY_LEVEL[s] as '1'];

/** C5 — Rating de segurança externa: gauge 0–850 com nota A–E e cartões por fator. */
export function SecurityRating({ rating, compact = false }: { rating: Rating; compact?: boolean }) {
  const level = levelOfRating(rating.score);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-center gap-4">
        <ScoreGauge
          value={rating.score}
          mode="rating"
          size={compact ? 'sm' : 'md'}
          caption="Rating externo"
        />
        {rating.grade && (
          <span
            className={cn(
              'flex size-12 items-center justify-center rounded-full text-xl font-bold text-white',
              LEVEL_BG[lk(level)],
            )}
            aria-label={`Nota ${rating.grade}`}
          >
            {rating.grade}
          </span>
        )}
      </div>
      {!compact && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {rating.factors.map((f) => {
            const l = lk(levelOfRating(f.score));
            return (
              <div key={f.factor} className="rounded-md border border-border px-3 py-2">
                <div className="text-xs text-fg-secondary">{FACTOR_LABELS[f.factor]}</div>
                <div className="flex items-baseline justify-between">
                  <span className={cn('font-mono text-lg font-semibold tabular-nums', LEVEL_TEXT[l])}>
                    {f.score ?? '—'}
                  </span>
                  <span className={cn('text-sm font-bold', LEVEL_TEXT[l])}>{f.grade ?? ''}</span>
                </div>
                <div className="text-[11px] text-fg-muted">
                  {f.score === null
                    ? 'Sem ativos deste tipo'
                    : `${f.openFindings} problema${f.openFindings === 1 ? '' : 's'} encontrado${f.openFindings === 1 ? '' : 's'}`}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-center text-xs text-fg-muted">
        {rating.verifiedAssets} de {rating.assets} ativo{rating.assets === 1 ? '' : 's'} verificado
        {rating.assets === 1 ? '' : 's'}
        {rating.lastScanAt &&
          ` · última análise ${new Date(rating.lastScanAt).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })}`}
      </p>
    </div>
  );
}

/** C6 — Barras empilhadas por severidade ao longo do tempo (problemas em aberto no fim de cada mês). */
export function SeverityTrend({
  data,
  height = 240,
  label = 'Problemas em aberto por severidade',
}: {
  data: ({ month: string } & Record<FindingSeverity, number>)[];
  height?: number;
  label?: string;
}) {
  const t = useChartTheme();
  const option = useMemo(() => {
    const ax = axisStyle(t);
    const order: FindingSeverity[] = ['INFORMATIONAL', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
    return {
      ...baseOption(t),
      grid: { left: 32, right: 12, top: 36, bottom: 24 },
      legend: {
        top: 0,
        left: 0,
        itemWidth: 10,
        itemHeight: 10,
        textStyle: { color: t.fgSecondary, fontSize: 11 },
        data: [...order].reverse().map((s) => FINDING_SEVERITY_LABELS[s]),
      },
      tooltip: { ...baseOption(t).tooltip, trigger: 'axis', axisPointer: { type: 'shadow' } },
      xAxis: {
        type: 'category',
        data: data.map((d) => fmtMonth(d.month)),
        ...ax,
        splitLine: { show: false },
      },
      yAxis: { type: 'value', minInterval: 1, ...ax },
      series: order.map((s, i) => ({
        name: FINDING_SEVERITY_LABELS[s],
        type: 'bar',
        stack: 'sev',
        barMaxWidth: 28,
        data: data.map((d) => d[s] || null),
        itemStyle: {
          color: sevColor(t, s),
          borderColor: t.surface,
          borderWidth: 1,
          borderRadius: i === order.length - 1 ? [4, 4, 0, 0] : 0,
        },
      })),
    };
  }, [t, data]);
  return <EChart option={option} height={height} ariaLabel={label} />;
}

/** C7 — Contadores por severidade. */
export function SeverityCounters({
  counts,
  to,
}: {
  counts: Record<FindingSeverity, number>;
  to?: (s: FindingSeverity) => string;
}) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      {SEVERITIES.map((s) => {
        const body = (
          <div className="overflow-hidden rounded-md border border-border bg-surface">
            <div className="px-3 py-2">
              <div className="text-xs text-fg-secondary">{FINDING_SEVERITY_LABELS[s]}</div>
              <div className="font-mono text-2xl font-semibold tabular-nums text-fg">{counts[s] ?? 0}</div>
            </div>
            <div className={cn('h-1', counts[s] ? SEVERITY_BG[s] : 'bg-transparent')} />
          </div>
        );
        return to ? (
          <Link key={s} to={to(s)} className="block hover:opacity-90">
            {body}
          </Link>
        ) : (
          <div key={s}>{body}</div>
        );
      })}
    </div>
  );
}

/** C12 — Donut "Vista do Atacante": problemas em aberto por severidade, total ao centro. */
export function AttackerViewDonut({
  counts,
  lastScanAt,
  sources,
  to = '/exposure',
}: {
  counts: Record<FindingSeverity, number>;
  lastScanAt?: string | null;
  sources?: string[];
  to?: string;
}) {
  const t = useChartTheme();
  const total = SEVERITIES.reduce((a, s) => a + (counts[s] ?? 0), 0);
  const option = useMemo(
    () => ({
      ...baseOption(t),
      tooltip: { ...baseOption(t).tooltip, trigger: 'item', formatter: '{b}: {c} ({d}%)' },
      series: [
        {
          type: 'pie',
          radius: ['58%', '82%'],
          avoidLabelOverlap: true,
          padAngle: 2,
          itemStyle: { borderRadius: 3, borderColor: t.surface, borderWidth: 2 },
          label: {
            show: true,
            position: 'center',
            formatter: () => `{n|${total}}\n{l|problema${total === 1 ? '' : 's'}}`,
            rich: {
              n: {
                fontSize: 22,
                fontWeight: 600,
                color: t.fg,
                fontFamily: 'JetBrains Mono Variable, monospace',
              },
              l: { fontSize: 11, color: t.fgMuted, padding: [2, 0, 0, 0] },
            },
          },
          emphasis: { scale: false, label: { show: true } },
          data: total
            ? SEVERITIES.filter((s) => counts[s]).map((s) => ({
                name: FINDING_SEVERITY_LABELS[s],
                value: counts[s],
                itemStyle: { color: sevColor(t, s) },
              }))
            : [{ name: 'Sem problemas', value: 1, itemStyle: { color: t.grid } }],
        },
      ],
    }),
    [t, counts, total],
  );
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3">
        <ul className="w-28 shrink-0 space-y-1 text-xs">
          {SEVERITIES.map((s) => (
            <li key={s} className="flex items-center gap-1.5">
              <span className={cn('size-2 rounded-full', SEVERITY_BG[s])} aria-hidden />
              <span className="flex-1 text-fg-secondary">{FINDING_SEVERITY_LABELS[s]}</span>
              <span className="font-mono text-fg">{counts[s] ?? 0}</span>
            </li>
          ))}
        </ul>
        <div className="min-w-0 flex-1">
          <EChart
            option={option}
            height={150}
            ariaLabel={`Vista do atacante: ${total} problemas em aberto`}
          />
        </div>
      </div>
      <div className="mt-auto flex items-center justify-between gap-2 pt-2 text-xs text-fg-muted">
        <span>
          {sources?.length
            ? `Fontes: ${sources.map((s) => (s === 'INTERNAL_PASSIVE' ? 'scan interno' : s)).join(', ')}`
            : 'Sem fontes'}
          {lastScanAt && ` · ${new Date(lastScanAt).toLocaleDateString('pt-PT')}`}
        </span>
        <Button size="sm" variant="ghost" asChild>
          <Link to={to}>
            Ver Resultados <ArrowRight />
          </Link>
        </Button>
      </div>
    </div>
  );
}
