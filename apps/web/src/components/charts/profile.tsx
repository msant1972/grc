import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { orgApi } from '../../lib/org-api';
import { Select } from '../ui/input';
import { Spinner } from '../ui/misc';
import { Tabs } from '../ui/tabs';
import { EChart, baseOption, useChartTheme } from './EChart';
import type { Profile } from '../../features/reporting/types';

/** C14 — Radar "Perfil de Pontuação": atual vs. alvo, cumprimento (%) ou maturidade (0–5), por referencial. */
export function ScoreProfileRadar({
  orgId,
  frameworks,
}: {
  orgId: string;
  frameworks: { code: string; shortName: string }[];
}) {
  const t = useChartTheme();
  const [fw, setFw] = useState(frameworks[0]?.code ?? '');
  const [mode, setMode] = useState<'compliance' | 'maturity'>('compliance');
  const [filter, setFilter] = useState<'all' | 'below'>('all');
  const q = useQuery({
    queryKey: ['profile', orgId, fw, mode],
    queryFn: () => orgApi<Profile>(`/organizations/${orgId}/dashboard/profile?framework=${fw}&mode=${mode}`),
    enabled: !!fw,
  });
  const axes = useMemo(
    () => (q.data?.axes ?? []).filter((a) => filter === 'all' || (a.current ?? 0) < a.target),
    [q.data, filter],
  );
  const option = useMemo(() => {
    const max = q.data?.max ?? 100;
    const short = (s: string) => (s.length > 22 ? `${s.slice(0, 21)}…` : s);
    return {
      ...baseOption(t),
      tooltip: { ...baseOption(t).tooltip, trigger: 'item' },
      legend: {
        bottom: 0,
        itemWidth: 12,
        itemHeight: 8,
        textStyle: { color: t.fgSecondary, fontSize: 11 },
        data: ['Atual', 'Alvo'],
      },
      radar: {
        radius: '62%',
        center: ['50%', '48%'],
        indicator: axes.map((a) => ({ name: short(a.title || a.code), max })),
        axisName: { color: t.fgSecondary, fontSize: 10 },
        splitLine: { lineStyle: { color: t.grid } },
        splitArea: { show: false },
        axisLine: { lineStyle: { color: t.grid } },
      },
      series: [
        {
          type: 'radar',
          data: [
            {
              name: 'Atual',
              value: axes.map((a) => a.current ?? 0),
              areaStyle: { color: t.primary, opacity: 0.2 },
              lineStyle: { color: t.primary, width: 2 },
              itemStyle: { color: t.primary },
              symbolSize: 4,
            },
            {
              name: 'Alvo',
              value: axes.map((a) => a.target),
              lineStyle: { color: t.fgSecondary, type: 'dashed', width: 1.5 },
              itemStyle: { color: t.fgSecondary },
              symbol: 'none',
            },
          ],
        },
      ],
    };
  }, [t, axes, q.data?.max]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="Referencial"
          className="h-8 w-44 text-xs"
          value={fw}
          onChange={(e) => setFw(e.target.value)}
        >
          {frameworks.map((f) => (
            <option key={f.code} value={f.code}>
              {f.shortName}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Escala"
          className="h-8 w-44 text-xs"
          value={mode}
          onChange={(e) => setMode(e.target.value as 'compliance')}
        >
          <option value="compliance">Cumprimento (%)</option>
          <option value="maturity">Maturidade (0–5)</option>
        </Select>
        <div className="ml-auto">
          <Tabs
            tabs={[
              { id: 'all', label: 'Todos' },
              { id: 'below', label: 'Abaixo do Alvo' },
            ]}
            active={filter}
            onChange={setFilter}
          />
        </div>
      </div>
      {q.isLoading && <Spinner className="mx-auto my-16 block" />}
      {q.data && axes.length >= 3 && (
        <EChart option={option} height={320} ariaLabel="Perfil de pontuação: atual vs. alvo" />
      )}
      {q.data && axes.length < 3 && (
        <p className="py-16 text-center text-sm text-fg-muted">
          {mode === 'maturity' && !q.data.assessment
            ? 'Sem diagnóstico de maturidade para este referencial.'
            : filter === 'below'
              ? 'Todos os domínios estão no alvo ou acima (ou há menos de 3 abaixo).'
              : 'Domínios insuficientes para o radar.'}
          {axes.length > 0 && filter === 'below' && ` Abaixo do alvo: ${axes.map((a) => a.code).join(', ')}.`}
        </p>
      )}
      {q.error && <p className="text-sm text-critical">{q.error.message}</p>}
    </div>
  );
}
