/**
 * Motor de métricas partilhado pela API (transação de tenant, filtrada pela RLS) e pelo worker (vciso_system,
 * que atravessa tenants — as consultas filtram SEMPRE explicitamente pelas organizações pedidas).
 */
import { sql, type SQL } from 'drizzle-orm';
import type { Db, Tx } from '../../db/types';
import {
  computeRating,
  factorsForAsset,
  type Factor,
  type OpenFinding,
  type RatingResult,
  type Severity,
} from '../exposure/rating';
import type { CatalogService } from '../frameworks/catalog.service';
import {
  controlsToInstantiate,
  effectiveStatus,
  performanceLevel,
  requirementsInScope,
  scoreFramework,
  type CatalogFramework,
  type ControlStatus,
  type OrgControlState,
} from '../frameworks/scoring';
import { currentScore } from '../risks/risk-math';
import { ransomwareSusceptibility, type SusceptibilityResult } from '../risks/quant';
import { postureScore, weightedCompliance } from './indicators';

export type AnyDb = Db | Tx;
type CatalogLike = Pick<CatalogService, 'framework' | 'frameworks' | 'pivot'>;

const uuidArr = (ids: readonly string[]) => sql`${`{${ids.join(',')}}`}::uuid[]`;

async function rows<T>(db: AnyDb, q: SQL): Promise<T[]> {
  return (await db.execute(q)).rows as T[];
}

// -----------------------------------------------------------------------------
// Estado dos controlos e âmbito
// -----------------------------------------------------------------------------

export async function loadControlState(db: AnyDb, orgIds: readonly string[]) {
  const out = new Map<string, Map<string, OrgControlState>>();
  if (!orgIds.length) return out;
  const list = await rows<{
    id: string;
    organization_id: string;
    control_id: string;
    implementation_status: ControlStatus;
    is_applicable: boolean;
    owner_user_id: string | null;
    due_date: string | null;
    scope_origin: string;
    justification: string | null;
    has_valid: boolean;
  }>(
    db,
    sql`select oc.id, oc.organization_id, oc.control_id, oc.implementation_status, oc.is_applicable, oc.owner_user_id,
               oc.due_date::text, oc.scope_origin, oc.justification,
               exists (select 1 from control_evidences ce join evidences e on e.id = ce.evidence_id
                        where ce.organization_control_id = oc.id and e.status in ('VALID', 'EXPIRING_SOON')
                          and (e.valid_until is null or e.valid_until >= current_date)) as has_valid
          from organization_controls oc
         where oc.organization_id = any(${uuidArr(orgIds)})`,
  );
  for (const r of list) {
    const m = out.get(r.organization_id) ?? new Map<string, OrgControlState>();
    m.set(r.control_id, {
      id: r.id,
      controlId: r.control_id,
      status: r.implementation_status,
      isApplicable: r.is_applicable,
      hasValidEvidence: r.has_valid,
      ownerUserId: r.owner_user_id,
      dueDate: r.due_date,
      scopeOrigin: r.scope_origin,
      justification: r.justification,
    });
    out.set(r.organization_id, m);
  }
  return out;
}

export interface ScopeRow {
  organizationId: string;
  frameworkCode: string;
  soc2Categories: string[] | null;
  targetScore: number;
  certificationStatus: string;
  certifiedUntil: string | null;
  createdAt: string;
}

export async function loadScopes(db: AnyDb, orgIds: readonly string[]): Promise<ScopeRow[]> {
  if (!orgIds.length) return [];
  const list = await rows<{
    organization_id: string;
    code: string;
    soc2_categories: string[] | null;
    target_score: string;
    certification_status: string;
    certified_until: string | null;
    created_at: string;
  }>(
    db,
    sql`select ofw.organization_id, f.code, ofw.soc2_categories, ofw.target_score, ofw.certification_status,
               ofw.certified_until::text, ofw.created_at::text
          from organization_frameworks ofw join frameworks f on f.id = ofw.framework_id
         where ofw.organization_id = any(${uuidArr(orgIds)})
         order by f.is_pivot desc, f.code`,
  );
  return list.map((r) => ({
    organizationId: r.organization_id,
    frameworkCode: r.code,
    soc2Categories: r.soc2_categories,
    targetScore: Number(r.target_score),
    certificationStatus: r.certification_status,
    certifiedUntil: r.certified_until,
    createdAt: r.created_at,
  }));
}

// -----------------------------------------------------------------------------
// Cumprimento
// -----------------------------------------------------------------------------

export type StatusCounts = Record<ControlStatus | 'NOT_APPLICABLE', number> & { total: number };

