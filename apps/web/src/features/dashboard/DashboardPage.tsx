import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Building2, LayoutDashboard } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AttackerViewDonut, SecurityRating } from '../../components/charts/security';
import {
  BurnupChart,
  Donut,
  DomainStatusBars,
  EntityComparisonBars,
  Nis2Radar,
  RiskTreemap,
} from '../../components/charts/composite';
import { FrameworkProgressList, KpiTile, ProgramCard, WelcomeBanner } from '../../components/charts/cards';
import { PostureScore, RiskScenarioGauge, ScoreGauge } from '../../components/charts/gauges';
import { ScoreProfileRadar } from '../../components/charts/profile';
import { DownloadReportButton, OpenTasksList, TaskProgressBySeverity } from '../../components/charts/tasks';
import { useChartTheme } from '../../components/charts/EChart';
import { ScoreValue } from '../../components/compliance';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { EmptyState, ErrorText, Spinner } from '../../components/ui/misc';
import { Tabs } from '../../components/ui/tabs';
import { useActiveOrg, useMe, usePermissions } from '../../hooks/useMe';
import { orgApi } from '../../lib/org-api';
import { NIS2_LABELS, ORG_TYPE_LABELS } from '../../lib/types';
import { cn } from '../../lib/utils';
import { useTenant } from '../../stores/session';
import { PageHeader } from '../placeholder/ComingSoon';
import { fmtDelta, levelOfPct, type EntityDashboard, type GroupDashboard } from '../reporting/types';

/** Dashboards executivos (secção 6): consolidado do grupo (6.1) e operacional da entidade (6.2). */
export function DashboardPage() {
  const orgId = useTenant((s) => s.activeOrgId);
  const org = useActiveOrg();
  const { data: perms } = usePermissions();
  const [params, setParams] = useSearchParams();
  const canGroup =
    !!perms?.permissions['dashboards.group.view']?.read && (perms?.subtreeRoles.length ?? 0) > 0;
  const canEntity = !!perms?.permissions['heatmaps.entity.view']?.read;
  const view =
    (params.get('view') as 'group' | 'entity' | null) ??
    (canGroup && org?.orgType === 'HOLDING' ? 'group' : 'entity');

  if (!orgId || !perms) return <Spinner className="mx-auto my-24 block" />;
  if (!canEntity && !canGroup)
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard Executivo" subtitle={org?.name} />
        <Card>
          <EmptyState icon={LayoutDashboard} title="Sem dashboard para o seu papel">
            Use o menu lateral para aceder às suas tarefas.
          </EmptyState>
        </Card>
      </div>
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard Executivo"
        subtitle={org ? `${org.name} · ${ORG_TYPE_LABELS[org.orgType]}` : undefined}
        actions={
          <DownloadReportButton orgId={orgId} view={view === 'group' && canGroup ? 'group' : 'entity'} />
        }
      />
      {canGroup && canEntity && (
        <Tabs
          tabs={[
            { id: 'group', label: 'Consolidado do grupo' },
            { id: 'entity', label: 'Entidade' },
          ]}
          active={view}
          onChange={(v) => setParams({ view: v }, { replace: true })}
        />
      )}
      {view === 'group' && canGroup ? <GroupView orgId={orgId} /> : <EntityView orgId={orgId} />}
    </div>
  );
}

