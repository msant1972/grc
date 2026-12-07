import { useQuery } from '@tanstack/react-query';
import { Siren } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../lib/api';
import type { Deadline } from '../lib/types';
import { formatCountdown } from '../lib/utils';
import { useTenant } from '../stores/session';

const STAGE_LABELS: Record<string, string> = {
  EARLY_WARNING: 'Alerta precoce',
  NOTIFICATION: 'Notificação de incidente',
  INTERMEDIATE_REPORT: 'Relatório intercalar',
  PROGRESS_REPORT: 'Relatório de progresso',
  END_OF_IMPACT: 'Fim do impacto',
  FINAL_REPORT: 'Relatório final',
  SA_NOTIFICATION: 'Notificação à CNPD',
  SA_SUPPLEMENT: 'Informação complementar à CNPD',
  DATA_SUBJECT_COMMUNICATION: 'Comunicação aos titulares',
  DORA_INITIAL: 'DORA — Notificação inicial',
  DORA_INTERMEDIATE: 'DORA — Relatório intercalar',
  DORA_FINAL: 'DORA — Relatório final',
};

/**
 * Banner de crise (secção 5.3): aparece quando há um incidente NIS2/RGPD com prazo a decorrer na entidade
 * (ou em qualquer subsidiária, para papéis de Holding), com cronómetro ao vivo.
 */
export function CrisisBanner() {
  const orgId = useTenant((s) => s.activeOrgId);
  const { data } = useQuery({
    queryKey: ['crisis', orgId],
    queryFn: () => api<Deadline[]>(`/organizations/${orgId}/incidents/active-deadlines`),
    enabled: !!orgId,
    refetchInterval: 60_000,
  });
  const [now, setNow] = useState(() => Date.now());
  const next = data?.[0];

  useEffect(() => {
    if (!next) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [next]);

  if (!next) return null;
  const remaining = new Date(next.dueAt).getTime() - now;

  return (
    <div role="alert" className="flex min-h-10 items-center gap-3 bg-critical px-4 py-1.5 text-sm text-white">
      <Siren className="size-4 shrink-0 animate-pulse" aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        <strong className="font-semibold">{next.regime === 'NIS2' ? 'Incidente NIS2' : 'Violação de dados (RGPD)'}</strong>
        {' · '}
        {next.organizationName} — {next.title} · {STAGE_LABELS[next.stage] ?? next.stage}
        {data.length > 1 && ` (+${data.length - 1} prazos)`}
      </span>
      <span className="font-mono text-base font-semibold tabular-nums" aria-label="Tempo restante">
        {formatCountdown(remaining)}
      </span>
      <Link to="/incidents" className="rounded-md bg-white/15 px-3 py-1 font-medium hover:bg-white/25">
        Abrir Sala de Crise
      </Link>
    </div>
  );
}
