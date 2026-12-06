import { z } from 'zod';
import { patchOf } from '../../common/util/zod';

const date = z.iso.date();
const text = (max: number) => z.string().trim().max(max);
export const FREQUENCIES = [
  'CONTINUOUS',
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'ANNUAL',
  'AD_HOC',
] as const;
export const AUDIT_TYPES = [
  'INTERNAL_GROUP',
  'INTERNAL_LOCAL',
  'EXTERNAL_CERTIFICATION',
  'SOC2_TYPE_I',
  'SOC2_TYPE_II',
  'REGULATORY_INSPECTION',
] as const;

export const AuditSchema = z
  .object({
    title: z.string().trim().min(3).max(255),
    auditType: z.enum(AUDIT_TYPES),
    frameworkId: z.uuid(),
    leadAuditorId: z.uuid().nullish(),
    auditFirm: text(255).nullish(),
    scope: text(10_000).nullish(),
    scheduledDate: date,
    periodStart: date.nullish(),
    periodEnd: date.nullish(),
  })
  .strict();

export const UpdateAuditSchema = patchOf(
  AuditSchema.omit({ auditType: true, frameworkId: true }).extend({
    status: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED']),
    opinion: z.enum(['UNQUALIFIED', 'QUALIFIED', 'ADVERSE', 'DISCLAIMER']).nullable(),
    conclusion: text(20_000).nullable(),
  }),
);

export const AuditQuerySchema = z
  .object({
    status: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED']).optional(),
    auditType: z.enum(AUDIT_TYPES).optional(),
    year: z.coerce.number().int().min(2000).max(2100).optional(),
  })
  .strict();

export const ProgrammeQuerySchema = z
  .object({
    frameworkId: z.uuid().optional(),
    cycleMonths: z.coerce.number().int().min(6).max(60).default(36),
  })
  .strict();

// PBC
export const RequestSchema = z
  .object({
    description: z.string().trim().min(5).max(5000),
    organizationControlId: z.uuid().nullish(),
    assigneeId: z.uuid().nullish(),
    dueDate: date.nullish(),
  })
  .strict();
export const UpdateRequestSchema = patchOf(RequestSchema);
export const SubmitRequestSchema = z
  .object({ evidenceIds: z.array(z.uuid()).min(1).max(100), note: text(5000).nullish() })
  .strict();
export const ReviewRequestSchema = z
  .object({ decision: z.enum(['ACCEPT', 'RETURN']), comment: text(5000).nullish() })
  .strict()
  .refine((v) => v.decision === 'ACCEPT' || (v.comment && v.comment.length >= 5), {
    message: 'Indique o motivo da devolução',
    path: ['comment'],
  });

// Constatações e CAPA
export const FindingSchema = z
  .object({
    findingType: z.enum(['MAJOR_NC', 'MINOR_NC', 'OBSERVATION', 'OFI']),
    description: z.string().trim().min(5).max(10_000),
    organizationControlId: z.uuid().nullish(),
    ownerUserId: z.uuid().nullish(),
    dueDate: date.nullish(),
    rootCause: text(10_000).nullish(),
    correctiveAction: text(10_000).nullish(),
  })
  .strict();
export const UpdateFindingSchema = patchOf(FindingSchema);
export const CapaSchema = z
  .object({
    rootCause: z.string().trim().min(5).max(10_000),
    correctiveAction: z.string().trim().min(5).max(10_000),
  })
  .strict();
export const VerifyFindingSchema = z
  .object({ decision: z.enum(['CLOSE', 'REOPEN']), notes: text(5000).nullish() })
  .strict()
  .refine((v) => v.decision === 'CLOSE' || (v.notes && v.notes.length >= 5), {
    message: 'Indique o motivo da reabertura',
    path: ['notes'],
  });

// Testes de controlos
export const ControlTestSchema = z
  .object({
    organizationControlId: z.uuid(),
    auditId: z.uuid().nullish(),
    testType: z.enum(['DESIGN', 'OPERATING_EFFECTIVENESS']),
    testProcedure: z.string().trim().min(5).max(10_000),
    controlFrequency: z.enum(FREQUENCIES).nullish(),
    periodStart: date.nullish(),
    periodEnd: date.nullish(),
    populationSize: z.number().int().min(0).max(1_000_000).nullish(),
    sampleSize: z.number().int().min(0).max(100_000).nullish(),
    sampleEvidenceIds: z.array(z.uuid()).max(200).default([]),
  })
  .strict();
export const UpdateControlTestSchema = patchOf(
  ControlTestSchema.omit({ organizationControlId: true }).extend({
    exceptionsFound: z.number().int().min(0).max(100_000),
    exceptionsDescription: text(10_000).nullable(),
    result: z.enum(['PENDING', 'PASSED', 'PASSED_WITH_EXCEPTIONS', 'FAILED']),
    conclusion: text(10_000).nullable(),
  }),
);
export const ControlTestQuerySchema = z
  .object({ auditId: z.uuid().optional(), organizationControlId: z.uuid().optional() })
  .strict();
export const SampleGuideQuerySchema = z
  .object({ organizationControlId: z.uuid(), periodStart: date.optional(), periodEnd: date.optional() })
  .strict();

// Trilho de auditoria
export const AuditLogQuerySchema = z
  .object({
    entityType: text(100).optional(),
    action: text(50).optional(),
    userId: z.uuid().optional(),
    entityId: text(100).optional(),
    from: date.optional(),
    to: date.optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
  })
  .strict();

// Pacote de auditoria
export const AuditPackSchema = z
  .object({ frameworkId: z.uuid().optional(), auditId: z.uuid().optional() })
  .strict()
  .refine((v) => v.frameworkId || v.auditId, { message: 'Indique o referencial ou a auditoria' });
