import { useMemo } from 'react';
import { cn } from '../../lib/utils';
import { EChart, axisStyle, baseOption, fmtEur, useChartTheme } from './EChart';
import { ScoreGauge } from './gauges';

/** C8 — Impacto financeiro provável (mais provável em destaque; vermelho se acima da tolerância da Holding). */
export function FinancialImpact({
  likely,
  min,
  max,
  p10,
  p90,
  daily,
  reputational,
  fineCaps,
  tolerance,
}: {
  likely: number | null;
  min: number | null;
  max: number | null;
  p10?: number | null;
  p90?: number | null;
  daily: number | null;
  reputational: number | null;
  fineCaps: { regime: string; capEur: number; basis: string }[];
  tolerance: number | null;
}) {
  const above = tolerance !== null && likely !== null && likely > tolerance;
  return (
    <div className="space-y-3">
      <div>
        <div className="text-xs text-fg-secondary">Perda mais provável</div>
        <div
          className={cn(
            'font-mono text-4xl font-semibold tabular-nums',
            above ? 'text-level-1-text' : 'text-fg',
          )}
        >
          {fmtEur(likely)}
        </div>
        <div className="mt-1 text-xs text-fg-secondary">
          mín. <span className="font-mono">{fmtEur(min)}</span> · máx.{' '}
          <span className="font-mono">{fmtEur(max)}</span>
          {p10 != null && p90 != null && (
            <>
              {' '}
              · P10–P90{' '}
              <span className="font-mono">
                {fmtEur(p10)}–{fmtEur(p90)}
              </span>
            </>
          )}
        </div>
        {tolerance !== null && (
          <div className={cn('mt-1 text-xs font-medium', above ? 'text-critical' : 'text-success')}>
            {above ? 'Acima' : 'Dentro'} da tolerância da Holding ({fmtEur(tolerance)})
          </div>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-md bg-muted px-3 py-2">
          <dt className="text-fg-secondary">Perda diária de receita</dt>
          <dd className="font-mono text-sm font-semibold text-fg">{fmtEur(daily)}</dd>
        </div>
        <div className="rounded-md bg-muted px-3 py-2">
          <dt className="text-fg-secondary">Perda reputacional (provável)</dt>
          <dd className="font-mono text-sm font-semibold text-fg">{fmtEur(reputational)}</dd>
        </div>
        {fineCaps.map((f) => (
          <div key={f.regime} className="rounded-md bg-muted px-3 py-2">
            <dt className="text-fg-secondary">Teto de coima {f.regime === 'GDPR' ? 'RGPD' : f.regime}</dt>
            <dd className="font-mono text-sm font-semibold text-fg">{fmtEur(f.capEur)}</dd>
            <dd className="text-[11px] text-fg-muted">{f.basis} · informativo, não somado</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** C9 — Comparação com a média do setor (barra com gradiente de níveis, marcadores do setor e da entidade). */
export function BenchmarkBar({
  value,
  benchmark,
  relativePct,
  sector,
}: {
  value: number | null;
  benchmark: { value: number; source: string; year: number } | null;
  relativePct: number | null;
  sector: string | null;
}) {
  return (
    <div className="flex items-center gap-4">
      <div className="w-32 shrink-0">
        {/* Suscetibilidade: mais alto = pior, por isso o gauge usa o complemento para as cores. */}
        <ScoreGauge value={value === null ? null : 100 - value} size="sm" caption="Proteção (100 − índice)" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex justify-between text-xs text-fg-secondary">
          <span>Menor risco</span>
          <span>Maior risco</span>
        </div>
        <div
          className="relative h-3 rounded-full"
          style={{
            background:
              'linear-gradient(90deg, var(--level-5), var(--level-4), var(--level-3), var(--level-2), var(--level-1))',
          }}
        >
          {benchmark && (
            <span
              className="absolute -top-1.5 -bottom-1.5 w-0.5 bg-fg-muted"
              style={{ left: `${benchmark.value}%` }}
              title={`Média do setor: ${benchmark.value}%`}
            />
          )}
          {value !== null && (
            <span
              className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-fg shadow"
              style={{ left: `${value}%` }}
              title={`Entidade: ${value}%`}
            />
          )}
        </div>
        <div className="mt-2 text-sm">
          {value === null ? (
            <span className="text-fg-muted">Sem dados suficientes para o índice</span>
          ) : (
            <>
              Índice de suscetibilidade{' '}
              <span className="font-mono font-semibold">
                {value.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}%
              </span>
            </>
          )}
        </div>
        {benchmark && relativePct !== null ? (
          <p className={cn('text-sm font-medium', relativePct > 0 ? 'text-critical' : 'text-success')}>
            Está {Math.abs(relativePct).toLocaleString('pt-PT', { maximumFractionDigits: 0 })}%{' '}
            {relativePct > 0 ? 'mais' : 'menos'} suscetível a ransomware do que a média do setor
          </p>
        ) : (
          <p className="text-sm text-fg-muted">
            Sem dados de referência para o setor{sector ? ` (${sector})` : ''}
          </p>
        )}
        {benchmark && (
          <p className="text-[11px] text-fg-muted">
            Referência: {benchmark.value}% — {benchmark.source}, {benchmark.year}
          </p>
        )}
      </div>
    </div>
  );
}

/** Histograma da simulação Monte Carlo com P50/P90 e a tolerância da Holding. */
export function LossHistogram({
  histogram,
  p50,
  p90,
  tolerance,
  iterations,
}: {
  histogram: { from: number; to: number; count: number }[];
  p50: number | null;
  p90: number | null;
  tolerance: number | null;
  iterations: number;
}) {
  const t = useChartTheme();
  const option = useMemo(() => {
    const ax = axisStyle(t);
    const mid = histogram.map((b) => (b.from + b.to) / 2);
    const idx = (v: number) => {
      const i = histogram.findIndex((b) => v >= b.from && v < b.to);
      return i < 0 ? (v < (histogram[0]?.from ?? 0) ? 0 : histogram.length - 1) : i;
    };
    const marks = [
      p50 != null && {
        xAxis: idx(p50),
        name: `P50 ${fmtEur(p50)}`,
        lineStyle: { color: t.fg, type: 'solid' },
      },
      p90 != null && {
        xAxis: idx(p90),
        name: `P90 ${fmtEur(p90)}`,
        lineStyle: { color: t.fgSecondary, type: 'dashed' },
      },
      tolerance != null &&
        tolerance <= (histogram[histogram.length - 1]?.to ?? 0) && {
          xAxis: idx(tolerance),
          name: `Tolerância ${fmtEur(tolerance)}`,
          lineStyle: { color: t.status.critical, type: 'dashed' },
        },
    ].filter(Boolean);
    return {
      ...baseOption(t),
      grid: { left: 40, right: 16, top: 30, bottom: 28 },
      tooltip: {
        ...baseOption(t).tooltip,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (ps: { dataIndex: number; value: number }[]) => {
          const b = histogram[ps[0]!.dataIndex]!;
          return `${fmtEur(b.from)} – ${fmtEur(b.to)}<br/>${b.count} de ${iterations} simulações (${((b.count / iterations) * 100).toFixed(1)}%)`;
        },
      },
      xAxis: {
        type: 'category',
        data: mid.map((m) => fmtEur(m)),
        ...ax,
        axisLabel: { ...ax.axisLabel, interval: Math.ceil(mid.length / 6) - 1 },
        splitLine: { show: false },
      },
      yAxis: { type: 'value', ...ax, axisLabel: { show: false } },
      series: [
        {
          type: 'bar',
          name: 'Simulações',
          barCategoryGap: '8%',
          data: histogram.map((b) => b.count),
          itemStyle: { color: t.primary, borderRadius: [3, 3, 0, 0] },
          markLine: {
            symbol: 'none',
            silent: true,
            label: { formatter: '{b}', color: t.fgSecondary, fontSize: 10, position: 'end' },
            data: marks,
          },
        },
      ],
    };
  }, [t, histogram, p50, p90, tolerance, iterations]);
  return <EChart option={option} height={220} ariaLabel="Distribuição de perdas simuladas (Monte Carlo)" />;
}
