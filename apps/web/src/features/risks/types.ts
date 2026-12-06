export const BIA_WINDOWS = ['1 h', '4 h', '24 h', '72 h', '7 dias'] as const;
export const BIA_WINDOW_HOURS = [1, 4, 24, 72, 168] as const;
export const BIA_DIMENSIONS = {
  FINANCIAL: 'Financeiro',
  OPERATIONAL: 'Operacional',
  LEGAL_REGULATORY: 'Legal / Regulatório',
  REPUTATIONAL: 'Reputacional',
} as const;
export type BiaDimension = keyof typeof BIA_DIMENSIONS;
export type ImpactMatrix = Record<BiaDimension, number[]>;

export const IMPACT_LABELS = ['', 'Insignificante', 'Menor', 'Moderado', 'Grave', 'Catastrófico'];

export type Criticality = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export const CRITICALITY_LABELS: Record<Criticality, string> = {
  CRITICAL: 'Crítico',
  HIGH: 'Alto',
  MEDIUM: 'Médio',
  LOW: 'Baixo',
};
export const CRITICALITY_TONES = {
  CRITICAL: 'critical',
  HIGH: 'high',
  MEDIUM: 'warning',
  LOW: 'success',
} as const;

/** Mesma regra da API (risk-math.ts): primeira janela com impacto ≥ 4; sem nenhuma, 168 h. */
export function mtpdOf(m: ImpactMatrix): number {
  for (let i = 0; i < BIA_WINDOW_HOURS.length; i++) {
    if (Object.values(m).some((row) => (row[i] ?? 0) >= 4)) return BIA_WINDOW_HOURS[i]!;
  }
  return 168;
}
export const criticalityOf = (mtpd: number): Criticality =>
  mtpd <= 4 ? 'CRITICAL' : mtpd <= 24 ? 'HIGH' : mtpd <= 72 ? 'MEDIUM' : 'LOW';
export const hoursLabel = (h: number) => (h >= 24 && h % 24 === 0 ? `${h / 24} d` : `${h} h`);

export interface BusinessProcess {
  id: string;
  name: string;
  department: string | null;
  ownerUserId: string | null;
  ownerName: string | null;
  mtpdHours: number;
  rtoHours: number;
  rpoHours: number;
  suggestedRtoHours: number;
  criticality: Criticality;
  impactMatrix: ImpactMatrix;
  assets: number;
}

export const ASSET_TYPES = {
  HARDWARE: 'Hardware',
  SOFTWARE: 'Software',
  DATA: 'Dados',
  SERVICE: 'Serviço',
  PEOPLE: 'Pessoas',
  FACILITY: 'Instalações',
  NETWORK: 'Rede',
  CLOUD: 'Cloud',
} as const;

export interface Asset {
  id: string;
  name: string;
  assetType: keyof typeof ASSET_TYPES;
  businessProcessId: string | null;
  processName: string | null;
  processCriticality: Criticality | null;
  confidentiality: number;
  integrity: number;
  availability: number;
  criticality: number;
  ownerUserId: string | null;
  ownerName: string | null;
  risks: number;
}

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export const RISK_LEVEL_LABELS: Record<RiskLevel, string> = {
  LOW: 'Baixo',
  MEDIUM: 'Médio',
  HIGH: 'Alto',
  CRITICAL: 'Crítico',
};
export const RISK_LEVEL_TONES = {
  LOW: 'success',
  MEDIUM: 'warning',
  HIGH: 'high',
  CRITICAL: 'critical',
} as const;
export const riskLevelOf = (score: number): RiskLevel =>
  score >= 17 ? 'CRITICAL' : score >= 10 ? 'HIGH' : score >= 5 ? 'MEDIUM' : 'LOW';

export const RISK_STATUS_LABELS = {
  OPEN: 'Aberto',
  IN_TREATMENT: 'Em tratamento',
  ACCEPTED: 'Aceite',
  CLOSED: 'Fechado',
} as const;
export const STRATEGY_LABELS = {
  MITIGATE: 'Mitigar',
  TRANSFER: 'Transferir',
  AVOID: 'Evitar',
  ACCEPT: 'Aceitar',
} as const;

export const LIKELIHOOD_LABELS = ['', 'Rara', 'Improvável', 'Possível', 'Provável', 'Quase certa'];

export interface Risk {
  id: string;
  title: string;
  threatDescription: string | null;
  assetId: string | null;
  assetName: string | null;
  inherentLikelihood: number;
  inherentImpact: number;
  residualLikelihood: number | null;
  residualImpact: number | null;
  inherentScore: number;
  inherentLevel: RiskLevel;
  residualScore: number | null;
  residualLevel: RiskLevel | null;
  score: number;
  level: RiskLevel;
  treatmentStrategy: keyof typeof STRATEGY_LABELS | null;
  treatmentPlan: string | null;
  status: keyof typeof RISK_STATUS_LABELS;
  ownerUserId: string | null;
  ownerName: string | null;
  acceptedBy: string | null;
  acceptedAt: string | null;
  acceptanceJustification: string | null;
  holdingApprovedBy: string | null;
  aboveAppetite: boolean;
  pendingHoldingApproval: boolean;
  controls: number;
}

export interface RiskDetail extends Risk {
  acceptedByName: string | null;
  holdingApprovedByName: string | null;
  linkedControls: { organizationControlId: string; code: string; title: string; status: string }[];
}

export interface Heatmap {
  appetiteThreshold: number;
  total: number;
  byLevel: Record<RiskLevel, number>;
  inherent: number[][];
  residual: number[][];
}

export type ExceptionStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'REVOKED';
export const EXCEPTION_STATUS_LABELS: Record<ExceptionStatus, string> = {
  REQUESTED: 'Pedida',
  APPROVED: 'Aprovada',
  REJECTED: 'Recusada',
  EXPIRED: 'Expirada',
  REVOKED: 'Revogada',
};
export const EXCEPTION_STATUS_TONES = {
  REQUESTED: 'warning',
  APPROVED: 'success',
  REJECTED: 'critical',
  EXPIRED: 'neutral',
  REVOKED: 'neutral',
} as const;

export interface ControlException {
  id: string;
  organizationControlId: string | null;
  controlCode: string | null;
  controlTitle: string | null;
  scopeOrigin: string | null;
  riskId: string | null;
  riskTitle: string | null;
  justification: string;
  compensatingControls: string | null;
  status: ExceptionStatus;
  effectiveStatus: ExceptionStatus;
  requestedBy: string | null;
  requestedByName: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  decisionNotes: string | null;
  expiresAt: string;
  daysToExpiry: number;
  createdAt: string;
}

export interface SoaControl {
  controlId: string;
  organizationControlId: string | null;
  code: string;
  title: string;
  theme: string;
  isApplicable: boolean;
  justification: string | null;
  status: 'IMPLEMENTED' | 'NEEDS_REVIEW' | 'IN_PROGRESS' | 'NOT_STARTED';
  scopeOrigin: string | null;
  nis2Required: boolean;
  activeExceptions: number;
}

export interface Soa {
  framework: { code: string; name: string; version: string };
  latestSnapshot: { versionLabel: string; approvedAt: string } | null;
  summary: {
    total: number;
    applicable: number;
    excluded: number;
    implemented: number;
    missingJustification: number;
  };
  controls: SoaControl[];
}

export interface SoaSnapshot {
  id: string;
  versionLabel: string;
  approvedAt: string;
  approvedByName: string | null;
  sha256Hash: string;
  summary: Soa['summary'];
  createdAt: string;
}
