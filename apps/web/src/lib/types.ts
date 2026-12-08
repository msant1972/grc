export type Role =
  | 'HOLDING_ADMIN'
  | 'HOLDING_CISO'
  | 'HOLDING_BOARD_MEMBER'
  | 'HOLDING_AUDITOR'
  | 'SUBSIDIARY_ADMIN'
  | 'SUBSIDIARY_CISO'
  | 'ENTITY_BOARD_MEMBER'
  | 'CONTROL_OWNER'
  | 'INCIDENT_RESPONDER'
  | 'DPO'
  | 'ENTITY_AUDITOR';

export type OrgType = 'HOLDING' | 'SUB_HOLDING' | 'SUBSIDIARY' | 'BUSINESS_UNIT';
export type Nis2Classification = 'ESSENTIAL' | 'IMPORTANT' | 'OUT_OF_SCOPE' | null;
export type UiTheme = 'LIGHT' | 'DARK' | 'SYSTEM';

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  isSuperAdmin: boolean;
}

export interface AccessibleOrg {
  id: string;
  parentId: string | null;
  name: string;
  orgType: OrgType;
  nis2Classification: Nis2Classification;
  path: string;
}

export interface MeResponse {
  user: SessionUser & { uiTheme: UiTheme };
  organizations: AccessibleOrg[];
}

export type Action =
  | 'org.manage'
  | 'users.manage'
  | 'frameworks.scope'
  | 'policies.group.approve'
  | 'policies.group.publish'
  | 'policies.local.approve'
  | 'risks.edit'
  | 'exceptions.approve'
  | 'evidence.submit'
  | 'audits.manage'
  | 'incidents.manage'
  | 'breaches.manage'
  | 'privacy.manage'
  | 'dashboards.group.view'
  | 'exposure.manage'
  | 'riskquant.manage'
  | 'heatmaps.entity.view'
  | 'reports.manage'
  | 'auditpack.export';

export interface PermissionsResponse {
  organizationId: string;
  roles: Role[];
  subtreeRoles: Role[];
  permissions: Record<Action, { read: boolean; write: boolean; scopes: string[] }>;
}

export interface Organization {
  id: string;
  parentId: string | null;
  path: string;
  name: string;
  taxId: string | null;
  orgType: OrgType;
  nis2Classification: Nis2Classification;
  sector: string | null;
  riskAppetiteThreshold: number;
  regulatoryProfile: 'EU' | 'PT';
  qnrcsLevel?: 'BASICO' | 'SUBSTANCIAL' | 'ELEVADO' | null;
  qnrcsPublicGroup?: 'A' | 'B' | null;
  doraEntityType?: 'FINANCIAL_ENTITY' | 'ICT_THIRD_PARTY_PROVIDER' | null;
  doraAuthority?: 'BDP' | 'ASF' | 'CMVM' | null;
  doraNoWeekendDerogation?: boolean;
  profileDescription?: string | null;
}

export interface Member {
  id: string;
  userId: string;
  email: string;
  fullName: string;
  isActive: boolean;
  mfaEnabled: boolean;
  role: Role;
  inheritToChildren: boolean;
  expiresAt: string | null;
}

export interface Deadline {
  incidentId: string;
  organizationId: string;
  organizationName: string;
  title: string;
  severity: string;
  regime: 'NIS2' | 'GDPR';
  stage: string;
  dueAt: string;
}

export const ROLE_LABELS: Record<Role, string> = {
  HOLDING_ADMIN: 'Administrador do Grupo',
  HOLDING_CISO: 'CISO do Grupo',
  HOLDING_BOARD_MEMBER: 'Administração do Grupo',
  HOLDING_AUDITOR: 'Auditor do Grupo',
  SUBSIDIARY_ADMIN: 'Administrador da Entidade',
  SUBSIDIARY_CISO: 'CISO da Entidade',
  ENTITY_BOARD_MEMBER: 'Administração da Entidade',
  CONTROL_OWNER: 'Responsável de Controlos',
  INCIDENT_RESPONDER: 'Resposta a Incidentes',
  DPO: 'Encarregado de Proteção de Dados',
  ENTITY_AUDITOR: 'Auditor da Entidade',
};

export const ORG_TYPE_LABELS: Record<OrgType, string> = {
  HOLDING: 'Holding',
  SUB_HOLDING: 'Sub-holding',
  SUBSIDIARY: 'Subsidiária',
  BUSINESS_UNIT: 'Unidade de negócio',
};

export const NIS2_LABELS: Record<Exclude<Nis2Classification, null>, string> = {
  ESSENTIAL: 'Essencial',
  IMPORTANT: 'Importante',
  OUT_OF_SCOPE: 'Fora de âmbito',
};
