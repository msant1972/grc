export type ControlStatus = 'IMPLEMENTED' | 'NEEDS_REVIEW' | 'IN_PROGRESS' | 'NOT_STARTED';
export type MappingStrength = 'FULL' | 'PARTIAL' | 'RELATED';
export type ScopeOrigin = 'LOCAL' | 'RECOMMENDED_GROUP' | 'MANDATORY_GROUP';
export type CertificationStatus =
  'NOT_STARTED' | 'READINESS' | 'AUDIT_SCHEDULED' | 'CERTIFIED' | 'ATTESTED' | 'EXPIRED' | 'NOT_APPLICABLE';
export type Level = 1 | 2 | 3 | 4 | 5 | null;

export interface FrameworkRef {
  code: string;
  name: string;
  shortName: string;
  version: string;
  type: string;
  isPivot: boolean;
  /** Obrigatório em todas as entidades (ISO 27001): não se retira. */
  mandatory?: boolean;
}

export interface CatalogFramework extends FrameworkRef {
  description: string | null;
  requirements: number;
  ownControls: number;
  mappedRequirements: number;
  mappingVersion: string | null;
}

export type Counts = Record<ControlStatus | 'NOT_APPLICABLE', number> & { total: number };

export interface ScopeEntry {
  id: string;
  framework: FrameworkRef;
  scopeStatement: string | null;
  soc2Categories: string[] | null;
  targetScore: number;
  targetDate: string | null;
  certificationStatus: CertificationStatus;
  certifiedUntil: string | null;
  scopeOrigin: ScopeOrigin;
  score: number | null;
  level: Level;
  counts: Counts;
}

export interface MatrixControl {
  orgControlId: string | null;
  controlId: string;
  code: string;
  title: string;
  description?: string | null;
  frameworkCode: string;
  own: boolean;
  strength: MappingStrength | null;
  weight: number;
  status: ControlStatus;
  effectiveStatus: ControlStatus;
  isApplicable: boolean;
  hasValidEvidence: boolean;
  scopeOrigin: ScopeOrigin | null;
  owner: { id: string; fullName: string | null } | null;
  dueDate: string | null;
  justification: string | null;
}

export interface MatrixRequirement {
  id: string;
  code: string;
  title: string;
  description: string;
  weight: number;
  own: boolean;
  tscCategory: string | null;
  score: number | null;
  level: Level;
  controls: MatrixControl[];
}

export interface MatrixDomain {
  code: string;
  title: string;
  score: number | null;
  level: Level;
  requirements: MatrixRequirement[];
}

export interface Compliance {
  framework: FrameworkRef;
  scope: Omit<ScopeEntry, 'score' | 'level' | 'counts'>;
  mappingVersion: string | null;
  score: number | null;
  level: Level;
  counts: Counts;
  domains: MatrixDomain[];
}

export interface MappingRow {
  sourceCode: string;
  sourceTitle: string;
  targetCode: string;
  targetTitle: string;
  strength: MappingStrength;
  rationale: string | null;
  version: string;
  isActive: boolean;
}

export interface Rollup {
  framework: FrameworkRef;
  average: number | null;
  level: Level;
  entities: {
    id: string;
    name: string;
    orgType: string;
    nis2Classification: string | null;
    depth: number;
    inScope: boolean;
    certificationStatus: CertificationStatus | null;
    scopeOrigin: ScopeOrigin | null;
    targetScore: number | null;
    score: number | null;
    level: Level;
  }[];
}

export interface Owner {
  id: string;
  fullName: string;
  email: string;
}

export const STATUS_LABELS: Record<ControlStatus | 'NOT_APPLICABLE', string> = {
  IMPLEMENTED: 'Implementado',
  NEEDS_REVIEW: 'Em revisão',
  IN_PROGRESS: 'Em curso',
  NOT_STARTED: 'Não iniciado',
  NOT_APPLICABLE: 'Não aplicável',
};

export const STATUS_TONES = {
  IMPLEMENTED: 'success',
  NEEDS_REVIEW: 'warning',
  IN_PROGRESS: 'warning',
  NOT_STARTED: 'critical',
  NOT_APPLICABLE: 'neutral',
} as const;

export const STRENGTH_LABELS: Record<MappingStrength, string> = {
  FULL: 'Total',
  PARTIAL: 'Parcial',
  RELATED: 'Relacionado',
};
export const STRENGTH_WEIGHT: Record<MappingStrength, string> = {
  FULL: '1,0',
  PARTIAL: '0,5',
  RELATED: '0,25',
};

export const CERTIFICATION_LABELS: Record<CertificationStatus, string> = {
  NOT_STARTED: 'Não iniciado',
  READINESS: 'Preparação',
  AUDIT_SCHEDULED: 'Auditoria agendada',
  CERTIFIED: 'Certificado',
  ATTESTED: 'Atestado',
  EXPIRED: 'Expirado',
  NOT_APPLICABLE: 'Não aplicável',
};

export const ORIGIN_LABELS: Record<ScopeOrigin, string> = {
  LOCAL: 'Local',
  RECOMMENDED_GROUP: 'Recomendado pelo grupo',
  MANDATORY_GROUP: 'Imposto pelo grupo',
};

export const SOC2_CATEGORY_LABELS: Record<string, string> = {
  SECURITY: 'Segurança',
  AVAILABILITY: 'Disponibilidade',
  CONFIDENTIALITY: 'Confidencialidade',
  PROCESSING_INTEGRITY: 'Integridade do processamento',
  PRIVACY: 'Privacidade',
};
