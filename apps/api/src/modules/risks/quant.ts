/**
 * Quantificação financeira do risco e índice de suscetibilidade a ransomware (secção 4.3) — funções puras.
 *
 * Perda total = interrupção + resposta/recuperação + reputacional, cada componente com mín./prov./máx.
 * Interrupção = VolumeNegócios/365 × %ReceitaDependente × Dias, com dias mín. = RTO, prov. = MTPD, máx. = 2 × MTPD.
 * Simulação Monte Carlo (10 000 iterações) com distribuições PERT independentes por componente → P10/P50/P90.
 * As coimas regulatórias são um teto informativo, nunca somado.
 *
 * A semente é guardada com o resultado: a mesma entrada reproduz exatamente o mesmo resultado.
 */

export const ITERATIONS = 10_000;

export interface Triple {
  min: number;
  likely: number;
  max: number;
}

export interface QuantAssumptions {
  /** Volume de negócios anual (€); por omissão o da organização. */
  annualTurnoverEur: number;
  /** Percentagem da receita dependente do processo/cenário (0–100). */
  revenueDependencyPct: number;
  /** Dias de indisponibilidade (derivados da BIA quando há processo associado). */
  downtimeDays: Triple;
  responseCostEur: Triple;
  reputationalLossEur: Triple;
  /** Classificação NIS2 da entidade (para o teto de coimas). */
  nis2Classification: string | null;
  /** O cenário envolve dados pessoais (teto RGPD). */
  personalData: boolean;
}

export interface FineCap {
  regime: 'NIS2' | 'GDPR';
  capEur: number;
  basis: string;
}

