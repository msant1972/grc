import { z } from 'zod';
import { patchOf } from '../../common/util/zod';

const text = z.string().trim().max(20_000).nullish();

export const CreateReportSchema = z.object({ year: z.number().int().min(2024).max(2100) }).strict();

export const UpdateReportSchema = z
  .object({
    activitiesSummary: text,
    recommendations: text,
    problemsMeasures: text,
    otherInfo: text,
    /** DRAFT → SIGNED (responsável de cibersegurança) → SUBMITTED (submetido à autoridade). */
    status: z.enum(['DRAFT', 'SIGNED', 'SUBMITTED']),
  })
  .partial()
  .strict();

export const AgreementSchema = z
  .object({
    name: z.string().trim().min(2).max(255),
    counterparties: z.string().trim().max(5000).nullish(),
    purpose: z.string().trim().max(5000).nullish(),
    tlp: z.enum(['CLEAR', 'GREEN', 'AMBER', 'AMBER_STRICT', 'RED']).default('AMBER'),
    joinedAt: z.iso.date(),
    withdrawnAt: z.iso.date().nullish(),
    notifiedAt: z.iso.date().nullish(),
    withdrawalNotifiedAt: z.iso.date().nullish(),
    notes: z.string().trim().max(5000).nullish(),
  })
  .strict();

export const UpdateAgreementSchema = patchOf(AgreementSchema);
