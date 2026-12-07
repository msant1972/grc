/**
 * Rating de segurança externa (secção 4.12) — funções puras.
 *
 *  - por fator: max(0, 850 − Σ penalizações dos problemas em aberto);
 *  - global: média ponderada dos fatores com ativos/problemas (Aplicação Web 25%, Rede 25%, SSL/TLS 20%, DNS 15%,
 *    Dark Web 15%), renormalizada se faltar algum fator;
 *  - nota A–E pelas fronteiras da secção 5.1 (700/600/400/200).
 */

export const FACTORS = ['DARK_WEB', 'DNS', 'SSL_TLS', 'NETWORK', 'WEB_APP'] as const;
export type Factor = (typeof FACTORS)[number];
export const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const PENALTY: Record<Severity, number> = {
  CRITICAL: 150,
  HIGH: 75,
  MEDIUM: 25,
  LOW: 5,
  INFORMATIONAL: 0,
};
export const FACTOR_WEIGHT: Record<Factor, number> = {
  WEB_APP: 0.25,
  NETWORK: 0.25,
  SSL_TLS: 0.2,
  DNS: 0.15,
  DARK_WEB: 0.15,
};
export const MAX_RATING = 850;

export type Grade = 'A' | 'B' | 'C' | 'D' | 'E';

export function gradeOf(score: number): Grade {
  if (score >= 700) return 'A';
  if (score >= 600) return 'B';
  if (score >= 400) return 'C';
  if (score >= 200) return 'D';
  return 'E';
}

/** Nível 1–5 equivalente (para as cores da escala de desempenho). */
export function ratingLevel(score: number | null): 1 | 2 | 3 | 4 | 5 | null {
  if (score === null) return null;
  return ({ A: 5, B: 4, C: 3, D: 2, E: 1 } as const)[gradeOf(score)];
}

export interface OpenFinding {
  id: string;
  factor: Factor;
  severity: Severity;
  title: string;
  recommendation?: string | null;
  controlCode?: string | null;
  asset?: string | null;
}

export interface FactorRating {
  factor: Factor;
  score: number | null;
  grade: Grade | null;
  openFindings: number;
  penalty: number;
}

export interface RatingResult {
  score: number | null;
  grade: Grade | null;
  factors: FactorRating[];
  /** Os 5 problemas em aberto com maior penalização ("Principais Fatores que Afetam o Rating"). */
  topIssues: (OpenFinding & { penalty: number })[];
  bySeverity: Record<Severity, number>;
}

/**
 * @param findings problemas em aberto (status OPEN)
 * @param coveredFactors fatores avaliados (com ativos verificados ou com conector); um fator com problemas conta
 *        sempre. Sem nenhum fator avaliado não há rating.
 */
export function computeRating(
  findings: readonly OpenFinding[],
  coveredFactors: Iterable<Factor> = [],
): RatingResult {
  const covered = new Set<Factor>(coveredFactors);
  for (const f of findings) covered.add(f.factor);

  const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<Severity, number>;
  for (const f of findings) bySeverity[f.severity]++;

  const factors: FactorRating[] = FACTORS.map((factor) => {
    const list = findings.filter((f) => f.factor === factor);
    const penalty = list.reduce((a, f) => a + PENALTY[f.severity], 0);
    if (!covered.has(factor)) return { factor, score: null, grade: null, openFindings: 0, penalty: 0 };
    const score = Math.max(0, MAX_RATING - penalty);
    return { factor, score, grade: gradeOf(score), openFindings: list.length, penalty };
  });

  const rated = factors.filter((f) => f.score !== null);
  const w = rated.reduce((a, f) => a + FACTOR_WEIGHT[f.factor], 0);
  const score =
    w > 0 ? Math.round(rated.reduce((a, f) => a + f.score! * FACTOR_WEIGHT[f.factor], 0) / w) : null;

  const topIssues = findings
    .map((f) => ({ ...f, penalty: PENALTY[f.severity] }))
    .filter((f) => f.penalty > 0)
    .sort((a, b) => b.penalty - a.penalty || a.title.localeCompare(b.title))
    .slice(0, 5);

  return { score, grade: score === null ? null : gradeOf(score), factors, topIssues, bySeverity };
}

/** Fatores que as verificações passivas internas cobrem para cada tipo de ativo verificado. */
export function factorsForAsset(assetType: string): Factor[] {
  switch (assetType) {
    case 'DOMAIN':
    case 'SUBDOMAIN':
      return ['DNS', 'SSL_TLS', 'WEB_APP'];
    case 'WEB_APP':
      return ['SSL_TLS', 'WEB_APP'];
    default:
      return [];
  }
}
