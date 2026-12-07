import { z } from 'zod';
import { patchOf } from '../../common/util/zod';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida (AAAA-MM-DD)');
const markdown = z.string().trim().min(10).max(200_000);

export const PolicySchema = z
  .object({
    code: z.string().trim().min(2).max(50),
    title: z.string().trim().min(3).max(255),
    scope: z.enum(['MANDATORY_GROUP', 'RECOMMENDED_GROUP', 'LOCAL']).default('LOCAL'),
    reviewCycleMonths: z.number().int().min(1).max(60).default(12),
    contentMarkdown: markdown.optional(),
  })
  .strict();

export const UpdatePolicySchema = z
  .object({
    title: z.string().trim().min(3).max(255),
    reviewCycleMonths: z.number().int().min(1).max(60),
  })
  .partial()
  .strict();

export const VersionSchema = z
  .object({
    contentMarkdown: markdown,
    changeSummary: z.string().trim().max(2000).nullish(),
  })
  .strict();

export const AddendumSchema = z.object({ contentMarkdown: markdown }).strict();

export const CampaignSchema = z
  .object({
    /** Só membros dos órgãos de direção (formação/declaração NIS2 Art. 20.º). */
    boardOnly: z.boolean().default(false),
  })
  .strict();

export const TrainingSchema = z
  .object({
    userId: z.uuid(),
    courseName: z.string().trim().min(2).max(255),
    audience: z.enum(['BOARD', 'STAFF', 'PRIVILEGED_IT', 'DEVELOPERS']),
    completedAt: z.iso.datetime({ offset: true }).nullish(),
    validUntil: date.nullish(),
  })
  .strict();

export const UpdateTrainingSchema = TrainingSchema.omit({ userId: true }).partial().strict();

export const ReviewSchema = z
  .object({
    title: z.string().trim().min(3).max(255),
    reviewDate: date,
    inputs: z.record(z.string(), z.unknown()),
    decisions: z.string().trim().max(50_000).default(''),
    attendees: z.array(z.uuid()).max(100).default([]),
  })
  .strict();

export const UpdateReviewSchema = patchOf(ReviewSchema);

export const ObjectiveSchema = z
  .object({
    title: z.string().trim().min(3).max(255),
    kpiCode: z.string().trim().max(50).nullish(),
    targetValue: z.number().nullish(),
    currentValue: z.number().nullish(),
    ownerUserId: z.uuid().nullish(),
    dueDate: date.nullish(),
    status: z.enum(['ON_TRACK', 'AT_RISK', 'OFF_TRACK', 'ACHIEVED']).default('ON_TRACK'),
  })
  .strict();

export const UpdateObjectiveSchema = patchOf(ObjectiveSchema);

export const ContactsSchema = z
  .object({
    cyberOfficerUserId: z.uuid().nullable(),
    contactPoint: z
      .object({
        name: z.string().trim().min(2).max(255),
        email: z.email(),
        phone: z.string().trim().max(50).nullish(),
        notes: z.string().trim().max(2000).nullish(),
      })
      .strict()
      .nullable(),
    vendorNotificationHours: z.number().int().min(1).max(168),
    // Comunicação à autoridade (arts. 31.º, n.º 3, e 32.º, n.º 3 do RJC).
    cyberOfficerNotifiedAt: z.iso.date().nullish(),
    contactPointNotifiedAt: z.iso.date().nullish(),
  })
  .partial()
  .strict();
