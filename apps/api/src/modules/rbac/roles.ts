/** Papéis atribuíveis por organização (secção 3.3). PLATFORM_SUPER_ADMIN é users.is_super_admin. */
export const ROLES = [
  'HOLDING_ADMIN',
  'HOLDING_CISO',
  'HOLDING_BOARD_MEMBER',
  'HOLDING_AUDITOR',
  'SUBSIDIARY_ADMIN',
  'SUBSIDIARY_CISO',
  'ENTITY_BOARD_MEMBER',
  'CONTROL_OWNER',
  'INCIDENT_RESPONDER',
  'DPO',
  'ENTITY_AUDITOR',
] as const;
export type Role = (typeof ROLES)[number];

export function isRole(v: string): v is Role {
  return (ROLES as readonly string[]).includes(v);
}

export const ORG_TYPES = ['HOLDING', 'SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'] as const;
export type OrgType = (typeof ORG_TYPES)[number];

/**
 * Regras de atribuição (tabela 3.3):
 * - allowedOrgTypes: tipos de organização onde o papel pode ser atribuído;
 * - inherit: 'ALWAYS' (descendente), 'NEVER' (local) ou 'OPTIONAL' (local ou sub-árvore).
 */
export const ROLE_RULES: Record<
  Role,
  { allowedOrgTypes: readonly OrgType[]; inherit: 'ALWAYS' | 'NEVER' | 'OPTIONAL' }
> = {
  HOLDING_ADMIN: { allowedOrgTypes: ['HOLDING'], inherit: 'ALWAYS' },
  HOLDING_CISO: { allowedOrgTypes: ['HOLDING'], inherit: 'ALWAYS' },
  HOLDING_BOARD_MEMBER: { allowedOrgTypes: ['HOLDING'], inherit: 'ALWAYS' },
  HOLDING_AUDITOR: { allowedOrgTypes: ['HOLDING'], inherit: 'ALWAYS' },
  SUBSIDIARY_ADMIN: { allowedOrgTypes: ['SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'], inherit: 'OPTIONAL' },
  SUBSIDIARY_CISO: { allowedOrgTypes: ['SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'], inherit: 'NEVER' },
  ENTITY_BOARD_MEMBER: { allowedOrgTypes: ['SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'], inherit: 'NEVER' },
  CONTROL_OWNER: { allowedOrgTypes: ORG_TYPES, inherit: 'NEVER' },
  INCIDENT_RESPONDER: { allowedOrgTypes: ORG_TYPES, inherit: 'NEVER' },
  DPO: { allowedOrgTypes: ORG_TYPES, inherit: 'OPTIONAL' },
  ENTITY_AUDITOR: { allowedOrgTypes: ['SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'], inherit: 'NEVER' },
};

/** Resolve o valor efetivo de inherit_to_children segundo as regras do papel. */
export function resolveInherit(role: Role, requested: boolean | undefined): boolean {
  const rule = ROLE_RULES[role].inherit;
  if (rule === 'ALWAYS') return true;
  if (rule === 'NEVER') return false;
  return requested ?? false;
}
