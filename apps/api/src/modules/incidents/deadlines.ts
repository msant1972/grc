/**
 * Prazos regulatórios de incidentes (secção 4.5) — funções puras.
 *
 * NIS2 (Art. 23.º, n.º 4), contados a partir de aware_at, só para incidentes significativos de entidades
 * ESSENTIAL/IMPORTANT:
 *   - alerta precoce: +24 h;
 *   - notificação: +72 h (+24 h para prestadores de serviços de confiança);
 *   - relatório final: notificação submetida + 1 mês (perfil EU); se o incidente ainda estiver em curso, relatório de
 *     progresso e o final 1 mês após a resolução.
 * Perfil PT (DL n.º 125/2025, arts. 41.º a 44.º — prazos verificados contra o texto publicado):
 *   - comunicação do fim do impacto significativo: fim do impacto + 24 h;
 *   - relatório final: 30 dias úteis após a comunicação do fim do impacto;
 *   - incidente resolvido nas 2 h seguintes à deteção: basta a comunicação do fim do impacto;
 *   - a pedido da autoridade, relatório intercalar semanal até ao relatório final (art. 44.º, n.º 3).
 * DORA (Reg. (UE) 2022/2554, arts. 17.º a 20.º), só para entidades financeiras com incidente classificado como severo.
 * Os prazos resultam do art. 5.º do Reg. Delegado (UE) 2025/301:
 *   - notificação inicial: 4 h após a classificação como severo e, no máximo, 24 h após a tomada de conhecimento;
 *   - relatório intercalar: 72 h após a notificação inicial (com atualizações quando o estado mudar);
 *   - relatório final: 1 mês após o último relatório intercalar (ou da notificação inicial, se não houver); se o termo
 *     cair num fim de semana ou feriado, fim do dia útil seguinte (Reg. (CEE, Euratom) n.º 1182/71);
 *   - n.º 5: salvo instituições de crédito significativas, contrapartes centrais e plataformas de negociação, se o
 *     incidente ocorrer, ou o prazo da notificação inicial/relatório intercalar terminar, num fim de semana ou feriado,
 *     basta apresentar até às 12h00 do dia útil seguinte (hora de Lisboa; feriados nacionais portugueses).
 * O DORA é ato setorial da União para efeitos da NIS2 (art. 1.º, n.º 2): quando se aplica, as comunicações NIS2
 * ao CNCS são substituídas pelas do DORA.
 * RGPD (Art. 33.º e 34.º): notificação à CNPD em aware_at + 72 h salvo risco improvável; comunicação aos titulares
 * "sem demora injustificada" (sem prazo fixo) se o risco for elevado. Como subcontratante: avisar o responsável sem
 * demora injustificada (não há notificação à CNPD pela própria entidade).
 */

export type Regime = 'NIS2' | 'GDPR' | 'DORA';
export type Stage =
  | 'EARLY_WARNING'
  | 'NOTIFICATION'
  | 'INTERMEDIATE_REPORT'
  | 'PROGRESS_REPORT'
  | 'END_OF_IMPACT'
  | 'FINAL_REPORT'
  | 'SA_NOTIFICATION'
  | 'SA_SUPPLEMENT'
  | 'DATA_SUBJECT_COMMUNICATION'
  | 'DORA_INITIAL'
  | 'DORA_INTERMEDIATE'
  | 'DORA_FINAL';

export const NIS2_STAGES: Stage[] = [
  'EARLY_WARNING',
  'NOTIFICATION',
  'INTERMEDIATE_REPORT',
  'PROGRESS_REPORT',
  'END_OF_IMPACT',
  'FINAL_REPORT',
];
export const GDPR_STAGES: Stage[] = ['SA_NOTIFICATION', 'SA_SUPPLEMENT', 'DATA_SUBJECT_COMMUNICATION'];
export const DORA_STAGES: Stage[] = ['DORA_INITIAL', 'DORA_INTERMEDIATE', 'DORA_FINAL'];
export const regimeOf = (s: Stage): Regime =>
  GDPR_STAGES.includes(s) ? 'GDPR' : DORA_STAGES.includes(s) ? 'DORA' : 'NIS2';
export const DORA_RECIPIENT = 'Autoridade competente (DORA)';
export const DORA_AUTHORITIES = {
  BDP: 'Banco de Portugal',
  ASF: 'ASF — Autoridade de Supervisão de Seguros e Fundos de Pensões',
  CMVM: 'CMVM — Comissão do Mercado de Valores Mobiliários',
} as const;
export type DoraAuthority = keyof typeof DORA_AUTHORITIES;
/** Destinatário das notificações DORA: a autoridade declarada pela entidade ou, sem declaração, a genérica. */
export const doraRecipient = (a?: DoraAuthority | null) => (a ? DORA_AUTHORITIES[a] : DORA_RECIPIENT);
/** Etapas que podem ter várias submissões (as restantes são únicas por incidente). */
export const REPEATABLE: Stage[] = [
  'INTERMEDIATE_REPORT',
  'PROGRESS_REPORT',
  'SA_SUPPLEMENT',
  'DORA_INTERMEDIATE',
];

