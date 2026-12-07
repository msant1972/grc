/**
 * Classificação de fornecedores (secção 4.6) — funções puras.
 * Três dimensões de 1 a 5: acesso a dados, dependência operacional e acesso à rede.
 *   - TIER_1 (crítico): alguma dimensão = 5 ou soma ≥ 12 — revisão a cada 6 meses;
 *   - TIER_2 (elevado): soma ≥ 8 — revisão anual;
 *   - TIER_3 (normal): restantes — revisão a cada 24 meses.
 * Risco inerente (1–25) = dimensão máxima × média arredondada.
 * Risco residual = max(1, round(inerente × (1 − 0,6 × pontuação/100))) — a avaliação reduz no máximo 60 %.
 */
export type Tier = 'TIER_1_CRITICAL' | 'TIER_2_HIGH' | 'TIER_3_STANDARD';

export interface Dimensions {
  dataAccessLevel: number;
  operationalDependency: number;
  networkAccess: number;
}

export function tierOf(d: Dimensions): Tier {
  const v = [d.dataAccessLevel, d.operationalDependency, d.networkAccess];
  const sum = v.reduce((a, b) => a + b, 0);
  if (v.some((x) => x === 5) || sum >= 12) return 'TIER_1_CRITICAL';
  if (sum >= 8) return 'TIER_2_HIGH';
  return 'TIER_3_STANDARD';
}

export const REVIEW_MONTHS: Record<Tier, number> = {
  TIER_1_CRITICAL: 6,
  TIER_2_HIGH: 12,
  TIER_3_STANDARD: 24,
};

export function inherentRisk(d: Dimensions): number {
  const v = [d.dataAccessLevel, d.operationalDependency, d.networkAccess];
  return Math.max(...v) * Math.round(v.reduce((a, b) => a + b, 0) / 3);
}

export function residualRisk(inherent: number, score: number): number {
  const s = Math.min(100, Math.max(0, score));
  return Math.max(1, Math.round(inherent * (1 - 0.6 * (s / 100))));
}

/**
 * Cláusulas contratuais mínimas (NIS2 Art. 21.º, n.º 2, al. d) e n.º 3; RGPD Art. 28.º; boas práticas de TPRM).
 * `requiresPersonalData` só se aplica a fornecedores que tratam dados pessoais.
 */
export const CONTRACT_CLAUSES = [
  {
    key: 'INCIDENT_NOTIFICATION',
    label: 'Notificação de incidentes ao cliente no prazo acordado',
    tiers: ['TIER_1_CRITICAL', 'TIER_2_HIGH'],
  },
  {
    key: 'RIGHT_TO_AUDIT',
    label: 'Direito de auditoria e acesso a relatórios de garantia',
    tiers: ['TIER_1_CRITICAL', 'TIER_2_HIGH'],
  },
  {
    key: 'SECURITY_REQUIREMENTS',
    label: 'Requisitos de segurança e controlos mínimos',
    tiers: ['TIER_1_CRITICAL', 'TIER_2_HIGH', 'TIER_3_STANDARD'],
  },
  {
    key: 'SUBCONTRACTING',
    label: 'Autorização prévia de subcontratação (4.ª parte)',
    tiers: ['TIER_1_CRITICAL', 'TIER_2_HIGH'],
  },
  {
    key: 'BUSINESS_CONTINUITY',
    label: 'Continuidade de negócio e níveis de serviço',
    tiers: ['TIER_1_CRITICAL'],
  },
  {
    key: 'EXIT_STRATEGY',
    label: 'Estratégia de saída, devolução e eliminação de dados',
    tiers: ['TIER_1_CRITICAL', 'TIER_2_HIGH'],
  },
  {
    key: 'VULNERABILITY_DISCLOSURE',
    label: 'Gestão e divulgação de vulnerabilidades',
    tiers: ['TIER_1_CRITICAL'],
  },
  {
    key: 'DPA_ART28',
    label: 'Acordo de subcontratação (RGPD Art. 28.º)',
    tiers: ['TIER_1_CRITICAL', 'TIER_2_HIGH', 'TIER_3_STANDARD'],
    requiresPersonalData: true,
  },
  // --- DORA, art. 30.º: aplicam-se a entidades financeiras para serviços de TIC prestados por terceiros ---
  // n.º 2: todos os serviços de TIC; n.º 3: adicionais para funções críticas ou importantes.
  {
    key: 'DORA_SERVICE_DESCRIPTION',
    label: 'DORA 30(2)(a) — Descrição completa dos serviços e regime de subcontratação',
    tiers: [],
    dora: 'ALL',
  },
  {
    key: 'DORA_LOCATIONS',
    label: 'DORA 30(2)(b) — Locais (regiões/países) de prestação e de tratamento de dados',
    tiers: [],
    dora: 'ALL',
  },
  {
    key: 'DORA_DATA_PROTECTION',
    label: 'DORA 30(2)(c) — Disponibilidade, autenticidade, integridade e confidencialidade dos dados',
    tiers: [],
    dora: 'ALL',
  },
  {
    key: 'DORA_DATA_RETURN',
    label: 'DORA 30(2)(d) — Acesso, recuperação e devolução dos dados (insolvência, cessação)',
    tiers: [],
    dora: 'ALL',
  },
  {
    key: 'DORA_SERVICE_LEVELS',
    label: 'DORA 30(2)(e) — Descrição dos níveis de serviço',
    tiers: [],
    dora: 'ALL',
  },
  {
    key: 'DORA_INCIDENT_ASSISTANCE',
    label: 'DORA 30(2)(f) — Assistência em incidentes TIC sem custos adicionais (ou a custo prévio)',
    tiers: [],
    dora: 'ALL',
  },
  {
    key: 'DORA_AUTHORITY_COOPERATION',
    label: 'DORA 30(2)(g) — Cooperação com as autoridades competentes e de resolução',
    tiers: [],
    dora: 'ALL',
  },
  {
    key: 'DORA_TERMINATION_RIGHTS',
    label: 'DORA 30(2)(h) — Direitos de rescisão e prazos mínimos de pré-aviso',
    tiers: [],
    dora: 'ALL',
  },
  {
    key: 'DORA_SECURITY_TRAINING',
    label: 'DORA 30(2)(i) — Participação em programas de sensibilização e formação em segurança TIC',
    tiers: [],
    dora: 'ALL',
  },
  {
    key: 'DORA_SLA_PRECISE',
    label: 'DORA 30(3)(a) — Níveis de serviço com metas quantitativas e qualitativas rigorosas',
    tiers: [],
    dora: 'CRITICAL',
  },
  {
    key: 'DORA_NOTICE_PERIODS',
    label: 'DORA 30(3)(b) — Prazos e obrigações de notificação de desenvolvimentos relevantes',
    tiers: [],
    dora: 'CRITICAL',
  },
  {
    key: 'DORA_CONTINGENCY_SECURITY',
    label: 'DORA 30(3)(c) — Planos de contingência testados e medidas de segurança TIC',
    tiers: [],
    dora: 'CRITICAL',
  },
  {
    key: 'DORA_TLPT_PARTICIPATION',
    label: 'DORA 30(3)(d) — Participação e cooperação nos TLPT da entidade financeira',
    tiers: [],
    dora: 'CRITICAL',
  },
  {
    key: 'DORA_AUDIT_ACCESS',
    label: 'DORA 30(3)(e) — Monitorização contínua e direitos ilimitados de acesso, inspeção e auditoria',
    tiers: [],
    dora: 'CRITICAL',
  },
  {
    key: 'DORA_EXIT_STRATEGY',
    label: 'DORA 30(3)(f) — Estratégias de saída e período de transição obrigatório',
    tiers: [],
    dora: 'CRITICAL',
  },
] as const satisfies readonly {
  key: string;
  label: string;
  tiers: readonly Tier[];
  requiresPersonalData?: boolean;
  dora?: 'ALL' | 'CRITICAL';
}[];

