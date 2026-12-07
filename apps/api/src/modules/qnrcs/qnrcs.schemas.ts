import { z } from 'zod';

export const MeasureCheckSchema = z
  .object({
    status: z.enum(['NOT_ASSESSED', 'MET', 'PARTIAL', 'NOT_MET']),
    notes: z.string().trim().max(5000).nullish(),
  })
  .strict();
