/**
 * Lógica pura de auditoria (secção 4.8): períodos esperados das janelas SOC 2 Type II, dimensão das amostras,
 * resultado sugerido dos testes, prazos de CAPA e cobertura do programa de auditoria interna (ISO 27001, 9.2).
 */
export type Frequency = 'CONTINUOUS' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'ANNUAL' | 'AD_HOC';
export type TestResult = 'PENDING' | 'PASSED' | 'PASSED_WITH_EXCEPTIONS' | 'FAILED';
export type FindingType = 'MAJOR_NC' | 'MINOR_NC' | 'OBSERVATION' | 'OFI';

export interface Period {
  start: string;
  end: string;
  label: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const parse = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const maxS = (a: string, b: string) => (a > b ? a : b);
const minS = (a: string, b: string) => (a < b ? a : b);

/** ISO 8601: semana e ano da semana. */
function isoWeek(d: Date): { year: number; week: number } {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dow);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return { year: t.getUTCFullYear(), week: Math.ceil(((t.getTime() - y0.getTime()) / 86_400_000 + 1) / 7) };
}

/**
 * Ocorrências esperadas de um controlo na janela [start, end] (datas inclusivas), recortadas à janela.
 * DAILY conta dias úteis (seg.–sex.); CONTINUOUS, AD_HOC ou sem frequência: um único período (a janela inteira).
 */
export function expectedPeriods(freq: Frequency | null | undefined, start: string, end: string): Period[] {
  if (end < start) return [];
  const out: Period[] = [];
  const s = parse(start);
  const e = parse(end);
  switch (freq) {
    case 'DAILY':
      for (let d = s; d <= e; d = addDays(d, 1)) {
        const dow = d.getUTCDay();
        if (dow !== 0 && dow !== 6) out.push({ start: iso(d), end: iso(d), label: iso(d) });
      }
      return out;
    case 'WEEKLY': {
      // Início na segunda-feira da semana de start.
      let d = addDays(s, -((s.getUTCDay() + 6) % 7));
      while (d <= e) {
        const w = isoWeek(d);
        const pEnd = addDays(d, 6);
        out.push({
          start: maxS(iso(d), start),
          end: minS(iso(pEnd), end),
          label: `${w.year}-S${String(w.week).padStart(2, '0')}`,
        });
        d = addDays(d, 7);
      }
      return out;
    }
    case 'MONTHLY':
    case 'QUARTERLY':
    case 'ANNUAL': {
      const step = freq === 'MONTHLY' ? 1 : freq === 'QUARTERLY' ? 3 : 12;
      let y = s.getUTCFullYear();
      let m =
        freq === 'MONTHLY' ? s.getUTCMonth() : freq === 'QUARTERLY' ? Math.floor(s.getUTCMonth() / 3) * 3 : 0;
      for (;;) {
        const pStart = new Date(Date.UTC(y, m, 1));
        if (pStart > e) break;
        const pEnd = addDays(new Date(Date.UTC(y, m + step, 1)), -1);
        const label =
          freq === 'MONTHLY'
            ? `${y}-${String(m + 1).padStart(2, '0')}`
            : freq === 'QUARTERLY'
              ? `${y}-T${m / 3 + 1}`
              : String(y);
        out.push({ start: maxS(iso(pStart), start), end: minS(iso(pEnd), end), label });
        m += step;
        if (m >= 12) {
          y += Math.floor(m / 12);
          m %= 12;
        }
      }
      return out;
    }
    default:
      return [{ start, end, label: `${start} a ${end}` }];
  }
}

export interface WindowCoverage {
  expected: number;
  covered: number;
  missing: Period[];
  ratio: number;
}

/** Períodos com pelo menos uma evidência datada dentro deles. */
export function windowCoverage(periods: Period[], evidenceDates: readonly string[]): WindowCoverage {
  const dates = [...evidenceDates].sort();
  const missing = periods.filter((p) => !dates.some((d) => d >= p.start && d <= p.end));
  const covered = periods.length - missing.length;
  return {
    expected: periods.length,
    covered,
    missing,
    ratio: periods.length ? Math.round((covered / periods.length) * 1000) / 1000 : 1,
  };
}