/** Contexto DORA de um fornecedor: a entidade é financeira e o serviço é um serviço de TIC (e se apoia funções críticas). */
export interface DoraContext {
  ict: boolean;
  critical: boolean;
}

export type ClauseKey = (typeof CONTRACT_CLAUSES)[number]['key'];
export interface ClauseState {
  present: boolean;
  /** Para INCIDENT_NOTIFICATION: horas contratadas. */
  hours?: number | null;
  notes?: string | null;
}

/** Cláusulas exigidas e em falta; a notificação de incidentes tem de caber no prazo interno da organização. */
export function contractGaps(
  tier: Tier,
  processesPersonalData: boolean,
  status: Partial<Record<ClauseKey, ClauseState>>,
  maxNotificationHours: number,
  dora?: DoraContext,
) {
  const required = CONTRACT_CLAUSES.filter((c) => {
    if ('dora' in c) return !!dora?.ict && (c.dora === 'ALL' || dora.critical);
    return (
      (c.tiers as readonly Tier[]).includes(tier) && (!('requiresPersonalData' in c) || processesPersonalData)
    );
  });
  const gaps: { key: ClauseKey; label: string; reason: string }[] = [];
  for (const c of required) {
    const s = status[c.key];
    if (!s?.present) gaps.push({ key: c.key, label: c.label, reason: 'Cláusula em falta' });
    else if (c.key === 'INCIDENT_NOTIFICATION' && (s.hours == null || s.hours > maxNotificationHours))
      gaps.push({
        key: c.key,
        label: c.label,
        reason: `Prazo contratual (${s.hours ?? '—'} h) superior ao exigido (${maxNotificationHours} h)`,
      });
  }
  return { required: required.map((c) => c.key), gaps };
}

/** Questionário base de avaliação (pesos somam 100). Respostas: YES = 1, PARTIAL = 0,5, NO/NA = 0 (NA é excluída). */
export const QUESTIONNAIRE = [
  { key: 'GOVERNANCE', text: 'Política de segurança aprovada e responsável designado', weight: 10 },
  { key: 'CERTIFICATION', text: 'Certificação ISO 27001 ou relatório SOC 2 Tipo II válido', weight: 15 },
  { key: 'ACCESS_CONTROL', text: 'MFA e gestão de acessos privilegiados', weight: 15 },
  { key: 'ENCRYPTION', text: 'Cifra de dados em trânsito e em repouso', weight: 10 },
  { key: 'VULN_MGMT', text: 'Gestão de vulnerabilidades e testes de intrusão regulares', weight: 10 },
  { key: 'INCIDENT_RESPONSE', text: 'Plano de resposta a incidentes e notificação a clientes', weight: 10 },
  { key: 'BCP', text: 'Continuidade de negócio e cópias de segurança testadas', weight: 10 },
  { key: 'SUPPLY_CHAIN', text: 'Gestão dos próprios subcontratados', weight: 10 },
  { key: 'PRIVACY', text: 'Conformidade RGPD (registo, DPO, transferências)', weight: 10 },
] as const;

export type Answer = 'YES' | 'PARTIAL' | 'NO' | 'NA';

export function questionnaireScore(responses: Record<string, Answer | undefined>): number {
  let num = 0;
  let den = 0;
  for (const q of QUESTIONNAIRE) {
    const a = responses[q.key];
    if (!a || a === 'NA') continue;
    den += q.weight;
    num += q.weight * (a === 'YES' ? 1 : a === 'PARTIAL' ? 0.5 : 0);
  }
  return den ? Math.round((num / den) * 10000) / 100 : 0;
}