export interface DomainCompliance {
  code: string;
  title: string;
  score: number | null;
  level: number | null;
  counts: StatusCounts;
}

export interface FrameworkCompliance {
  code: string;
  shortName: string;
  name: string;
  frameworkId: string;
  isPivot: boolean;
  score: number | null;
  level: number | null;
  targetScore: number;
  certificationStatus: string;
  certifiedUntil: string | null;
  startedAt: string;
  mappingVersion: string | null;
  counts: StatusCounts;
  domains: DomainCompliance[];
  /** Controlos instanciados para o referencial (para a cobertura cruzada). */
  controlIds: Set<string>;
}

const emptyCounts = (): StatusCounts => ({
  IMPLEMENTED: 0,
  NEEDS_REVIEW: 0,
  IN_PROGRESS: 0,
  NOT_STARTED: 0,
  NOT_APPLICABLE: 0,
  total: 0,
});

export function frameworkCompliance(
  fw: CatalogFramework,
  scope: ScopeRow,
  state: ReadonlyMap<string, OrgControlState>,
): FrameworkCompliance {
  const result = scoreFramework(fw, state, scope.soc2Categories);
  const domains = result.domains.map((d) => {
    const counted = new Map<string, ControlStatus | 'NOT_APPLICABLE'>();
    for (const r of d.requirements)
      for (const t of r.terms)
        counted.set(t.controlId, t.isApplicable ? t.effectiveStatus : 'NOT_APPLICABLE');
    const counts = emptyCounts();
    for (const s of counted.values()) counts[s]++;
    counts.total = counted.size;
    return {
      code: d.code,
      title: fw.groups.find((g) => g.code === d.code)?.title ?? d.code,
      score: d.score,
      level: performanceLevel(d.score),
      counts,
    };
  });
  return {
    code: fw.code,
    shortName: fw.shortName,
    name: fw.name,
    frameworkId: fw.id,
    isPivot: fw.isPivot,
    score: result.score,
    level: performanceLevel(result.score),
    targetScore: scope.targetScore,
    certificationStatus: scope.certificationStatus,
    certifiedUntil: scope.certifiedUntil,
    startedAt: scope.createdAt,
    mappingVersion: fw.isPivot ? null : fw.mappingVersion,
    counts: result.counts,
    domains,
    controlIds: new Set(controlsToInstantiate(fw, scope.soc2Categories)),
  };
}

export interface OrgCompliance {
  frameworks: FrameworkCompliance[];
  overall: number | null;
  state: Map<string, OrgControlState>;
}

/** Cumprimento de várias organizações (um carregamento de estado para todas). */
export async function complianceFor(
  db: AnyDb,
  catalog: CatalogLike,
  orgIds: readonly string[],
): Promise<Map<string, OrgCompliance>> {
  const [scopes, state] = await Promise.all([loadScopes(db, orgIds), loadControlState(db, orgIds)]);
  const out = new Map<string, OrgCompliance>();
  for (const id of orgIds) out.set(id, { frameworks: [], overall: null, state: state.get(id) ?? new Map() });
  for (const s of scopes) {
    const fw = await catalog.framework(s.frameworkCode);
    const entry = out.get(s.organizationId)!;
    entry.frameworks.push(frameworkCompliance(fw, s, entry.state));
  }
  for (const entry of out.values())
    entry.overall = weightedCompliance(
      entry.frameworks.map((f) => ({ score: f.score, weight: f.counts.total - f.counts.NOT_APPLICABLE })),
    );
  return out;
}

/** Ids dos controlos efetivamente implementados (IMPLEMENTED com evidência válida e aplicáveis). */
export function implementedSet(state: ReadonlyMap<string, OrgControlState>): Set<string> {
  const s = new Set<string>();
  for (const [id, c] of state) if (c.isApplicable && effectiveStatus(c) === 'IMPLEMENTED') s.add(id);
  return s;
}

export { requirementsInScope };

// -----------------------------------------------------------------------------
// Rating externo
// -----------------------------------------------------------------------------

export interface OrgRating extends RatingResult {
  lastScanAt: string | null;
  assets: number;
  verifiedAssets: number;
}

