import { z } from 'zod';
import { patchOf } from '../../common/util/zod';
import { CONTRACT_CLAUSES, QUESTIONNAIRE } from './vendor-tiering';

export const DORA_SERVICE_TYPES = [
  'CLOUD_IAAS',
  'CLOUD_PAAS',
  'CLOUD_SAAS',
  'DATA_CENTRE_HOSTING',
  'SOFTWARE_LICENCE',
  'NETWORK_TELECOM',
  'SECURITY_SERVICES',
  'PAYMENT_PROCESSING',
  'DATA_ANALYTICS',
  'MANAGED_SERVICES',
  'OTHER',
] as const;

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
    // DORA (só entidades financeiras): registo de informação do art. 28.º, n.º 3
    doraIctProvider: z.boolean().default(false),
    doraServiceType: z.enum(DORA_SERVICE_TYPES).nullish(),
    doraSupportsCriticalFunction: z.boolean().default(false),
    doraSupportedFunction: z.string().trim().max(255).nullish(),
    doraProviderLei: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{18}[0-9]{2}$/, 'LEI inválido (20 carateres)')
      .nullish(),
    doraProviderCountry: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, 'País ISO 3166-1 alfa-2')
      .nullish(),
    doraDataLocation: z.string().trim().max(255).nullish(),
    doraContractReference: z.string().trim().max(100).nullish(),
    doraContractStart: z.iso.date().nullish(),
    doraContractEnd: z.iso.date().nullish(),
    doraIntragroup: z.boolean().default(false),
    doraSubstitutability: z.enum(['EASY', 'DIFFICULT', 'IMPOSSIBLE']).nullish(),
    doraExitPlanTestedAt: z.iso.date().nullish(),
  })
  .strict();

export const SubcontractorSchema = z
  .object({
    name: z.string().trim().min(2).max(255),
    serviceDescription: z.string().trim().min(2).max(500),
    country: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/)
      .nullish(),
    lei: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{18}[0-9]{2}$/, 'LEI inválido (20 carateres)')
      .nullish(),
    supportsCriticalFunction: z.boolean().default(false),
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
