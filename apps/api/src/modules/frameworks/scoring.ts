/**
 * Motor de cumprimento cruzado (secção 4.1) — funções puras, sem acesso à base.
 *
 * Score(Req_F) = Σ(StatusScore(controlo) × PesoMapeamento) / Σ PesoMapeamento
 *   - a soma percorre os controlos ISO mapeados (mapeamentos ativos) e, quando existe, o controlo próprio (peso 1.0);
 *   - controlos não aplicáveis (aprovados na SoA) saem do numerador e do denominador;
 *   - um requisito sem nenhum termo aplicável fica fora do cálculo.
 * Domínio = média dos requisitos ponderada por regulatory_weight; referencial = média dos domínios.
 */

export const STATUS_SCORE = { IMPLEMENTED: 100, NEEDS_REVIEW: 50, IN_PROGRESS: 25, NOT_STARTED: 0 } as const;
export type ControlStatus = keyof typeof STATUS_SCORE;
export const CONTROL_STATUSES = Object.keys(STATUS_SCORE) as ControlStatus[];

export const MAPPING_WEIGHT = { FULL: 1, PARTIAL: 0.5, RELATED: 0.25 } as const;
export type MappingStrength = keyof typeof MAPPING_WEIGHT;

export interface CatalogControl {
  id: string;
  code: string;
  title: string;
  description: string;
  domain: string;
  parentId: string | null;
  tscCategory: string | null;
  weight: number;
  sortOrder: number;
  own: boolean;
}

export interface CatalogFramework {
  id: string;
  code: string;
  name: string;
  shortName: string;
  version: string;
  type: string;
  isPivot: boolean;
  description: string | null;
  /** Grupos (domínios) pela ordem do catálogo. */
  groups: CatalogControl[];
  /** Requisitos avaliáveis (folhas) pela ordem do catálogo. */
  requirements: CatalogControl[];
  /** Mapeamentos ativos: requisito -> controlos do pivô. */
  mappings: Map<string, { targetId: string; strength: MappingStrength }[]>;
  mappingVersion: string | null;
}

export interface OrgControlState {
  id: string;
  controlId: string;
  status: ControlStatus;
  isApplicable: boolean;
  hasValidEvidence: boolean;
  ownerUserId: string | null;
  dueDate: string | null;
  scopeOrigin: string;
  justification: string | null;
}

/** IMPLEMENTED só conta como 100% com evidência válida; sem ela vale como NEEDS_REVIEW (secção 4.1). */
export function effectiveStatus(
  s: Pick<OrgControlState, 'status' | 'hasValidEvidence'> | undefined,
): ControlStatus {
  if (!s) return 'NOT_STARTED';
  if (s.status === 'IMPLEMENTED' && !s.hasValidEvidence) return 'NEEDS_REVIEW';
  return s.status;
}

/** Nível de desempenho 1–5 da secção 5.1 (80–100 → 5 … 0–19 → 1). */
export function performanceLevel(score: number | null): 1 | 2 | 3 | 4 | 5 | null {
  if (score === null) return null;
  if (score >= 80) return 5;
  if (score >= 60) return 4;
  if (score >= 40) return 3;
  if (score >= 20) return 2;
  return 1;
}

export interface Term {
  controlId: string;
  orgControlId: string | null;
  own: boolean;
  strength: MappingStrength | null;
  weight: number;
  status: ControlStatus;
  effectiveStatus: ControlStatus;
  isApplicable: boolean;
}

export interface RequirementScore {
  controlId: string;
  score: number | null;
  terms: Term[];
}

export interface DomainScore {
  code: string;
  score: number | null;
  requirements: RequirementScore[];
}

export interface FrameworkScore {
  score: number | null;
  domains: DomainScore[];
  counts: Record<ControlStatus | 'NOT_APPLICABLE', number> & { total: number };
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Requisitos em âmbito: no SOC 2 só as categorias escolhidas (SECURITY sempre incluída). */
export function requirementsInScope(
  fw: CatalogFramework,
  soc2Categories: string[] | null | undefined,
): CatalogControl[] {
  if (fw.code !== 'SOC2_TSC_2017') return fw.requirements;
  const cats = new Set(['SECURITY', ...(soc2Categories ?? [])]);
  return fw.requirements.filter((r) => !r.tscCategory || cats.has(r.tscCategory));
}

/** Controlos que a entidade tem de instanciar ao ativar o referencial (próprios + alvos ISO dos mapeamentos). */
export function controlsToInstantiate(fw: CatalogFramework, soc2Categories?: string[] | null): string[] {
  const ids = new Set<string>();
  for (const r of requirementsInScope(fw, soc2Categories)) {
    if (fw.isPivot || r.own) ids.add(r.id);
    if (!fw.isPivot) for (const m of fw.mappings.get(r.id) ?? []) ids.add(m.targetId);
  }
  return [...ids];
}

export function scoreFramework(
  fw: CatalogFramework,
  state: ReadonlyMap<string, OrgControlState>,
  soc2Categories?: string[] | null,
): FrameworkScore {
  const reqs = requirementsInScope(fw, soc2Categories);
  const byDomain = new Map<string, CatalogControl[]>();
  for (const r of reqs) byDomain.set(r.domain, [...(byDomain.get(r.domain) ?? []), r]);

  const counted = new Map<string, ControlStatus | 'NOT_APPLICABLE'>();
  const domains: DomainScore[] = [];

  for (const g of fw.groups) {
    const list = byDomain.get(g.code);
    if (!list?.length) continue;
    let num = 0;
    let den = 0;
    const requirements = list.map((req): RequirementScore => {
      const terms: Term[] = [];
      const add = (controlId: string, own: boolean, strength: MappingStrength | null, weight: number) => {
        const s = state.get(controlId);
        const eff = effectiveStatus(s);
        const applicable = s ? s.isApplicable : true;
        terms.push({
          controlId,
          orgControlId: s?.id ?? null,
          own,
          strength,
          weight,
          status: s?.status ?? 'NOT_STARTED',
          effectiveStatus: eff,
          isApplicable: applicable,
        });
        counted.set(controlId, applicable ? eff : 'NOT_APPLICABLE');
      };
      if (fw.isPivot) add(req.id, true, null, 1);
      else {
        for (const m of fw.mappings.get(req.id) ?? [])
          add(m.targetId, false, m.strength, MAPPING_WEIGHT[m.strength]);
        if (req.own) add(req.id, true, null, 1);
      }
      const applicable = terms.filter((t) => t.isApplicable);
      const w = applicable.reduce((a, t) => a + t.weight, 0);
      const score =
        w > 0
          ? round(applicable.reduce((a, t) => a + STATUS_SCORE[t.effectiveStatus] * t.weight, 0) / w)
          : null;
      if (score !== null) {
        num += score * req.weight;
        den += req.weight;
      }
      return { controlId: req.id, score, terms };
    });
    domains.push({ code: g.code, score: den > 0 ? round(num / den) : null, requirements });
  }

  const scored = domains.filter((d) => d.score !== null);
  const score = scored.length ? round(scored.reduce((a, d) => a + d.score!, 0) / scored.length) : null;

  const counts = {
    IMPLEMENTED: 0,
    NEEDS_REVIEW: 0,
    IN_PROGRESS: 0,
    NOT_STARTED: 0,
    NOT_APPLICABLE: 0,
    total: counted.size,
  };
  for (const s of counted.values()) counts[s]++;
  return { score, domains, counts };
}
