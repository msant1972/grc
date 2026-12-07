import { describe, expect, it } from 'vitest';
import {
  addBusinessDaysPT,
  addMonths,
  easter,
  holidaysPT,
  type IncidentFacts,
  isSignificant,
  plan,
  urgency,
  doraRecipient,
} from '../src/modules/incidents/deadlines';
import { screenDpia } from '../src/modules/privacy/dpia-screening';
import {
  contractGaps,
  inherentRisk,
  questionnaireScore,
  residualRisk,
  tierOf,
} from '../src/modules/vendors/vendor-tiering';

const H = 3_600_000;
const base = (over: Partial<IncidentFacts> = {}): IncidentFacts => ({
  profile: 'PT',
  classification: 'ESSENTIAL',
  trustServiceProvider: false,
  isNis2Significant: true,
  isPersonalDataBreach: false,
  gdprRiskLevel: null,
  gdprRole: 'CONTROLLER',
  detectedAt: new Date('2026-03-02T10:00:00Z'),
  awareAt: new Date('2026-03-02T12:00:00Z'),
  impactEndedAt: null,
  resolvedAt: null,
  submitted: {},
  ...over,
});
const stage = (f: IncidentFacts, s: string) => plan(f).find((p) => p.stage === s);

describe('Calendário português', () => {
  it('Páscoa (Meeus/Jones/Butcher)', () => {
    expect(easter(2024).toISOString().slice(0, 10)).toBe('2024-03-31');
    expect(easter(2025).toISOString().slice(0, 10)).toBe('2025-04-20');
    expect(easter(2026).toISOString().slice(0, 10)).toBe('2026-04-05');
    expect(easter(2027).toISOString().slice(0, 10)).toBe('2027-03-28');
  });

  it('feriados móveis: Sexta-feira Santa e Corpo de Deus', () => {
    const h = holidaysPT(2026);
    expect(h.has('2026-04-03')).toBe(true); // Sexta-feira Santa
    expect(h.has('2026-06-04')).toBe(true); // Corpo de Deus (Páscoa + 60)
    expect(h.has('2026-12-08')).toBe(true);
    expect(h.size).toBe(13);
  });

  it('dias úteis saltam fins de semana e feriados', () => {
    // Quinta 2026-04-02 + 1 dia útil: sexta 03/04 é feriado → segunda 06/04
    expect(addBusinessDaysPT(new Date('2026-04-02T09:00:00Z'), 1).toISOString()).toBe(
      '2026-04-06T09:00:00.000Z',
    );
    // Sexta 2026-12-04 + 3: seg 07, (ter 08 feriado), qua 09, qui 10
    expect(addBusinessDaysPT(new Date('2026-12-04T09:00:00Z'), 3).toISOString().slice(0, 10)).toBe(
      '2026-12-10',
    );
  });

  it('meses no fim do mês não transbordam', () => {
    expect(addMonths(new Date('2026-01-31T12:00:00Z'), 1).toISOString().slice(0, 10)).toBe('2026-02-28');
  });
});