export async function ratingFor(db: AnyDb, orgIds: readonly string[]): Promise<Map<string, OrgRating>> {
  const out = new Map<string, OrgRating>();
  if (!orgIds.length) return out;
  const findings = await rows<{
    id: string;
    organization_id: string;
    factor: Factor;
    severity: Severity;
    title: string;
    recommendation: string | null;
    control_code: string | null;
    asset: string | null;
  }>(
    db,
    sql`select s.id, s.organization_id, s.factor, s.severity, s.title, s.recommendation,
               fc.control_code, a.value as asset
          from security_findings s
          left join framework_controls fc on fc.id = s.control_id
          left join external_assets a on a.id = s.external_asset_id
         where s.organization_id = any(${uuidArr(orgIds)}) and s.status = 'OPEN' and s.vendor_id is null`,
  );
  const assets = await rows<{
    organization_id: string;
    asset_type: string;
    verified: boolean;
    last_scan_at: string | null;
  }>(
    db,
    sql`select organization_id, asset_type, ownership_verified_at is not null as verified, last_scan_at::text
          from external_assets
         where organization_id = any(${uuidArr(orgIds)}) and vendor_id is null and is_active`,
  );
  const connectors = await rows<{ organization_id: string; default_factor: Factor | null }>(
    db,
    sql`select organization_id, default_factor from finding_connectors
         where organization_id = any(${uuidArr(orgIds)}) and is_active and last_received_at is not null`,
  );
  for (const id of orgIds) {
    const covered = new Set<Factor>();
    const mine = assets.filter((a) => a.organization_id === id);
    for (const a of mine)
      if (a.verified && a.last_scan_at) for (const f of factorsForAsset(a.asset_type)) covered.add(f);
    for (const c of connectors)
      if (c.organization_id === id && c.default_factor) covered.add(c.default_factor);
    const list: OpenFinding[] = findings
      .filter((f) => f.organization_id === id)
      .map((f) => ({
        id: f.id,
        factor: f.factor,
        severity: f.severity,
        title: f.title,
        recommendation: f.recommendation,
        controlCode: f.control_code,
        asset: f.asset,
      }));
    const scans = mine
      .map((a) => a.last_scan_at)
      .filter((x): x is string => !!x)
      .sort();
    out.set(id, {
      ...computeRating(list, covered),
      lastScanAt: scans[scans.length - 1] ?? null,
      assets: mine.length,
      verifiedAssets: mine.filter((a) => a.verified).length,
    });
  }
  return out;
}

// -----------------------------------------------------------------------------
// Riscos
// -----------------------------------------------------------------------------

export interface RiskExposure {
  appetite: number;
  open: number;
  aboveAppetite: number;
  /** % de riscos em aberto acima do apetite (null sem riscos). */
  exposurePct: number | null;
}

export async function riskExposure(db: AnyDb, orgIds: readonly string[]): Promise<Map<string, RiskExposure>> {
  const out = new Map<string, RiskExposure>();
  if (!orgIds.length) return out;
  const list = await rows<{
    organization_id: string;
    appetite: number | null;
    inherent_likelihood: number;
    inherent_impact: number;
    residual_likelihood: number | null;
    residual_impact: number | null;
  }>(
    db,
    sql`select o.id as organization_id, o.risk_appetite_threshold as appetite, r.inherent_likelihood, r.inherent_impact,
               r.residual_likelihood, r.residual_impact
          from organizations o
          left join risks r on r.organization_id = o.id and r.status <> 'CLOSED'
         where o.id = any(${uuidArr(orgIds)})`,
  );
  for (const r of list) {
    const e = out.get(r.organization_id) ?? {
      appetite: r.appetite ?? 9,
      open: 0,
      aboveAppetite: 0,
      exposurePct: null,
    };
    if (r.inherent_likelihood !== null) {
      e.open++;
      if (
        currentScore({
          inherentLikelihood: r.inherent_likelihood,
          inherentImpact: r.inherent_impact,
          residualLikelihood: r.residual_likelihood,
          residualImpact: r.residual_impact,
        }) > e.appetite
      )
        e.aboveAppetite++;
    }
    out.set(r.organization_id, e);
  }
  for (const e of out.values())
    e.exposurePct = e.open ? Math.round((e.aboveAppetite / e.open) * 10000) / 100 : null;
  return out;
}

// -----------------------------------------------------------------------------
// Suscetibilidade a ransomware
// -----------------------------------------------------------------------------

export async function susceptibilityFor(
  db: AnyDb,
  catalog: CatalogLike,
  orgId: string,
  state: ReadonlyMap<string, OrgControlState>,
  rating: Pick<RatingResult, 'bySeverity'>,
): Promise<SusceptibilityResult> {
  const pivot = await catalog.pivot();
  const byCode = new Map(pivot.requirements.map((r) => [r.code, r.id]));
  const controls: Record<string, string | undefined> = {};
  for (const [code, id] of byCode) {
    const s = state.get(id!);
    if (!s) continue;
    controls[code] = s.isApplicable ? effectiveStatus(s) : 'NOT_APPLICABLE';
  }
  void db;
  void orgId;
  return ransomwareSusceptibility({
    controls,
    openCritical: rating.bySeverity.CRITICAL,
    openHigh: rating.bySeverity.HIGH,
  });
}

