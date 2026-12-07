import {
  BarChart,
  GaugeChart,
  HeatmapChart,
  LineChart,
  PieChart,
  RadarChart,
  TreemapChart,
} from 'echarts/charts';
import {
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  RadarComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components';
import * as echarts from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { cn } from '../../lib/utils';

echarts.use([
  BarChart,
  GaugeChart,
  HeatmapChart,
  LineChart,
  PieChart,
  RadarChart,
  TreemapChart,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  RadarComponent,
  TooltipComponent,
  VisualMapComponent,
  SVGRenderer,
]);

export type EChartsOption = echarts.EChartsCoreOption;

/** Cores do tema ativo (lidas das variáveis CSS, para o modo claro/escuro). */
export interface ChartTheme {
  dark: boolean;
  fg: string;
  fgSecondary: string;
  fgMuted: string;
  surface: string;
  grid: string;
  primary: string;
  series: string[];
  level: Record<'1' | '2' | '3' | '4' | '5' | 'na', string>;
  status: { success: string; warning: string; high: string; critical: string; neutral: string };
}

function readTheme(): ChartTheme {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return {
    dark: document.documentElement.classList.contains('dark'),
    fg: v('--text-primary'),
    fgSecondary: v('--text-secondary'),
    fgMuted: v('--text-muted'),
    surface: v('--bg-surface'),
    grid: v('--grid-line'),
    primary: v('--brand-primary'),
    series: [v('--series-1'), v('--series-2'), v('--series-3'), v('--series-4')],
    level: {
      '1': v('--level-1'),
      '2': v('--level-2'),
      '3': v('--level-3'),
      '4': v('--level-4'),
      '5': v('--level-5'),
      na: v('--level-na'),
    },
    status: {
      success: v('--status-success'),
      warning: v('--status-warning'),
      high: v('--status-high'),
      critical: v('--status-critical'),
      neutral: v('--status-neutral'),
    },
  };
}

/** Tema atual, atualizado quando a classe .dark muda no <html>. */
export function useChartTheme(): ChartTheme {
  const [theme, setTheme] = useState(readTheme);
  useEffect(() => {
    const obs = new MutationObserver(() => setTheme(readTheme()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return theme;
}

/** Texto e tooltip comuns a todos os gráficos (eixos e grelha recessivos). */
export function baseOption(t: ChartTheme) {
  return {
    animationDuration: 400,
    textStyle: { fontFamily: 'Inter Variable, ui-sans-serif, system-ui, sans-serif', color: t.fgSecondary },
    tooltip: {
      backgroundColor: t.dark ? '#0f172a' : '#ffffff',
      borderColor: t.grid,
      textStyle: { color: t.fg, fontSize: 12 },
      extraCssText: 'box-shadow: 0 4px 16px rgb(0 0 0 / 0.12); border-radius: 6px;',
    },
  };
}

export const axisStyle = (t: ChartTheme) => ({
  axisLine: { lineStyle: { color: t.grid } },
  axisTick: { show: false },
  axisLabel: { color: t.fgMuted, fontSize: 11 },
  splitLine: { lineStyle: { color: t.grid, type: 'dashed' as const } },
});

/** Gráfico ECharts (renderizador SVG) com redimensionamento automático. */
export function EChart({
  option,
  className,
  height = 240,
  ariaLabel,
  onClick,
  style,
}: {
  option: EChartsOption;
  className?: string;
  style?: CSSProperties;
  height?: number;
  ariaLabel: string;
  onClick?: (params: { name?: string; data?: unknown; dataIndex?: number; seriesIndex?: number }) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const clickRef = useRef(onClick);
  clickRef.current = onClick;

  useEffect(() => {
    if (!ref.current) return;
    const c = echarts.init(ref.current, undefined, { renderer: 'svg' });
    chart.current = c;
    c.on('click', (p) => clickRef.current?.(p as never));
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      c.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current?.setOption(option, { notMerge: true });
  }, [option]);

  return (
    <div
      ref={ref}
      role="img"
      aria-label={ariaLabel}
      className={cn('w-full', className)}
      style={{ height, ...style }}
    />
  );
}

export const levelKey = (l: number | null | undefined) =>
  l ? (String(l) as '1' | '2' | '3' | '4' | '5') : 'na';
export const fmtEur = (n: number | null | undefined, compact = true) =>
  n == null
    ? '—'
    : n.toLocaleString('pt-PT', {
        style: 'currency',
        currency: 'EUR',
        maximumFractionDigits: compact && Math.abs(n) >= 1000 ? 1 : 0,
        notation: compact && Math.abs(n) >= 10_000 ? 'compact' : 'standard',
      });
export const fmtMonth = (m: string) => {
  const [y, mo] = m.split('-');
  return new Date(Number(y), Number(mo) - 1, 1)
    .toLocaleDateString('pt-PT', { month: 'short' })
    .replace('.', '');
};