const H = 3_600_000;

export interface IncidentFacts {
  profile: 'EU' | 'PT';
  /** Classificação NIS2 da entidade. */
  classification: string | null;
  trustServiceProvider: boolean;
  isNis2Significant: boolean;
  isPersonalDataBreach: boolean;
  gdprRiskLevel: 'UNLIKELY' | 'RISK' | 'HIGH_RISK' | null;
  gdprRole: 'CONTROLLER' | 'PROCESSOR';
  detectedAt: Date;
  awareAt: Date | null;
  impactEndedAt: Date | null;
  resolvedAt: Date | null;
  /** Submissões já feitas (para os prazos que dependem de outras etapas): a mais antiga de cada etapa. */
  submitted: Partial<Record<Stage, Date>>;
  /** A mais recente de cada etapa (o relatório final DORA conta desde o último relatório intercalar). */
  latestSubmitted?: Partial<Record<Stage, Date>>;
  /** DORA: entidade financeira com incidente classificado como severo (e quando foi classificado). */
  doraEntity?: boolean;
  doraApplies?: boolean;
  doraAuthority?: DoraAuthority | null;
  /** Sem derrogação de fim de semana/feriado (instituição de crédito significativa, CCP ou plataforma de negociação). */
  doraNoWeekendDerogation?: boolean;
  doraClassifiedAt?: Date | null;
  /** Perfil PT: a autoridade pediu relatórios intercalares semanais (art. 44.º, n.º 3). */
  weeklyReportsRequestedAt?: Date | null;
}

export interface PlannedSubmission {
  regime: Regime;
  stage: Stage;
  recipient: string;
  /** null = sem prazo fixo ("sem demora injustificada") ou dependente de um evento ainda por ocorrer. */
  dueAt: Date | null;
  note: string;
}

export function nis2Applies(f: Pick<IncidentFacts, 'classification' | 'isNis2Significant'>): boolean {
  return f.isNis2Significant && (f.classification === 'ESSENTIAL' || f.classification === 'IMPORTANT');
}

