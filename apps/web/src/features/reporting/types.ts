import type { ControlStatus, Level } from '../frameworks/types';

export type Counts = Record<ControlStatus | 'NOT_APPLICABLE', number> & { total: number };
export type FindingSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFORMATIONAL';
export type Factor = 'DARK_WEB' | 'DNS' | 'SSL_TLS' | 'NETWORK' | 'WEB_APP';
export type Grade = 'A' | 'B' | 'C' | 'D' | 'E';

export const SEVERITIES: FindingSeverity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL'];
export const FINDING_SEVERITY_LABELS: Record<FindingSeverity, string> = {
  CRITICAL: 'Crítico',
  HIGH: 'Alto',
  MEDIUM: 'Médio',
  LOW: 'Baixo',
  INFORMATIONAL: 'Informativo',
};
/** Cores de severidade de C6 (escala de níveis; informativo em neutro). */
export const SEVERITY_LEVEL: Record<FindingSeverity, '1' | '2' | '3' | '4' | 'na'> = {
  CRITICAL: '1',
  HIGH: '2',
  MEDIUM: '3',
  LOW: '4',
  INFORMATIONAL: 'na',
};
export const SEVERITY_BG: Record<FindingSeverity | 'RECURRING', string> = {
  CRITICAL: 'bg-level-1',
  HIGH: 'bg-level-2',
  MEDIUM: 'bg-level-3',
  LOW: 'bg-level-4',
  INFORMATIONAL: 'bg-neutral',
  RECURRING: 'bg-primary',
};
export const SEVERITY_TEXT: Record<FindingSeverity, string> = {
  CRITICAL: 'text-level-1-text',
  HIGH: 'text-level-2-text',
  MEDIUM: 'text-level-3-text',
  LOW: 'text-level-4-text',
  INFORMATIONAL: 'text-fg-muted',
};
export const FACTOR_LABELS: Record<Factor, string> = {
  DARK_WEB: 'Dark Web',
  DNS: 'DNS',
  SSL_TLS: 'SSL/TLS',
  NETWORK: 'Rede',
  WEB_APP: 'Aplicação Web',
};

export interface FactorRating {
  factor: Factor;
  score: number | null;
  grade: Grade | null;
  openFindings: number;
  penalty: number;
}
export interface TopIssue {
  id: string;
  factor: Factor;
  severity: FindingSeverity;
  title: string;
  recommendation: string | null;
  controlCode: string | null;
  asset: string | null;
  penalty: number;
}
export interface Rating {
  score: number | null;
  grade: Grade | null;
  factors: FactorRating[];
  bySeverity: Record<FindingSeverity, number>;
  topIssues: TopIssue[];
  lastScanAt: string | null;
  assets: number;
  verifiedAssets: number;
}

export interface TaskItem {
  id: string;
  kind: 'TASK' | 'AUDIT_REQUEST';
  title: string;
  severity: string;
  dueDate: string | null;
  overdue: boolean;
  recurrence: string | null;
  link: string;
}

export interface DashboardFramework {
  code: string;
  shortName: string;
  name: string;
  score: number | null;
  level: Level;
  targetScore: number;
  certificationStatus: string | null;
  certifiedUntil: string | null;
  startedAt: string | null;
  lastChangeAt: string | null;
  counts: Counts;
  trend: { month: string; score: number | null }[];
  delta: number | null;
  assessmentId: string | null;
}

export interface EntityDashboard {
  organization: {
    id: string;
    name: string;
    orgType: string;
    nis2Classification: string | null;
    complianceTarget: number;
  };
  quote: string;
  overall: { score: number | null; level: Level; delta: number | null };
  frameworks: DashboardFramework[];
  posture: {
    score: number | null;
    delta: number | null;
    trendPct: number | null;
    components: { compliance: number | null; rating: number | null; exposurePct: number | null };
  };
  rating: Rating | null;
  tiles: {
    overall: number | null;
    frameworksInScope: number;
    pendingTasks: number;
    criticalFindings: number;
    dsrOpen: number;
    vendorsTotal: number;
    vendorsCritical: number;
    vendorAssessmentsOpen: number;
    vendorScore: number | null;
  };
  risks: {
    appetite: number;
    open: number;
    aboveAppetite: number;
    scenarios: {
      id: string;
      title: string;
      score: number;
      gauge: number;
      level: string;
      residual: boolean;
    }[];
  };
  isoDomains: { code: string; title: string; counts: Counts; score: number | null }[];
  evidence: { VALID: number; EXPIRING_SOON: number; EXPIRED: number };
  vendors: { byTier: Record<string, number>; tier1: number; clausesValidatedPct: number | null };
  openTasks: { recurring: TaskItem[]; upcoming: TaskItem[]; critical: TaskItem[]; totalOpen: number };
  taskProgress: { key: string; total: number; done: number; open: number; pct: number | null }[];
  burnup: {
    total: number;
    overdue: number;
    byWave: Record<string, { total: number; done: number }>;
    weeks: { week: string; planned: number; done: Record<string, number> }[];
  };
  susceptibility: { index: number | null };
  auditor: Record<string, number> | null;
}