describe('Prazos NIS2 e RGPD', () => {
  it('significância: basta um critério', () => {
    expect(isSignificant({ severeDisruption: false, financialLoss: true, considerableDamage: false })).toBe(
      true,
    );
    expect(isSignificant({})).toBe(false);
  });

  it('perfil PT: alerta 24 h, notificação 72 h, fim de impacto e relatório final pendentes de eventos', () => {
    const f = base();
    expect(stage(f, 'EARLY_WARNING')!.dueAt!.getTime()).toBe(f.awareAt!.getTime() + 24 * H);
    expect(stage(f, 'NOTIFICATION')!.dueAt!.getTime()).toBe(f.awareAt!.getTime() + 72 * H);
    expect(stage(f, 'END_OF_IMPACT')!.dueAt).toBeNull();
    expect(stage(f, 'FINAL_REPORT')!.dueAt).toBeNull();
  });

  it('perfil PT: relatório final 30 dias úteis após a comunicação do fim de impacto', () => {
    const eoi = new Date('2026-03-10T10:00:00Z');
    const f = base({ impactEndedAt: new Date('2026-03-09T10:00:00Z'), submitted: { END_OF_IMPACT: eoi } });
    expect(stage(f, 'END_OF_IMPACT')!.dueAt!.toISOString()).toBe('2026-03-10T10:00:00.000Z');
    expect(stage(f, 'FINAL_REPORT')!.dueAt!.toISOString()).toBe(addBusinessDaysPT(eoi, 30).toISOString());
  });

  it('perfil PT: resolvido em ≤ 2 h basta a comunicação do fim de impacto', () => {
    const f = base({ impactEndedAt: new Date('2026-03-02T11:30:00Z') });
    expect(plan(f).map((p) => p.stage)).toEqual(['END_OF_IMPACT']);
  });

  it('prestador de serviços de confiança: notificação em 24 h', () => {
    const f = base({ trustServiceProvider: true });
    expect(stage(f, 'NOTIFICATION')!.dueAt!.getTime()).toBe(f.awareAt!.getTime() + 24 * H);
  });

  it('perfil EU: relatório final 1 mês após a notificação, ou após a resolução se houver relatório de progresso', () => {
    const notif = new Date('2026-03-04T12:00:00Z');
    let f = base({ profile: 'EU', submitted: { NOTIFICATION: notif } });
    expect(stage(f, 'FINAL_REPORT')!.dueAt!.toISOString().slice(0, 10)).toBe('2026-04-04');
    expect(stage(f, 'END_OF_IMPACT')).toBeUndefined();
    f = base({
      profile: 'EU',
      submitted: { NOTIFICATION: notif, PROGRESS_REPORT: notif },
      resolvedAt: new Date('2026-05-15T00:00:00Z'),
    });
    expect(stage(f, 'FINAL_REPORT')!.dueAt!.toISOString().slice(0, 10)).toBe('2026-06-15');
  });

  it('entidades fora do âmbito NIS2 ou incidentes não significativos não geram comunicações NIS2', () => {
    expect(plan(base({ classification: 'OUT_OF_SCOPE' }))).toEqual([]);
    expect(plan(base({ isNis2Significant: false }))).toEqual([]);
  });

  it('RGPD: notificação à CNPD em 72 h; risco elevado → comunicação aos titulares; subcontratante não notifica', () => {
    const f = base({ isNis2Significant: false, isPersonalDataBreach: true, gdprRiskLevel: 'HIGH_RISK' });
    expect(stage(f, 'SA_NOTIFICATION')!.dueAt!.getTime()).toBe(f.awareAt!.getTime() + 72 * H);
    expect(stage(f, 'DATA_SUBJECT_COMMUNICATION')!.dueAt).toBeNull();
    expect(plan({ ...f, gdprRiskLevel: 'UNLIKELY' })).toEqual([]);
    expect(plan({ ...f, gdprRole: 'PROCESSOR' })).toEqual([]);
  });

  it('urgência dos contadores', () => {
    const now = new Date('2026-03-02T12:00:00Z');
    expect(urgency(new Date(now.getTime() + 20 * H), now)).toBe('GREEN');
    expect(urgency(new Date(now.getTime() + 6 * H), now)).toBe('YELLOW');
    expect(urgency(new Date(now.getTime() + 2 * H), now)).toBe('RED');
    expect(urgency(new Date(now.getTime() - H), now)).toBe('RED');
  });
});

describe('Triagem de AIPD', () => {
  it('dois critérios WP248 ou um caso do Art. 35.º, n.º 3', () => {
    expect(screenDpia({ LARGE_SCALE: true }).required).toBe(false);
    expect(screenDpia({ LARGE_SCALE: true, SENSITIVE_DATA: true }).required).toBe(true);
    expect(screenDpia({ ART35_3C: true }).required).toBe(true);
    expect(screenDpia({}).reason).toMatch(/nenhum critério/);
  });
});

