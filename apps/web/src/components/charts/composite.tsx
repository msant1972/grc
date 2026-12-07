import { useMemo } from 'react';
import { EChart, axisStyle, baseOption, useChartTheme } from './EChart';
import type { Counts, GroupDashboard } from '../../features/reporting/types';
import { ASSET_TYPES } from '../../features/risks/types';

const STATUS_ORDER = [
  ['IMPLEMENTED', 'Implementado', '5'],
  ['NEEDS_REVIEW', 'A rever', '3'],
  ['IN_PROGRESS', 'Em curso', '4'],
  ['NOT_STARTED', 'Por iniciar', '1'],
] as const;

/** 6.2.3 — Barras empilhadas (100%) dos estados de implementação nos domínios A.5–A.8. */
export function DomainStatusBars({
  domains,
}: {
  domains: { code: string; title: string; counts: Counts }[];
}) {
  const t = useChartTheme();
  const option = useMemo(() => {
    const ax = axisStyle(t);
    const pct = (c: Counts, k: keyof Counts) => {
      const tot = c.total - c.NOT_APPLICABLE;
      return tot ? Math.round((c[k] / tot) * 1000) / 10 : 0;
    };
    const statusColor: Record<string, string> = {
      '5': t.status.success,
      '4': t.series[0]!,
      '3': t.status.warning,
      '1': t.status.critical,
    };
    return {
      ...baseOption(t),
      grid: { left: 150, right: 16, top: 30, bottom: 20 },
      legend: {
        top: 0,
        left: 0,
        itemWidth: 10,
        itemHeight: 10,
        textStyle: { color: t.fgSecondary, fontSize: 11 },
      },
      tooltip: {
        ...baseOption(t).tooltip,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        valueFormatter: (v: number) => `${v}%`,
      },
      xAxis: { type: 'value', max: 100, ...ax, axisLabel: { ...ax.axisLabel, formatter: '{value}%' } },
      yAxis: {
        type: 'category',
        inverse: true,
        data: domains.map((d) => d.title || d.code),
        ...ax,
        splitLine: { show: false },
        axisLabel: { ...ax.axisLabel, width: 140, overflow: 'truncate' },
      },
      series: STATUS_ORDER.map(([k, label, lv]) => ({
        name: label,
        type: 'bar',
        stack: 's',
        barMaxWidth: 22,
        data: domains.map((d) => pct(d.counts, k)),
        itemStyle: { color: statusColor[lv], borderColor: t.surface, borderWidth: 1 },
      })),
    };
  }, [t, domains]);
  return (
    <EChart
      option={option}
      height={60 + domains.length * 40}
      ariaLabel="Estados de implementação por domínio do Anexo A"
    />
  );
}

const WAVES = [
  ['WAVE_1_30D', 'Vaga 1 (30d)'],
  ['WAVE_2_90D', 'Vaga 2 (90d)'],
  ['WAVE_3_180D', 'Vaga 3 (180d)'],
] as const;

/** 6.2.4 — Burn-up semanal do plano de remediação: concluídas por vaga (área empilhada) vs. planeadas. */
export function BurnupChart({
  weeks,
}: {
  weeks: { week: string; planned: number; done: Record<string, number> }[];
}) {
  const t = useChartTheme();
  const option = useMemo(() => {
    const ax = axisStyle(t);
    return {
      ...baseOption(t),
      grid: { left: 32, right: 16, top: 36, bottom: 24 },
      legend: {
        top: 0,
        left: 0,
        itemWidth: 12,
        itemHeight: 8,
        textStyle: { color: t.fgSecondary, fontSize: 11 },
      },
      tooltip: { ...baseOption(t).tooltip, trigger: 'axis' },
      xAxis: {
        type: 'category',
        data: weeks.map((w) =>
          new Date(w.week).toLocaleDateString('pt-PT', { day: '2-digit', month: 'short' }),
        ),
        ...ax,
        splitLine: { show: false },
      },
      yAxis: { type: 'value', minInterval: 1, ...ax },
      series: [
        ...WAVES.map(([k, label], i) => ({
          name: label,
          type: 'line',
          stack: 'done',
          symbol: 'none',
          lineStyle: { width: 1.5, color: t.series[i] },
          areaStyle: { color: t.series[i], opacity: 0.35 },
          itemStyle: { color: t.series[i] },
          data: weeks.map((w) => (k in w.done ? w.done[k] : null)),
        })),
        {
          name: 'Planeadas (prazo)',
          type: 'line',
          step: 'end',
          symbol: 'none',
          lineStyle: { width: 2, type: 'dashed', color: t.fg },
          itemStyle: { color: t.fg },
          data: weeks.map((w) => w.planned),
        },
      ],
    };
  }, [t, weeks]);
  return <EChart option={option} height={240} ariaLabel="Burn-up do plano de remediação por vaga" />;
}