function Panel({
  title,
  children,
  className,
  actions,
}: {
  title: string;
  children: ReactNode;
  className?: string;
  actions?: ReactNode;
}) {
  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {actions}
      </CardHeader>
      <CardBody className="flex-1">{children}</CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 6.2 — Operacional da entidade
// ---------------------------------------------------------------------------

function EntityView({ orgId }: { orgId: string }) {
  const { data: me } = useMe();
  const t = useChartTheme();
  const q = useQuery({
    queryKey: ['dashboard', orgId],
    queryFn: () => orgApi<EntityDashboard>(`/organizations/${orgId}/dashboard`),
  });
  const exposure = useQuery({
    queryKey: ['exposure-summary', orgId],
    queryFn: () =>
      orgApi<{ lastFindingAt: string | null; sources: string[] }>(`/organizations/${orgId}/exposure/summary`),
    enabled: !!q.data?.rating,
    retry: false,
  });
  if (q.isLoading) return <Spinner className="mx-auto my-24 block" />;
  if (q.error) return <ErrorText>{q.error.message}</ErrorText>;
  const d = q.data!;
  const firstName = me?.user.fullName.split(' ')[0];
  const overallLevel = levelOfPct(d.overall.score);
  const inProgress = d.frameworks.find((f) => f.assessmentId);

  return (
    <div className="space-y-6">
      <WelcomeBanner name={firstName} quote={d.quote} auditor={d.auditor}>
        {d.organization.nis2Classification && (
          <p className="mt-2 text-sm text-white/85">
            Entidade{' '}
            {NIS2_LABELS[d.organization.nis2Classification as 'ESSENTIAL'] ??
              d.organization.nis2Classification}{' '}
            (NIS2) · meta de cumprimento {d.organization.complianceTarget}%
          </p>
        )}
      </WelcomeBanner>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <KpiTile
          label="Cumprimento Global"
          tone="level"
          level={overallLevel}
          value={
            d.overall.score === null
              ? '—'
              : `${d.overall.score.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}%`
          }
          delta={fmtDelta(d.overall.delta)}
          to="/heatmaps"
        />
        <KpiTile
          label="Referenciais em Âmbito"
          tone="blue"
          value={d.tiles.frameworksInScope}
          to="/frameworks?tab=scope"
        />
        <KpiTile label="Tarefas Pendentes" tone="amber" value={d.tiles.pendingTasks} to="/tasks" />
        <KpiTile
          label="Constatações Críticas"
          tone={d.tiles.criticalFindings ? 'red' : 'green'}
          value={d.tiles.criticalFindings}
          to="/exposure?severity=CRITICAL"
        />
        <KpiTile
          label="Pedidos de Titulares em Curso"
          tone="blue"
          value={d.tiles.dsrOpen}
          to="/privacy?tab=dsr"
        />
      </div>

      {/* Primeira fila (6.2): C10, C11, C12, C13 */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Panel title="Pontuação de Postura">
          <PostureScore
            score={d.posture.score}
            trendPct={d.posture.trendPct}
            components={d.posture.components}
            assessmentLink={inProgress ? `/vciso?tab=assessments&id=${inProgress.assessmentId}` : null}
          />
        </Panel>
        <Panel title="Cumprimento por Referencial">
          <FrameworkProgressList
            items={d.frameworks.map((f) => ({
              code: f.code,
              shortName: f.shortName,
              score: f.score,
              level: f.level,
              target: f.targetScore,
            }))}
          />
        </Panel>
        <Panel title="Vista do Atacante">
          {d.rating ? (
            <AttackerViewDonut
              counts={d.rating.bySeverity}
              lastScanAt={exposure.data?.lastFindingAt ?? d.rating.lastScanAt}
              sources={exposure.data?.sources}
            />
          ) : (
            <p className="text-sm text-fg-muted">
              Sem ativos externos registados.{' '}
              <Link to="/exposure" className="text-primary hover:underline">
                Registar domínios
              </Link>
            </p>
          )}
        </Panel>
        <Panel title="Análise de Risco por Cenário">
          <RiskScenarioGauge scenarios={d.risks.scenarios} />
          <p className="mt-2 text-center text-xs text-fg-muted">
            {d.risks.aboveAppetite} de {d.risks.open} riscos acima do apetite ({d.risks.appetite})
          </p>
        </Panel>
      </div>

      {/* Segunda fila (6.2): C14 (2 colunas), C15, C16 */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Panel title="Perfil de Pontuação" className="md:col-span-2">
          {d.frameworks.length ? (
            <ScoreProfileRadar orgId={orgId} frameworks={d.frameworks} />
          ) : (
            <p className="text-sm text-fg-muted">Sem referenciais em âmbito.</p>
          )}
        </Panel>
        <Panel title="Tarefas em Aberto">
          <OpenTasksList data={d.openTasks} />
        </Panel>
        <Panel title="Progresso por Severidade">
          <TaskProgressBySeverity rows={d.taskProgress} totalOpen={d.openTasks.totalOpen} />
        </Panel>
      </div>

      {/* Programas em curso (C2) */}
      {!!d.frameworks.length && (
        <section>
          <h2 className="mb-3 text-sm font-semibold text-fg">Programas em Curso</h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {d.frameworks.map((f) => (
              <ProgramCard
                key={f.code}
                fw={f}
                continueTo={
                  f.assessmentId
                    ? `/vciso?tab=assessments&id=${f.assessmentId}`
                    : `/frameworks?tab=matrix&fw=${f.code}`
                }
              />
            ))}
          </div>
        </section>
      )}

      {d.rating && (
        <Panel
          title="Rating de Segurança Externa"
          actions={
            <Button size="sm" variant="ghost" asChild>
              <Link to="/exposure">
                Superfície de ataque <ArrowRight />
              </Link>
            </Button>
          }
        >
          <SecurityRating rating={d.rating} />
        </Panel>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        {!!d.isoDomains.length && (
          <Panel title="ISO 27001 — estados por domínio do Anexo A">
            <DomainStatusBars domains={d.isoDomains} />
          </Panel>
        )}
        <Panel
          title="Plano de remediação — burn-up semanal"
          actions={
            d.burnup.overdue > 0 ? (
              <Badge tone="critical">{d.burnup.overdue} em atraso</Badge>
            ) : (
              <Badge tone="success">Sem atrasos</Badge>
            )
          }
        >
          {d.burnup.total ? (
            <>
              <BurnupChart weeks={d.burnup.weeks} />
              <div className="mt-2 flex flex-wrap gap-4 text-xs text-fg-secondary">
                {Object.entries(d.burnup.byWave).map(([w, v]) => (
                  <span key={w}>
                    {w.replace('WAVE_', 'Vaga ').replace(/_(\d+)D/, ' ($1d)')}:{' '}
                    <span className="font-mono text-fg">
                      {v.done}/{v.total}
                    </span>
                  </span>
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm text-fg-muted">Sem plano de remediação gerado (diagnóstico vCISO).</p>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Fornecedores por criticidade">
          <Donut
            label="Fornecedores por criticidade"
            center={String(Object.values(d.vendors.byTier).reduce((a, b) => a + b, 0))}
            items={[
              {
                name: 'Tier 1 — Crítico',
                value: d.vendors.byTier.TIER_1_CRITICAL ?? 0,
                color: t.status.critical,
              },
              { name: 'Tier 2 — Alto', value: d.vendors.byTier.TIER_2_HIGH ?? 0, color: t.status.high },
              {
                name: 'Tier 3 — Normal',
                value: d.vendors.byTier.TIER_3_STANDARD ?? 0,
                color: t.status.success,
              },
              { name: 'Por classificar', value: d.vendors.byTier.UNCLASSIFIED ?? 0, color: t.status.neutral },
            ]}
          />
          <p className="mt-1 text-xs text-fg-secondary">
            Cláusulas contratuais NIS2 validadas:{' '}
            <span className="font-mono text-fg">
              {d.vendors.clausesValidatedPct === null ? '—' : `${d.vendors.clausesValidatedPct}%`}
            </span>
          </p>
        </Panel>
        <Panel title="Saúde do cofre de evidências">
          <Donut
            label="Evidências por estado"
            center={String(d.evidence.VALID + d.evidence.EXPIRING_SOON + d.evidence.EXPIRED)}
            items={[
              { name: 'Válidas', value: d.evidence.VALID, color: t.status.success },
              { name: 'A expirar (15 dias)', value: d.evidence.EXPIRING_SOON, color: t.status.warning },
              { name: 'Expiradas', value: d.evidence.EXPIRED, color: t.status.critical },
            ]}
          />
        </Panel>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 6.1 — Consolidado da Holding
// ---------------------------------------------------------------------------

function GroupView({ orgId }: { orgId: string }) {
  const { data: me } = useMe();
  const setActiveOrg = useTenant((s) => s.setActiveOrg);
  const [, setParams] = useSearchParams();
  const q = useQuery({
    queryKey: ['dashboard-group', orgId],
    queryFn: () => orgApi<GroupDashboard>(`/organizations/${orgId}/dashboard/group`),
  });
  if (q.isLoading) return <Spinner className="mx-auto my-24 block" />;
  if (q.error) return <ErrorText>{q.error.message}</ErrorText>;
  const d = q.data!;
  const goEntity = (id: string) => {
    if (me?.organizations.some((o) => o.id === id)) {
      setActiveOrg(id);
      setParams({ view: 'entity' });
    }
  };
  const lvl = levelOfPct(d.overall.score);
  const inc = d.incidents;

  return (
    <div className="space-y-6">
      <WelcomeBanner name={me?.user.fullName.split(' ')[0]} quote={undefined} />

      {/* Faixa de abertura: C1 ×2 + C4 */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card>
          <CardBody className="grid grid-cols-2 gap-2">
            <ScoreGauge value={d.overall.score} target={d.target} caption="Pontuação Global dos Programas" />
            <ScoreGauge value={d.vendorScore} caption="Questionários de Fornecedores" />
          </CardBody>
        </Card>
        <div className="space-y-3">
          <div>
            <h3 className="mb-1.5 text-xs font-medium text-fg-secondary">Visão GRC</h3>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <KpiTile
                label="Cumprimento Global"
                tone="level"
                level={lvl}
                value={
                  d.overall.score === null
                    ? '—'
                    : `${d.overall.score.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}%`
                }
              />
              <KpiTile label="Referenciais em Âmbito" tone="blue" value={d.tiles.frameworksInScope} />
              <KpiTile label="Tarefas Pendentes" tone="amber" value={d.tiles.pendingTasks} />
              <KpiTile
                label="Constatações Críticas"
                tone={d.tiles.criticalFindings ? 'red' : 'green'}
                value={d.tiles.criticalFindings}
              />
            </div>
          </div>
          <div>
            <h3 className="mb-1.5 text-xs font-medium text-fg-secondary">Fornecedores</h3>
            <div className="grid grid-cols-3 gap-3">
              <KpiTile label="Total" tone="blue" value={d.tiles.vendorsTotal} />
              <KpiTile label="Críticos" tone="red" value={d.tiles.vendorsCritical} />
              <KpiTile label="Questionários em Curso" tone="green" value={d.tiles.vendorAssessmentsOpen} />
            </div>
          </div>
        </div>
      </div>

      {/* Cartões de topo (6.1.1) */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Panel title="Cumprimento por referencial">
          <ul className="space-y-2 text-sm">
            {d.frameworks.map((f) => (
              <li key={f.code} className="flex items-center justify-between gap-2">
                <span className="text-fg">{f.shortName}</span>
                <span className="flex items-baseline gap-2">
                  <ScoreValue score={f.score} level={f.level} />
                  {f.delta !== null && (
                    <span
                      className={cn('font-mono text-xs', f.delta >= 0 ? 'text-success' : 'text-critical')}
                    >
                      {fmtDelta(f.delta)}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Certificações & Atestações">
          <ul className="space-y-1 text-sm">
            {d.certifications.byFramework.map((c) => (
              <li key={c.code} className="flex justify-between">
                <span className="text-fg-secondary">{c.shortName}</span>
                <span className="font-mono text-fg">
                  {c.certified}/{c.entities}
                </span>
              </li>
            ))}
          </ul>
          {d.certifications.upcoming[0] && (
            <p className="mt-2 text-xs text-fg-secondary">
              Próxima renovação: {d.certifications.upcoming[0].entity} ·{' '}
              {d.certifications.upcoming[0].framework} ·{' '}
              {new Date(d.certifications.upcoming[0].certifiedUntil).toLocaleDateString('pt-PT')}
            </p>
          )}
          {d.certifications.controlsMissing !== null && (
            <p className="mt-1 text-xs text-fg-secondary">
              Controlos ISO por implementar:{' '}
              <span className="font-mono text-fg">{d.certifications.controlsMissing}</span>
            </p>
          )}
        </Panel>
        <Panel title="Exposição a riscos críticos">
          <div
            className={cn(
              'font-mono text-4xl font-semibold',
              d.riskExposure.aboveAppetite ? 'text-level-1-text' : 'text-level-5-text',
            )}
          >
            {d.riskExposure.aboveAppetite}
          </div>
          <p className="text-xs text-fg-secondary">riscos residuais acima do apetite</p>
          <ul className="mt-2 space-y-0.5 text-xs">
            {d.riskExposure.byEntity
              .filter((e) => e.aboveAppetite)
              .map((e) => (
                <li key={e.id} className="flex justify-between">
                  <span className="truncate text-fg-secondary">{e.name}</span>
                  <span className="font-mono text-fg">{e.aboveAppetite}</span>
                </li>
              ))}
          </ul>
        </Panel>
        <Panel title="Incidentes & prazos ativos">
          <dl className="space-y-1 text-sm">
            <Row label="Incidentes abertos" value={inc.open} />
            <Row label="Notificações NIS2 pendentes" value={inc.nis2Pending} bad={inc.nis2Overdue} />
            <Row label="Notificações RGPD pendentes" value={inc.gdprPending} bad={inc.gdprOverdue} />
            <Row label="Pedidos de titulares" value={inc.dsrOpen} />
          </dl>
          {inc.nextDeadline && (
            <p className="mt-2 text-xs text-fg-secondary">
              Próximo prazo:{' '}
              {new Date(inc.nextDeadline).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })}
            </p>
          )}
        </Panel>
      </div>

      {/* Fila C10 / C12 / C5 */}
      <div className="grid gap-4 md:grid-cols-3">
        <Panel title="Pontuação de Postura do grupo">
          <PostureScore score={d.posture} trendPct={null} />
          <p className="mt-2 text-xs text-fg-muted">Média das entidades com dados.</p>
        </Panel>
        <Panel title="Vista do Atacante (consolidada)">
          <AttackerViewDonut counts={d.attacker.bySeverity} />
        </Panel>
        <Panel title="Rating externo médio">
          <ScoreGauge
            value={d.rating}
            mode="rating"
            caption={`${d.ratedEntities} entidade${d.ratedEntities === 1 ? '' : 's'} com ativos verificados`}
          />
        </Panel>
      </div>

      <Panel
        title="Cumprimento por subsidiária"
        actions={
          <span className="text-xs text-fg-muted">
            Clique numa entidade para abrir o dashboard operacional
          </span>
        }
      >
        {d.entities.some((e) => Object.keys(e.frameworks).length) ? (
          <EntityComparisonBars
            entities={d.entities}
            frameworks={d.frameworks}
            target={d.target}
            onSelect={goEntity}
          />
        ) : (
          <EmptyState icon={Building2} title="Sem referenciais em âmbito nas entidades" />
        )}
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Exposição de risco do grupo (treemap)">
          <RiskTreemap data={d.treemap} />
        </Panel>
        <Panel title="NIS2 Art. 21.º — maturidade comparativa">
          {d.radar ? (
            <Nis2Radar radar={d.radar} />
          ) : (
            <p className="text-sm text-fg-muted">NIS2 não está no âmbito de nenhuma entidade.</p>
          )}
        </Panel>
      </div>

      <Panel
        title="Governação (NIS2 Art. 20.º)"
        actions={
          <span className="text-xs text-fg-secondary">
            Políticas obrigatórias do grupo publicadas:{' '}
            <span className="font-mono text-fg">
              {d.mandatoryPolicies.published}/{d.mandatoryPolicies.total}
            </span>
          </span>
        }
      >
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-fg-secondary">
            <tr>
              <th className="py-1.5 font-medium">Entidade</th>
              <th className="py-1.5 font-medium">Cumprimento</th>
              <th className="py-1.5 font-medium">Postura</th>
              <th className="py-1.5 font-medium">Administração formada</th>
              <th className="py-1.5 font-medium">Tomadas de conhecimento</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {d.governance.map((g) => {
              const e = d.entities.find((x) => x.id === g.id);
              return (
                <tr key={g.id}>
                  <td className="py-2">
                    <button
                      type="button"
                      className="text-left text-fg hover:text-primary hover:underline"
                      onClick={() => goEntity(g.id)}
                    >
                      {' '.repeat((e?.depth ?? 0) * 3)}
                      {g.name}
                    </button>
                  </td>
                  <td className="py-2">{e ? <ScoreValue score={e.overall} level={e.level} /> : '—'}</td>
                  <td className="py-2 font-mono">
                    {e?.posture?.toLocaleString('pt-PT', {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    }) ?? '—'}
                  </td>
                  <td className="py-2 font-mono">
                    {g.boardTrainingPct === null ? (
                      <span className="text-fg-muted">sem membros</span>
                    ) : (
                      `${g.boardTrainingPct}%`
                    )}
                  </td>
                  <td className="py-2 font-mono">
                    {g.acknowledgmentPct === null ? '—' : `${g.acknowledgmentPct}%`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

function Row({ label, value, bad }: { label: string; value: number; bad?: number }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-fg-secondary">{label}</dt>
      <dd className="font-mono text-fg">
        {value}
        {!!bad && <span className="ml-1 text-xs text-critical">({bad} em atraso)</span>}
      </dd>
    </div>
  );
}
