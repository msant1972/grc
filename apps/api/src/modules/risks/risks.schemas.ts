import { z } from 'zod';
import { BIA_DIMENSIONS, BIA_WINDOWS } from './risk-math';

const level5 = z.number().int().min(1).max(5);
const hours = z.number().int().min(0).max(8760);

const impactRow = z.array(level5).length(BIA_WINDOWS.length);
export const ImpactMatrixSchema = z
  .object(
    Object.fromEntries(BIA_DIMENSIONS.map((d) => [d, impactRow])) as Record<
      (typeof BIA_DIMENSIONS)[number],
      typeof impactRow
    >,
  )
  .strict();

export const ProcessSchema = z
  .object({
    name: z.string().trim().min(2).max(255),
    department: z.string().trim().max(100).nullish(),
    ownerUserId: z.uuid().nullish(),
    impactMatrix: ImpactMatrixSchema,
    /** Se omitidos: RTO = 75 % do MTPD e RPO = RTO. */
    rtoHours: hours.nullish(),
    rpoHours: hours.nullish(),
  })
  .strict();
export const UpdateProcessSchema = ProcessSchema.partial().strict();

export const AssetSchema = z
  .object({
    name: z.string().trim().min(2).max(255),
    assetType: z.enum(['HARDWARE', 'SOFTWARE', 'DATA', 'SERVICE', 'PEOPLE', 'FACILITY', 'NETWORK', 'CLOUD']),
    businessProcessId: z.uuid().nullish(),
    confidentiality: level5.default(3),
    integrity: level5.default(3),
    availability: level5.default(3),
    ownerUserId: z.uuid().nullish(),
  })
  .strict();
export const UpdateAssetSchema = z
  .object({
    name: z.string().trim().min(2).max(255),
    assetType: AssetSchema.shape.assetType,
    businessProcessId: z.uuid().nullable(),
    confidentiality: level5,
    integrity: level5,
    availability: level5,
    ownerUserId: z.uuid().nullable(),
  })
  .partial()
  .strict();

export const RiskSchema = z
  .object({
    title: z.string().trim().min(3).max(255),
    threatDescription: z.string().trim().max(5000).nullish(),
    assetId: z.uuid().nullish(),
    inherentLikelihood: level5,
    inherentImpact: level5,
    residualLikelihood: level5.nullish(),
    residualImpact: level5.nullish(),
    treatmentStrategy: z.enum(['MITIGATE', 'TRANSFER', 'AVOID']).nullish(),
    treatmentPlan: z.string().trim().max(10000).nullish(),
    ownerUserId: z.uuid().nullish(),
    status: z.enum(['OPEN', 'IN_TREATMENT', 'CLOSED']).optional(),
  })
  .strict()
  .refine((v) => (v.residualLikelihood == null) === (v.residualImpact == null), {
    message: 'A probabilidade e o impacto residuais indicam-se em conjunto',
    path: ['residualImpact'],
  });
export const UpdateRiskSchema = z
  .object({
    title: z.string().trim().min(3).max(255),
    threatDescription: z.string().trim().max(5000).nullable(),
    assetId: z.uuid().nullable(),
    inherentLikelihood: level5,
    inherentImpact: level5,
    residualLikelihood: level5.nullable(),
    residualImpact: level5.nullable(),
    treatmentStrategy: z.enum(['MITIGATE', 'TRANSFER', 'AVOID']).nullable(),
    treatmentPlan: z.string().trim().max(10000).nullable(),
    ownerUserId: z.uuid().nullable(),
    status: z.enum(['OPEN', 'IN_TREATMENT', 'CLOSED']),
  })
  .partial()
  .strict();

export const RiskQuerySchema = z
  .object({
    status: z.enum(['OPEN', 'IN_TREATMENT', 'ACCEPTED', 'CLOSED']).optional(),
    level: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
    view: z.enum(['inherent', 'residual']).optional(),
    likelihood: z.coerce.number().int().min(1).max(5).optional(),
    impact: z.coerce.number().int().min(1).max(5).optional(),
  })
  .strict();

export const RiskControlsSchema = z.object({ organizationControlIds: z.array(z.uuid()).max(200) }).strict();

export const AcceptRiskSchema = z.object({ justification: z.string().trim().min(20).max(5000) }).strict();

export const ExceptionSchema = z
  .object({
    organizationControlId: z.uuid(),
    riskId: z.uuid().nullish(),
    justification: z.string().trim().min(20).max(5000),
    compensatingControls: z.string().trim().max(5000).nullish(),
    expiresAt: z.iso.date(),
  })
  .strict();

export const ExceptionDecisionSchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    notes: z.string().trim().max(5000).nullish(),
  })
  .strict()
  .refine((v) => v.decision === 'APPROVED' || (v.notes?.length ?? 0) >= 10, {
    message: 'A recusa exige fundamentação (≥ 10 caracteres)',
    path: ['notes'],
  });

export const ExceptionQuerySchema = z
  .object({ status: z.enum(['REQUESTED', 'APPROVED', 'REJECTED', 'EXPIRED', 'REVOKED']).optional() })
  .strict();

export const SoaApplicabilitySchema = z
  .object({
    isApplicable: z.boolean(),
    justification: z.string().trim().max(5000).nullish(),
  })
  .strict()
  .refine((v) => v.isApplicable || (v.justification?.length ?? 0) >= 20, {
    message: 'A exclusão de um controlo exige justificação (≥ 20 caracteres)',
    path: ['justification'],
  });

export const SoaExportQuerySchema = z.object({ format: z.enum(['json', 'csv']).default('json') }).strict();
