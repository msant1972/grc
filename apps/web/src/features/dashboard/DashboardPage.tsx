import { ArrowRight, Sparkles } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { useActiveOrg, useMe, usePermissions } from '../../hooks/useMe';
import { NIS2_LABELS, ORG_TYPE_LABELS, ROLE_LABELS } from '../../lib/types';
import { greeting } from '../../lib/utils';
import { PageHeader } from '../placeholder/ComingSoon';

const LEVELS = [
  { token: 'bg-level-5', label: '5 — Forte', range: '80–100%', grade: 'A' },
  { token: 'bg-level-4', label: '4 — Bom', range: '60–79%', grade: 'B' },
  { token: 'bg-level-3', label: '3 — Moderado', range: '40–59%', grade: 'C' },
  { token: 'bg-level-2', label: '2 — Fraco', range: '20–39%', grade: 'D' },
  { token: 'bg-level-1', label: '1 — Crítico', range: '0–19%', grade: 'E' },
];

/** Dashboard provisório: banner de boas-vindas (C3) e contexto. Os componentes C1–C17 chegam na Fase 7. */
export function DashboardPage() {
  const { data: me } = useMe();
  const { data: perms } = usePermissions();
  const org = useActiveOrg();
  const firstName = me?.user.fullName.split(' ')[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard Executivo"
        subtitle={org ? `${org.name} · ${ORG_TYPE_LABELS[org.orgType]}` : undefined}
      />

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-primary px-6 py-5 text-white">
        <div>
          <p className="text-lg font-semibold">
            {greeting()}, {firstName}
          </p>
          <p className="mt-0.5 text-sm text-white/80">
            A segurança da informação é responsabilidade de todos.
          </p>
        </div>
        {perms && (
          <div className="flex flex-wrap gap-1.5">
            {perms.roles.map((r) => (
              <span key={r} className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium">
                {ROLE_LABELS[r]}
              </span>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Próximos passos</CardTitle>
            <Badge tone="accent">
              <Sparkles className="size-3" /> vCISO
            </Badge>
          </CardHeader>
          <CardBody className="space-y-4 text-sm text-fg-secondary">
            <p>
              A estrutura do grupo, os papéis e o motor multi-referencial (ISO 27001, NIS2, SOC 2 e RGPD com
              mapeamento cruzado) já estão operacionais. Os restantes módulos ficam disponíveis por fases:
            </p>
            <ol className="space-y-2">
              {[
                ['Fase 4', 'Diagnóstico vCISO, BIA, matriz de riscos 5×5 e Declaração de Aplicabilidade'],
                [
                  'Fase 5',
                  'Políticas com assinatura executiva, incidentes NIS2/RGPD, privacidade e fornecedores',
                ],
                ['Fase 6–7', 'Evidências, auditorias, relatórios, heatmaps e dashboards executivos'],
              ].map(([phase, text]) => (
                <li key={phase} className="flex gap-3">
                  <span className="w-16 shrink-0 font-mono text-xs leading-5 text-fg-muted">{phase}</span>
                  <span>{text}</span>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" asChild>
                <Link to="/frameworks">
                  Referenciais & Matriz <ArrowRight />
                </Link>
              </Button>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/structure">Estrutura societária</Link>
              </Button>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Entidade ativa</CardTitle>
          </CardHeader>
          <CardBody className="space-y-3 text-sm">
            <Row label="Nome" value={org?.name} />
            <Row label="Tipo" value={org && ORG_TYPE_LABELS[org.orgType]} />
            <Row
              label="Classificação NIS2"
              value={
                org?.nis2Classification ? (
                  <Badge
                    tone={
                      org.nis2Classification === 'ESSENTIAL'
                        ? 'critical'
                        : org.nis2Classification === 'IMPORTANT'
                          ? 'warning'
                          : 'neutral'
                    }
                  >
                    {NIS2_LABELS[org.nis2Classification]}
                  </Badge>
                ) : (
                  <span className="text-fg-muted">Por avaliar (Fase 4)</span>
                )
              }
            />
            <Row
              label="Entidades acessíveis"
              value={<span className="font-mono">{me?.organizations.length}</span>}
            />
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Escala de desempenho</CardTitle>
          <span className="text-xs text-fg-muted">Usada em gauges, heatmaps e ratings (secção 5.1)</span>
        </CardHeader>
        <CardBody>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {LEVELS.map((l) => (
              <div key={l.grade} className="overflow-hidden rounded-md border border-border">
                <div className={`h-2 ${l.token}`} />
                <div className="flex items-center justify-between px-3 py-2">
                  <div>
                    <div className="text-sm font-medium text-fg">{l.label}</div>
                    <div className="font-mono text-xs text-fg-muted">{l.range}</div>
                  </div>
                  <span className="text-lg font-bold text-fg-secondary">{l.grade}</span>
                </div>
              </div>
            ))}
          </div>
        </CardBody>
      </Card>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-fg-muted">{label}</span>
      <span className="text-right font-medium text-fg">{value ?? '—'}</span>
    </div>
  );
}
