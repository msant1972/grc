import { z } from 'zod';
import { patchOf } from '../../common/util/zod';

const eur = z.number().min(0).max(1e12);
export const TripleSchema = z
  .object({ min: eur, likely: eur, max: eur })
  .strict()
  .refine((t) => t.min <= t.likely && t.likely <= t.max, 'Mínimo ≤ mais provável ≤ máximo');
const days = z.number().min(0).max(3650);
const DaysSchema = z
  .object({ min: days, likely: days, max: days })
  .strict()
  .refine((t) => t.min <= t.likely && t.likely <= t.max, 'Mínimo ≤ mais provável ≤ máximo');

export const QuantInputSchema = z
  .object({
    /** Por omissão, o volume de negócios registado na organização. */
    annualTurnoverEur: eur.nullable().default(null),
    revenueDependencyPct: z.number().min(0).max(100),
    /** Obrigatório sem processo de negócio; com processo, derivado da BIA (RTO/MTPD) se omitido. */
    downtimeDays: DaysSchema.nullable().default(null),
    responseCostEur: TripleSchema,
    reputationalLossEur: TripleSchema,
    personalData: z.boolean().default(false),
  })
  .strict();

export const QuantSchema = z
  .object({
    title: z.string().trim().min(3).max(255),
    scenario: z.enum(['RANSOMWARE', 'PROCESS_OUTAGE', 'DATA_BREACH', 'OTHER']),
    riskId: z.uuid().nullable().default(null),
    businessProcessId: z.uuid().nullable().default(null),
    assumptions: QuantInputSchema,
  })
  .strict();
export const UpdateQuantSchema = patchOf(QuantSchema);