/** Donut genérico com legenda (fornecedores por criticidade, saúde das evidências). */
export function Donut({
  items,
  center,
  label,
  height = 170,
}: {
  items: { name: string; value: number; color: string }[];
  center: string;
  label: string;
  height?: number;
}) {
  const t = useChartTheme();
  const option = useMemo(
    () => ({
      ...baseOption(t),
      tooltip: { ...baseOption(t).tooltip, trigger: 'item', formatter: '{b}: {c} ({d}%)' },
      legend: {
        orient: 'vertical',
        right: 0,
        top: 'middle',
        itemWidth: 10,
        itemHeight: 10,
        textStyle: { color: t.fgSecondary, fontSize: 11 },
      },
      series: [
        {
          type: 'pie',
          radius: ['55%', '80%'],
          center: ['32%', '50%'],
          padAngle: 2,
          itemStyle: { borderRadius: 3, borderColor: t.surface, borderWidth: 2 },
          label: {
            show: true,
            position: 'center',
            formatter: center,
            color: t.fg,
            fontSize: 18,
            fontWeight: 600,
            fontFamily: 'JetBrains Mono Variable, monospace',
          },
          emphasis: { scale: false },
          data: items
            .filter((i) => i.value)
            .map((i) => ({ name: `${i.name} (${i.value})`, value: i.value, itemStyle: { color: i.color } })),
        },
      ],
    }),
    [t, items, center],
  );
  if (!items.some((i) => i.value))
    return <p className="py-10 text-center text-sm text-fg-muted">Sem dados.</p>;
  return <EChart option={option} height={height} ariaLabel={label} />;
}

/** 6.1.2 — Barras horizontais agrupadas por subsidiária (uma barra por referencial) com a meta tracejada. */
export function EntityComparisonBars({
  entities,
  frameworks,
  target,
  onSelect,
}: {
  entities: GroupDashboard['entities'];
  frameworks: { code: string; shortName: string }[];
  target: number;
  onSelect: (id: string) => void;
}) {
  const t = useChartTheme();
  const option = useMemo(() => {
    const ax = axisStyle(t);
    const ents = entities.filter((e) => Object.keys(e.frameworks).length);
    return {
      ...baseOption(t),
      grid: { left: 190, right: 24, top: 32, bottom: 24 },
      legend: {
        top: 0,
        left: 0,
        itemWidth: 10,
        itemHeight: 10,
        textStyle: { color: t.fgSecondary, fontSize: 11 },
      },
      tooltip: {
        ...baseOption(t).tooltip,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        valueFormatter: (v: number | null) => (v == null ? 'fora de âmbito' : `${v}%`),
      },
      xAxis: { type: 'value', max: 100, ...ax, axisLabel: { ...ax.axisLabel, formatter: '{value}%' } },
      yAxis: {
        type: 'category',
        inverse: true,
        data: ents.map(
          (e) =>
            `${e.name}${e.nis2Classification === 'ESSENTIAL' ? '  [Essencial]' : e.nis2Classification === 'IMPORTANT' ? '  [Importante]' : ''}`,
        ),
        ...ax,
        splitLine: { show: false },
        axisLabel: { ...ax.axisLabel, width: 180, overflow: 'truncate', color: t.fgSecondary },
        triggerEvent: true,
      },
      series: frameworks.slice(0, 4).map((f, i) => ({
        name: f.shortName,
        type: 'bar',
        barMaxWidth: 12,
        barGap: '20%',
        data: ents.map((e) => ({ value: e.frameworks[f.code]?.score ?? null, entityId: e.id })),
        itemStyle: { color: t.series[i], borderRadius: [0, 4, 4, 0] },
        markLine:
          i === 0
            ? {
                symbol: 'none',
                silent: true,
                label: { formatter: `Meta ${target}%`, color: t.fgSecondary, fontSize: 10 },
                lineStyle: { color: t.fg, type: 'dashed', width: 1 },
                data: [{ xAxis: target }],
              }
            : undefined,
      })),
    };
  }, [t, entities, frameworks, target]);
  const ents = entities.filter((e) => Object.keys(e.frameworks).length);
  return (
    <EChart
      option={option}
      height={70 + ents.length * Math.max(36, frameworks.length * 16)}
      ariaLabel="Cumprimento por subsidiária e referencial"
      onClick={(p) => {
        const d = p.data as { entityId?: string } | undefined;
        if (d?.entityId) onSelect(d.entityId);
        else if (p.dataIndex === undefined && p.name) {
          const e = ents.find((x) => p.name!.startsWith(x.name));
          if (e) onSelect(e.id);
        } else if (p.dataIndex !== undefined && ents[p.dataIndex]) onSelect(ents[p.dataIndex]!.id);
      }}
    />
  );
}

