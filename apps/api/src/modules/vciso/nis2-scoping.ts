/**
 * Motor de enquadramento NIS2 (Diretiva (UE) 2022/2555, Art. 2.º e 3.º; secção 4.2) — função pura.
 *
 * Dimensão segundo a Recomendação 2003/361/CE:
 *   - pequena (ou micro): < 50 efetivos e (volume de negócios ≤ 10 M€ ou balanço ≤ 10 M€);
 *   - média: < 250 efetivos e (volume de negócios ≤ 50 M€ ou balanço ≤ 43 M€), não sendo pequena;
 *   - grande: acima dos limites da média.
 * Com efeito de grupo, os dados são os consolidados da árvore (empresas parceiras/associadas).
 */

export const SIZE_INDEPENDENT_BASES = [
  'QTSP',
  'NON_QUALIFIED_TSP',
  'TLD',
  'DNS',
  'PUBLIC_ECN',
  'PUBLIC_ADMIN_CENTRAL',
  'CRITICAL_ENTITY',
  'SOLE_PROVIDER',
  'MEMBER_STATE_DESIGNATED',
] as const;
export type SizeIndependentBasis = (typeof SIZE_INDEPENDENT_BASES)[number];

export const BASIS_LABELS: Record<SizeIndependentBasis, string> = {
  QTSP: 'prestador qualificado de serviços de confiança',
  NON_QUALIFIED_TSP: 'prestador não qualificado de serviços de confiança',
  TLD: 'registo de nomes de domínio de topo (TLD)',
  DNS: 'prestador de serviços DNS',
  PUBLIC_ECN: 'fornecedor de redes ou serviços públicos de comunicações eletrónicas',
  PUBLIC_ADMIN_CENTRAL: 'entidade da administração pública central',
  CRITICAL_ENTITY: 'entidade crítica (Diretiva (UE) 2022/2557)',
  SOLE_PROVIDER: 'prestador único / serviço com impacto significativo (Art. 2.º, n.º 2, b) a e))',
  MEMBER_STATE_DESIGNATED: 'entidade identificada como essencial pelo Estado-Membro',
};

export type Annex = 'ANNEX_I' | 'ANNEX_II' | 'NONE';
export type SizeCategory = 'SMALL' | 'MEDIUM' | 'LARGE';
export type Nis2Result = 'ESSENTIAL' | 'IMPORTANT' | 'OUT_OF_SCOPE';

export interface Figures {
  employees: number | null;
  annualTurnoverEur: number | null;
  balanceSheetEur: number | null;
}

export interface ScopingInput {
  annex: Annex;
  sizeIndependentBasis: SizeIndependentBasis | null;
  figures: Figures;
}

export interface ScopingOutcome {
  result: Nis2Result;
  sizeCategory: SizeCategory | null;
  rationale: string[];
}

const fmtEur = (n: number) => `${(n / 1_000_000).toLocaleString('pt-PT', { maximumFractionDigits: 1 })} M€`;

export function sizeCategory(f: Figures): SizeCategory | null {
  if (f.employees === null && f.annualTurnoverEur === null && f.balanceSheetEur === null) return null;
  const emp = f.employees ?? 0;
  const turnover = f.annualTurnoverEur ?? 0;
  const balance = f.balanceSheetEur ?? 0;
  // O limiar financeiro só é ultrapassado quando AMBOS (volume de negócios e balanço) excedem o teto.
  if (emp < 50 && (turnover <= 10_000_000 || balance <= 10_000_000)) return 'SMALL';
  if (emp < 250 && (turnover <= 50_000_000 || balance <= 43_000_000)) return 'MEDIUM';
  return 'LARGE';
}

const SIZE_LABEL: Record<SizeCategory, string> = {
  SMALL: 'pequena ou micro',
  MEDIUM: 'média',
  LARGE: 'grande',
};

