import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { openStored, storedSize } from '../../common/storage/storage';
import { contentDisposition } from '../evidence/evidence.service';
import { CatalogService } from '../frameworks/catalog.service';
import {
  performanceLevel,
  requirementsInScope,
  scoreFramework,
  STATUS_SCORE,
  effectiveStatus,
} from '../frameworks/scoring';
import { contractGaps, type ClauseKey, type ClauseState, type Tier } from '../vendors/vendor-tiering';
import { can, canManage, scopesFor, type Action } from '../rbac/permissions';
import type { Role } from '../rbac/roles';
import { riskLevel, currentScore } from '../risks/risk-math';
import {
  complianceFor,
  implementedSet,
  QUERY_KEY_LABELS,
  QUERY_KEYS,
  ratingFor,
  riskExposure,
  snapshotOrg,
  type QueryKey,
} from './engine';
import { crossCoverage, delta, kpiStatus, nextRunAt, postureScore, weightedCompliance } from './indicators';
import { HEATMAP_VIEWS } from './reporting.schemas';
import type {
  DashboardSnapshotSchema,
  HeatmapQuerySchema,
  HistoryQuerySchema,
  KpiDefinitionSchema,
  KpiQuerySchema,
  OrgSettingsSchema,
  ProfileQuerySchema,
  ReportDefinitionSchema,
  UpdateKpiDefinitionSchema,
  UpdateReportDefinitionSchema,
} from './reporting.schemas';
import { TEMPLATES } from './templates';

type I<T extends z.ZodType> = z.infer<T>;
const uuidArr = (ids: readonly string[]) => sql`${`{${ids.join(',')}}`}::uuid[]`;
const r2 = (n: number) => Math.round(n * 100) / 100;

const QUOTES = [
  'A segurança da informação é responsabilidade de todos.',
  'Na dúvida, não clique: confirme o remetente por outro canal.',
  'Uma cópia de segurança só existe se o restauro foi testado.',
  'Bloqueie o ecrã sempre que se afastar do posto de trabalho.',
  'Reporte cedo: um incidente comunicado a tempo custa menos.',
  'Palavras-passe longas e MFA travam a maioria dos ataques.',
  'Partilhe dados pessoais apenas com quem precisa de os conhecer.',
];

/** Último dia de cada um dos últimos n meses (inclui o mês corrente), em AAAA-MM. */
function lastMonths(n: number, now = new Date()): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

/**
 * Reporting (secções 4.10, 4.11 e 6): dashboards da entidade e do grupo, heatmaps, histórico de cumprimento,
 * biblioteca de KPIs/KRIs e modelos de relatório (gerados pelo worker).
 */