/** Comunicações obrigatórias e respetivos prazos, para o estado atual do incidente. */
export function plan(f: IncidentFacts): PlannedSubmission[] {
  const out: PlannedSubmission[] = [];
  const aware = f.awareAt ?? f.detectedAt;
  const add = (o: PlannedSubmission) => out.push(o);

  if (f.doraApplies) {
    const recipient = doraRecipient(f.doraAuthority);
    const byAware = new Date(aware.getTime() + 24 * H);
    const byClass = f.doraClassifiedAt ? new Date(f.doraClassifiedAt.getTime() + 4 * H) : null;
    add({
      regime: 'DORA',
      stage: 'DORA_INITIAL',
      recipient,
      dueAt: doraWeekend(byClass && byClass < byAware ? byClass : byAware, aware, f),
      note: `Notificação inicial: 4 h após a classificação como incidente severo e, no máximo, 24 h após a tomada de conhecimento (Reg. Delegado (UE) 2025/301, art. 5.º, n.º 1).${weekendNote(f)}`,
    });
    const initial = f.submitted.DORA_INITIAL;
    add({
      regime: 'DORA',
      stage: 'DORA_INTERMEDIATE',
      recipient,
      dueAt: initial ? doraWeekend(new Date(initial.getTime() + 72 * H), null, f) : null,
      note: `Relatório intercalar: 72 h após a notificação inicial (ou logo que as atividades regulares sejam restabelecidas), atualizado sempre que o estado do incidente mudar (art. 5.º, n.º 2).${weekendNote(f)}`,
    });
    const lastInterm = f.latestSubmitted?.DORA_INTERMEDIATE ?? f.submitted.DORA_INTERMEDIATE;
    const base = lastInterm ?? initial;
    add({
      regime: 'DORA',
      stage: 'DORA_FINAL',
      recipient,
      dueAt: base ? endOfBusinessDay(addMonths(base, 1)) : null,
      note: 'Relatório final: 1 mês após o último relatório intercalar (art. 5.º, n.º 3); se o termo cair num fim de semana ou feriado, passa para o fim do dia útil seguinte (Reg. (CEE, Euratom) n.º 1182/71).',
    });
  } else if (nis2Applies(f)) {
    const quickPt =
      f.profile === 'PT' &&
      f.impactEndedAt !== null &&
      f.impactEndedAt.getTime() - f.detectedAt.getTime() <= 2 * H;
    if (quickPt) {
      add({
        regime: 'NIS2',
        stage: 'END_OF_IMPACT',
        recipient: 'CNCS',
        dueAt: new Date(f.impactEndedAt!.getTime() + 24 * H),
        note: 'Resolvido nas 2 h seguintes à deteção: basta a comunicação do fim do impacto (perfil PT).',
      });
    } else {
      add({
        regime: 'NIS2',
        stage: 'EARLY_WARNING',
        recipient: 'CNCS',
        dueAt: new Date(aware.getTime() + 24 * H),
        note: 'Alerta precoce: 24 h após a tomada de conhecimento.',
      });
      add({
        regime: 'NIS2',
        stage: 'NOTIFICATION',
        recipient: 'CNCS',
        dueAt: new Date(aware.getTime() + (f.trustServiceProvider ? 24 : 72) * H),
        note: f.trustServiceProvider
          ? 'Prestador de serviços de confiança: notificação em 24 h.'
          : 'Notificação do incidente: 72 h após a tomada de conhecimento.',
      });
      if (f.profile === 'PT') {
        add({
          regime: 'NIS2',
          stage: 'END_OF_IMPACT',
          recipient: 'CNCS',
          dueAt: f.impactEndedAt ? new Date(f.impactEndedAt.getTime() + 24 * H) : null,
          note: 'Comunicação do fim do impacto significativo: 24 h após o fim do impacto (perfil PT).',
        });
        if (f.weeklyReportsRequestedAt && !f.submitted.FINAL_REPORT) {
          const last = f.latestSubmitted?.INTERMEDIATE_REPORT ?? f.weeklyReportsRequestedAt;
          add({
            regime: 'NIS2',
            stage: 'INTERMEDIATE_REPORT',
            recipient: 'CNCS',
            dueAt: new Date(last.getTime() + 7 * 24 * H),
            note: 'Relatório intercalar semanal pedido pela autoridade, até à apresentação do relatório final (art. 44.º, n.º 3, perfil PT).',
          });
        }
        const eoi = f.submitted.END_OF_IMPACT;
        add({
          regime: 'NIS2',
          stage: 'FINAL_REPORT',
          recipient: 'CNCS',
          dueAt: eoi ? addBusinessDaysPT(eoi, 30) : null,
          note: 'Relatório final: 30 dias úteis após a comunicação do fim do impacto (perfil PT).',
        });
      } else {
        const notif = f.submitted.NOTIFICATION;
        const progress = f.submitted.PROGRESS_REPORT;
        let due: Date | null = notif ? addMonths(notif, 1) : null;
        let note = 'Relatório final: 1 mês após a notificação.';
        if (progress) {
          due = f.resolvedAt ? addMonths(f.resolvedAt, 1) : null;
          note =
            'Relatório de progresso submetido: o relatório final segue 1 mês após a conclusão do tratamento.';
        }
        add({ regime: 'NIS2', stage: 'FINAL_REPORT', recipient: 'CNCS', dueAt: due, note });
      }
    }
  }

  if (f.isPersonalDataBreach && f.gdprRiskLevel && f.gdprRiskLevel !== 'UNLIKELY') {
    if (f.gdprRole === 'CONTROLLER') {
      add({
        regime: 'GDPR',
        stage: 'SA_NOTIFICATION',
        recipient: 'CNPD',
        dueAt: new Date(aware.getTime() + 72 * H),
        note: 'Notificação à CNPD: 72 h após a tomada de conhecimento (Art. 33.º); justificação obrigatória se tardia.',
      });
      if (f.gdprRiskLevel === 'HIGH_RISK') {
        add({
          regime: 'GDPR',
          stage: 'DATA_SUBJECT_COMMUNICATION',
          recipient: 'TITULARES',
          dueAt: null,
          note: 'Risco elevado: comunicar aos titulares sem demora injustificada (Art. 34.º).',
        });
      }
    }
  }
  return out;
}

/** Contador da sala de crise: verde > 12 h, amarelo < 12 h, vermelho < 3 h (ou vencido). */
export function urgency(dueAt: Date, now = new Date()): 'GREEN' | 'YELLOW' | 'RED' {
  const left = dueAt.getTime() - now.getTime();
  if (left < 3 * H) return 'RED';
  if (left < 12 * H) return 'YELLOW';
  return 'GREEN';
}