export function classify(input: ScopingInput): ScopingOutcome {
  const size = sizeCategory(input.figures);
  const r: string[] = [];
  const { employees, annualTurnoverEur, balanceSheetEur } = input.figures;
  if (size) {
    r.push(
      `Dimensão ${SIZE_LABEL[size]} (Rec. 2003/361/CE): ${employees ?? '—'} efetivos, volume de negócios ${
        annualTurnoverEur !== null ? fmtEur(annualTurnoverEur) : '—'
      }, balanço ${balanceSheetEur !== null ? fmtEur(balanceSheetEur) : '—'}.`,
    );
  } else {
    r.push('Sem dados de dimensão: só os critérios independentes da dimensão podem ser aplicados.');
  }

  const basis = input.sizeIndependentBasis;
  if (basis) {
    const label = BASIS_LABELS[basis];
    switch (basis) {
      case 'QTSP':
      case 'TLD':
      case 'DNS':
        r.push(
          `Abrangida independentemente da dimensão como ${label} (Art. 2.º, n.º 2, a)) e essencial pelo Art. 3.º, n.º 1, b).`,
        );
        return { result: 'ESSENTIAL', sizeCategory: size, rationale: r };
      case 'PUBLIC_ECN':
        if (size === 'MEDIUM' || size === 'LARGE') {
          r.push(`Como ${label}, é essencial a partir de média empresa (Art. 3.º, n.º 1, c)).`);
          return { result: 'ESSENTIAL', sizeCategory: size, rationale: r };
        }
        r.push(
          `Como ${label}, abrangida independentemente da dimensão (Art. 2.º, n.º 2, a)); abaixo de média empresa é importante (Art. 3.º, n.º 2).`,
        );
        return { result: 'IMPORTANT', sizeCategory: size, rationale: r };
      case 'PUBLIC_ADMIN_CENTRAL':
        r.push(`Como ${label}, é essencial (Art. 3.º, n.º 1, d)).`);
        return { result: 'ESSENTIAL', sizeCategory: size, rationale: r };
      case 'CRITICAL_ENTITY':
        r.push(`Como ${label}, é essencial (Art. 3.º, n.º 1, f)).`);
        return { result: 'ESSENTIAL', sizeCategory: size, rationale: r };
      case 'MEMBER_STATE_DESIGNATED':
        r.push(`Identificada pelo Estado-Membro como essencial (Art. 3.º, n.º 1, e)).`);
        return { result: 'ESSENTIAL', sizeCategory: size, rationale: r };
      case 'NON_QUALIFIED_TSP':
      case 'SOLE_PROVIDER':
        if (input.annex === 'ANNEX_I' && size === 'LARGE') {
          r.push(`Grande empresa de setor do Anexo I: essencial (Art. 3.º, n.º 1, a)), além de ${label}.`);
          return { result: 'ESSENTIAL', sizeCategory: size, rationale: r };
        }
        r.push(
          `Abrangida independentemente da dimensão como ${label}; não sendo essencial, é importante (Art. 3.º, n.º 2).`,
        );
        return { result: 'IMPORTANT', sizeCategory: size, rationale: r };
    }
  }

  if (input.annex === 'NONE') {
    r.push('Setor fora dos Anexos I e II e sem critério independente da dimensão: fora do âmbito.');
    return { result: 'OUT_OF_SCOPE', sizeCategory: size, rationale: r };
  }
  const annexLabel =
    input.annex === 'ANNEX_I'
      ? 'Anexo I (setores de elevada criticidade)'
      : 'Anexo II (outros setores críticos)';
  if (!size || size === 'SMALL') {
    r.push(
      `Setor do ${annexLabel}, mas abaixo do limiar de média empresa (Art. 2.º, n.º 1): fora do âmbito.`,
    );
    return { result: 'OUT_OF_SCOPE', sizeCategory: size, rationale: r };
  }
  if (input.annex === 'ANNEX_I' && size === 'LARGE') {
    r.push(`Grande empresa de setor do ${annexLabel}: essencial (Art. 3.º, n.º 1, a)).`);
    return { result: 'ESSENTIAL', sizeCategory: size, rationale: r };
  }
  r.push(`Empresa ${SIZE_LABEL[size]} de setor do ${annexLabel}: importante (Art. 3.º, n.º 2).`);
  return { result: 'IMPORTANT', sizeCategory: size, rationale: r };
}
