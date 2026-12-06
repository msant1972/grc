import { z } from 'zod';
import { patchOf } from '../../common/util/zod';
import { ART35_3_CRITERIA, WP248_CRITERIA } from './dpia-screening';

const date = z.iso.date();
const strList = z.array(z.string().trim().min(1).max(255)).max(50);
const criteria = [...Object.keys(WP248_CRITERIA), ...Object.keys(ART35_3_CRITERIA)] as [string, ...string[]];

export const ScreeningSchema = z.partialRecord(z.enum(criteria), z.boolean());

export const ProcessingActivitySchema = z
  .object({
    name: z.string().trim().min(3).max(255),
    role: z.enum(['CONTROLLER', 'JOINT_CONTROLLER', 'PROCESSOR']),
    purposes: z.string().trim().min(3).max(5000),
    lawfulBasis: z.enum([
      'CONSENT',
      'CONTRACT',
      'LEGAL_OBLIGATION',
      'VITAL_INTERESTS',
      'PUBLIC_TASK',
      'LEGITIMATE_INTERESTS',
    ]),
    dataSubjectCategories: strList.min(1),
    personalDataCategories: strList.min(1),
    specialCategories: z.boolean().default(false),
    recipients: strList.nullish(),
    internationalTransfers: z
      .array(
        z
          .object({
            country: z.string().trim().min(2).max(100),
            safeguard: z.enum(['ADEQUACY', 'SCC', 'BCR', 'DEROGATION', 'OTHER']),
            notes: z.string().max(1000).nullish(),
          })
          .strict(),
      )
      .max(30)
      .nullish(),
    retentionPeriod: z.string().trim().min(2).max(1000),
    securityMeasuresSummary: z.string().trim().max(5000).nullish(),
    dataSource: z.string().trim().max(2000).nullish(),
    businessProcessId: z.uuid().nullish(),
    ownerUserId: z.uuid().nullish(),
    nextReviewDate: date.nullish(),
    dpiaScreening: ScreeningSchema.default({}),
  })
  .strict();

export const UpdateProcessingActivitySchema = patchOf(ProcessingActivitySchema);

export const ActivityVendorsSchema = z
  .object({
    vendors: z
      .array(z.object({ vendorId: z.uuid(), dpaSigned: z.boolean().default(false) }).strict())
      .max(100),
  })
  .strict();

export const ActivityControlsSchema = z
  .object({ organizationControlIds: z.array(z.uuid()).max(200) })
  .strict();

const riskItem = z
  .object({
    risk: z.string().trim().min(3).max(1000),
    likelihood: z.enum(['LOW', 'MEDIUM', 'HIGH']),
    severity: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  })
  .strict();

export const DpiaSchema = z
  .object({
    processingActivityId: z.uuid(),
    title: z.string().trim().min(3).max(255),
    necessityAssessment: z.string().trim().min(3).max(20_000),
    risksToRights: z.array(riskItem).max(50),
    mitigationMeasures: z.string().trim().min(3).max(20_000),
    residualRisk: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  })
  .strict();

export const UpdateDpiaSchema = DpiaSchema.omit({ processingActivityId: true }).partial().strict();
export const DpoOpinionSchema = z.object({ opinion: z.string().trim().min(3).max(20_000) }).strict();

export const DsrSchema = z
  .object({
    requestType: z.enum([
      'ACCESS',
      'RECTIFICATION',
      'ERASURE',
      'RESTRICTION',
      'PORTABILITY',
      'OBJECTION',
      'AUTOMATED_DECISION',
    ]),
    requesterReference: z.string().trim().min(2).max(255),
    requesterDetails: z
      .object({
        name: z.string().trim().max(255).nullish(),
        email: z.email().nullish(),
        phone: z.string().trim().max(50).nullish(),
        address: z.string().trim().max(1000).nullish(),
        notes: z.string().trim().max(5000).nullish(),
      })
      .strict()
      .default({}),
    receivedAt: z.iso.datetime({ offset: true }),
    assigneeId: z.uuid().nullish(),
  })
  .strict();

export const DsrUpdateSchema = z
  .object({
    status: z.enum(['RECEIVED', 'VERIFYING', 'IN_PROGRESS', 'COMPLETED', 'REJECTED']),
    identityVerified: z.literal(true),
    responseSummary: z.string().trim().max(20_000),
    assigneeId: z.uuid().nullable(),
  })
  .partial()
  .strict();

export const DsrExtendSchema = z
  .object({ months: z.union([z.literal(1), z.literal(2)]), reason: z.string().trim().min(10).max(5000) })
  .strict();
