import { describe, expect, it } from 'vitest';
import { canonicalJson, sha256 } from '../src/modules/risks/soa.service';
import {
  assetCriticality,
  criticalityFromMtpd,
  currentScore,
  type ImpactMatrix,
  mtpdHours,
  nonMonotonicDimension,
  riskLevel,
  suggestedRto,
} from '../src/modules/risks/risk-math';
import { classify, sizeCategory } from '../src/modules/vciso/nis2-scoping';
import {
  isGovernanceControl,
  priorityScore,
  severityOf,
  statusFromMaturity,
  waveOf,
} from '../src/modules/vciso/roadmap';

const fig = (employees: number | null, turnover: number | null, balance: number | null) => ({
  employees,
  annualTurnoverEur: turnover,
  balanceSheetEur: balance,
});

describe('NIS2 — dimensão (Rec. 2003/361/CE)', () => {
  it('pequena, média e grande pelos efetivos e pelos limiares financeiros', () => {
    expect(sizeCategory(fig(49, 10e6, 10e6))).toBe('SMALL');
    expect(sizeCategory(fig(49, 11e6, 9e6))).toBe('SMALL'); // basta um dos financeiros abaixo do limiar
    expect(sizeCategory(fig(49, 11e6, 11e6))).toBe('MEDIUM');
    expect(sizeCategory(fig(50, 1e6, 1e6))).toBe('MEDIUM');
    expect(sizeCategory(fig(249, 50e6, 100e6))).toBe('MEDIUM');
    expect(sizeCategory(fig(249, 51e6, 44e6))).toBe('LARGE');
    expect(sizeCategory(fig(250, 1e6, 1e6))).toBe('LARGE');
  });
});

describe('NIS2 — classificação', () => {
  it('Anexo I grande é essencial; Anexo I/II média é importante; pequena fica fora', () => {
    expect(
      classify({ annex: 'ANNEX_I', sizeIndependentBasis: null, figures: fig(300, 60e6, 50e6) }).result,
    ).toBe('ESSENTIAL');
    expect(
      classify({ annex: 'ANNEX_II', sizeIndependentBasis: null, figures: fig(300, 60e6, 50e6) }).result,
    ).toBe('IMPORTANT');
    expect(
      classify({ annex: 'ANNEX_I', sizeIndependentBasis: null, figures: fig(100, 20e6, 20e6) }).result,
    ).toBe('IMPORTANT');
    expect(
      classify({ annex: 'ANNEX_I', sizeIndependentBasis: null, figures: fig(10, 1e6, 1e6) }).result,
    ).toBe('OUT_OF_SCOPE');
    expect(classify({ annex: 'NONE', sizeIndependentBasis: null, figures: fig(5000, 1e9, 1e9) }).result).toBe(
      'OUT_OF_SCOPE',
    );
  });

  it('critérios independentes da dimensão', () => {
    expect(
      classify({ annex: 'ANNEX_I', sizeIndependentBasis: 'DNS', figures: fig(5, 1e5, 1e5) }).result,
    ).toBe('ESSENTIAL');
    expect(
      classify({ annex: 'ANNEX_I', sizeIndependentBasis: 'PUBLIC_ECN', figures: fig(5, 1e5, 1e5) }).result,
    ).toBe('IMPORTANT');
    expect(
      classify({ annex: 'ANNEX_I', sizeIndependentBasis: 'PUBLIC_ECN', figures: fig(60, 1e5, 1e5) }).result,
    ).toBe('ESSENTIAL');
    expect(
      classify({ annex: 'ANNEX_II', sizeIndependentBasis: 'SOLE_PROVIDER', figures: fig(5, 1e5, 1e5) })
        .result,
    ).toBe('IMPORTANT');
    expect(
      classify({ annex: 'ANNEX_I', sizeIndependentBasis: 'SOLE_PROVIDER', figures: fig(500, 1e8, 1e8) })
        .result,
    ).toBe('ESSENTIAL');
    expect(
      classify({ annex: 'NONE', sizeIndependentBasis: 'CRITICAL_ENTITY', figures: fig(null, null, null) })
        .result,
    ).toBe('ESSENTIAL');
  });

  it('a fundamentação cita a dimensão e o artigo aplicado', () => {
    const o = classify({ annex: 'ANNEX_I', sizeIndependentBasis: null, figures: fig(300, 60e6, 50e6) });
    expect(o.sizeCategory).toBe('LARGE');
    expect(o.rationale.join(' ')).toMatch(/Art\. 3\.º/);
  });
});

