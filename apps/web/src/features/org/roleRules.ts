import type { OrgType, Role } from '../../lib/types';

/** Espelho das regras da tabela 3.3 (a API valida sempre; aqui só orientam o formulário). */
export const ROLE_RULES: Record<Role, { orgTypes: OrgType[]; inherit: 'ALWAYS' | 'NEVER' | 'OPTIONAL' }> = {
  HOLDING_ADMIN: { orgTypes: ['HOLDING'], inherit: 'ALWAYS' },
  HOLDING_CISO: { orgTypes: ['HOLDING'], inherit: 'ALWAYS' },
  HOLDING_BOARD_MEMBER: { orgTypes: ['HOLDING'], inherit: 'ALWAYS' },
  HOLDING_AUDITOR: { orgTypes: ['HOLDING'], inherit: 'ALWAYS' },
  SUBSIDIARY_ADMIN: { orgTypes: ['SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'], inherit: 'OPTIONAL' },
  SUBSIDIARY_CISO: { orgTypes: ['SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'], inherit: 'NEVER' },
  ENTITY_BOARD_MEMBER: { orgTypes: ['SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'], inherit: 'NEVER' },
  CONTROL_OWNER: { orgTypes: ['HOLDING', 'SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'], inherit: 'NEVER' },
  INCIDENT_RESPONDER: {
    orgTypes: ['HOLDING', 'SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'],
    inherit: 'NEVER',
  },
  DPO: { orgTypes: ['HOLDING', 'SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'], inherit: 'OPTIONAL' },
  ENTITY_AUDITOR: { orgTypes: ['SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'], inherit: 'NEVER' },
};

export const CHILD_TYPES: Record<OrgType, OrgType[]> = {
  HOLDING: ['SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'],
  SUB_HOLDING: ['SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'],
  SUBSIDIARY: ['SUBSIDIARY', 'BUSINESS_UNIT'],
  BUSINESS_UNIT: ['BUSINESS_UNIT'],
};