// -----------------------------------------------------------------------------
// KPIs/KRIs (sem SQL livre: cada query_key é uma métrica calculada aqui)
// -----------------------------------------------------------------------------

export const QUERY_KEYS = [
  'POSTURE_SCORE',
  'COMPLIANCE_OVERALL',
  'CONTROLS_IMPLEMENTED_PCT',
  'EVIDENCE_VALID_PCT',
  'EXTERNAL_RATING',
  'INCIDENT_MTTR_HOURS',
  'REGULATORY_DEADLINES_MET_PCT',
  'RISKS_ABOVE_APPETITE',
  'CRITICAL_VENDORS_ASSESSED_PCT',
  'TRAINING_COMPLETION_PCT',
  'DSR_OVERDUE',
  'ACTIVE_EXCEPTIONS',
  'OVERDUE_NONCONFORMITIES',
  'OPEN_CRITICAL_FINDINGS',
  'RANSOMWARE_SUSCEPTIBILITY',
  'OPEN_REMEDIATION_TASKS',
  'OVERDUE_REMEDIATION_TASKS',
  'OPEN_SECURITY_FINDINGS',
] as const;
export type QueryKey = (typeof QUERY_KEYS)[number];

export const QUERY_KEY_LABELS: Record<QueryKey, string> = {
  POSTURE_SCORE: 'Pontuação de postura (0–10)',
  COMPLIANCE_OVERALL: 'Cumprimento global (%)',
  CONTROLS_IMPLEMENTED_PCT: '% de controlos implementados',
  EVIDENCE_VALID_PCT: '% de evidências válidas',
  EXTERNAL_RATING: 'Rating externo (0–850)',
  INCIDENT_MTTR_HOURS: 'Tempo médio de resolução de incidentes (h)',
  REGULATORY_DEADLINES_MET_PCT: 'Prazos NIS2/RGPD cumpridos (%)',
  RISKS_ABOVE_APPETITE: 'Riscos acima do apetite',
  CRITICAL_VENDORS_ASSESSED_PCT: '% de fornecedores críticos avaliados',
  TRAINING_COMPLETION_PCT: 'Conclusão da formação (%)',
  DSR_OVERDUE: 'Pedidos de titulares fora de prazo',
  ACTIVE_EXCEPTIONS: 'Exceções ativas',
  OVERDUE_NONCONFORMITIES: 'Não conformidades em atraso',
  OPEN_CRITICAL_FINDINGS: 'Constatações críticas em aberto',
  RANSOMWARE_SUSCEPTIBILITY: 'Suscetibilidade a ransomware (%)',
  OPEN_REMEDIATION_TASKS: 'Tarefas de remediação em aberto',
  OVERDUE_REMEDIATION_TASKS: 'Tarefas de remediação em atraso',
  OPEN_SECURITY_FINDINGS: 'Problemas externos em aberto',
};

export interface OrgSnapshot {
  compliance: OrgCompliance;
  rating: OrgRating;
  exposure: RiskExposure;
  posture: number | null;
  susceptibility: SusceptibilityResult;
  metrics: Record<QueryKey, number | null>;
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const pct = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 10000) / 100 : null);