export function addMonths(d: Date, n: number): Date {
  const r = new Date(d.getTime());
  const day = r.getUTCDate();
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + n);
  const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(day, last));
  return r;
}

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher), em UTC. */
export function easter(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Feriados nacionais obrigatórios em Portugal (Código do Trabalho, art. 234.º), sem o Carnaval (facultativo). */
export function holidaysPT(year: number): Set<string> {
  const e = easter(year);
  const shift = (days: number) => iso(new Date(e.getTime() + days * 86_400_000));
  const fixed = [
    '01-01',
    '04-25',
    '05-01',
    '06-10',
    '08-15',
    '10-05',
    '11-01',
    '12-01',
    '12-08',
    '12-25',
  ].map((md) => `${year}-${md}`);
  return new Set([...fixed, shift(-2), iso(e), shift(60)]);
}

/** Soma n dias úteis (sem fins de semana nem feriados nacionais portugueses), mantendo a hora. */
export function addBusinessDaysPT(start: Date, n: number): Date {
  const d = new Date(start.getTime());
  let left = n;
  const cache = new Map<number, Set<string>>();
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const y = d.getUTCFullYear();
    if (!cache.has(y)) cache.set(y, holidaysPT(y));
    const wd = d.getUTCDay();
    if (wd === 0 || wd === 6 || cache.get(y)!.has(iso(d))) continue;
    left--;
  }
  return d;
}

/** Significância NIS2 (Art. 23.º, n.º 3): basta um dos três critérios. */
export function isSignificant(c: {
  severeDisruption?: boolean;
  financialLoss?: boolean;
  considerableDamage?: boolean;
}): boolean {
  return !!(c.severeDisruption || c.financialLoss || c.considerableDamage);
}

const LISBON = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Lisbon',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** Data e hora de parede em Lisboa. */
function lisbon(d: Date) {
  const p = Object.fromEntries(LISBON.formatToParts(d).map((x) => [x.type, Number(x.value)]));
  return { y: p.year!, m: p.month!, d: p.day!, h: p.hour!, mi: p.minute!, s: p.second! };
}

/** Instante UTC correspondente a uma hora de parede em Lisboa. */
function fromLisbon(y: number, m: number, d: number, h: number, mi = 0, s = 0): Date {
  const guess = Date.UTC(y, m - 1, d, h, mi, s);
  const l = lisbon(new Date(guess));
  const off = Date.UTC(l.y, l.m - 1, l.d, l.h, l.mi, l.s) - guess;
  return new Date(guess - off);
}

/** Fim de semana ou feriado nacional português (no dia de parede de Lisboa). */
export function isNonWorkingDayPT(d: Date): boolean {
  const l = lisbon(d);
  const day = new Date(Date.UTC(l.y, l.m - 1, l.d));
  const wd = day.getUTCDay();
  return wd === 0 || wd === 6 || holidaysPT(l.y).has(iso(day));
}

/** Primeiro dia útil estritamente posterior ao dia de `d` (data de parede de Lisboa). */
function nextBusinessDay(d: Date): { y: number; m: number; d: number } {
  const l = lisbon(d);
  const day = new Date(Date.UTC(l.y, l.m - 1, l.d));
  do day.setUTCDate(day.getUTCDate() + 1);
  while (isNonWorkingDayPT(fromLisbon(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), 12)));
  return { y: day.getUTCFullYear(), m: day.getUTCMonth() + 1, d: day.getUTCDate() };
}

/** 12h00 de Lisboa do dia útil seguinte a `d`. */
export function nextBusinessNoon(d: Date): Date {
  const n = nextBusinessDay(d);
  return fromLisbon(n.y, n.m, n.d, 12);
}

/** Se `d` cair num dia não útil, o fim do dia útil seguinte (Reg. (CEE, Euratom) n.º 1182/71); senão, `d`. */
export function endOfBusinessDay(d: Date): Date {
  if (!isNonWorkingDayPT(d)) return d;
  const n = nextBusinessDay(d);
  return fromLisbon(n.y, n.m, n.d, 23, 59, 59);
}

/**
 * Derrogação do art. 5.º, n.º 5 do Reg. Delegado (UE) 2025/301: para a notificação inicial (com `occurredAt`) e o
 * relatório intercalar (sem), se o incidente ocorrer ou o prazo terminar num fim de semana/feriado, o prazo passa
 * para as 12h00 do dia útil seguinte (nunca antecipa o prazo normal).
 */
export function doraWeekend(
  due: Date,
  occurredAt: Date | null,
  f: Pick<IncidentFacts, 'doraNoWeekendDerogation'>,
): Date {
  if (f.doraNoWeekendDerogation) return due;
  const ref = occurredAt && isNonWorkingDayPT(occurredAt) ? occurredAt : isNonWorkingDayPT(due) ? due : null;
  if (!ref) return due;
  const noon = nextBusinessNoon(ref);
  return noon > due ? noon : due;
}

function weekendNote(f: Pick<IncidentFacts, 'doraNoWeekendDerogation'>): string {
  return f.doraNoWeekendDerogation
    ? ' Sem derrogação de fim de semana/feriado (entidade sistémica, art. 5.º, n.º 5).'
    : ' Se o incidente ocorrer ou o prazo terminar num fim de semana ou feriado, até às 12h00 do dia útil seguinte (art. 5.º, n.º 5).';
}
