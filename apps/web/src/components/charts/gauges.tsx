import { TrendingDown, TrendingUp, Minus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { Select } from '../ui/input';
import { EChart, baseOption, useChartTheme, type ChartTheme } from './EChart';
import { LEVEL_TEXT, RISK_LEVEL_LABELS, levelOfPct, levelOfRating, lk } from '../../features/reporting/types';

const SIZES = { lg: 220, md: 170, sm: 120 } as const;
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Fronteiras normalizadas (0–1) dos 5 segmentos com as cores dos níveis 1→5. */
function segments(t: ChartTheme, mode: 'pct' | 'rating'): [number, string][] {
  const b = mode === 'pct' ? [0.2, 0.4, 0.6, 0.8, 1] : [200 / 850, 400 / 850, 600 / 850, 700 / 850, 1];
  return b.map((x, i) => [x, t.level[String(i + 1) as '1']]);
}

/**
 * C1 — Gauge semicircular de 5 segmentos com agulha. Modo percentagem (0–100) ou rating (0–850, fronteiras A–E).
 * O valor numérico acompanha sempre a cor (nunca cor sozinha).
 */
export function ScoreGauge({
  value,
  mode = 'pct',
  size = 'md',
  target,
  caption,
}: {
  value: number | null;
  mode?: 'pct' | 'rating';
  size?: keyof typeof SIZES;
  target?: number | null;
  caption?: string;
}) {
  const t = useChartTheme();
  const max = mode === 'pct' ? 100 : 850;
  const level = mode === 'pct' ? levelOfPct(value) : levelOfRating(value);
  const w = SIZES[size];
  const geo = { radius: Math.round(w * 0.45), center: ['50%', '86%'] as [string, string] };
  const option = useMemo(
    () => ({
      ...baseOption(t),
      animationDuration: reducedMotion() ? 0 : 600,
      tooltip: { show: false },
      series: [
        {
          type: 'gauge',
          startAngle: 180,
          endAngle: 0,
          min: 0,
          max,
          ...geo,
          splitNumber: 5,
          axisLine: { lineStyle: { width: size === 'sm' ? 10 : 16, color: segments(t, mode) } },
          splitLine: {
            show: true,
            length: size === 'sm' ? 10 : 16,
            distance: -(size === 'sm' ? 10 : 16),
            lineStyle: { color: t.surface, width: 2 },
          },
          axisTick: { show: false },
          axisLabel: { show: false },
          pointer: {
            show: value !== null,
            length: '62%',
            width: size === 'sm' ? 3 : 5,
            itemStyle: { color: t.dark ? '#e2e8f0' : '#0f172a' },
          },
          anchor: {
            show: value !== null,
            size: size === 'sm' ? 6 : 10,
            itemStyle: { color: t.dark ? '#e2e8f0' : '#0f172a' },
          },
          detail: { show: false },
          title: { show: false },
          data: [{ value: value ?? 0 }],
          markPoint: undefined,
        },
        ...(target != null
          ? [
              {
                type: 'gauge',
                startAngle: 180,
                endAngle: 0,
                min: 0,
                max,
                ...geo,
                axisLine: { show: false },
                splitLine: { show: false },
                axisTick: { show: false },
                axisLabel: { show: false },
                detail: { show: false },
                pointer: {
                  show: true,
                  icon: 'rect',
                  length: size === 'sm' ? 14 : 22,
                  offsetCenter: [0, '-88%'],
                  width: 2,
                  itemStyle: { color: t.fg },
                },
                data: [{ value: target }],
                tooltip: { show: false },
              },
            ]
          : []),
      ],
    }),
    [t, value, max, mode, size, target, geo.radius],
  );
  const fmt =
    value === null
      ? '—'
      : mode === 'pct'
        ? `${value.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}%`
        : String(Math.round(value));
  return (
    <div className="flex flex-col items-center">
      <EChart
        option={option}
        height={Math.round(w * 0.56)}
        className="max-w-full"
        style={{ width: w }}
        ariaLabel={`${caption ?? 'Pontuação'}: ${fmt}${target != null ? `, meta ${target}` : ''}`}
      />
      <div
        className={cn(
          'font-mono font-semibold tabular-nums',
          LEVEL_TEXT[lk(level)],
          size === 'sm' ? 'text-base' : 'text-2xl',
        )}
      >
        {fmt}
        {mode === 'rating' && value !== null && (
          <span className="text-sm font-normal text-fg-muted"> / 850</span>
        )}
      </div>
      {caption && <div className="mt-0.5 text-center text-xs text-fg-secondary">{caption}</div>}
    </div>
  );
}

/** C10 — Pontuação de postura 0–10 com tendência mensal. */
export function PostureScore({
  score,
  trendPct,
  components,
  assessmentLink,
}: {
  score: number | null;
  trendPct: number | null;
  components?: { compliance: number | null; rating: number | null; exposurePct: number | null };
  assessmentLink?: string | null;
}) {
  const level = score === null ? null : levelOfPct(score * 10);
  const Icon = trendPct === null || trendPct === 0 ? Minus : trendPct > 0 ? TrendingUp : TrendingDown;
  return (
    <div className="flex h-full flex-col">
      <div
        className={cn('font-mono text-[56px] leading-none font-semibold tabular-nums', LEVEL_TEXT[lk(level)])}
      >
        {score === null
          ? '—'
          : score.toLocaleString('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
        <span className="text-lg font-normal text-fg-muted"> / 10</span>
      </div>
      <div
        className={cn(
          'mt-2 flex items-center gap-1.5 text-sm',
          trendPct === null ? 'text-fg-muted' : trendPct >= 0 ? 'text-success' : 'text-critical',
        )}
      >
        <Icon className="size-4" aria-hidden />
        {trendPct === null
          ? 'Sem histórico do mês anterior'
          : `${trendPct > 0 ? '+' : ''}${trendPct.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}% tendência mensal`}
      </div>
      {components && (
        <dl className="mt-4 space-y-1 text-xs text-fg-secondary">
          <Comp
            label="Cumprimento (50%)"
            value={
              components.compliance === null
                ? '—'
                : `${components.compliance.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}%`
            }
          />
          <Comp
            label="Rating externo (30%)"
            value={components.rating === null ? 'sem ativos' : `${components.rating} / 850`}
          />
          <Comp
            label="Riscos acima do apetite (20%)"
            value={
              components.exposurePct === null
                ? '—'
                : `${components.exposurePct.toLocaleString('pt-PT', { maximumFractionDigits: 0 })}%`
            }
          />
        </dl>
      )}
      {assessmentLink && (
        <Button size="sm" variant="secondary" className="mt-auto self-start" asChild>
          <Link to={assessmentLink}>Concluir Avaliação</Link>
        </Button>
      )}
    </div>
  );
}

function Comp({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt>{label}</dt>
      <dd className="font-mono tabular-nums text-fg">{value}</dd>
    </div>
  );
}

/** C13 — Meio-gauge 0–10 por cenário de risco, com as cores da matriz de risco (mais alto = vermelho). */
export function RiskScenarioGauge({
  scenarios,
}: {
  scenarios: { id: string; title: string; gauge: number; level: string; residual: boolean }[];
}) {
  const t = useChartTheme();
  const [id, setId] = useState(scenarios[0]?.id);
  const s = scenarios.find((x) => x.id === id) ?? scenarios[0];
  const option = useMemo(
    () => ({
      ...baseOption(t),
      animationDuration: reducedMotion() ? 0 : 600,
      series: [
        {
          type: 'gauge',
          startAngle: 180,
          endAngle: 0,
          min: 0,
          max: 10,
          radius: 90,
          center: ['50%', '86%'],
          // Faixas da matriz 5×5: Baixo < 5, Médio < 10, Alto < 17, Crítico (em pontos 0–25 → 0–10).
          axisLine: {
            lineStyle: {
              width: 14,
              color: [
                [0.16, t.status.success],
                [0.36, t.status.warning],
                [0.64, t.status.high],
                [1, t.status.critical],
              ],
            },
          },
          splitLine: { show: false },
          axisTick: { show: false },
          axisLabel: { show: false },
          pointer: { length: '62%', width: 5, itemStyle: { color: t.dark ? '#e2e8f0' : '#0f172a' } },
          anchor: { show: true, size: 10, itemStyle: { color: t.dark ? '#e2e8f0' : '#0f172a' } },
          detail: { show: false },
          data: [{ value: s?.gauge ?? 0 }],
        },
      ],
    }),
    [t, s],
  );
  if (!s) return <p className="py-8 text-center text-sm text-fg-muted">Sem riscos abertos no registo.</p>;
  const tone =
    { LOW: 'text-success', MEDIUM: 'text-warning', HIGH: 'text-high', CRITICAL: 'text-critical' }[s.level] ??
    'text-fg';
  return (
    <div className="space-y-2">
      <Select
        aria-label="Cenário de risco"
        className="h-8 text-xs"
        value={s.id}
        onChange={(e) => setId(e.target.value)}
      >
        {scenarios.map((x) => (
          <option key={x.id} value={x.id}>
            {x.title}
          </option>
        ))}
      </Select>
      <EChart
        option={option}
        height={112}
        style={{ width: 200 }}
        className="mx-auto"
        ariaLabel={`Risco ${s.title}: ${s.gauge} em 10`}
      />
      <div className="text-center">
        <div className={cn('font-mono text-2xl font-semibold tabular-nums', tone)}>
          {s.gauge.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}
        </div>
        <div className={cn('text-xs font-medium', tone)}>
          Risco {RISK_LEVEL_LABELS[s.level]?.toLowerCase()} ·{' '}
          {s.residual ? 'residual' : 'inerente (residual por avaliar)'}
        </div>
      </div>
    </div>
  );
}
