import { z } from 'zod';
import { ROLES } from '../rbac/roles';

const OrgFields = {
  name: z.string().trim().min(2).max(255),
  taxId: z.string().trim().max(50).nullish(),
  sector: z.string().trim().max(100).nullish(),
  riskAppetiteThreshold: z.number().int().min(1).max(25).optional(),
  regulatoryProfile: z.enum(['EU', 'PT']).optional(),
  contactPoint: z.record(z.string(), z.unknown()).nullish(),
};

export const CreateChildSchema = z
  .object({ ...OrgFields, orgType: z.enum(['SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT']) })
  .strict();

export const UpdateOrgSchema = z
  .object({
    ...OrgFields,
    cyberOfficerUserId: z.uuid().nullish(),
    // QNRCS: nível comunicado pelo CNCS (art. 9.º, n.º 5); a plataforma não o calcula.
    qnrcsLevel: z.enum(['BASICO', 'SUBSTANCIAL', 'ELEVADO']).nullable(),
    qnrcsLevelNotifiedAt: z.iso.date().nullable(),
    qnrcsLevelReference: z.string().trim().max(255).nullable(),
    qnrcsRiskScore: z.number().int().min(0).max(1200).nullable(),
    // QNRCS Anexo IV: qualificação como entidade pública relevante (Grupo A acumula as medidas do Grupo B).
    qnrcsPublicGroup: z.enum(['A', 'B']).nullable(),
    // DORA: declaração manual do tipo de entidade.
    doraEntityType: z.enum(['FINANCIAL_ENTITY', 'ICT_THIRD_PARTY_PROVIDER']).nullable(),
    doraSimplifiedFramework: z.boolean(),
    // Autoridade de supervisão (destinatária das notificações de incidentes severos).
    doraAuthority: z.enum(['BDP', 'ASF', 'CMVM']).nullable(),
    // Instituição de crédito significativa, contraparte central ou plataforma de negociação (sem derrogação de fim de semana/feriado).
    doraNoWeekendDerogation: z.boolean(),
  })
  .partial()
  .strict();

/** Descrição livre da entidade (tamanho, faturação, colaboradores, sistemas, cloud, cópias de segurança): usada nos prompts de IA. */
export const ProfileSchema = z
  .object({ profileDescription: z.string().trim().max(4000).nullable() })
  .strict();

export const CreateHoldingSchema = z.object({ ...OrgFields }).strict();

export const PASSWORD_POLICY = z
  .string()
  .min(12, 'A palavra-passe deve ter pelo menos 12 caracteres')
  .max(256);

export const AddMemberSchema = z
  .object({
    email: z.email().max(255),
    fullName: z.string().trim().min(2).max(255).optional(),
    initialPassword: PASSWORD_POLICY.optional(),
    role: z.enum(ROLES),
    inheritToChildren: z.boolean().optional(),
    expiresAt: z.iso.datetime({ offset: true }).nullish(),
  })
  .strict();

export const HoldingAdminSchema = z
  .object({
    email: z.email().max(255),
    fullName: z.string().trim().min(2).max(255).optional(),
    initialPassword: PASSWORD_POLICY.optional(),
  })
  .strict();
