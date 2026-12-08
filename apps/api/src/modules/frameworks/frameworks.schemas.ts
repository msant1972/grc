import { z } from 'zod';
import { CONTROL_STATUSES } from './scoring';

export const SOC2_OPTIONAL_CATEGORIES = [
  'AVAILABILITY',
  'CONFIDENTIALITY',
  'PROCESSING_INTEGRITY',
  'PRIVACY',
] as const;
export const CERTIFICATION_STATUSES = [
  'NOT_STARTED',
  'READINESS',
  'AUDIT_SCHEDULED',
  'CERTIFIED',
  'ATTESTED',
  'EXPIRED',
  'NOT_APPLICABLE',
] as const;
export const GROUP_ORIGINS = ['MANDATORY_GROUP', 'RECOMMENDED_GROUP'] as const;

const date = z.iso.date();
const frameworkCode = z.string().trim().min(1).max(50);

const ScopeFields = {
  scopeStatement: z.string().trim().max(5000).nullish(),
  /** Categorias TSC adicionais; SECURITY é sempre incluída. */
  soc2Categories: z
    .array(z.enum(['SECURITY', ...SOC2_OPTIONAL_CATEGORIES]))
    .max(5)
    .nullish(),
  targetScore: z.number().min(0).max(100).optional(),
  targetDate: date.nullish(),
  certificationStatus: z.enum(CERTIFICATION_STATUSES).optional(),
  certifiedUntil: date.nullish(),
};

export const ActivateFrameworkSchema = z.object({ framework: frameworkCode, ...ScopeFields }).strict();
export const UpdateFrameworkScopeSchema = z.object(ScopeFields).partial().strict();

export const SetActiveSchema = z.object({ active: z.boolean() }).strict();

export const CascadeSchema = z
  .object({
    framework: frameworkCode,
    scopeOrigin: z.enum(GROUP_ORIGINS),
    /** Organizações alvo (descendentes); omitido = toda a sub-árvore, incluindo a própria. */
    organizationIds: z.array(z.uuid()).min(1).max(500).optional(),
  })
  .strict();

export const UpdateControlSchema = z
  .object({
    implementationStatus: z.enum(CONTROL_STATUSES).optional(),
    ownerUserId: z.uuid().nullish(),
    dueDate: date.nullish(),
    justification: z.string().trim().max(5000).nullish(),
    /** Frequência de execução (janelas SOC 2 Type II e dimensão das amostras). */
    controlFrequency: z
      .enum(['CONTINUOUS', 'DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'ANNUAL', 'AD_HOC'])
      .nullish(),
  })
  .strict();

export const FrameworkQuerySchema = z.object({ framework: frameworkCode }).strict();
export const MappingsQuerySchema = z
  .object({ target: frameworkCode.optional(), version: z.string().trim().max(20).optional() })
  .strict();
