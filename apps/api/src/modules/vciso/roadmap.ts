/**
 * Priorização do Plano de Remediação (secção 4.2) — funções puras.
 *
 * PriorityScore = W_reg × 0,40 + W_risco × 0,35 + ((MaturidadeAlvo − MaturidadeAtual) / 5 × 100) × 0,25
 * Todas as parcelas em 0–100: W_reg = regulatory_weight; W_risco = maior risco (residual, ou inerente se ainda não
 * avaliado) ligado ao controlo, normalizado como Risco / 25 × 100 (0 sem riscos ligados).
 */

export type Wave = 'WAVE_1_30D' | 'WAVE_2_90D' | 'WAVE_3_180D';
export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export const WAVE_DAYS: Record<Wave, number> = { WAVE_1_30D: 30, WAVE_2_90D: 90, WAVE_3_180D: 180 };

export interface PriorityInput {
  regulatoryWeight: number;
  /** Maior pontuação de risco (1–25) ligada ao controlo, ou null sem riscos. */
  maxRisk: number | null;
  current: number;
  target: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function priorityScore(i: PriorityInput): number {
  const wReg = Math.max(0, Math.min(100, i.regulatoryWeight));
  const wRisk = i.maxRisk ? (Math.min(25, i.maxRisk) / 25) * 100 : 0;
  const gap = Math.max(0, i.target - i.current);
  return round2(wReg * 0.4 + wRisk * 0.35 + (gap / 5) * 100 * 0.25);
}

/** Severidade derivada do priority_score (≥ 75 / ≥ 50 / ≥ 25 / < 25), como no esquema. */
export function severityOf(score: number): Severity {
  if (score >= 75) return 'CRITICAL';
  if (score >= 50) return 'HIGH';
  if (score >= 25) return 'MEDIUM';
  return 'LOW';
}

/**
 * Controlos de governação: cláusulas 4–10 do SGSI e temas organizacional (A.5) e pessoas (A.6) do Anexo A, e os
 * controlos próprios de referenciais regulatórios (ex.: governação NIS2 Art. 20.º).
 */
export function isGovernanceControl(code: string, frameworkIsPivot: boolean): boolean {
  if (!frameworkIsPivot) return true;
  return /^\d/.test(code) || code.startsWith('A.5.') || code.startsWith('A.6.');
}

/**
 * Agrupamento em 3 vagas (a especificação define o propósito, não o corte; critério da plataforma):
 *  - Vaga 1 (0–30 dias, Quick Wins & Governação): prioridade ≥ 50, ou governação a 1 nível do alvo (quick win);
 *  - Vaga 2 (31–90 dias, Controlos Técnicos Core): prioridade ≥ 40, ou controlos tecnológicos (A.8) com lacuna ≥ 2;
 *  - Vaga 3 (91–180 dias, Maturidade e Auditoria): o resto.
 */
export function waveOf(score: number, opts: { governance: boolean; gap: number; technical?: boolean }): Wave {
  if (score >= 50 || (opts.governance && opts.gap <= 1)) return 'WAVE_1_30D';
  if (score >= 40 || (opts.technical && opts.gap >= 2)) return 'WAVE_2_90D';
  return 'WAVE_3_180D';
}

/** Estado de implementação sugerido a partir da maturidade CMMI (nunca IMPLEMENTED sem evidência válida). */
export function statusFromMaturity(
  level: number,
  hasValidEvidence: boolean,
): 'NOT_STARTED' | 'IN_PROGRESS' | 'NEEDS_REVIEW' | 'IMPLEMENTED' {
  if (level <= 0) return 'NOT_STARTED';
  if (level <= 2) return 'IN_PROGRESS';
  return hasValidEvidence ? 'IMPLEMENTED' : 'NEEDS_REVIEW';
}