describe('Classificação de fornecedores', () => {
  it('tiers', () => {
    expect(tierOf({ dataAccessLevel: 5, operationalDependency: 1, networkAccess: 1 })).toBe(
      'TIER_1_CRITICAL',
    );
    expect(tierOf({ dataAccessLevel: 4, operationalDependency: 4, networkAccess: 4 })).toBe(
      'TIER_1_CRITICAL',
    );
    expect(tierOf({ dataAccessLevel: 3, operationalDependency: 3, networkAccess: 2 })).toBe('TIER_2_HIGH');
    expect(tierOf({ dataAccessLevel: 2, operationalDependency: 2, networkAccess: 2 })).toBe(
      'TIER_3_STANDARD',
    );
  });

  it('risco inerente e residual', () => {
    expect(inherentRisk({ dataAccessLevel: 5, operationalDependency: 4, networkAccess: 3 })).toBe(20);
    expect(residualRisk(20, 100)).toBe(8);
    expect(residualRisk(20, 0)).toBe(20);
    expect(residualRisk(1, 100)).toBe(1);
  });

  it('pontuação do questionário ignora NA', () => {
    expect(questionnaireScore({ GOVERNANCE: 'YES', CERTIFICATION: 'NA' })).toBe(100);
    expect(questionnaireScore({ GOVERNANCE: 'YES', ACCESS_CONTROL: 'NO' })).toBe(40);
    expect(questionnaireScore({})).toBe(0);
  });

  it('cláusulas contratuais: prazo de notificação contratual tem de caber no prazo interno', () => {
    const r = contractGaps(
      'TIER_1_CRITICAL',
      true,
      { INCIDENT_NOTIFICATION: { present: true, hours: 48 } },
      12,
    );
    expect(r.required).toContain('DPA_ART28');
    expect(r.gaps.find((g) => g.key === 'INCIDENT_NOTIFICATION')!.reason).toMatch(/48 h/);
    const t3 = contractGaps('TIER_3_STANDARD', false, { SECURITY_REQUIREMENTS: { present: true } }, 12);
    expect(t3.gaps).toEqual([]);
  });
});

describe('Destinatário DORA', () => {
  it('usa a autoridade declarada pela entidade ou, sem declaração, a genérica', () => {
    expect(doraRecipient('CMVM')).toContain('CMVM');
    expect(doraRecipient('BDP')).toBe('Banco de Portugal');
    expect(doraRecipient(null)).toBe('Autoridade competente (DORA)');
  });
});

describe('Prazos DORA (arts. 17.º a 20.º; prazos a confirmar nas normas técnicas)', () => {
  const dora = (over: Partial<IncidentFacts> = {}) =>
    base({
      doraEntity: true,
      doraApplies: true,
      doraClassifiedAt: new Date('2026-03-02T13:00:00Z'),
      ...over,
    });

  it('a notificação inicial vence 4 h após a classificação, no máximo 24 h após o conhecimento', () => {
    const early = stage(dora(), 'DORA_INITIAL')!;
    expect(early.regime).toBe('DORA');
    expect(early.dueAt!.getTime()).toBe(new Date('2026-03-02T17:00:00Z').getTime());
    // Classificação tardia: o limite de 24 h desde o conhecimento prevalece.
    const late = stage(dora({ doraClassifiedAt: new Date('2026-03-04T09:00:00Z') }), 'DORA_INITIAL')!;
    expect(late.dueAt!.getTime()).toBe(new Date('2026-03-03T12:00:00Z').getTime());
  });

  it('o relatório intercalar segue 72 h a notificação inicial e o final 1 mês o último intercalar', () => {
    expect(stage(dora(), 'DORA_INTERMEDIATE')!.dueAt).toBeNull();
    expect(stage(dora(), 'DORA_FINAL')!.dueAt).toBeNull();
    const initial = new Date('2026-03-02T16:00:00Z');
    const f = dora({ submitted: { DORA_INITIAL: initial } });
    expect(stage(f, 'DORA_INTERMEDIATE')!.dueAt!.getTime()).toBe(initial.getTime() + 72 * H);
    expect(stage(f, 'DORA_FINAL')!.dueAt!.getTime()).toBe(addMonths(initial, 1).getTime());
    const last = new Date('2026-03-20T10:00:00Z');
    const g = dora({
      submitted: { DORA_INITIAL: initial, DORA_INTERMEDIATE: new Date('2026-03-05T10:00:00Z') },
      latestSubmitted: { DORA_INTERMEDIATE: last },
    });
    expect(stage(g, 'DORA_FINAL')!.dueAt!.getTime()).toBe(addMonths(last, 1).getTime());
  });

  it('o DORA substitui as comunicações NIS2 e convive com o RGPD', () => {
    const f = dora({ isPersonalDataBreach: true, gdprRiskLevel: 'RISK' });
    const stages = plan(f).map((p) => p.stage);
    expect(stages).toEqual(['DORA_INITIAL', 'DORA_INTERMEDIATE', 'DORA_FINAL', 'SA_NOTIFICATION']);
    expect(stages).not.toContain('EARLY_WARNING');
  });

  it('sem classificação DORA nada é planeado pelo DORA (e a NIS2 mantém-se)', () => {
    const stages = plan(base({ doraEntity: true, doraApplies: false })).map((p) => p.stage);
    expect(stages.some((x) => x.startsWith('DORA'))).toBe(false);
    expect(stages).toContain('EARLY_WARNING');
  });
});