export interface QuantResult {
  lossMin: number;
  lossLikely: number;
  lossMax: number;
  p10: number;
  p50: number;
  p90: number;
  mean: number;
  dailyRevenueLoss: number;
  interruption: Triple;
  reputational: Triple;
  response: Triple;
  fineCaps: FineCap[];
  fineCap: number | null;
  histogram: { from: number; to: number; count: number }[];
  iterations: number;
  seed: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** PRNG determinístico (mulberry32). */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rand: () => number): number {
  let u = 0;
  while (u === 0) u = rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Gamma(shape, 1) — Marsaglia & Tsang. */
function gamma(shape: number, rand: () => number): number {
  if (shape < 1) return gamma(shape + 1, rand) * Math.pow(rand() || Number.MIN_VALUE, 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      x = normal(rand);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rand();
    if (u < 1 - 0.0331 * x ** 4) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

/** Amostra de uma distribuição PERT (Beta reescalada, λ = 4). */
export function samplePert(t: Triple, rand: () => number): number {
  const { min, likely, max } = t;
  if (max <= min) return min;
  const alpha = 1 + (4 * (likely - min)) / (max - min);
  const beta = 1 + (4 * (max - likely)) / (max - min);
  const x = gamma(alpha, rand);
  const y = gamma(beta, rand);
  return min + (x / (x + y)) * (max - min);
}

export function pertMean(t: Triple): number {
  return (t.min + 4 * t.likely + t.max) / 6;
}

export function quantile(sorted: readonly number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Dias de indisponibilidade a partir da BIA (horas): mín. = RTO, prov. = MTPD, máx. = 2 × MTPD. */
export function downtimeFromBia(rtoHours: number | null, mtpdHours: number | null): Triple | null {
  if (mtpdHours === null || mtpdHours <= 0) return null;
  const likely = mtpdHours / 24;
  const min = Math.min(likely, Math.max(0, (rtoHours ?? mtpdHours) / 24));
  return { min, likely, max: 2 * likely };
}

/** Tetos de coimas (NIS2 Art. 34.º; RGPD Art. 83.º, n.º 5): o maior entre o valor fixo e a % do volume de negócios. */
export function fineCaps(turnoverEur: number, nis2: string | null, personalData: boolean): FineCap[] {
  const out: FineCap[] = [];
  if (nis2 === 'ESSENTIAL')
    out.push({
      regime: 'NIS2',
      capEur: Math.max(10_000_000, 0.02 * turnoverEur),
      basis: '10 M€ ou 2% do volume de negócios',
    });
  else if (nis2 === 'IMPORTANT')
    out.push({
      regime: 'NIS2',
      capEur: Math.max(7_000_000, 0.014 * turnoverEur),
      basis: '7 M€ ou 1,4% do volume de negócios',
    });
  if (personalData)
    out.push({
      regime: 'GDPR',
      capEur: Math.max(20_000_000, 0.04 * turnoverEur),
      basis: '20 M€ ou 4% do volume de negócios',
    });
  return out;
}

export function validateTriple(t: Triple): boolean {
  return t.min >= 0 && t.min <= t.likely && t.likely <= t.max;
}

export function simulate(a: QuantAssumptions, seed: number, iterations = ITERATIONS): QuantResult {
  const daily = (a.annualTurnoverEur / 365) * (a.revenueDependencyPct / 100);
  const interruption: Triple = {
    min: daily * a.downtimeDays.min,
    likely: daily * a.downtimeDays.likely,
    max: daily * a.downtimeDays.max,
  };
  const rand = mulberry32(seed);
  const samples = new Float64Array(iterations);
  let sum = 0;
  for (let i = 0; i < iterations; i++) {
    const v =
      daily * samplePert(a.downtimeDays, rand) +
      samplePert(a.responseCostEur, rand) +
      samplePert(a.reputationalLossEur, rand);
    samples[i] = v;
    sum += v;
  }
  const sorted = Array.from(samples).sort((x, y) => x - y);
  const lossMin = interruption.min + a.responseCostEur.min + a.reputationalLossEur.min;
  const lossMax = interruption.max + a.responseCostEur.max + a.reputationalLossEur.max;

  const bins = 20;
  const lo = sorted[0] ?? 0;
  const hi = sorted[sorted.length - 1] ?? 0;
  const width = (hi - lo) / bins || 1;
  const histogram = Array.from({ length: bins }, (_, i) => ({
    from: r2(lo + i * width),
    to: r2(lo + (i + 1) * width),
    count: 0,
  }));
  for (const v of sorted) histogram[Math.min(bins - 1, Math.floor((v - lo) / width))]!.count++;

  const caps = fineCaps(a.annualTurnoverEur, a.nis2Classification, a.personalData);
  return {
    lossMin: r2(lossMin),
    lossLikely: r2(interruption.likely + a.responseCostEur.likely + a.reputationalLossEur.likely),
    lossMax: r2(lossMax),
    p10: r2(quantile(sorted, 0.1)),
    p50: r2(quantile(sorted, 0.5)),
    p90: r2(quantile(sorted, 0.9)),
    mean: r2(sum / iterations),
    dailyRevenueLoss: r2(daily),
    interruption: { min: r2(interruption.min), likely: r2(interruption.likely), max: r2(interruption.max) },
    reputational: a.reputationalLossEur,
    response: a.responseCostEur,
    fineCaps: caps.map((c) => ({ ...c, capEur: r2(c.capEur) })),
    fineCap: caps.length ? r2(Math.max(...caps.map((c) => c.capEur))) : null,
    histogram,
    iterations,
    seed,
  };
}

// -----------------------------------------------------------------------------
// Índice de suscetibilidade a ransomware
// -----------------------------------------------------------------------------

/** Controlos ISO 27001:2022 mais relevantes para o ransomware (secção 4.3), com o peso no índice. */
export const RANSOMWARE_CONTROLS: { code: string; title: string; weight: number }[] = [
  { code: 'A.8.13', title: 'Cópias de segurança', weight: 0.22 },
  { code: 'A.8.5', title: 'Autenticação segura', weight: 0.16 },
  { code: 'A.8.8', title: 'Gestão de vulnerabilidades técnicas', weight: 0.15 },
  { code: 'A.8.7', title: 'Proteção contra malware', weight: 0.14 },
  { code: 'A.8.22', title: 'Segregação de redes', weight: 0.11 },
  { code: 'A.8.2', title: 'Direitos de acesso privilegiado', weight: 0.12 },
  { code: 'A.6.3', title: 'Sensibilização e formação', weight: 0.1 },
];
/** Parte do índice atribuída aos controlos; o resto vem dos problemas externos críticos/altos em aberto. */
export const CONTROLS_SHARE = 0.85;

const GAP: Record<string, number> = { IMPLEMENTED: 0, NEEDS_REVIEW: 50, IN_PROGRESS: 75, NOT_STARTED: 100 };

export interface SusceptibilityInput {
  /** Estado efetivo de cada controlo (código → estado); ausente = NOT_STARTED; NOT_APPLICABLE sai do cálculo. */
  controls: Record<string, string | undefined>;
  openCritical: number;
  openHigh: number;
}

export interface SusceptibilityResult {
  index: number;
  externalComponent: number;
  contributors: {
    code: string;
    title: string;
    status: string;
    gap: number;
    contribution: number;
    reductionIfImplemented: number;
  }[];
}

export function ransomwareSusceptibility(input: SusceptibilityInput): SusceptibilityResult {
  const applicable = RANSOMWARE_CONTROLS.filter((c) => input.controls[c.code] !== 'NOT_APPLICABLE');
  const w = applicable.reduce((a, c) => a + c.weight, 0) || 1;
  const external = Math.min(100, 50 * input.openCritical + 15 * input.openHigh);
  const contributors = applicable.map((c) => {
    const status = input.controls[c.code] ?? 'NOT_STARTED';
    const gap = GAP[status] ?? 100;
    const contribution = (CONTROLS_SHARE * gap * c.weight) / w;
    return {
      code: c.code,
      title: c.title,
      status,
      gap,
      contribution: r2(contribution),
      reductionIfImplemented: r2(contribution),
    };
  });
  const index = contributors.reduce((a, c) => a + c.contribution, 0) + (1 - CONTROLS_SHARE) * external;
  return {
    index: r2(Math.min(100, index)),
    externalComponent: r2((1 - CONTROLS_SHARE) * external),
    contributors: contributors.sort((a, b) => b.contribution - a.contribution),
  };
}