/**
 * Dimensão de amostra recomendada para testes de eficácia operacional, por frequência do controlo
 * (orientação habitual das firmas de auditoria para SOC 2 / ISAE 3402, janela de 12 meses).
 * Limitada pela população quando esta é conhecida.
 */
export function recommendedSample(
  freq: Frequency | null | undefined,
  population?: number | null,
): { min: number; max: number } {
  const base: Record<Frequency, [number, number]> = {
    ANNUAL: [1, 1],
    QUARTERLY: [2, 2],
    MONTHLY: [2, 5],
    WEEKLY: [5, 15],
    DAILY: [20, 40],
    CONTINUOUS: [25, 60],
    AD_HOC: [5, 25],
  };
  let [min, max] = base[freq ?? 'AD_HOC'];
  if (freq === 'AD_HOC' && population) {
    // Ocorrências irregulares: cerca de 10% da população, entre 5 e 25.
    min = Math.min(25, Math.max(5, Math.ceil(population * 0.1)));
    max = Math.max(min, Math.min(25, Math.ceil(population * 0.25)));
  }
  if (population != null && population >= 0) {
    min = Math.min(min, population);
    max = Math.min(max, population);
  }
  return { min, max };
}

/**
 * Resultado sugerido a partir das exceções: sem exceções, eficaz; num teste de desenho qualquer exceção é falha;
 * em eficácia operacional tolera-se uma exceção em amostras de 20 ou mais (desvio isolado, documentado).
 */
export function suggestResult(
  testType: 'DESIGN' | 'OPERATING_EFFECTIVENESS',
  sampleSize: number | null | undefined,
  exceptions: number,
): Exclude<TestResult, 'PENDING'> {
  if (exceptions <= 0) return 'PASSED';
  if (testType === 'DESIGN') return 'FAILED';
  if ((sampleSize ?? 0) >= 20 && exceptions === 1) return 'PASSED_WITH_EXCEPTIONS';
  return 'FAILED';
}

/** Coerência entre o resultado escolhido e as exceções registadas. Devolve a mensagem de erro, ou null. */
export function validateResult(result: TestResult, exceptions: number): string | null {
  if (result === 'PASSED' && exceptions > 0)
    return 'Um teste com exceções não pode ser dado como eficaz sem reservas';
  if (result === 'PASSED_WITH_EXCEPTIONS' && exceptions === 0)
    return 'Sem exceções registadas: o resultado é "eficaz"';
  return null;
}

/** Prazo-padrão (dias) para a ação corretiva: NC maior 90 dias, NC menor 180; observações e OFI sem prazo. */
export function defaultCapaDays(t: FindingType): number | null {
  return t === 'MAJOR_NC' ? 90 : t === 'MINOR_NC' ? 180 : null;
}

export interface ProgrammeControl {
  id: string;
  code: string;
  title: string;
  lastTestedAt: string | null;
}

/**
 * Cobertura do programa de auditoria interna: todos os controlos aplicáveis devem ser testados dentro do ciclo
 * (por omissão 36 meses, o ciclo de certificação ISO). Devolve a cobertura e os controlos em falta, mais antigos primeiro.
 */
export function programmeCoverage(controls: ProgrammeControl[], cycleMonths: number, today: string) {
  const t = parse(today);
  const since = iso(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - cycleMonths, t.getUTCDate())));
  const covered = controls.filter((c) => c.lastTestedAt && c.lastTestedAt.slice(0, 10) >= since);
  const uncovered = controls
    .filter((c) => !c.lastTestedAt || c.lastTestedAt.slice(0, 10) < since)
    .sort(
      (a, b) =>
        (a.lastTestedAt ?? '').localeCompare(b.lastTestedAt ?? '') ||
        a.code.localeCompare(b.code, 'pt', { numeric: true }),
    );
  return {
    since,
    total: controls.length,
    covered: covered.length,
    ratio: controls.length ? Math.round((covered.length / controls.length) * 1000) / 1000 : 1,
    neverTested: controls.filter((c) => !c.lastTestedAt).length,
    uncovered,
  };
}