/** Calcula todas as métricas de uma organização (o cumprimento e o rating são calculados uma vez). */
export async function snapshotOrg(db: AnyDb, catalog: CatalogLike, orgId: string): Promise<OrgSnapshot> {
  const compliance = (await complianceFor(db, catalog, [orgId])).get(orgId)!;
  const rating = (await ratingFor(db, [orgId])).get(orgId)!;
  const exposure = (await riskExposure(db, [orgId])).get(orgId) ?? {
    appetite: 9,
    open: 0,
    aboveAppetite: 0,
    exposurePct: null,
  };
  const posture = postureScore(compliance.overall, rating.score, exposure.exposurePct ?? 0);
  const susceptibility = await susceptibilityFor(db, catalog, orgId, compliance.state, rating);

  let applicable = 0;
  let implemented = 0;
  for (const c of compliance.state.values()) {
    if (!c.isApplicable) continue;
    applicable++;
    if (effectiveStatus(c) === 'IMPLEMENTED') implemented++;
  }

  const [m] = await rows<Record<string, unknown>>(
    db,
    sql`select
      (select count(*) filter (where status in ('VALID', 'EXPIRING_SOON')) from evidences where organization_id = ${orgId}) as ev_valid,
      (select count(*) filter (where status <> 'REJECTED') from evidences where organization_id = ${orgId}) as ev_total,
      (select avg(extract(epoch from (resolved_at - aware_at)) / 3600) from security_incidents
        where organization_id = ${orgId} and resolved_at is not null and aware_at > now() - interval '12 months') as mttr,
      (select count(*) filter (where submitted_at <= due_at) from incident_submissions
        where organization_id = ${orgId} and submitted_at is not null and due_at is not null and due_at > now() - interval '12 months') as dl_met,
      (select count(*) from incident_submissions
        where organization_id = ${orgId} and due_at is not null and due_at > now() - interval '12 months'
          and (submitted_at is not null or due_at < now())) as dl_total,
      (select count(*) from vendors where organization_id = ${orgId} and tier = 'TIER_1_CRITICAL' and status <> 'OFFBOARDED') as crit_vendors,
      (select count(*) from vendors v where v.organization_id = ${orgId} and v.tier = 'TIER_1_CRITICAL' and v.status <> 'OFFBOARDED'
          and exists (select 1 from vendor_assessments va where va.vendor_id = v.id and va.completed_at > now() - interval '12 months')) as crit_assessed,
      (select count(distinct r.user_id) from user_organization_roles r join users u on u.id = r.user_id
        where r.organization_id = ${orgId} and u.is_active and (r.expires_at is null or r.expires_at > now())) as members,
      (select count(distinct t.user_id) from training_records t join user_organization_roles r on r.user_id = t.user_id and r.organization_id = ${orgId}
        where t.organization_id = ${orgId} and (t.valid_until is null or t.valid_until >= current_date)) as trained,
      (select count(*) from data_subject_requests where organization_id = ${orgId} and status not in ('COMPLETED', 'REJECTED')
          and coalesce(extended_due_at, due_at) < now()) as dsr_overdue,
      (select count(*) from control_exceptions where organization_id = ${orgId} and status = 'APPROVED'
          and (expires_at is null or expires_at > now())) as exceptions,
      (select count(*) from audit_findings where organization_id = ${orgId} and finding_type in ('MAJOR_NC', 'MINOR_NC')
          and status <> 'VERIFIED_CLOSED' and due_date < current_date) as nc_overdue,
      (select count(*) from audit_findings where organization_id = ${orgId} and finding_type = 'MAJOR_NC' and status <> 'VERIFIED_CLOSED') as major_nc,
      (select count(*) from security_findings where organization_id = ${orgId} and status = 'OPEN' and severity = 'CRITICAL' and vendor_id is null) as crit_findings,
      (select count(*) from security_findings where organization_id = ${orgId} and status = 'OPEN' and vendor_id is null) as open_findings,
      (select count(*) from remediation_tasks where organization_id = ${orgId} and status <> 'DONE') as tasks_open,
      (select count(*) from remediation_tasks where organization_id = ${orgId} and status <> 'DONE' and due_date < current_date) as tasks_overdue`,
  );
  const v = (k: string) => Number(m?.[k] ?? 0);
  const metrics: Record<QueryKey, number | null> = {
    POSTURE_SCORE: posture,
    COMPLIANCE_OVERALL: compliance.overall,
    CONTROLS_IMPLEMENTED_PCT: pct(implemented, applicable),
    EVIDENCE_VALID_PCT: pct(v('ev_valid'), v('ev_total')),
    EXTERNAL_RATING: rating.score,
    INCIDENT_MTTR_HOURS: num(m?.mttr) === null ? null : Math.round(Number(m!.mttr) * 10) / 10,
    REGULATORY_DEADLINES_MET_PCT: pct(v('dl_met'), v('dl_total')),
    RISKS_ABOVE_APPETITE: exposure.aboveAppetite,
    CRITICAL_VENDORS_ASSESSED_PCT: pct(v('crit_assessed'), v('crit_vendors')),
    TRAINING_COMPLETION_PCT: pct(v('trained'), v('members')),
    DSR_OVERDUE: v('dsr_overdue'),
    ACTIVE_EXCEPTIONS: v('exceptions'),
    OVERDUE_NONCONFORMITIES: v('nc_overdue'),
    OPEN_CRITICAL_FINDINGS: v('major_nc') + v('crit_findings'),
    RANSOMWARE_SUSCEPTIBILITY: susceptibility.index,
    OPEN_REMEDIATION_TASKS: v('tasks_open'),
    OVERDUE_REMEDIATION_TASKS: v('tasks_overdue'),
    OPEN_SECURITY_FINDINGS: v('open_findings'),
  };
  return { compliance, rating, exposure, posture, susceptibility, metrics };
}
