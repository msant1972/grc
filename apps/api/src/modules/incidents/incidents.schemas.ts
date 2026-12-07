import { z } from 'zod';

const severity = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

export const CreateIncidentSchema = z
  .object({
    title: z.string().trim().min(3).max(255),
    description: z.string().trim().min(3).max(20000),
    severity,
    detectedAt: z.iso.datetime({ offset: true }),
    awareAt: z.iso.datetime({ offset: true }).nullish(),
    isPersonalDataBreach: z.boolean().default(false),
  })
  .strict();

export const TriageSchema = z
  .object({
    severity: severity.optional(),
    awareAt: z.iso.datetime({ offset: true }).nullish(),
    /** NIS2 Art. 23.º, n.º 3: causou ou é suscetível de causar. */
    criteria: z
      .object({
        severeDisruption: z.boolean(),
        financialLoss: z.boolean(),
        considerableDamage: z.boolean(),
        notes: z.string().max(5000).nullish(),
      })
      .strict()
      .optional(),
    maliciousSuspected: z.boolean().nullish(),
    crossBorderImpact: z.boolean().nullish(),
    /** Art. 44.º do DL 125/2025: utilizadores afetados, zona afetada, estimativa de recuperação, relatórios semanais. */
    affectedUsers: z.number().int().min(0).nullish(),
    geographicScope: z.string().trim().max(2000).nullish(),
    recoveryEstimate: z.string().trim().max(2000).nullish(),
    weeklyReportsRequestedAt: z.iso.datetime({ offset: true }).nullish(),
    isPersonalDataBreach: z.boolean().optional(),
    gdprRiskLevel: z.enum(['UNLIKELY', 'RISK', 'HIGH_RISK']).nullish(),
    gdprRole: z.enum(['CONTROLLER', 'PROCESSOR']).optional(),
    /** DORA: classificação como incidente de caráter severo relacionado com as TIC (só entidades financeiras). */
    doraMajor: z.boolean().optional(),
    doraClassifiedAt: z.iso.datetime({ offset: true }).optional(),
    doraCriteria: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const UpdateIncidentSchema = z
  .object({
    title: z.string().trim().min(3).max(255),
    description: z.string().trim().min(3).max(20000),
    status: z.enum(['OPEN', 'CONTAINED', 'RESOLVED', 'CLOSED']),
    impactEndedAt: z.iso.datetime({ offset: true }).nullable(),
  })
  .partial()
  .strict();

export const SubmissionSchema = z
  .object({
    payload: z.record(z.string(), z.unknown()).default({}),
    externalReference: z.string().trim().max(100).nullish(),
    delayJustification: z.string().trim().max(5000).nullish(),
    submittedAt: z.iso.datetime({ offset: true }).optional(),
  })
  .strict();

export const DelayNoticeSchema = z
  .object({
    stage: z.enum(['DORA_INITIAL', 'DORA_INTERMEDIATE', 'DORA_FINAL']),
    reason: z.string().trim().min(3).max(5000),
    informedAt: z.iso.datetime({ offset: true }).optional(),
    externalReference: z.string().trim().max(100).nullish(),
    expectedSubmissionAt: z.iso.datetime({ offset: true }).nullish(),
  })
  .strict();

export const TimelineSchema = z
  .object({
    entryType: z.enum(['NOTE', 'CONTAINMENT', 'IOC']),
    content: z.string().trim().min(1).max(10000),
  })
  .strict();

export const IncidentQuerySchema = z
  .object({
    status: z.enum(['OPEN', 'CONTAINED', 'RESOLVED', 'CLOSED']).optional(),
    scope: z.enum(['entity', 'subtree']).optional(),
  })
  .strict();

export const STAGES = [
  'EARLY_WARNING',
  'NOTIFICATION',
  'INTERMEDIATE_REPORT',
  'PROGRESS_REPORT',
  'END_OF_IMPACT',
  'FINAL_REPORT',
  'SA_NOTIFICATION',
  'SA_SUPPLEMENT',
  'DATA_SUBJECT_COMMUNICATION',
  'DORA_INITIAL',
  'DORA_INTERMEDIATE',
  'DORA_FINAL',
] as const;
