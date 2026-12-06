/**
 * BIA e matriz de risco 5×5 (secção 4.3): funções puras, sem acesso à base de dados.
 */

// ---------------------------------------------------------------------------
// BIA — Análise de Impacto no Negócio
// ---------------------------------------------------------------------------

/** Janelas temporais de interrupção (horas): 1h, 4h, 24h, 72h, 7 dias. */
export const BIA_WINDOWS = [1, 4, 24, 72, 168] as const;
export const BIA_DIMENSIONS = ['FINANCIAL', 'OPERATIONAL', 'LEGAL_REGULATORY', 'REPUTATIONAL'] as const;
export type BiaDimension = (typeof BIA_DIMENSIONS)[number];
/** Impacto 1–5 por dimensão, um valor por janela (pela ordem de BIA_WINDOWS). */
export type ImpactMatrix = Record<BiaDimension, number[]>;

/** Nível de impacto a partir do qual a interrupção é intolerável (Grave). */
export const INTOLERABLE_IMPACT = 4;

export type Criticality = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

/**
 * MTPD = primeira janela em que alguma dimensão atinge impacto ≥ 4. Se nenhuma o atinge em 7 dias, o processo
 * tolera pelo menos 7 dias (168 h).
 */
export function mtpdHours(m: ImpactMatrix): number {
  for (let i = 0; i < BIA_WINDOWS.length; i++) {
    if (BIA_DIMENSIONS.some((d) => (m[d]?.[i] ?? 0) >= INTOLERABLE_IMPACT)) return BIA_WINDOWS[i]!;
  }
  return 168;
}

/** RTO sugerido: 75 % do MTPD (margem para a validação após a recuperação), no mínimo 1 h. */
export function suggestedRto(mtpd: number): number {
  return Math.max(1, Math.floor(mtpd * 0.75));
}

/** Criticidade do processo pelo MTPD: ≤ 4 h crítica, ≤ 24 h alta, ≤ 72 h média, acima baixa. */
export function criticalityFromMtpd(mtpd: number): Criticality {
  if (mtpd <= 4) return 'CRITICAL';
  if (mtpd <= 24) return 'HIGH';
  if (mtpd <= 72) return 'MEDIUM';
  return 'LOW';
}

/** O impacto não pode diminuir com o tempo de interrupção. Devolve a primeira dimensão inválida, ou null. */
export function nonMonotonicDimension(m: ImpactMatrix): BiaDimension | null {
  for (const d of BIA_DIMENSIONS) {
    const v = m[d];
    for (let i = 1; i < v.length; i++) if (v[i]! < v[i - 1]!) return d;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Ativos
// ---------------------------------------------------------------------------

/** Criticidade do ativo = máximo de C, I e D (1–5). */
export function assetCriticality(c: number, i: number, a: number): number {
  return Math.max(c, i, a);
}

// ---------------------------------------------------------------------------
// Riscos — matriz 5×5
// ---------------------------------------------------------------------------

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

/** Nível pela pontuação P×I: 1–4 Baixo, 5–9 Médio, 10–16 Alto, 17–25 Crítico. */
export function riskLevel(score: number): RiskLevel {
  if (score >= 17) return 'CRITICAL';
  if (score >= 10) return 'HIGH';
  if (score >= 5) return 'MEDIUM';
  return 'LOW';
}

export interface RiskScores {
  inherentLikelihood: number;
  inherentImpact: number;
  residualLikelihood: number | null;
  residualImpact: number | null;
}

/** Pontuação atual: residual se avaliado, senão inerente. */
export function currentScore(r: RiskScores): number {
  return r.residualLikelihood && r.residualImpact
    ? r.residualLikelihood * r.residualImpact
    : r.inherentLikelihood * r.inherentImpact;
}
