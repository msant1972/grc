import { z } from 'zod';
import { patchOf } from '../../common/util/zod';

export const TEST_TYPES = [
  'VULNERABILITY_ASSESSMENT',
  'NETWORK_SECURITY',
  'GAP_ANALYSIS',
  'SOURCE_CODE_REVIEW',
  'SCENARIO_BASED',
  'PERFORMANCE',
  'PENETRATION',
  'TLPT',
  'OTHER',
] as const;

export const ResilienceTestSchema = z
  .object({
    title: z.string().trim().min(3).max(255),
    testType: z.enum(TEST_TYPES),
    scope: z.string().trim().max(10_000).nullish(),
    coversCriticalFunction: z.boolean().default(false),
    status: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).default('PLANNED'),
    scheduledDate: z.iso.date(),
    executedDate: z.iso.date().nullish(),
    testerKind: z.enum(['INTERNAL', 'EXTERNAL']),
    testerName: z.string().trim().max(255).nullish(),
    independent: z.boolean().default(true),
    findingsTotal: z.number().int().min(0).max(100_000).default(0),
    findingsOpen: z.number().int().min(0).max(100_000).default(0),
    summary: z.string().trim().max(20_000).nullish(),
    remediationPlan: z.string().trim().max(20_000).nullish(),
    evidenceId: z.uuid().nullish(),
  })
  .strict();

export const UpdateResilienceTestSchema = patchOf(ResilienceTestSchema);