describe('Plano de remediação — PriorityScore e vagas', () => {
  it('aplica os pesos 0,40 / 0,35 / 0,25', () => {
    // 100×0,40 + (25/25×100)×0,35 + (3/5×100)×0,25 = 40 + 35 + 15
    expect(priorityScore({ regulatoryWeight: 100, maxRisk: 25, current: 0, target: 3 })).toBe(90);
    // Sem riscos ligados: 50×0,40 + 0 + (1/5×100)×0,25 = 20 + 5
    expect(priorityScore({ regulatoryWeight: 50, maxRisk: null, current: 2, target: 3 })).toBe(25);
    // Maturidade acima do alvo não dá lacuna negativa
    expect(priorityScore({ regulatoryWeight: 0, maxRisk: null, current: 5, target: 3 })).toBe(0);
  });

  it('severidade pelos limiares 75 / 50 / 25', () => {
    expect([severityOf(80), severityOf(60), severityOf(30), severityOf(10)]).toEqual([
      'CRITICAL',
      'HIGH',
      'MEDIUM',
      'LOW',
    ]);
  });

  it('vaga 1 para prioridade alta ou governação a um nível do alvo; técnicos core na vaga 2', () => {
    expect(isGovernanceControl('A.5.1', true)).toBe(true);
    expect(isGovernanceControl('6.1.3', true)).toBe(true);
    expect(isGovernanceControl('A.8.8', true)).toBe(false);
    expect(isGovernanceControl('NIS2.ART20', false)).toBe(true);
    expect(waveOf(60, { governance: false, gap: 3 })).toBe('WAVE_1_30D');
    expect(waveOf(37, { governance: true, gap: 1 })).toBe('WAVE_1_30D');
    expect(waveOf(37, { governance: true, gap: 2 })).toBe('WAVE_3_180D');
    expect(waveOf(45, { governance: false, gap: 3 })).toBe('WAVE_2_90D');
    expect(waveOf(30, { governance: false, gap: 2, technical: true })).toBe('WAVE_2_90D');
    expect(waveOf(30, { governance: false, gap: 1, technical: true })).toBe('WAVE_3_180D');
  });

  it('estado sugerido pela maturidade nunca é IMPLEMENTED sem evidência válida', () => {
    expect(statusFromMaturity(0, true)).toBe('NOT_STARTED');
    expect(statusFromMaturity(2, true)).toBe('IN_PROGRESS');
    expect(statusFromMaturity(4, false)).toBe('NEEDS_REVIEW');
    expect(statusFromMaturity(4, true)).toBe('IMPLEMENTED');
  });
});

describe('BIA e matriz de risco', () => {
  const m = (o: Partial<ImpactMatrix>): ImpactMatrix => ({
    FINANCIAL: [1, 1, 1, 1, 1],
    OPERATIONAL: [1, 1, 1, 1, 1],
    LEGAL_REGULATORY: [1, 1, 1, 1, 1],
    REPUTATIONAL: [1, 1, 1, 1, 1],
    ...o,
  });

  it('MTPD é a primeira janela com impacto ≥ 4 em qualquer dimensão', () => {
    expect(mtpdHours(m({ OPERATIONAL: [1, 2, 4, 5, 5] }))).toBe(24);
    expect(mtpdHours(m({ FINANCIAL: [4, 5, 5, 5, 5] }))).toBe(1);
    expect(mtpdHours(m({ REPUTATIONAL: [1, 1, 2, 3, 4] }))).toBe(168);
    expect(mtpdHours(m({}))).toBe(168);
  });

  it('RTO sugerido a 75 % do MTPD e criticidade pelo MTPD', () => {
    expect(suggestedRto(24)).toBe(18);
    expect(suggestedRto(1)).toBe(1);
    expect([
      criticalityFromMtpd(4),
      criticalityFromMtpd(24),
      criticalityFromMtpd(72),
      criticalityFromMtpd(168),
    ]).toEqual(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']);
  });

  it('o impacto não pode diminuir com o tempo', () => {
    expect(nonMonotonicDimension(m({ LEGAL_REGULATORY: [1, 3, 2, 4, 5] }))).toBe('LEGAL_REGULATORY');
    expect(nonMonotonicDimension(m({}))).toBeNull();
  });

  it('níveis 5×5 e pontuação atual (residual se avaliada)', () => {
    expect([
      riskLevel(4),
      riskLevel(5),
      riskLevel(9),
      riskLevel(10),
      riskLevel(16),
      riskLevel(17),
      riskLevel(25),
    ]).toEqual(['LOW', 'MEDIUM', 'MEDIUM', 'HIGH', 'HIGH', 'CRITICAL', 'CRITICAL']);
    expect(
      currentScore({
        inherentLikelihood: 4,
        inherentImpact: 5,
        residualLikelihood: null,
        residualImpact: null,
      }),
    ).toBe(20);
    expect(
      currentScore({ inherentLikelihood: 4, inherentImpact: 5, residualLikelihood: 2, residualImpact: 3 }),
    ).toBe(6);
    expect(assetCriticality(2, 5, 3)).toBe(5);
  });
});

describe('SoA — hash canónico', () => {
  it('independente da ordem das chaves', () => {
    const a = { b: 1, a: [{ y: 'x', x: null }], c: 'é' };
    const b = { c: 'é', a: [{ x: null, y: 'x' }], b: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(sha256(canonicalJson(a))).toMatch(/^[0-9a-f]{64}$/);
    expect(canonicalJson([2, 1])).not.toBe(canonicalJson([1, 2]));
  });
});