export interface GroupEntity {
  id: string;
  name: string;
  orgType: string;
  nis2Classification: string | null;
  parentId: string | null;
  depth: number;
  overall: number | null;
  level: Level;
  posture: number | null;
  rating: number | null;
  ratingGrade: Grade | null;
  aboveAppetite: number;
  frameworks: Record<
    string,
    {
      score: number | null;
      level: Level;
      target: number;
      certificationStatus: string | null;
      certifiedUntil: string | null;
    }
  >;
}

export interface GroupDashboard {
  organization: { id: string; name: string };
  target: number;
  overall: { score: number | null; level: Level };
  vendorScore: number | null;
  frameworks: {
    code: string;
    shortName: string;
    name: string;
    score: number | null;
    level: Level;
    delta: number | null;
    entities: number;
    certified: number;
    counts: Counts;
  }[];
  tiles: {
    frameworksInScope: number;
    pendingTasks: number;
    criticalFindings: number;
    vendorsTotal: number;
    vendorsCritical: number;
    vendorAssessmentsOpen: number;
  };
  certifications: {
    byFramework: { code: string; shortName: string; certified: number; entities: number }[];
    upcoming: {
      entity: string;
      entityId: string;
      framework: string;
      certifiedUntil: string;
      status: string | null;
    }[];
    controlsMissing: number | null;
  };
  riskExposure: { aboveAppetite: number; byEntity: { id: string; name: string; aboveAppetite: number }[] };
  incidents: {
    open: number;
    nis2Pending: number;
    nis2Overdue: number;
    gdprPending: number;
    gdprOverdue: number;
    dsrOpen: number;
    nextDeadline: string | null;
  };
  posture: number | null;
  rating: number | null;
  ratedEntities: number;
  attacker: { bySeverity: Record<FindingSeverity, number>; total: number };
  entities: GroupEntity[];
  treemap: {
    id: string;
    name: string;
    children: { name: string; value: number; maxScore: number; level: string }[];
  }[];
  radar: {
    framework: string;
    axes: { code: string; title: string }[];
    average: number[];
    leader: { id: string; name: string; values: number[] };
    laggard: { id: string; name: string; values: number[] } | null;
  } | null;
  governance: {
    id: string;
    name: string;
    boardMembers: number;
    boardTrainingPct: number | null;
    acknowledgmentPct: number | null;
  }[];
  mandatoryPolicies: { published: number; total: number };
}

export interface Profile {
  framework: string;
  mode: 'compliance' | 'maturity';
  max: number;
  assessment?: { id: string; status: string; createdAt: string } | null;
  axes: { code: string; title: string; current: number | null; target: number }[];
}

export interface Kpi {
  id: string;
  code: string;
  name: string;
  kind: 'KPI' | 'KRI';
  queryKey: string;
  unit: 'percent' | 'count' | 'hours' | 'rating' | 'score10';
  description: string | null;
  custom: boolean;
  greenThreshold: number | null;
  redThreshold: number | null;
  higherIsBetter: boolean;
  value: number | null;
  status: 'GREEN' | 'AMBER' | 'RED' | 'NONE';
  delta: number | null;
  trend: { month: string; value: number | null }[];
}

export const fmtKpi = (v: number | null, unit: Kpi['unit']) => {
  if (v === null) return '—';
  switch (unit) {
    case 'percent':
      return `${v.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}%`;
    case 'hours':
      return `${v.toLocaleString('pt-PT', { maximumFractionDigits: 1 })} h`;
    case 'score10':
      return v.toLocaleString('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    default:
      return v.toLocaleString('pt-PT', { maximumFractionDigits: 0 });
  }
};

export const fmtDelta = (d: number | null, suffix = ' p.p.') =>
  d === null
    ? null
    : `${d > 0 ? '+' : ''}${d.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}${suffix}`;

export const levelOfPct = (s: number | null): Level =>
  s === null ? null : s >= 80 ? 5 : s >= 60 ? 4 : s >= 40 ? 3 : s >= 20 ? 2 : 1;
export const levelOfRating = (s: number | null): Level =>
  s === null ? null : s >= 700 ? 5 : s >= 600 ? 4 : s >= 400 ? 3 : s >= 200 ? 2 : 1;

export const LEVEL_TEXT: Record<string, string> = {
  '5': 'text-level-5-text',
  '4': 'text-level-4-text',
  '3': 'text-level-3-text',
  '2': 'text-level-2-text',
  '1': 'text-level-1-text',
  na: 'text-level-na-text',
};
export const LEVEL_BG: Record<string, string> = {
  '5': 'bg-level-5',
  '4': 'bg-level-4',
  '3': 'bg-level-3',
  '2': 'bg-level-2',
  '1': 'bg-level-1',
  na: 'bg-level-na',
};
export const lk = (l: Level | undefined) => (l ? String(l) : 'na');

export const RISK_LEVEL_LABELS: Record<string, string> = {
  LOW: 'Baixo',
  MEDIUM: 'Médio',
  HIGH: 'Alto',
  CRITICAL: 'Crítico',
};