@Injectable()
export class ReportingService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    private readonly catalog: CatalogService,
  ) {}

  private get roles(): Role[] {
    return this.ctx.tenant.roles;
  }
  private get me() {
    return this.ctx.user.id;
  }
  private get db() {
    return this.ctx.db;
  }
  private async q<T>(query: SQL): Promise<T[]> {
    return (await this.db.execute(query)).rows as T[];
  }
  private assertRead(action: Action, msg = 'Sem permissão para esta vista') {
    if (!can(this.roles, action, 'read')) throw new ForbiddenException(msg);
  }
  private get groupView() {
    return can(this.roles, 'dashboards.group.view', 'read');
  }

  /** Entidades consolidáveis: a sub-árvore autorizada (com o dashboard de grupo) ou só a entidade ativa. */
  private async entities(orgId: string, nis2?: string) {
    const ids = this.groupView ? this.ctx.tenant.orgIds : [orgId];
    const list = await this.q<{
      id: string;
      name: string;
      org_type: string;
      nis2_classification: string | null;
      parent_id: string | null;
      depth: number;
    }>(
      sql`select o.id, o.name, o.org_type, o.nis2_classification, o.parent_id, nlevel(o.path) as depth
            from organizations o
           where o.id = any(${uuidArr(ids)})
             and o.path <@ (select path from organizations where id = ${orgId})
           order by o.path`,
    );
    return list.filter((e) => !nis2 || e.nis2_classification === nis2);
  }

  // ---------------------------------------------------------------------------
  // Dashboard operacional da entidade (6.2)
  // ---------------------------------------------------------------------------

  async dashboard(orgId: string) {
    this.assertRead('heatmaps.entity.view');
    const [org] = await this.q<{
      id: string;
      name: string;
      org_type: string;
      nis2_classification: string | null;
      compliance_target: string;
    }>(
      sql`select id, name, org_type, nis2_classification, compliance_target from organizations where id = ${orgId}`,
    );
    if (!org) throw new NotFoundException('Organização não encontrada');

    const snap = await snapshotOrg(this.db, this.catalog, orgId);
    const history = await this.monthlyHistory([orgId], 8);
    const kpiHist = await this.kpiHistory(orgId, ['POSTURE_SCORE', 'COMPLIANCE_OVERALL'], 2);
    const months = lastMonths(8);

    const lastChange = await this.q<{ code: string; at: string | null }>(
      sql`select f.code, max(oc.updated_at)::text as at
            from organization_frameworks ofw
            join frameworks f on f.id = ofw.framework_id
            join organization_controls oc on oc.organization_id = ofw.organization_id
           where ofw.organization_id = ${orgId}
           group by f.code`,
    );
    const assessments = await this.q<{ id: string; code: string; status: string }>(
      sql`select a.id, f.code, a.status from maturity_assessments a join frameworks f on f.id = a.framework_id
           where a.organization_id = ${orgId} and a.status = 'IN_PROGRESS' order by a.created_at desc`,
    );

    const frameworks = snap.compliance.frameworks.map((f) => {
      const trend = months.map((m) => ({
        month: m,
        score:
          m === months[months.length - 1] ? f.score : (history.get(`${orgId}|${f.frameworkId}|${m}`) ?? null),
      }));
      const prev = trend[trend.length - 2]?.score ?? null;
      return {
        code: f.code,
        shortName: f.shortName,
        name: f.name,
        score: f.score,
        level: f.level,
        targetScore: f.targetScore,
        certificationStatus: f.certificationStatus,
        certifiedUntil: f.certifiedUntil,
        startedAt: f.startedAt,
        lastChangeAt: lastChange.find((c) => c.code === f.code)?.at ?? null,
        counts: f.counts,
        trend,
        delta: delta(f.score, prev),
        assessmentId: assessments.find((a) => a.code === f.code)?.id ?? null,
      };
    });

    const prevCompliance = kpiHist.COMPLIANCE_OVERALL?.previous ?? null;
    const prevPosture = kpiHist.POSTURE_SCORE?.previous ?? null;

    const [tiles] = await this.q<Record<string, string>>(
      sql`select
        (select count(*) from remediation_tasks where organization_id = ${orgId} and status <> 'DONE')
          + (select count(*) from audit_requests where organization_id = ${orgId} and status in ('OPEN', 'RETURNED')) as pending_tasks,
        (select count(*) from audit_findings where organization_id = ${orgId} and finding_type = 'MAJOR_NC' and status <> 'VERIFIED_CLOSED')
          + (select count(*) from security_findings where organization_id = ${orgId} and status = 'OPEN' and severity = 'CRITICAL' and vendor_id is null) as critical_findings,
        (select count(*) from data_subject_requests where organization_id = ${orgId} and status not in ('COMPLETED', 'REJECTED')) as dsr_open,
        (select count(*) from vendors where status <> 'OFFBOARDED') as vendors_total,
        (select count(*) from vendors where status <> 'OFFBOARDED' and tier = 'TIER_1_CRITICAL') as vendors_critical,
        (select count(*) from vendor_assessments where organization_id = ${orgId} and completed_at is null) as vendor_assessments_open,
        (select avg(calculated_score) from vendor_assessments where organization_id = ${orgId} and completed_at > now() - interval '12 months') as vendor_score`,
    );

    // Riscos (cenários para C13 e resumo).
    const riskRows = await this.q<{
      id: string;
      title: string;
      inherent_likelihood: number;
      inherent_impact: number;
      residual_likelihood: number | null;
      residual_impact: number | null;
      status: string;
    }>(
      sql`select id, title, inherent_likelihood, inherent_impact, residual_likelihood, residual_impact, status
            from risks where organization_id = ${orgId} and status <> 'CLOSED'
           order by coalesce(residual_likelihood * residual_impact, inherent_likelihood * inherent_impact) desc, title
           limit 50`,
    );
    const scenarios = riskRows.map((r) => {
      const residual = !!(r.residual_likelihood && r.residual_impact);
      const score = currentScore({
        inherentLikelihood: r.inherent_likelihood,
        inherentImpact: r.inherent_impact,
        residualLikelihood: r.residual_likelihood,
        residualImpact: r.residual_impact,
      });
      return {
        id: r.id,
        title: r.title,
        score,
        gauge: r2((score * 10) / 25),
        level: riskLevel(score),
        residual,
      };
    });

    // Domínios ISO A.5–A.8 (barras empilhadas, 6.2.3).
    const iso = snap.compliance.frameworks.find((f) => f.isPivot);
    const isoDomains = iso
      ? iso.domains
          .filter((d) => d.code.startsWith('A.'))
          .map((d) => ({ code: d.code, title: d.title, counts: d.counts, score: d.score }))
      : [];

    const evidence = await this.q<{ status: string; n: number }>(
      sql`select status, count(*)::int as n from evidences where organization_id = ${orgId} group by status`,
    );
    const vendorRows = await this.q<{
      tier: Tier | null;
      processes_personal_data: boolean;
      contract_clauses_status: Partial<Record<ClauseKey, ClauseState>>;
      hours: number | null;
    }>(
      sql`select v.tier, v.processes_personal_data, v.contract_clauses_status, o.vendor_notification_hours as hours
            from vendors v join organizations o on o.id = ${orgId}
           where v.status <> 'OFFBOARDED'`,
    );
    const vendorTiers = ['TIER_1_CRITICAL', 'TIER_2_HIGH', 'TIER_3_STANDARD', null]
      .map((tier) => {
        const l = vendorRows.filter((v) => v.tier === tier);
        return {
          tier,
          n: l.length,
          clauses_ok: l.filter(
            (v) =>
              v.tier &&
              !contractGaps(v.tier, v.processes_personal_data, v.contract_clauses_status ?? {}, v.hours ?? 12)
                .gaps.length,
          ).length,
        };
      })
      .filter((t) => t.n);

    const opsData = await this.operations(orgId);
    const auditor = this.roles.some((r) => r === 'HOLDING_AUDITOR' || r === 'ENTITY_AUDITOR')
      ? await this.auditorStats(orgId)
      : null;

    const hasRating = snap.rating.score !== null || snap.rating.assets > 0;
    return {
      organization: {
        id: org.id,
        name: org.name,
        orgType: org.org_type,
        nis2Classification: org.nis2_classification,
        complianceTarget: Number(org.compliance_target),
      },
      quote: QUOTES[new Date().getUTCDate() % QUOTES.length],
      overall: {
        score: snap.compliance.overall,
        level: performanceLevel(snap.compliance.overall),
        delta: delta(snap.compliance.overall, prevCompliance),
      },
      frameworks,
      posture: {
        score: snap.posture,
        delta: delta(snap.posture, prevPosture),
        trendPct:
          snap.posture !== null && prevPosture
            ? r2(((snap.posture - prevPosture) / prevPosture) * 100)
            : null,
        components: {
          compliance: snap.compliance.overall,
          rating: snap.rating.score,
          exposurePct: snap.exposure.exposurePct,
        },
      },
      rating: hasRating ? this.ratingDto(snap.rating) : null,
      tiles: {
        overall: snap.compliance.overall,
        frameworksInScope: frameworks.length,
        pendingTasks: Number(tiles?.pending_tasks ?? 0),
        criticalFindings: Number(tiles?.critical_findings ?? 0),
        dsrOpen: Number(tiles?.dsr_open ?? 0),
        vendorsTotal: Number(tiles?.vendors_total ?? 0),
        vendorsCritical: Number(tiles?.vendors_critical ?? 0),
        vendorAssessmentsOpen: Number(tiles?.vendor_assessments_open ?? 0),
        vendorScore: tiles?.vendor_score == null ? null : r2(Number(tiles.vendor_score)),
      },
      risks: {
        appetite: snap.exposure.appetite,
        open: snap.exposure.open,
        aboveAppetite: snap.exposure.aboveAppetite,
        scenarios,
      },
      isoDomains,
      evidence: {
        VALID: evidence.find((e) => e.status === 'VALID')?.n ?? 0,
        EXPIRING_SOON: evidence.find((e) => e.status === 'EXPIRING_SOON')?.n ?? 0,
        EXPIRED: evidence.find((e) => e.status === 'EXPIRED')?.n ?? 0,
      },
      vendors: {
        byTier: Object.fromEntries(vendorTiers.map((t) => [t.tier ?? 'UNCLASSIFIED', t.n])),
        tier1: vendorTiers.find((t) => t.tier === 'TIER_1_CRITICAL')?.n ?? 0,
        clausesValidatedPct: (() => {
          const tot = vendorTiers.reduce((a, t) => a + t.n, 0);
          return tot ? r2((vendorTiers.reduce((a, t) => a + t.clauses_ok, 0) / tot) * 100) : null;
        })(),
      },
      ...opsData,
      susceptibility: { index: snap.susceptibility.index },
      auditor,
    };
  }

  private ratingDto(r: Awaited<ReturnType<typeof ratingFor>> extends Map<string, infer V> ? V : never) {
    return {
      score: r.score,
      grade: r.grade,
      factors: r.factors,
      bySeverity: r.bySeverity,
      topIssues: r.topIssues,
      lastScanAt: r.lastScanAt,
      assets: r.assets,
      verifiedAssets: r.verifiedAssets,
    };
  }

  /** Tarefas em aberto (C15), progresso por severidade (C16) e burn-up do plano (6.2.4). */
  private async operations(orgId: string) {
    const onlyMine = !scopesFor(this.roles, 'risks.edit').some((s) => s !== 'ASSIGNED');
    const mine = onlyMine ? sql`and assignee_id = ${this.me}` : sql``;
    const tasks = await this.q<{
      id: string;
      title: string;
      severity: string | null;
      recurrence: string | null;
      status: string;
      due_date: string | null;
      wave: string | null;
      created_at: string;
      completed_at: string | null;
    }>(
      sql`select id, title, severity, recurrence, status, due_date::text, wave, created_at::text, completed_at::text
            from remediation_tasks where organization_id = ${orgId} ${mine}`,
    );
    const requests = await this.q<{
      id: string;
      description: string;
      due_date: string | null;
      audit_id: string;
    }>(
      sql`select id, description, due_date::text, audit_id from audit_requests
           where organization_id = ${orgId} and status in ('OPEN', 'RETURNED')
             ${onlyMine ? sql`and assignee_id = ${this.me}` : sql``}
           order by due_date nulls last limit 30`,
    );
    const today = new Date().toISOString().slice(0, 10);
    const open = tasks.filter((t) => t.status !== 'DONE');
    const item = (t: (typeof tasks)[number]) => ({
      id: t.id,
      kind: 'TASK' as const,
      title: t.title,
      severity: t.severity ?? 'MEDIUM',
      dueDate: t.due_date,
      overdue: !!t.due_date && t.due_date < today,
      recurrence: t.recurrence,
      link: `/tasks?id=${t.id}`,
    });
    const byDue = (a: { dueDate: string | null }, b: { dueDate: string | null }) =>
      (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999');
    const upcoming = [
      ...open.filter((t) => !t.recurrence).map(item),
      ...requests.map((r) => ({
        id: r.id,
        kind: 'AUDIT_REQUEST' as const,
        title: r.description,
        severity: 'MEDIUM',
        dueDate: r.due_date,
        overdue: !!r.due_date && r.due_date < today,
        recurrence: null,
        link: `/audits?id=${r.audit_id}`,
      })),
    ].sort(byDue);

    const sev = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
    const progress = sev.map((s) => {
      const all = tasks.filter((t) => (t.severity ?? 'MEDIUM') === s && !t.recurrence);
      const done = all.filter((t) => t.status === 'DONE').length;
      return {
        key: s,
        total: all.length,
        done,
        open: all.length - done,
        pct: all.length ? r2((done / all.length) * 100) : null,
      };
    });
    const rec = tasks.filter((t) => t.recurrence);
    const recDone = rec.filter((t) => t.status === 'DONE').length;
    progress.push({
      key: 'RECURRING' as never,
      total: rec.length,
      done: recDone,
      open: rec.length - recDone,
      pct: rec.length ? r2((recDone / rec.length) * 100) : null,
    });

    // Burn-up semanal (12 semanas): concluídas acumuladas vs. planeadas (prazo) acumuladas, por vaga.
    const waves = ['WAVE_1_30D', 'WAVE_2_90D', 'WAVE_3_180D'] as const;
    const planTasks = tasks.filter((t) => t.wave);
    const weeks: { week: string; planned: number; done: Record<string, number> }[] = [];
    const now = new Date();
    const monday = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7)),
    );
    for (let i = 11; i >= -4; i--) {
      const end = new Date(monday.getTime() + (7 - i * 7) * 86400000 - 1);
      const endIso = end.toISOString().slice(0, 10);
      const done: Record<string, number> = {};
      for (const w of waves)
        done[w] = planTasks.filter(
          (t) => t.wave === w && t.completed_at && t.completed_at.slice(0, 10) <= endIso,
        ).length;
      weeks.push({
        week: new Date(monday.getTime() - i * 7 * 86400000).toISOString().slice(0, 10),
        planned: planTasks.filter((t) => t.due_date && t.due_date <= endIso).length,
        done: i < 0 ? {} : done,
      });
    }
    const burnup = {
      total: planTasks.length,
      overdue: planTasks.filter((t) => t.status !== 'DONE' && t.due_date && t.due_date < today).length,
      byWave: Object.fromEntries(
        waves.map((w) => {
          const l = planTasks.filter((t) => t.wave === w);
          return [w, { total: l.length, done: l.filter((t) => t.status === 'DONE').length }];
        }),
      ),
      weeks,
    };

    return {
      openTasks: {
        recurring: open
          .filter((t) => t.recurrence)
          .map(item)
          .sort(byDue)
          .slice(0, 10),
        upcoming: upcoming.slice(0, 10),
        critical: open
          .filter((t) => t.severity === 'CRITICAL' || t.severity === 'HIGH')
          .map(item)
          .sort(byDue)
          .slice(0, 10),
        totalOpen: open.length + requests.length,
      },
      taskProgress: progress,
      burnup,
    };
  }

  /** Variante do banner para auditores (C3). */
  private async auditorStats(orgId: string) {
    const [r] = await this.q<Record<string, number>>(
      sql`select
        (select count(*) from audits where organization_id = ${orgId} and status <> 'COMPLETED')::int as open_audits,
        (select count(*) from audit_requests where organization_id = ${orgId} and status = 'OPEN')::int as requests_open,
        (select count(*) from audit_requests where organization_id = ${orgId} and status = 'RETURNED')::int as requests_returned,
        (select count(*) from audit_requests where organization_id = ${orgId} and status = 'SUBMITTED')::int as requests_submitted,
        (select count(*) from audit_requests where organization_id = ${orgId} and status = 'ACCEPTED')::int as requests_accepted,
        (select count(*) from remediation_tasks where organization_id = ${orgId} and status = 'IN_PROGRESS')::int as tasks_in_progress`,
    );
    return r ?? null;
  }

  /** Perfil de pontuação (C14): cumprimento por domínio vs. meta, ou maturidade (0–5) vs. alvo do diagnóstico. */
  async profile(orgId: string, q: I<typeof ProfileQuerySchema>) {
    this.assertRead('heatmaps.entity.view');
    const fw = await this.catalog.framework(q.framework);
    if (q.mode === 'compliance') {
      const c = (await complianceFor(this.db, this.catalog, [orgId])).get(orgId)!;
      const f = c.frameworks.find((x) => x.code === fw.code);
      if (!f) throw new NotFoundException(`${fw.shortName} não está no âmbito desta entidade`);
      return {
        framework: fw.code,
        mode: q.mode,
        max: 100,
        axes: f.domains.map((d) => ({
          code: d.code,
          title: d.title,
          current: d.score,
          target: f.targetScore,
        })),
      };
    }
    const [a] = await this.q<{ id: string; target_maturity: number; status: string; created_at: string }>(
      sql`select id, target_maturity, status, created_at::text from maturity_assessments
           where organization_id = ${orgId} and framework_id = ${fw.id} and status <> 'ARCHIVED'
           order by (status = 'COMPLETED') desc, created_at desc limit 1`,
    );
    if (!a) return { framework: fw.code, mode: q.mode, max: 5, assessment: null, axes: [] };
    const resp = await this.q<{ control_id: string; current_maturity: number }>(
      sql`select control_id, current_maturity from assessment_responses where assessment_id = ${a.id}`,
    );
    const domainOf = new Map(fw.requirements.map((r) => [r.id, r.domain]));
    const sums = new Map<string, { s: number; n: number }>();
    for (const r of resp) {
      const d = domainOf.get(r.control_id);
      if (!d) continue;
      const e = sums.get(d) ?? { s: 0, n: 0 };
      e.s += r.current_maturity;
      e.n++;
      sums.set(d, e);
    }
    return {
      framework: fw.code,
      mode: q.mode,
      max: 5,
      assessment: { id: a.id, status: a.status, createdAt: a.created_at },
      axes: fw.groups
        .filter((g) => sums.has(g.code))
        .map((g) => {
          const e = sums.get(g.code)!;
          return { code: g.code, title: g.title, current: r2(e.s / e.n), target: a.target_maturity };
        }),
    };
  }

  // ---------------------------------------------------------------------------
  // Dashboard consolidado do grupo (6.1)
  // ---------------------------------------------------------------------------

  async groupDashboard(orgId: string) {
    this.assertRead('dashboards.group.view', 'Sem acesso ao dashboard consolidado');
    const [root] = await this.q<{ compliance_target: string; name: string }>(
      sql`select compliance_target, name from organizations where id = ${orgId}`,
    );
    const ents = await this.entities(orgId);
    const ids = ents.map((e) => e.id);
    const comp = await complianceFor(this.db, this.catalog, ids);
    const ratings = await ratingFor(this.db, ids);
    const exposure = await riskExposure(this.db, ids);
    const history = await this.monthlyHistory(ids, 2);
    const prevMonth = lastMonths(2)[0]!;

    const entities = ents.map((e) => {
      const c = comp.get(e.id)!;
      const rt = ratings.get(e.id)!;
      const ex = exposure.get(e.id);
      return {
        id: e.id,
        name: e.name,
        orgType: e.org_type,
        nis2Classification: e.nis2_classification,
        parentId: e.parent_id,
        depth: e.depth,
        overall: c.overall,
        level: performanceLevel(c.overall),
        posture: postureScore(c.overall, rt.score, ex?.exposurePct ?? 0),
        rating: rt.score,
        ratingGrade: rt.grade,
        aboveAppetite: ex?.aboveAppetite ?? 0,
        frameworks: Object.fromEntries(
          c.frameworks.map((f) => [
            f.code,
            {
              score: f.score,
              level: f.level,
              target: f.targetScore,
              certificationStatus: f.certificationStatus,
              certifiedUntil: f.certifiedUntil,
            },
          ]),
        ),
      };
    });

    // Cumprimento por referencial ao nível do grupo (média ponderada pelas entidades em âmbito) + delta mensal.
    const fwCodes = [...new Set([...comp.values()].flatMap((c) => c.frameworks.map((f) => f.code)))];
    const frameworks = await Promise.all(
      fwCodes.map(async (code) => {
        const fw = await this.catalog.framework(code);
        const items = [...comp.entries()].flatMap(([id, c]) =>
          c.frameworks.filter((f) => f.code === code).map((f) => ({ id, f })),
        );
        const score = weightedCompliance(
          items.map(({ f }) => ({ score: f.score, weight: f.counts.total - f.counts.NOT_APPLICABLE })),
        );
        const prevItems = items
          .map(({ id }) => history.get(`${id}|${fw.id}|${prevMonth}`))
          .filter((x): x is number => x !== undefined && x !== null);
        const prev = prevItems.length ? r2(prevItems.reduce((a, b) => a + b, 0) / prevItems.length) : null;
        return {
          code,
          shortName: fw.shortName,
          name: fw.name,
          score,
          level: performanceLevel(score),
          delta: delta(score, prev),
          entities: items.length,
          certified: items.filter(
            ({ f }) => f.certificationStatus === 'CERTIFIED' || f.certificationStatus === 'ATTESTED',
          ).length,
          counts: items.reduce(
            (acc, { f }) => {
              for (const k of [
                'IMPLEMENTED',
                'IN_PROGRESS',
                'NEEDS_REVIEW',
                'NOT_STARTED',
                'NOT_APPLICABLE',
                'total',
              ] as const)
                acc[k] += f.counts[k];
              return acc;
            },
            { IMPLEMENTED: 0, IN_PROGRESS: 0, NEEDS_REVIEW: 0, NOT_STARTED: 0, NOT_APPLICABLE: 0, total: 0 },
          ),
        };
      }),
    );
    const overall = weightedCompliance(
      [...comp.values()].map((c) => ({
        score: c.overall,
        weight: c.frameworks.reduce((a, f) => a + f.counts.total - f.counts.NOT_APPLICABLE, 0),
      })),
    );

    const [t] = await this.q<Record<string, string>>(
      sql`select
        (select count(*) from remediation_tasks where organization_id = any(${uuidArr(ids)}) and status <> 'DONE')
          + (select count(*) from audit_requests where organization_id = any(${uuidArr(ids)}) and status in ('OPEN', 'RETURNED')) as pending_tasks,
        (select count(*) from audit_findings where organization_id = any(${uuidArr(ids)}) and finding_type = 'MAJOR_NC' and status <> 'VERIFIED_CLOSED')
          + (select count(*) from security_findings where organization_id = any(${uuidArr(ids)}) and status = 'OPEN' and severity = 'CRITICAL' and vendor_id is null) as critical_findings,
        (select count(*) from vendors where organization_id = any(${uuidArr(ids)}) and status <> 'OFFBOARDED') as vendors_total,
        (select count(*) from vendors where organization_id = any(${uuidArr(ids)}) and status <> 'OFFBOARDED' and tier = 'TIER_1_CRITICAL') as vendors_critical,
        (select count(*) from vendor_assessments where organization_id = any(${uuidArr(ids)}) and completed_at is null) as vendor_assessments_open,
        (select avg(calculated_score) from vendor_assessments where organization_id = any(${uuidArr(ids)}) and completed_at > now() - interval '12 months') as vendor_score,
        (select count(*) from security_incidents where organization_id = any(${uuidArr(ids)}) and status in ('OPEN', 'CONTAINED')) as incidents_open,
        (select count(*) from incident_submissions where organization_id = any(${uuidArr(ids)}) and submitted_at is null and regime in ('NIS2', 'DORA')) as nis2_pending,
        (select count(*) from incident_submissions where organization_id = any(${uuidArr(ids)}) and submitted_at is null and regime in ('NIS2', 'DORA') and due_at < now()) as nis2_overdue,
        (select count(*) from incident_submissions where organization_id = any(${uuidArr(ids)}) and submitted_at is null and regime = 'GDPR') as gdpr_pending,
        (select count(*) from incident_submissions where organization_id = any(${uuidArr(ids)}) and submitted_at is null and regime = 'GDPR' and due_at < now()) as gdpr_overdue,
        (select count(*) from data_subject_requests where organization_id = any(${uuidArr(ids)}) and status not in ('COMPLETED', 'REJECTED')) as dsr_open,
        (select min(due_at)::text from incident_submissions where organization_id = any(${uuidArr(ids)}) and submitted_at is null and due_at > now()) as next_deadline`,
    );
    const n = (k: string) => Number(t?.[k] ?? 0);

    // Treemap: riscos abertos por entidade e tipo de ativo, com o pior nível.
    const treeRows = await this.q<{
      organization_id: string;
      asset_type: string | null;
      n: number;
      max_score: number;
    }>(
      sql`select r.organization_id, a.asset_type, count(*)::int as n,
                 max(coalesce(r.residual_likelihood * r.residual_impact, r.inherent_likelihood * r.inherent_impact))::int as max_score
            from risks r left join assets a on a.id = r.asset_id
           where r.organization_id = any(${uuidArr(ids)}) and r.status <> 'CLOSED'
           group by r.organization_id, a.asset_type`,
    );
    const treemap = ents
      .map((e) => ({
        id: e.id,
        name: e.name,
        children: treeRows
          .filter((r) => r.organization_id === e.id)
          .map((r) => ({
            name: r.asset_type ?? 'SEM_ATIVO',
            value: r.n,
            maxScore: r.max_score,
            level: riskLevel(r.max_score),
          })),
      }))
      .filter((e) => e.children.length);

    // Radar NIS2 Art. 21.º: média do grupo, líder e maior lacuna.
    let radar: unknown = null;
    const nis2 = (await this.catalog.frameworks()).find((f) => f.code.startsWith('NIS2'));
    if (nis2) {
      const per = [...comp.entries()]
        .map(([id, c]) => ({ id, f: c.frameworks.find((f) => f.code === nis2.code) }))
        .filter((x): x is { id: string; f: NonNullable<typeof x.f> } => !!x.f);
      if (per.length) {
        const axes = nis2.groups.filter((g) => per.some((p) => p.f.domains.some((d) => d.code === g.code)));
        const values = (p: (typeof per)[number]) =>
          axes.map((g) => p.f.domains.find((d) => d.code === g.code)?.score ?? 0);
        const sorted = [...per].sort((a, b) => (b.f.score ?? 0) - (a.f.score ?? 0));
        const name = (id: string) => ents.find((e) => e.id === id)?.name ?? id;
        radar = {
          framework: nis2.code,
          axes: axes.map((g) => ({ code: g.code, title: g.title })),
          average: axes.map((_, i) => r2(per.reduce((a, p) => a + values(p)[i]!, 0) / per.length)),
          leader: { id: sorted[0]!.id, name: name(sorted[0]!.id), values: values(sorted[0]!) },
          laggard:
            sorted.length > 1
              ? {
                  id: sorted[sorted.length - 1]!.id,
                  name: name(sorted[sorted.length - 1]!.id),
                  values: values(sorted[sorted.length - 1]!),
                }
              : null,
        };
      }
    }

    // Governação (Art. 20.º): políticas obrigatórias de grupo publicadas e tomadas de conhecimento; formação da administração.
    const gov = await this.q<{
      organization_id: string;
      board: number;
      board_trained: number;
      acks_requested: number;
      acks_done: number;
    }>(
      sql`select o.id as organization_id,
                 (select count(distinct r.user_id) from user_organization_roles r
                   where r.organization_id = o.id and r.role in ('ENTITY_BOARD_MEMBER', 'HOLDING_BOARD_MEMBER')
                     and (r.expires_at is null or r.expires_at > now()))::int as board,
                 (select count(distinct r.user_id) from user_organization_roles r
                   join training_records t on t.user_id = r.user_id and t.organization_id = o.id and t.audience = 'BOARD'
                         and t.completed_at is not null and (t.valid_until is null or t.valid_until >= current_date)
                   where r.organization_id = o.id and r.role in ('ENTITY_BOARD_MEMBER', 'HOLDING_BOARD_MEMBER')
                     and (r.expires_at is null or r.expires_at > now()))::int as board_trained,
                 (select count(*) from policy_acknowledgments pa join policy_versions pv on pv.id = pa.policy_version_id
                   join policies p on p.id = pv.policy_id
                   where pa.organization_id = o.id and p.scope = 'MANDATORY_GROUP')::int as acks_requested,
                 (select count(*) from policy_acknowledgments pa join policy_versions pv on pv.id = pa.policy_version_id
                   join policies p on p.id = pv.policy_id
                   where pa.organization_id = o.id and p.scope = 'MANDATORY_GROUP' and pa.acknowledged_at is not null)::int as acks_done
            from organizations o where o.id = any(${uuidArr(ids)})`,
    );
    const [mandatory] = await this.q<{ published: number; total: number }>(
      sql`select count(*) filter (where exists (select 1 from policy_versions pv where pv.policy_id = p.id and pv.status = 'PUBLISHED'))::int as published,
                 count(*)::int as total
            from policies p where p.scope = 'MANDATORY_GROUP' and p.organization_id = any(${uuidArr(ids)})`,
    );
    const governance = ents.map((e) => {
      const g = gov.find((x) => x.organization_id === e.id);
      return {
        id: e.id,
        name: e.name,
        boardMembers: g?.board ?? 0,
        boardTrainingPct: g && g.board ? r2((g.board_trained / g.board) * 100) : null,
        acknowledgmentPct: g && g.acks_requested ? r2((g.acks_done / g.acks_requested) * 100) : null,
      };
    });

    const rated = entities.filter((e) => e.rating !== null);
    const postures = entities.filter((e) => e.posture !== null);
    const bySeverity = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, INFORMATIONAL: 0 };
    for (const r of ratings.values())
      for (const k of Object.keys(bySeverity) as (keyof typeof bySeverity)[])
        bySeverity[k] += r.bySeverity[k];
    const upcoming = entities
      .flatMap((e) =>
        Object.entries(e.frameworks)
          .filter(([, f]) => f.certifiedUntil)
          .map(([code, f]) => ({
            entity: e.name,
            entityId: e.id,
            framework: code,
            certifiedUntil: f.certifiedUntil!,
            status: f.certificationStatus,
          })),
      )
      .sort((a, b) => a.certifiedUntil.localeCompare(b.certifiedUntil));

    return {
      organization: { id: orgId, name: root?.name ?? '' },
      target: Number(root?.compliance_target ?? 85),
      overall: { score: overall, level: performanceLevel(overall) },
      vendorScore: t?.vendor_score == null ? null : r2(Number(t.vendor_score)),
      frameworks,
      tiles: {
        frameworksInScope: fwCodes.length,
        pendingTasks: n('pending_tasks'),
        criticalFindings: n('critical_findings'),
        vendorsTotal: n('vendors_total'),
        vendorsCritical: n('vendors_critical'),
        vendorAssessmentsOpen: n('vendor_assessments_open'),
      },
      certifications: {
        byFramework: frameworks.map((f) => ({
          code: f.code,
          shortName: f.shortName,
          certified: f.certified,
          entities: f.entities,
        })),
        upcoming: upcoming.slice(0, 8),
        controlsMissing: frameworks.find((f) => f.code.startsWith('ISO'))
          ? (() => {
              const f = frameworks.find((x) => x.code.startsWith('ISO'))!;
              return f.counts.total - f.counts.NOT_APPLICABLE - f.counts.IMPLEMENTED;
            })()
          : null,
      },
      riskExposure: {
        aboveAppetite: entities.reduce((a, e) => a + e.aboveAppetite, 0),
        byEntity: entities.map((e) => ({ id: e.id, name: e.name, aboveAppetite: e.aboveAppetite })),
      },
      incidents: {
        open: n('incidents_open'),
        nis2Pending: n('nis2_pending'),
        nis2Overdue: n('nis2_overdue'),
        gdprPending: n('gdpr_pending'),
        gdprOverdue: n('gdpr_overdue'),
        dsrOpen: n('dsr_open'),
        nextDeadline: t?.next_deadline ?? null,
      },
      posture: postures.length
        ? Math.round((postures.reduce((a, e) => a + e.posture!, 0) / postures.length) * 10) / 10
        : null,
      rating: rated.length ? Math.round(rated.reduce((a, e) => a + e.rating!, 0) / rated.length) : null,
      ratedEntities: rated.length,
      attacker: { bySeverity, total: Object.values(bySeverity).reduce((a, b) => a + b, 0) },
      entities,
      treemap,
      radar,
      governance,
      mandatoryPolicies: mandatory ?? { published: 0, total: 0 },
    };
  }

  // ---------------------------------------------------------------------------
  // Heatmaps (4.11)
  // ---------------------------------------------------------------------------

  async heatmap(orgId: string, view: string, q: I<typeof HeatmapQuerySchema>) {
    // Vista desconhecida = recurso inexistente (404), também antes da verificação de permissões.
    if (!(HEATMAP_VIEWS as readonly string[]).includes(view))
      throw new NotFoundException('Vista de heatmap desconhecida');
    this.assertRead('heatmaps.entity.view');
    switch (view) {
      case 'domain-entity':
        return this.heatDomainEntity(orgId, q);
      case 'control-status':
        return this.heatControlStatus(orgId, q);
      case 'framework-entity':
        return this.heatFrameworkEntity(orgId, q);
      case 'coverage':
        return this.heatCoverage(orgId);
      case 'domain-time':
        return this.heatDomainTime(orgId, q);
      default:
        throw new NotFoundException('Vista de heatmap desconhecida');
    }
  }

  private async requireFramework(code: string | undefined) {
    if (!code) throw new BadRequestException('Indique o referencial (framework)');
    return this.catalog.framework(code);
  }

  /** Pontuações à data (a partir dos snapshots) para vistas históricas. */
  private async snapshotScores(ids: string[], asOf: string) {
    return this.q<{
      organization_id: string;
      framework_id: string;
      domain: string | null;
      score: string;
      snapshot_date: string;
    }>(
      sql`select distinct on (organization_id, framework_id, coalesce(domain, ''))
                 organization_id, framework_id, domain, score, snapshot_date::text
            from compliance_snapshots
           where organization_id = any(${uuidArr(ids)}) and snapshot_date <= ${asOf}::date
           order by organization_id, framework_id, coalesce(domain, ''), snapshot_date desc`,
    );
  }

  private async heatDomainEntity(orgId: string, q: I<typeof HeatmapQuerySchema>) {
    const fw = await this.requireFramework(q.framework);
    const ents = await this.entities(orgId, q.nis2);
    const ids = ents.map((e) => e.id);
    const comp = await complianceFor(this.db, this.catalog, ids);
    const snaps = q.asOf ? await this.snapshotScores(ids, q.asOf) : null;
    const columns = ents
      .map((e) => {
        const f = comp.get(e.id)!.frameworks.find((x) => x.code === fw.code);
        return f
          ? { id: e.id, name: e.name, nis2Classification: e.nis2_classification, target: f.targetScore, f }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => !!x);
    const rows = fw.groups
      .filter((g) => columns.some((c) => c.f.domains.some((d) => d.code === g.code)))
      .map((g) => ({ code: g.code, title: g.title }));
    const cells = rows.map((r) =>
      columns.map((c) => {
        const score = snaps
          ? (() => {
              const s = snaps.find(
                (x) => x.organization_id === c.id && x.framework_id === fw.id && x.domain === r.code,
              );
              return s ? Number(s.score) : null;
            })()
          : (c.f.domains.find((d) => d.code === r.code)?.score ?? null);
        return { score, level: performanceLevel(score), belowTarget: score !== null && score < c.target };
      }),
    );
    return {
      view: 'domain-entity',
      framework: { code: fw.code, shortName: fw.shortName },
      asOf: q.asOf ?? null,
      rows,
      columns: columns.map(({ f: _f, ...c }) => c),
      cells,
    };
  }

  private async heatControlStatus(orgId: string, q: I<typeof HeatmapQuerySchema>) {
    const fw = await this.requireFramework(q.framework);
    const c = (await complianceFor(this.db, this.catalog, [orgId])).get(orgId)!;
    const f = c.frameworks.find((x) => x.code === fw.code);
    if (!f) throw new NotFoundException(`${fw.shortName} não está no âmbito desta entidade`);
    const [scope] = await this.q<{ soc2_categories: string[] | null }>(
      sql`select soc2_categories from organization_frameworks where organization_id = ${orgId} and framework_id = ${fw.id}`,
    );
    const exceptions = new Set(
      (
        await this.q<{ control_id: string }>(
          sql`select oc.control_id from control_exceptions ce join organization_controls oc on oc.id = ce.organization_control_id
               where ce.organization_id = ${orgId} and ce.status = 'APPROVED' and (ce.expires_at is null or ce.expires_at > now())`,
        )
      ).map((r) => r.control_id),
    );
    const reqs = requirementsInScope(fw, scope?.soc2_categories).filter(
      (r) => !q.tsc || r.tscCategory === q.tsc,
    );
    // Para cada requisito: estado do próprio controlo (pivô) ou pontuação ponderada dos controlos mapeados.
    const scored = scoreFramework(fw, c.state, scope?.soc2_categories);
    const reqScore = new Map(scored.domains.flatMap((d) => d.requirements.map((r) => [r.controlId, r])));
    const pivot = await this.catalog.pivot();
    const pivotById = new Map(pivot.requirements.map((r) => [r.id, r]));
    const groups = fw.groups
      .map((g) => ({
        code: g.code,
        title: g.title,
        score: f.domains.find((d) => d.code === g.code)?.score ?? null,
        items: reqs
          .filter((r) => r.domain === g.code)
          .map((r) => {
            const rs = reqScore.get(r.id);
            const own = c.state.get(r.id);
            const terms = rs?.terms ?? [];
            const applicable = terms.some((t) => t.isApplicable);
            const status = fw.isPivot
              ? own
                ? own.isApplicable
                  ? effectiveStatus(own)
                  : 'NOT_APPLICABLE'
                : 'NOT_STARTED'
              : !applicable
                ? 'NOT_APPLICABLE'
                : terms.some((t) => t.isApplicable && t.effectiveStatus === 'NEEDS_REVIEW')
                  ? 'NEEDS_REVIEW'
                  : null;
            return {
              id: r.id,
              code: r.code,
              title: r.title,
              tscCategory: r.tscCategory,
              score: rs?.score ?? null,
              level: performanceLevel(rs?.score ?? null),
              status,
              needsReview: status === 'NEEDS_REVIEW',
              hasException: terms.some((t) => exceptions.has(t.controlId)),
              controls: terms.map((t) => ({
                controlId: t.controlId,
                code: pivotById.get(t.controlId)?.code ?? null,
                title: pivotById.get(t.controlId)?.title ?? null,
                status: t.effectiveStatus,
                isApplicable: t.isApplicable,
                strength: t.strength,
              })),
            };
          }),
      }))
      .filter((g) => g.items.length);
    return {
      view: 'control-status',
      framework: { code: fw.code, shortName: fw.shortName, isPivot: fw.isPivot },
      score: f.score,
      target: f.targetScore,
      statusScore: STATUS_SCORE,
      groups,
    };
  }

  private async heatFrameworkEntity(orgId: string, q: I<typeof HeatmapQuerySchema>) {
    const ents = await this.entities(orgId, q.nis2);
    const ids = ents.map((e) => e.id);
    const comp = await complianceFor(this.db, this.catalog, ids);
    const fws = await this.catalog.frameworks();
    const snaps = q.asOf ? await this.snapshotScores(ids, q.asOf) : null;
    const rows = fws.map((f) => ({ code: f.code, shortName: f.shortName, id: f.id }));
    return {
      view: 'framework-entity',
      asOf: q.asOf ?? null,
      rows: rows.map(({ id: _id, ...r }) => r),
      columns: ents.map((e) => ({ id: e.id, name: e.name, nis2Classification: e.nis2_classification })),
      cells: rows.map((r) =>
        ents.map((e) => {
          const f = comp.get(e.id)!.frameworks.find((x) => x.code === r.code);
          if (!f) return { inScope: false, score: null, level: null, belowTarget: false };
          const score = snaps
            ? (() => {
                const s = snaps.find(
                  (x) => x.organization_id === e.id && x.framework_id === r.id && x.domain === null,
                );
                return s ? Number(s.score) : null;
              })()
            : f.score;
          return {
            inScope: true,
            score,
            level: performanceLevel(score),
            belowTarget: score !== null && score < f.targetScore,
            target: f.targetScore,
          };
        }),
      ),
    };
  }

  private async heatCoverage(orgId: string) {
    const c = (await complianceFor(this.db, this.catalog, [orgId])).get(orgId)!;
    const implemented = implementedSet(c.state);
    const all = await this.catalog.frameworks();
    const scopes = await this.q<{ code: string; soc2_categories: string[] | null }>(
      sql`select f.code, ofw.soc2_categories from organization_frameworks ofw join frameworks f on f.id = ofw.framework_id
           where ofw.organization_id = ${orgId}`,
    );
    const rows = c.frameworks;
    return {
      view: 'coverage',
      rows: rows.map((f) => ({ code: f.code, shortName: f.shortName })),
      columns: all.map((f) => ({
        code: f.code,
        shortName: f.shortName,
        inScope: rows.some((r) => r.code === f.code),
      })),
      cells: rows.map((f1) => {
        const fw1 = all.find((x) => x.code === f1.code)!;
        return all.map((fw2) => {
          const cats = scopes.find((s) => s.code === fw2.code)?.soc2_categories;
          const score = crossCoverage(fw1, fw2, requirementsInScope(fw2, cats), f1.controlIds, implemented);
          return { score, level: performanceLevel(score) };
        });
      }),
    };
  }

  private async heatDomainTime(orgId: string, q: I<typeof HeatmapQuerySchema>) {
    const fw = await this.requireFramework(q.framework);
    const months = lastMonths(q.months);
    const c = (await complianceFor(this.db, this.catalog, [orgId])).get(orgId)!;
    const f = c.frameworks.find((x) => x.code === fw.code);
    if (!f) throw new NotFoundException(`${fw.shortName} não está no âmbito desta entidade`);
    const snaps = await this.q<{ domain: string; month: string; score: string }>(
      sql`select distinct on (domain, to_char(snapshot_date, 'YYYY-MM')) domain, to_char(snapshot_date, 'YYYY-MM') as month, score
            from compliance_snapshots
           where organization_id = ${orgId} and framework_id = ${fw.id} and domain is not null
             and snapshot_date >= ${months[0] + '-01'}::date
           order by domain, to_char(snapshot_date, 'YYYY-MM'), snapshot_date desc`,
    );
    const current = months[months.length - 1];
    const rows = f.domains.map((d) => ({ code: d.code, title: d.title }));
    return {
      view: 'domain-time',
      framework: { code: fw.code, shortName: fw.shortName },
      target: f.targetScore,
      rows,
      columns: months.map((m) => ({ month: m })),
      cells: rows.map((r) =>
        months.map((m) => {
          const score =
            m === current
              ? (f.domains.find((d) => d.code === r.code)?.score ?? null)
              : (() => {
                  const s = snaps.find((x) => x.domain === r.code && x.month === m);
                  return s ? Number(s.score) : null;
                })();
          return {
            score,
            level: performanceLevel(score),
            belowTarget: score !== null && score < f.targetScore,
          };
        }),
      ),
    };
  }

  // ---------------------------------------------------------------------------
  // Histórico de cumprimento e KPIs
  // ---------------------------------------------------------------------------

  /** Última pontuação de cada mês (snapshots globais por referencial): chave org|framework|AAAA-MM. */
  private async monthlyHistory(ids: string[], months: number) {
    const from = lastMonths(months)[0] + '-01';
    const list = await this.q<{
      organization_id: string;
      framework_id: string;
      month: string;
      score: string;
    }>(
      sql`select distinct on (organization_id, framework_id, to_char(snapshot_date, 'YYYY-MM'))
                 organization_id, framework_id, to_char(snapshot_date, 'YYYY-MM') as month, score
            from compliance_snapshots
           where organization_id = any(${uuidArr(ids)}) and domain is null and snapshot_date >= ${from}::date
           order by organization_id, framework_id, to_char(snapshot_date, 'YYYY-MM'), snapshot_date desc`,
    );
    return new Map(list.map((r) => [`${r.organization_id}|${r.framework_id}|${r.month}`, Number(r.score)]));
  }

  /** Valor mais recente do mês anterior por KPI da plataforma (para deltas). */
  private async kpiHistory(orgId: string, codes: QueryKey[], months: number) {
    const from = lastMonths(months)[0] + '-01';
    const list = await this.q<{ code: string; month: string; value: string }>(
      sql`select distinct on (d.code, to_char(m.measured_on, 'YYYY-MM')) d.code, to_char(m.measured_on, 'YYYY-MM') as month, m.value
            from kpi_measurements m join kpi_definitions d on d.id = m.kpi_id
           where m.organization_id = ${orgId} and d.organization_id is null and d.code = any(${`{${codes.join(',')}}`}::text[])
             and m.measured_on >= ${from}::date and m.measured_on < date_trunc('month', current_date)
           order by d.code, to_char(m.measured_on, 'YYYY-MM'), m.measured_on desc`,
    );
    const out: Partial<Record<QueryKey, { previous: number | null }>> = {};
    for (const c of codes) {
      const l = list.filter((x) => x.code === c).sort((a, b) => b.month.localeCompare(a.month))[0];
      out[c] = { previous: l ? Number(l.value) : null };
    }
    return out;
  }

  async history(orgId: string, q: I<typeof HistoryQuerySchema>) {
    this.assertRead('heatmaps.entity.view');
    const fw = await this.catalog.framework(q.framework);
    const list = await this.q<Record<string, unknown>>(
      sql`select snapshot_date::text as date, domain, score::float as score, controls_total, controls_implemented,
                 controls_in_progress, controls_needs_review, controls_not_started, controls_not_applicable, mapping_version
            from compliance_snapshots
           where organization_id = ${orgId} and framework_id = ${fw.id}
             ${q.domains ? sql`` : sql`and domain is null`}
             ${q.from ? sql`and snapshot_date >= ${q.from}::date` : sql``}
             ${q.to ? sql`and snapshot_date <= ${q.to}::date` : sql``}
           order by snapshot_date, domain nulls first`,
    );
    return { framework: { code: fw.code, shortName: fw.shortName }, points: list };
  }

  async kpis(orgId: string, q: I<typeof KpiQuerySchema>) {
    this.assertRead('heatmaps.entity.view');
    const defs = await this.q<{
      id: string;
      organization_id: string | null;
      code: string;
      name: string;
      kind: string;
      query_key: QueryKey;
      unit: string;
      green_threshold: string | null;
      red_threshold: string | null;
      higher_is_better: boolean;
      description: string | null;
      is_active: boolean;
    }>(
      sql`select id, organization_id, code, name, kind, query_key, unit, green_threshold, red_threshold, higher_is_better,
                 description, is_active
            from kpi_definitions
           where organization_id is null or organization_id = ${orgId}
           order by organization_id nulls first, kind, code`,
    );
    const snap = await snapshotOrg(this.db, this.catalog, orgId);
    const from = lastMonths(q.months)[0] + '-01';
    const meas = await this.q<{ kpi_id: string; month: string; value: string }>(
      sql`select distinct on (kpi_id, to_char(measured_on, 'YYYY-MM')) kpi_id, to_char(measured_on, 'YYYY-MM') as month, value
            from kpi_measurements
           where organization_id = ${orgId} and measured_on >= ${from}::date
           order by kpi_id, to_char(measured_on, 'YYYY-MM'), measured_on desc`,
    );
    const months = lastMonths(q.months);
    return defs
      .filter((d) => d.is_active)
      .map((d) => {
        const value = (QUERY_KEYS as readonly string[]).includes(d.query_key)
          ? snap.metrics[d.query_key]
          : null;
        const green = d.green_threshold === null ? null : Number(d.green_threshold);
        const red = d.red_threshold === null ? null : Number(d.red_threshold);
        const trend = months.map((m) =>
          m === months[months.length - 1]
            ? { month: m, value }
            : {
                month: m,
                value: (() => {
                  const x = meas.find((v) => v.kpi_id === d.id && v.month === m);
                  return x ? Number(x.value) : null;
                })(),
              },
        );
        const prev = trend[trend.length - 2]?.value ?? null;
        return {
          id: d.id,
          code: d.code,
          name: d.name,
          kind: d.kind,
          queryKey: d.query_key,
          unit: d.unit,
          description: d.description,
          custom: d.organization_id !== null,
          greenThreshold: green,
          redThreshold: red,
          higherIsBetter: d.higher_is_better,
          value,
          status: kpiStatus(value, green, red, d.higher_is_better),
          delta: delta(value, prev),
          trend,
        };
      });
  }

  async kpiDefinitions(orgId: string) {
    this.assertRead('heatmaps.entity.view');
    const list = await this.q<Record<string, unknown>>(
      sql`select id, organization_id is not null as custom, code, name, kind, query_key as "queryKey", unit,
                 green_threshold::float as "greenThreshold", red_threshold::float as "redThreshold",
                 higher_is_better as "higherIsBetter", description, is_active as "isActive"
            from kpi_definitions where organization_id is null or organization_id = ${orgId}
           order by organization_id nulls first, kind, code`,
    );
    return { definitions: list, queryKeys: QUERY_KEYS.map((k) => ({ key: k, label: QUERY_KEY_LABELS[k] })) };
  }

  private assertReportsManage() {
    if (!canManage(this.roles, 'reports.manage'))
      throw new ForbiddenException('Sem permissão para gerir relatórios');
  }

  async createKpi(orgId: string, b: I<typeof KpiDefinitionSchema>) {
    this.assertReportsManage();
    this.checkThresholds(b.greenThreshold, b.redThreshold, b.higherIsBetter);
    const [exists] = await this.q<{ id: string }>(
      sql`select id from kpi_definitions where code = ${b.code} and (organization_id is null or organization_id = ${orgId})`,
    );
    if (exists) throw new ConflictException('Já existe um KPI com este código');
    const [row] = await this.q<{ id: string }>(
      sql`insert into kpi_definitions (organization_id, code, name, kind, query_key, unit, green_threshold, red_threshold,
                                       higher_is_better, description, is_active)
          values (${orgId}, ${b.code}, ${b.name}, ${b.kind}, ${b.queryKey}, ${b.unit}, ${b.greenThreshold}, ${b.redThreshold},
                  ${b.higherIsBetter}, ${b.description}, ${b.isActive})
          returning id`,
    );
    await this.audit.record({
      action: 'KPI_DEFINITION_CREATE',
      entityType: 'kpi_definitions',
      entityId: row!.id,
      after: b,
    });
    return { id: row!.id };
  }

  async updateKpi(orgId: string, id: string, b: I<typeof UpdateKpiDefinitionSchema>) {
    this.assertReportsManage();
    const [cur] = await this.q<Record<string, unknown>>(
      sql`select * from kpi_definitions where id = ${id} and organization_id = ${orgId}`,
    );
    if (!cur)
      throw new NotFoundException(
        'KPI personalizado não encontrado (o catálogo da plataforma não é editável)',
      );
    const next = {
      green:
        b.greenThreshold !== undefined
          ? b.greenThreshold
          : (cur.green_threshold as string | null) === null
            ? null
            : Number(cur.green_threshold),
      red:
        b.redThreshold !== undefined
          ? b.redThreshold
          : (cur.red_threshold as string | null) === null
            ? null
            : Number(cur.red_threshold),
      hib: b.higherIsBetter ?? (cur.higher_is_better as boolean),
    };
    this.checkThresholds(next.green, next.red, next.hib);
    await this.db.execute(
      sql`update kpi_definitions set
            name = coalesce(${b.name ?? null}, name),
            kind = coalesce(${b.kind ?? null}, kind),
            query_key = coalesce(${b.queryKey ?? null}, query_key),
            unit = coalesce(${b.unit ?? null}, unit),
            green_threshold = ${next.green}, red_threshold = ${next.red}, higher_is_better = ${next.hib},
            description = ${b.description !== undefined ? b.description : (cur.description as string | null)},
            is_active = coalesce(${b.isActive ?? null}, is_active)
          where id = ${id}`,
    );
    await this.audit.record({
      action: 'KPI_DEFINITION_UPDATE',
      entityType: 'kpi_definitions',
      entityId: id,
      before: cur,
      after: b,
    });
    return { id };
  }

  async removeKpi(orgId: string, id: string) {
    this.assertReportsManage();
    const [cur] = await this.q<Record<string, unknown>>(
      sql`delete from kpi_definitions where id = ${id} and organization_id = ${orgId} returning *`,
    );
    if (!cur) throw new NotFoundException('KPI personalizado não encontrado');
    await this.audit.record({
      action: 'KPI_DEFINITION_DELETE',
      entityType: 'kpi_definitions',
      entityId: id,
      before: cur,
    });
    return { ok: true };
  }

  private checkThresholds(green: number | null, red: number | null, higherIsBetter: boolean) {
    if ((green === null) !== (red === null))
      throw new BadRequestException('Indique os dois limiares (verde e vermelho) ou nenhum');
    if (green !== null && red !== null && (higherIsBetter ? green < red : green > red))
      throw new BadRequestException(
        higherIsBetter
          ? 'Com "mais é melhor" o limiar verde tem de ser ≥ ao vermelho'
          : 'Com "menos é melhor" o limiar verde tem de ser ≤ ao vermelho',
      );
  }

  // ---------------------------------------------------------------------------
  // Definições da organização (meta de cumprimento, tolerância a perdas)
  // ---------------------------------------------------------------------------

  async settings(orgId: string) {
    const [o] = await this.q<{ compliance_target: string; loss_tolerance_eur: string | null }>(
      sql`select compliance_target, loss_tolerance_eur from organizations where id = ${orgId}`,
    );
    return {
      complianceTarget: Number(o?.compliance_target ?? 85),
      lossToleranceEur: o?.loss_tolerance_eur == null ? null : Number(o.loss_tolerance_eur),
    };
  }

  async updateSettings(orgId: string, b: I<typeof OrgSettingsSchema>) {
    if (!canManage(this.roles, 'reports.manage') && !canManage(this.roles, 'riskquant.manage'))
      throw new ForbiddenException('Sem permissão para alterar as metas');
    if (b.lossToleranceEur !== undefined && !canManage(this.roles, 'riskquant.manage'))
      throw new ForbiddenException('Só quem gere a quantificação do risco define a tolerância a perdas');
    const before = await this.settings(orgId);
    await this.db.execute(
      sql`update organizations set
            compliance_target = coalesce(${b.complianceTarget ?? null}, compliance_target),
            loss_tolerance_eur = ${b.lossToleranceEur !== undefined ? b.lossToleranceEur : before.lossToleranceEur},
            updated_at = now()
          where id = ${orgId}`,
    );
    const after = await this.settings(orgId);
    await this.audit.record({
      action: 'ORG_REPORTING_SETTINGS',
      entityType: 'organizations',
      entityId: orgId,
      before,
      after,
    });
    return after;
  }

  // ---------------------------------------------------------------------------
  // Modelos de relatório e execuções
  // ---------------------------------------------------------------------------

  /** Valida o pedido de um modelo: permissão de leitura do modelo, formato e parâmetros. */
  private checkTemplate(
    code: keyof typeof TEMPLATES,
    format: string,
    params: { frameworkCode?: string; view?: string },
  ) {
    const t = TEMPLATES[code];
    if (!can(this.roles, t.requires, 'read') || (t.group && !this.groupView))
      throw new ForbiddenException('O seu papel não permite este modelo de relatório');
    if (code === 'DASHBOARD_SNAPSHOT' && params.view === 'group' && !this.groupView)
      throw new ForbiddenException('Sem acesso ao dashboard consolidado');
    if (!(t.formats as readonly string[]).includes(format))
      throw new BadRequestException(
        `Formato ${format} não disponível para este modelo (${t.formats.join(', ')})`,
      );
    if (t.needsFramework && !params.frameworkCode) throw new BadRequestException('Indique o referencial');
  }

  private async checkRecipients(orgId: string, ids: readonly string[]) {
    if (!ids.length) return;
    const ok = await this.q<{ id: string }>(
      sql`select distinct r.user_id as id from user_organization_roles r
           join organizations ro on ro.id = r.organization_id
           join organizations t on t.id = ${orgId}
          where r.user_id = any(${uuidArr(ids)}) and ro.path @> t.path and (r.expires_at is null or r.expires_at > now())`,
    );
    if (ok.length !== new Set(ids).size)
      throw new BadRequestException('Há destinatários sem acesso a esta organização');
  }

  async templates() {
    return Object.entries(TEMPLATES).map(([code, t]) => ({
      code,
      ...t,
      allowed: can(this.roles, t.requires, 'read') && (!t.group || this.groupView),
    }));
  }

  async definitions(orgId: string) {
    this.assertRead('reports.manage', 'Sem permissão para consultar relatórios');
    return this.q<Record<string, unknown>>(
      sql`select d.id, d.template_code as "templateCode", d.name, d.parameters, d.output_format as "outputFormat",
                 d.schedule_cron as schedule, d.recipients, d.is_active as "isActive", d.next_run_at as "nextRunAt",
                 d.last_run_at as "lastRunAt", d.created_at as "createdAt", u.full_name as "createdBy"
            from report_definitions d left join users u on u.id = d.created_by
           where d.organization_id = ${orgId}
           order by d.created_at desc`,
    );
  }

  async createDefinition(orgId: string, b: I<typeof ReportDefinitionSchema>) {
    this.assertReportsManage();
    this.checkTemplate(b.templateCode, b.outputFormat, b.parameters);
    if (b.parameters.frameworkCode) await this.catalog.framework(b.parameters.frameworkCode);
    await this.checkRecipients(orgId, b.recipients);
    const next = b.schedule ? nextRunAt(b.schedule, new Date()).toISOString() : null;
    const [row] = await this.q<{ id: string }>(
      sql`insert into report_definitions (organization_id, template_code, name, parameters, output_format, schedule_cron,
                                          recipients, created_by, is_active, next_run_at)
          values (${orgId}, ${b.templateCode}, ${b.name}, ${JSON.stringify(b.parameters)}::jsonb, ${b.outputFormat},
                  ${b.schedule}, ${uuidArr(b.recipients)}, ${this.me}, ${b.isActive}, ${next})
          returning id`,
    );
    await this.audit.record({
      action: 'REPORT_DEFINITION_CREATE',
      entityType: 'report_definitions',
      entityId: row!.id,
      after: b,
    });
    return { id: row!.id };
  }

  private async loadDefinition(orgId: string, id: string) {
    const [d] = await this.q<{
      id: string;
      template_code: keyof typeof TEMPLATES;
      name: string;
      parameters: { frameworkCode?: string; view?: 'entity' | 'group' };
      output_format: string;
      schedule_cron: 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'ANNUAL' | null;
      recipients: string[];
      is_active: boolean;
    }>(sql`select * from report_definitions where id = ${id} and organization_id = ${orgId}`);
    if (!d) throw new NotFoundException('Modelo de relatório não encontrado');
    return d;
  }

  async updateDefinition(orgId: string, id: string, b: I<typeof UpdateReportDefinitionSchema>) {
    this.assertReportsManage();
    const cur = await this.loadDefinition(orgId, id);
    const params = b.parameters ?? cur.parameters;
    const format = b.outputFormat ?? cur.output_format;
    this.checkTemplate(cur.template_code, format, params);
    if (b.recipients) await this.checkRecipients(orgId, b.recipients);
    const schedule = b.schedule !== undefined ? b.schedule : cur.schedule_cron;
    const next =
      schedule && (b.schedule !== undefined || !cur.schedule_cron)
        ? nextRunAt(schedule, new Date()).toISOString()
        : undefined;
    await this.db.execute(
      sql`update report_definitions set
            name = ${b.name ?? cur.name}, parameters = ${JSON.stringify(params)}::jsonb, output_format = ${format},
            schedule_cron = ${schedule}, recipients = ${uuidArr(b.recipients ?? cur.recipients)},
            is_active = ${b.isActive ?? cur.is_active},
            next_run_at = ${schedule ? (next ?? sql`next_run_at`) : null},
            updated_at = now()
          where id = ${id}`,
    );
    await this.audit.record({
      action: 'REPORT_DEFINITION_UPDATE',
      entityType: 'report_definitions',
      entityId: id,
      before: cur,
      after: b,
    });
    return { id };
  }

  async removeDefinition(orgId: string, id: string) {
    this.assertReportsManage();
    const cur = await this.loadDefinition(orgId, id);
    await this.db.execute(sql`delete from report_definitions where id = ${id}`);
    await this.audit.record({
      action: 'REPORT_DEFINITION_DELETE',
      entityType: 'report_definitions',
      entityId: id,
      before: cur,
    });
    return { ok: true };
  }

  private async enqueue(
    orgId: string,
    input: {
      definitionId: string | null;
      templateCode: string;
      format: string;
      title: string;
      parameters: Record<string, unknown>;
      recipients: string[];
    },
  ) {
    const [row] = await this.q<{ id: string }>(
      sql`insert into report_runs (organization_id, report_definition_id, requested_by, report_type, template_code,
                                   output_format, title, parameters, recipients)
          values (${orgId}, ${input.definitionId}, ${this.me}, 'REPORT', ${input.templateCode}, ${input.format},
                  ${input.title}, ${JSON.stringify(input.parameters)}::jsonb, ${uuidArr(input.recipients)})
          returning id`,
    );
    await this.db.execute(sql`select pg_notify('report_runs', ${row!.id})`);
    await this.audit.record({
      action: 'REPORT_REQUEST',
      entityType: 'report_runs',
      entityId: row!.id,
      after: input,
    });
    return { id: row!.id, status: 'QUEUED' };
  }

  async runDefinition(orgId: string, id: string) {
    this.assertReportsManage();
    const d = await this.loadDefinition(orgId, id);
    this.checkTemplate(d.template_code, d.output_format, d.parameters);
    const r = await this.enqueue(orgId, {
      definitionId: d.id,
      templateCode: d.template_code,
      format: d.output_format,
      title: d.name,
      parameters: d.parameters,
      recipients: d.recipients,
    });
    await this.db.execute(sql`update report_definitions set last_run_at = now() where id = ${id}`);
    return r;
  }

  /** C17 — "Descarregar Relatório": PDF da vista atual, disponível para qualquer utilizador com acesso ao dashboard. */
  async dashboardSnapshot(orgId: string, b: I<typeof DashboardSnapshotSchema>) {
    this.checkTemplate('DASHBOARD_SNAPSHOT', 'PDF', b);
    return this.enqueue(orgId, {
      definitionId: null,
      templateCode: 'DASHBOARD_SNAPSHOT',
      format: 'PDF',
      title: b.view === 'group' ? 'Dashboard consolidado do grupo' : 'Dashboard da entidade',
      parameters: b,
      recipients: [],
    });
  }

  private canSeeRun(r: { requested_by: string | null; recipients: string[]; template_code: string | null }) {
    const t = r.template_code ? TEMPLATES[r.template_code as keyof typeof TEMPLATES] : undefined;
    if (!t) return false;
    const templateOk = can(this.roles, t.requires, 'read') && (!t.group || this.groupView);
    if (!templateOk) return false;
    return (
      r.requested_by === this.me ||
      r.recipients.includes(this.me) ||
      can(this.roles, 'reports.manage', 'read')
    );
  }

  async runs(orgId: string) {
    const list = await this.q<{
      id: string;
      template_code: string | null;
      title: string | null;
      output_format: string | null;
      status: string;
      sha256_hash: string | null;
      file_size_bytes: string | null;
      data_as_of: string | null;
      created_at: string;
      completed_at: string | null;
      error: string | null;
      requested_by: string | null;
      requested_by_name: string | null;
      recipients: string[];
      report_definition_id: string | null;
    }>(
      sql`select r.id, r.template_code, r.title, r.output_format, r.status, r.sha256_hash, r.file_size_bytes, r.data_as_of,
                 r.created_at, r.completed_at, r.error, r.requested_by, u.full_name as requested_by_name, r.recipients,
                 r.report_definition_id
            from report_runs r left join users u on u.id = r.requested_by
           where r.organization_id = ${orgId} and r.report_type = 'REPORT'
           order by r.created_at desc limit 100`,
    );
    return list
      .filter((r) => this.canSeeRun(r))
      .map((r) => ({
        id: r.id,
        templateCode: r.template_code,
        title: r.title,
        outputFormat: r.output_format,
        status: r.status,
        sha256: r.sha256_hash,
        sizeBytes: r.file_size_bytes === null ? null : Number(r.file_size_bytes),
        dataAsOf: r.data_as_of,
        createdAt: r.created_at,
        completedAt: r.completed_at,
        error: r.error,
        requestedBy: r.requested_by_name,
        definitionId: r.report_definition_id,
      }));
  }

  async downloadRun(orgId: string, runId: string) {
    const [r] = await this.q<{
      id: string;
      status: string;
      file_path: string | null;
      title: string | null;
      output_format: string | null;
      template_code: string | null;
      requested_by: string | null;
      recipients: string[];
      sha256_hash: string | null;
    }>(
      sql`select id, status, file_path, title, output_format, template_code, requested_by, recipients, sha256_hash
            from report_runs where id = ${runId} and organization_id = ${orgId} and report_type = 'REPORT'`,
    );
    if (!r || !this.canSeeRun(r)) throw new NotFoundException('Relatório não encontrado');
    if (r.status !== 'COMPLETED' || !r.file_path)
      throw new ConflictException('O relatório ainda não está pronto');
    const size = await storedSize(r.file_path);
    if (size === null) throw new NotFoundException('Ficheiro do relatório em falta');
    const ext = (r.output_format ?? 'PDF').toLowerCase();
    const mime =
      ext === 'pdf' ? 'application/pdf' : ext === 'csv' ? 'text/csv; charset=utf-8' : 'application/json';
    await this.audit.record({
      action: 'REPORT_DOWNLOAD',
      entityType: 'report_runs',
      entityId: runId,
      after: { sha256: r.sha256_hash },
    });
    const base = (r.title ?? 'relatorio')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9._-]+/g, '_');
    return new StreamableFile(openStored(r.file_path), {
      type: mime,
      length: size,
      disposition: contentDisposition(`${base}.${ext}`),
    });
  }

  // ---------------------------------------------------------------------------
  // Notificações do utilizador
  // ---------------------------------------------------------------------------

  async notifications(unreadOnly: boolean) {
    const list = await this.q<Record<string, unknown>>(
      sql`select n.id::text as id, n.category, n.title, n.link, n.read_at as "readAt", n.created_at as "createdAt",
                 n.organization_id as "organizationId", o.name as "organizationName"
            from notifications n left join organizations o on o.id = n.organization_id
           where n.user_id = ${this.me} ${unreadOnly ? sql`and n.read_at is null` : sql``}
           order by n.created_at desc limit 50`,
    );
    const [c] = await this.q<{ n: number }>(
      sql`select count(*)::int as n from notifications where user_id = ${this.me} and read_at is null`,
    );
    return { unread: c?.n ?? 0, items: list };
  }

  async markRead(id: string) {
    if (!/^\d{1,18}$/.test(id)) throw new NotFoundException('Notificação não encontrada');
    const r = await this.db.execute(
      sql`update notifications set read_at = coalesce(read_at, now()) where id = ${id}::bigint and user_id = ${this.me}`,
    );
    if (!r.rowCount) throw new NotFoundException('Notificação não encontrada');
    return { ok: true };
  }

  async markAllRead() {
    const r = await this.db.execute(
      sql`update notifications set read_at = now() where user_id = ${this.me} and read_at is null`,
    );
    return { updated: r.rowCount ?? 0 };
  }
}
