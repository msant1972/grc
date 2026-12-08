import { useQuery } from '@tanstack/react-query';
import { BarChart3, PieChart } from 'lucide-react';
import { useMemo, useState } from 'react';
import { axisStyle, baseOption, EChart, useChartTheme } from '../../components/charts/EChart';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { api } from '../../lib/api';

interface Costs {
  month: string;
  totals: {
    currentMonth: number;
    previousMonth: number;
    yearToDate: number;
    currentRequests: number;
    previousRequests: number;
    yearRequests: number;
  };
  byCompany: {
    organizationId: string | null;
    name: string;
    holdingName: string | null;
    costUsd: number;
    requests: number;
  }[];
  daily: { day: string; requests: number; costUsd: number; errors: number }[];
}

const usd = (v: number) => `$${v.toFixed(v < 1 ? 4 : 2)}`;
const MAX_SLICES = 4;

function Stat({ label, value, requests }: { label: string; value: number; requests: number }) {
  return (
    <Card>
      <CardBody>
        <div className="text-xs text-fg-secondary">{label}</div>
        <div className="mt-1 text-2xl font-semibold tabular-nums text-fg">{usd(value)}</div>
        <div className="text-xs text-fg-muted">{requests} pedidos</div>
      </CardBody>
    </Card>
  );
}

/** Plataforma → AI → Resumo Custos: totais, consumo do mês por empresa e pedidos diários. */
export function AiCostsTab() {
  const t = useChartTheme();
  const [month, setMonth] = useState('');
  const q = useQuery({
    queryKey: ['platform-ai-costs', month],
    queryFn: () => api<Costs>(`/platform/ai/costs${month ? `?month=${month}` : ''}`, { tenant: false }),
    placeholderData: (p) => p,
  });
  const d = q.data;

  // Cor por empresa na ordem do ranking (series-1..4); as restantes juntam-se em «Outras».
  const slices = useMemo(() => {
    if (!d) return [];
    const top = d.byCompany.slice(0, MAX_SLICES).map((c, i) => ({ ...c, color: t.series[i]! }));
    const rest = d.byCompany.slice(MAX_SLICES);
    if (rest.length)
      top.push({
        organizationId: null,
        name: 'Outras',
        holdingName: null,
        costUsd: rest.reduce((s, c) => s + c.costUsd, 0),
        requests: rest.reduce((s, c) => s + c.requests, 0),
        color: t.fgMuted,
      });
    return top;
  }, [d, t]);
  const total = slices.reduce((s, c) => s + c.costUsd, 0);

  const pie = {
    ...baseOption(t),
    tooltip: {
      ...baseOption(t).tooltip,
      trigger: 'item',
      formatter: (p: { name: string; value: number; percent: number; data: { requests: number } }) =>
        `${p.name}<br/>${usd(p.value)} · ${p.percent}%<br/>${p.data.requests} pedidos`,
    },
    legend: { bottom: 0, textStyle: { color: t.fgSecondary } },
    series: [
      {
        type: 'pie',
        radius: ['45%', '70%'],
        center: ['50%', '45%'],
        itemStyle: { borderColor: t.surface, borderWidth: 2 },
        label: { show: false },
        data: slices.map((s) => ({
          name: s.name,
          value: s.costUsd,
          requests: s.requests,
          itemStyle: { color: s.color },
        })),
      },
    ],
  };
  const bars = {
    ...baseOption(t),
    grid: { left: 40, right: 12, top: 16, bottom: 28 },
    tooltip: {
      ...baseOption(t).tooltip,
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (ps: { dataIndex: number }[]) => {
        const r = d!.daily[ps[0]!.dataIndex]!;
        return `${r.day}<br/>${r.requests} pedidos · ${usd(r.costUsd)}${r.errors ? `<br/>${r.errors} com erro` : ''}`;
      },
    },
    xAxis: { type: 'category', data: d?.daily.map((r) => r.day.slice(8)) ?? [], ...axisStyle(t) },
    yAxis: { type: 'value', minInterval: 1, ...axisStyle(t) },
    series: [
      {
        type: 'bar',
        data: d?.daily.map((r) => r.requests) ?? [],
        itemStyle: { color: t.series[0], borderRadius: [4, 4, 0, 0] },
        barMaxWidth: 18,
      },
    ],
  };

  return (
    <div className="space-y-6">
      <ErrorText>{q.error?.message}</ErrorText>
      {q.isLoading && <Spinner className="mx-auto my-8 block" />}
      {d && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label="Mês atual" value={d.totals.currentMonth} requests={d.totals.currentRequests} />
            <Stat label="Mês anterior" value={d.totals.previousMonth} requests={d.totals.previousRequests} />
            <Stat label="Desde 1 de janeiro" value={d.totals.yearToDate} requests={d.totals.yearRequests} />
          </div>
          <div className="flex items-center gap-2 text-sm">
            <label htmlFor="cost-month" className="text-fg-secondary">
              Mês dos gráficos
            </label>
            <Input
              id="cost-month"
              type="month"
              className="w-44"
              value={month || d.month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Consumo por empresa</CardTitle>
              </CardHeader>
              <CardBody className="space-y-3">
                {slices.length === 0 || total === 0 ? (
                  <EmptyState icon={PieChart} title="Sem consumo">
                    Não há custos registados neste mês.
                  </EmptyState>
                ) : (
                  <>
                    <EChart option={pie} height={280} ariaLabel="Custo do mês por empresa" />
                    <table className="w-full text-left text-sm">
                      <thead className="text-xs text-fg-muted">
                        <tr>
                          <th>Empresa</th>
                          <th className="text-right">Pedidos</th>
                          <th className="text-right">Custo</th>
                          <th className="text-right">%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {slices.map((s) => (
                          <tr key={s.name} className="border-t border-border">
                            <td className="py-1">
                              <span
                                className="mr-2 inline-block size-2.5 rounded-sm"
                                style={{ background: s.color }}
                                aria-hidden
                              />
                              {s.name}
                              {s.holdingName && s.holdingName !== s.name && (
                                <span className="text-xs text-fg-muted"> · {s.holdingName}</span>
                              )}
                            </td>
                            <td className="text-right tabular-nums">{s.requests}</td>
                            <td className="text-right tabular-nums">{usd(s.costUsd)}</td>
                            <td className="text-right tabular-nums">
                              {((s.costUsd / total) * 100).toFixed(1)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
              </CardBody>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Pedidos por dia</CardTitle>
              </CardHeader>
              <CardBody>
                {d.daily.every((r) => r.requests === 0) ? (
                  <EmptyState icon={BarChart3} title="Sem pedidos">
                    Não houve chamadas ao LLM neste mês.
                  </EmptyState>
                ) : (
                  <EChart option={bars} height={320} ariaLabel="Número de pedidos ao LLM por dia" />
                )}
              </CardBody>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
