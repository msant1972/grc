import type { ControlStatus } from '../frameworks/types';

export type Nis2Result = 'ESSENTIAL' | 'IMPORTANT' | 'OUT_OF_SCOPE';

export const NIS2_LABELS: Record<Nis2Result, string> = {
  ESSENTIAL: 'Entidade essencial',
  IMPORTANT: 'Entidade importante',
  OUT_OF_SCOPE: 'Fora do âmbito',
};
export const NIS2_TONES = { ESSENTIAL: 'critical', IMPORTANT: 'high', OUT_OF_SCOPE: 'neutral' } as const;

export const ANNEX_LABELS = {
  ANNEX_I: 'Anexo I — setores de elevada criticidade',
  ANNEX_II: 'Anexo II — outros setores críticos',
  NONE: 'Nenhum dos anexos',
} as const;

export const SIZE_LABELS = { SMALL: 'Pequena', MEDIUM: 'Média', LARGE: 'Grande' } as const;

/** Critérios independentes da dimensão (Art. 2.º, n.os 2 a 4). */
export const BASIS_LABELS: Record<string, string> = {
  QTSP: 'Prestador qualificado de serviços de confiança',
  NON_QUALIFIED_TSP: 'Prestador não qualificado de serviços de confiança',
  TLD: 'Registo de nomes de domínio de topo (TLD)',
  DNS: 'Prestador de serviços de DNS',
  PUBLIC_ECN: 'Rede/serviço público de comunicações eletrónicas',
  PUBLIC_ADMIN_CENTRAL: 'Administração pública central',
  CRITICAL_ENTITY: 'Entidade crítica (Diretiva CER)',
  SOLE_PROVIDER: 'Prestador único de serviço essencial no Estado-Membro',
  MEMBER_STATE_DESIGNATED: 'Designada pelo Estado-Membro',
};

export interface Figures {
  employees: number | null;
  annualTurnoverEur: number | null;
  balanceSheetEur: number | null;
}

export interface ScopingVersion extends Figures {
  id: string;
  annex: keyof typeof ANNEX_LABELS;
  sector: string | null;
  subsector: string | null;
  entityType: string | null;
  sizeIndependentBasis: string | null;
  sizeCategory: keyof typeof SIZE_LABELS | null;
  groupEffect: boolean;
  independenceJustification: string | null;
  result: Nis2Result;
  rationale: string;
  authorityQualification: Nis2Result | null;
  authorityDecisionAt: string | null;
  createdAt: string;
}

export interface Nis2Overview {
  classification: Nis2Result | null;
  sector: string | null;
  ownFigures: Figures;
  groupFigures: {
    entities: number;
    entitiesWithData: number;
    employees: number;
    annualTurnoverEur: number;
    balanceSheetEur: number;
  };
  history: ScopingVersion[];
}

export interface AssessmentSummary {
  id: string;
  title: string;
  frameworkCode: string;
  frameworkName: string;
  targetMaturity: number;
  status: 'IN_PROGRESS' | 'COMPLETED' | 'ARCHIVED';
  completedAt: string | null;
  createdAt: string;
  responses: number;
  averageMaturity: number | null;
  tasks: number;
}

export interface AssessmentItem {
  controlId: string;
  code: string;
  title: string;
  domain: string;
  weight: number;
  pivot: boolean;
  isApplicable: boolean;
  status: ControlStatus;
  currentMaturity: number | null;
  notes: string | null;
}

export interface Question {
  id: string;
  domain: string;
  question: string;
  controls: string[];
  controlIds: string[];
  evidence: string[];
}

export interface AssessmentDetail {
  id: string;
  title: string;
  status: AssessmentSummary['status'];
  targetMaturity: number;
  completedAt: string | null;
  framework: { code: string; name: string; shortName: string; isPivot: boolean };
  scale: { level: number; label: string; description: string }[];
  questions: Question[];
  answers: Record<string, number>;
  items: AssessmentItem[];
  progress: { answered: number; total: number };
  averageMaturity: number | null;
}

export type Wave = 'WAVE_1_30D' | 'WAVE_2_90D' | 'WAVE_3_180D';
export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'DONE';
export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export const WAVES: { id: Wave; title: string; subtitle: string }[] = [
  { id: 'WAVE_1_30D', title: 'Vaga 1 · 0–30 dias', subtitle: 'Quick wins e governação' },
  { id: 'WAVE_2_90D', title: 'Vaga 2 · 31–90 dias', subtitle: 'Controlos técnicos core' },
  { id: 'WAVE_3_180D', title: 'Vaga 3 · 91–180 dias', subtitle: 'Maturidade e preparação da auditoria' },
];

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  TODO: 'Por iniciar',
  IN_PROGRESS: 'Em curso',
  BLOCKED: 'Bloqueada',
  DONE: 'Concluída',
};

export const SEVERITY_LABELS: Record<Severity, string> = {
  CRITICAL: 'Crítica',
  HIGH: 'Alta',
  MEDIUM: 'Média',
  LOW: 'Baixa',
};
export const SEVERITY_TONES = {
  CRITICAL: 'critical',
  HIGH: 'high',
  MEDIUM: 'warning',
  LOW: 'neutral',
} as const;

export interface RemediationTask {
  id: string;
  assessmentId: string | null;
  controlId: string | null;
  title: string;
  actionPlan: string;
  priorityScore: number;
  wave: Wave;
  severity: Severity;
  status: TaskStatus;
  assigneeId: string | null;
  assigneeName: string | null;
  dueDate: string | null;
  currentMaturity: number | null;
  targetMaturity: number | null;
  createdAt: string;
}

export const eur = (v: number | null | undefined) =>
  v === null || v === undefined
    ? '—'
    : new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(
        v,
      );

export const fmtDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString('pt-PT') : '—');