const ASSET_LABELS: Record<string, string> = { ...ASSET_TYPES, SEM_ATIVO: 'Sem ativo' };

/** 6.1.3 — Treemap da exposição: riscos abertos por subsidiária e tipo de ativo, cor do pior nível. */
export function RiskTreemap({ data }: { data: GroupDashboard['treemap'] }) {
  const t = useChartTheme();
  const option = useMemo(() => {
    const color = (lv: string) =>
      ({ LOW: t.status.success, MEDIUM: t.status.warning, HIGH: t.status.high, CRITICAL: t.status.critical })[
        lv
      ] ?? t.status.neutral;
    return {
      ...baseOption(t),
      tooltip: {
        ...baseOption(t).tooltip,
        formatter: (p: { name: string; value: number; data: { maxScore?: number } }) =>
          `${p.name}: ${p.value} risco${p.value === 1 ? '' : 's'}${p.data.maxScore ? ` · pior pontuação ${p.data.maxScore}/25` : ''}`,
      },
      series: [
        {
          type: 'treemap',
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          width: '100%',
          height: '100%',
          top: 0,
          left: 0,
          upperLabel: { show: true, height: 20, color: t.fg, fontSize: 11 },
          label: { color: '#fff', fontSize: 11, formatter: '{b}\n{c}' },
          itemStyle: { borderColor: t.surface, borderWidth: 2, gapWidth: 2 },
          levels: [
            { itemStyle: { borderColor: t.grid, borderWidth: 0, gapWidth: 4 }, upperLabel: { show: true } },
            {},
          ],
          data: data.map((e) => ({
            name: e.name,
            itemStyle: { color: t.dark ? '#1e293b' : '#f1f5f9' },
            children: e.children.map((c) => ({
              name: ASSET_LABELS[c.name] ?? c.name,
              value: c.value,
              maxScore: c.maxScore,
              itemStyle: { color: color(c.level) },
            })),
          })),
        },
      ],
    };
  }, [t, data]);
  if (!data.length)
    return <p className="py-10 text-center text-sm text-fg-muted">Sem riscos abertos no grupo.</p>;
  return (
    <EChart
      option={option}
      height={260}
      ariaLabel="Treemap de riscos abertos por subsidiária e tipo de ativo"
    />
  );
}

/** 6.1.4 — Radar NIS2 Art. 21.º: média do grupo, líder e maior lacuna. */
export function Nis2Radar({ radar }: { radar: NonNullable<GroupDashboard['radar']> }) {
  const t = useChartTheme();
  const option = useMemo(() => {
    const series = [
      { name: 'Média do grupo', value: radar.average, color: t.series[0]! },
      { name: `Líder: ${radar.leader.name}`, value: radar.leader.values, color: t.series[2]! },
      ...(radar.laggard
        ? [{ name: `Maior lacuna: ${radar.laggard.name}`, value: radar.laggard.values, color: t.series[1]! }]
        : []),
    ];
    return {
      ...baseOption(t),
      tooltip: { ...baseOption(t).tooltip, trigger: 'item' },
      legend: { bottom: 0, itemWidth: 12, itemHeight: 8, textStyle: { color: t.fgSecondary, fontSize: 11 } },
      radar: {
        radius: '60%',
        center: ['50%', '46%'],
        indicator: radar.axes.map((a) => ({ name: a.code.replace(/^NIS2[._-]?/, ''), max: 100 })),
        axisName: { color: t.fgSecondary, fontSize: 10 },
        splitLine: { lineStyle: { color: t.grid } },
        splitArea: { show: false },
        axisLine: { lineStyle: { color: t.grid } },
      },
      series: [
        {
          type: 'radar',
          data: series.map((s, i) => ({
            name: s.name,
            value: s.value,
            lineStyle: { color: s.color, width: 2, type: i === 0 ? 'solid' : 'dashed' },
            itemStyle: { color: s.color },
            areaStyle: i === 0 ? { color: s.color, opacity: 0.15 } : undefined,
            symbolSize: 4,
          })),
        },
      ],
    };
  }, [t, radar]);
  return (
    <div>
      <EChart option={option} height={320} ariaLabel="Radar NIS2 Art. 21.º por subsidiária" />
      <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-0.5 text-[11px] text-fg-muted">
        {radar.axes.map((a) => (
          <li key={a.code} className="truncate">
            <span className="font-mono">{a.code.replace(/^NIS2[._-]?/, '')}</span> {a.title}
          </li>
        ))}
      </ul>
    </div>
  );
}
