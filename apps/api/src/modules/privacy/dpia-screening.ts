/**
 * Triagem de AIPD/DPIA (RGPD Art. 35.º; Diretrizes WP248 rev.01; lista da CNPD — Regulamento n.º 1/2018).
 * Obrigatória se se verificar um caso do Art. 35.º, n.º 3, ou pelo menos dois dos nove critérios WP248.
 */
export const WP248_CRITERIA = {
  EVALUATION_SCORING: 'Avaliação ou classificação (incl. definição de perfis)',
  AUTOMATED_DECISION: 'Decisões automatizadas com efeitos jurídicos ou similares',
  SYSTEMATIC_MONITORING: 'Controlo sistemático dos titulares',
  SENSITIVE_DATA: 'Dados sensíveis ou de natureza altamente pessoal',
  LARGE_SCALE: 'Tratamento em grande escala',
  MATCHING_COMBINING: 'Correspondência ou combinação de conjuntos de dados',
  VULNERABLE_SUBJECTS: 'Titulares vulneráveis (crianças, trabalhadores, doentes…)',
  INNOVATIVE_TECH: 'Utilização inovadora ou nova solução tecnológica',
  PREVENTS_RIGHTS: 'Impede o exercício de direitos ou o acesso a um serviço/contrato',
} as const;

export const ART35_3_CRITERIA = {
  ART35_3A:
    'Avaliação sistemática e completa com base em tratamento automatizado com efeitos jurídicos (Art. 35.º, n.º 3, al. a))',
  ART35_3B: 'Categorias especiais (Art. 9.º) ou dados penais (Art. 10.º) em grande escala (al. b))',
  ART35_3C: 'Controlo sistemático de zonas acessíveis ao público em grande escala (al. c))',
} as const;

export type Wp248Criterion = keyof typeof WP248_CRITERIA;
export type Art35Criterion = keyof typeof ART35_3_CRITERIA;
export type Screening = Partial<Record<Wp248Criterion | Art35Criterion, boolean>>;

export function screenDpia(s: Screening): {
  required: boolean;
  wp248Count: number;
  mandatory: Art35Criterion[];
  reason: string;
} {
  const wp = (Object.keys(WP248_CRITERIA) as Wp248Criterion[]).filter((k) => s[k]);
  const mandatory = (Object.keys(ART35_3_CRITERIA) as Art35Criterion[]).filter((k) => s[k]);
  const required = mandatory.length > 0 || wp.length >= 2;
  const reason = mandatory.length
    ? `Obrigatória: caso previsto no Art. 35.º, n.º 3 (${mandatory.join(', ')}).`
    : wp.length >= 2
      ? `Obrigatória: ${wp.length} critérios WP248 verificados (≥ 2).`
      : wp.length === 1
        ? 'Não obrigatória (1 critério WP248); documentar a análise e reavaliar se o tratamento mudar.'
        : 'Não obrigatória: nenhum critério verificado.';
  return { required, wp248Count: wp.length, mandatory, reason };
}
