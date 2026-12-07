import { z } from 'zod';
import { patchOf } from '../../common/util/zod';
import { QUERY_KEYS } from './engine';

export const TEMPLATE_CODES = [
  'BOARD_QUARTERLY',
  'FRAMEWORK_STATUS',
  'GROUP_CONSOLIDATED',
  'NIS2_ANNUAL',
  'SOC2_READINESS',
  'ROPA_EXPORT',
  'PRIVACY_STATUS',
  'MANAGEMENT_REVIEW',
  'VENDOR_RISK',
  'EXTERNAL_RATING',
  'RANSOMWARE_SUSCEPTIBILITY',
  'DASHBOARD_SNAPSHOT',
] as const;
export type TemplateCode = (typeof TEMPLATE_CODES)[number];

export const OUTPUT_FORMATS = ['PDF', 'CSV', 'JSON'] as const;
export const SCHEDULES = ['WEEKLY', 'MONTHLY', 'QUARTERLY', 'ANNUAL'] as const;

const FrameworkCode = z.string().trim().min(2).max(50);

export const ReportParametersSchema = z
  .object({
    frameworkCode: FrameworkCode.optional(),
    view: z.enum(['entity', 'group']).optional(),
  })
  .strict();

export const ReportDefinitionSchema = z
  .object({
    templateCode: z.enum(TEMPLATE_CODES),
    name: z.string().trim().min(3).max(150),
    parameters: ReportParametersSchema.default({}),
    outputFormat: z.enum(OUTPUT_FORMATS).default('PDF'),
    schedule: z.enum(SCHEDULES).nullable().default(null),
    recipients: z.array(z.uuid()).max(50).default([]),
    isActive: z.boolean().default(true),
  })
  .strict();
export const UpdateReportDefinitionSchema = patchOf(ReportDefinitionSchema.omit({ templateCode: true }));

export const DashboardSnapshotSchema = z
  .object({
    view: z.enum(['entity', 'group']).default('entity'),
    frameworkCode: FrameworkCode.optional(),
  })
  .strict();

export const HistoryQuerySchema = z
  .object({
    framework: FrameworkCode,
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    domains: z.coerce.boolean().default(false),
  })
  .strict();

export const HEATMAP_VIEWS = [
  'domain-entity',
  'control-status',
  'framework-entity',
  'coverage',
  'domain-time',
] as const;
export const HeatmapQuerySchema = z
  .object({
    framework: FrameworkCode.optional(),
    nis2: z.enum(['ESSENTIAL', 'IMPORTANT', 'OUT_OF_SCOPE']).optional(),
    tsc: z.string().trim().max(40).optional(),
    asOf: z.iso.date().optional(),
    months: z.coerce.number().int().min(3).max(24).default(12),
  })
  .strict();

export const ProfileQuerySchema = z
  .object({
    framework: FrameworkCode,
    mode: z.enum(['compliance', 'maturity']).default('compliance'),
  })
  .strict();

export const KpiDefinitionSchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^[A-Z][A-Z0-9_]{2,49}$/, 'Código em maiúsculas (A–Z, 0–9, _)'),
    name: z.string().trim().min(3).max(255),
    kind: z.enum(['KPI', 'KRI']),
    queryKey: z.enum(QUERY_KEYS),
    unit: z.enum(['percent', 'count', 'hours', 'rating', 'score10']),
    greenThreshold: z.number().nullable().default(null),
    redThreshold: z.number().nullable().default(null),
    higherIsBetter: z.boolean().default(true),
    description: z.string().trim().max(2000).nullable().default(null),
    isActive: z.boolean().default(true),
  })
  .strict();
export const UpdateKpiDefinitionSchema = patchOf(KpiDefinitionSchema.omit({ code: true }));

export const KpiQuerySchema = z
  .object({ months: z.coerce.number().int().min(1).max(24).default(12) })
  .strict();

export const OrgSettingsSchema = z
  .object({
    complianceTarget: z.number().min(0).max(100).optional(),
    lossToleranceEur: z.number().min(0).max(1e13).nullable().optional(),
  })
  .strict();
