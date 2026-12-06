import { z } from 'zod';
import { patchOf } from '../../common/util/zod';
import { CONTRACT_CLAUSES, QUESTIONNAIRE } from './vendor-tiering';

const dim = z.number().int().min(1).max(5);
const clauseKeys = CONTRACT_CLAUSES.map((c) => c.key) as [string, ...string[]];
const questionKeys = QUESTIONNAIRE.map((q) => q.key) as [string, ...string[]];

export const ClauseStatusSchema = z.partialRecord(
  z.enum(clauseKeys),
  z
    .object({
      present: z.boolean(),
      hours: z.number().int().min(0).max(8760).nullish(),
      notes: z.string().trim().max(2000).nullish(),
    })
    .strict(),
);

export const VendorSchema = z
  .object({
    name: z.string().trim().min(2).max(255),
    serviceCategory: z.string().trim().min(2).max(100),
    dataAccessLevel: dim,
    operationalDependency: dim,
    networkAccess: dim,
    processesPersonalData: z.boolean().default(false),
    isGroupShared: z.boolean().default(false),
    businessProcessId: z.uuid().nullish(),
    contactEmail: z.email().max(255).nullish(),
    ownerUserId: z.uuid().nullish(),
    status: z.enum(['ONBOARDING', 'ACTIVE', 'UNDER_REVIEW', 'OFFBOARDED']).default('ONBOARDING'),
    contractClausesStatus: ClauseStatusSchema.default({}),
  })
  .strict();

export const UpdateVendorSchema = patchOf(VendorSchema);

export const VendorQuerySchema = z
  .object({ tier: z.enum(['TIER_1_CRITICAL', 'TIER_2_HIGH', 'TIER_3_STANDARD']).optional() })
  .strict();

export const AssessmentSchema = z
  .object({
    questionnaireName: z.string().trim().min(2).max(255).default('Questionário base de segurança'),
    responses: z.partialRecord(z.enum(questionKeys), z.enum(['YES', 'PARTIAL', 'NO', 'NA'])),
    notes: z.string().trim().max(10_000).nullish(),
    complete: z.boolean().default(false),
  })
  .strict();

export const UpdateAssessmentSchema = patchOf(AssessmentSchema);

export const AssuranceReportSchema = z
  .object({
    reportType: z.enum([
      'SOC2_TYPE_I',
      'SOC2_TYPE_II',
      'ISO27001_CERTIFICATE',
      'ISO27701_CERTIFICATE',
      'PENTEST',
      'OTHER',
    ]),
    issuer: z.string().trim().max(255).nullish(),
    periodStart: z.iso.date().nullish(),
    periodEnd: z.iso.date().nullish(),
    validUntil: z.iso.date().nullish(),
    opinion: z.enum(['UNQUALIFIED', 'QUALIFIED', 'ADVERSE', 'DISCLAIMER', 'NOT_APPLICABLE']).nullish(),
    exceptionsNoted: z.string().trim().max(20_000).nullish(),
    /** Complementary User Entity Controls: controlos que o cliente tem de operar. */
    cuecs: z
      .array(
        z
          .object({
            description: z.string().trim().min(3).max(2000),
            organizationControlId: z.uuid().nullish(),
            implemented: z.boolean().default(false),
          })
          .strict(),
      )
      .max(100)
      .default([]),
  })
  .strict();

export const UpdateAssuranceReportSchema = patchOf(AssuranceReportSchema);