describe('Relatórios intercalares semanais (DL 125/2025, art. 44.º, n.º 3)', () => {
  const req = new Date('2026-03-20T09:00:00Z');
  it('sem pedido da autoridade não há relatório intercalar', () => {
    expect(stage(base(), 'INTERMEDIATE_REPORT')).toBeUndefined();
  });
  it('com pedido: 7 dias após o pedido e, depois, 7 dias após o último intercalar', () => {
    expect(stage(base({ weeklyReportsRequestedAt: req }), 'INTERMEDIATE_REPORT')?.dueAt).toEqual(
      new Date(req.getTime() + 7 * 24 * H),
    );
    const last = new Date('2026-03-26T10:00:00Z');
    const f = base({ weeklyReportsRequestedAt: req, latestSubmitted: { INTERMEDIATE_REPORT: last } });
    expect(stage(f, 'INTERMEDIATE_REPORT')?.dueAt).toEqual(new Date(last.getTime() + 7 * 24 * H));
  });
  it('termina com o relatório final submetido', () => {
    const f = base({ weeklyReportsRequestedAt: req, submitted: { FINAL_REPORT: new Date() } });
    expect(stage(f, 'INTERMEDIATE_REPORT')).toBeUndefined();
  });
});

describe('DORA: derrogação de fins de semana e feriados (Reg. Delegado (UE) 2025/301, art. 5.º, n.º 5)', () => {
  const dora = (over: Partial<IncidentFacts> = {}) => base({ doraEntity: true, doraApplies: true, ...over });
  const iso = (d: Date | null | undefined) => d?.toISOString();

  it('incidente ocorrido ao sábado: notificação inicial até às 12h00 de segunda-feira', () => {
    const f = dora({ awareAt: new Date('2026-03-07T10:00:00Z') }); // sábado
    expect(iso(stage(f, 'DORA_INITIAL')?.dueAt)).toBe('2026-03-09T12:00:00.000Z');
  });
  it('prazo que termina ao fim de semana é adiado para o dia útil seguinte', () => {
    const f = dora({ awareAt: new Date('2026-03-06T15:00:00Z') }); // sexta; +24 h = sábado
    expect(iso(stage(f, 'DORA_INITIAL')?.dueAt)).toBe('2026-03-09T12:00:00.000Z');
  });
  it('em dia útil, o prazo normal mantém-se', () => {
    const f = dora({ awareAt: new Date('2026-03-03T10:00:00Z') });
    expect(iso(stage(f, 'DORA_INITIAL')?.dueAt)).toBe('2026-03-04T10:00:00.000Z');
  });
  it('feriado nacional conta como fim de semana (Sexta-feira Santa)', () => {
    const f = dora({ awareAt: new Date('2026-04-03T09:00:00Z') });
    expect(iso(stage(f, 'DORA_INITIAL')?.dueAt)).toBe('2026-04-06T11:00:00.000Z'); // segunda 12h00 (hora de verão de Lisboa)
  });
  it('entidades sistémicas não beneficiam da derrogação', () => {
    const f = dora({ awareAt: new Date('2026-03-07T10:00:00Z'), doraNoWeekendDerogation: true });
    expect(iso(stage(f, 'DORA_INITIAL')?.dueAt)).toBe('2026-03-08T10:00:00.000Z');
  });
  it('relatório intercalar: 72 h que terminam ao domingo passam para segunda às 12h00', () => {
    const f = dora({ submitted: { DORA_INITIAL: new Date('2026-03-05T10:00:00Z') } }); // quinta + 72 h = domingo
    expect(iso(stage(f, 'DORA_INTERMEDIATE')?.dueAt)).toBe('2026-03-09T12:00:00.000Z');
    const g = dora({ submitted: { DORA_INITIAL: new Date('2026-03-06T10:00:00Z') } }); // sexta + 72 h = segunda
    expect(iso(stage(g, 'DORA_INTERMEDIATE')?.dueAt)).toBe('2026-03-09T10:00:00.000Z');
  });
  it('relatório final: termo ao fim de semana passa para o fim do dia útil seguinte', () => {
    const f = dora({ submitted: { DORA_INITIAL: new Date('2026-02-07T10:00:00Z') } });
    expect(iso(stage(f, 'DORA_FINAL')?.dueAt)).toBe('2026-03-09T23:59:59.000Z'); // 7/3 é sábado
  });
});
