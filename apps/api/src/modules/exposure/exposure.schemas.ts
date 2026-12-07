import { z } from 'zod';
import { patchOf } from '../../common/util/zod';
import { FACTORS, SEVERITIES } from './rating';

const HOST = /^(?=.{1,253}$)(?!-)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/i;
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

export const AssetSchema = z
  .object({
    assetType: z.enum(['DOMAIN', 'SUBDOMAIN', 'IP', 'WEB_APP']),
    value: z.string().trim().toLowerCase().min(3).max(255),
    vendorId: z.uuid().nullable().default(null),
    notes: z.string().trim().max(2000).nullable().default(null),
    activeScanAuthorized: z.boolean().default(false),
    authorizationEvidenceId: z.uuid().nullable().default(null),
    isActive: z.boolean().default(true),
  })
  .strict()
  .superRefine((v, ctx) => {
    const ok =
      v.assetType === 'IP'
        ? IPV4.test(v.value) || /^[0-9a-f:]{3,39}$/i.test(v.value)
        : v.assetType === 'WEB_APP'
          ? (() => {
              try {
                const u = new URL(v.value.includes('://') ? v.value : `https://${v.value}`);
                return (u.protocol === 'https:' || u.protocol === 'http:') && HOST.test(u.hostname);
              } catch {
                return false;
              }
            })()
          : HOST.test(v.value);
    if (!ok)
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'Valor inválido para o tipo de ativo' });
    if (v.activeScanAuthorized && !v.authorizationEvidenceId)
      ctx.addIssue({
        code: 'custom',
        path: ['authorizationEvidenceId'],
        message: 'Varrimentos ativos exigem a autorização escrita registada como evidência',
      });
  });

export const UpdateAssetSchema = patchOf(
  z
    .object({
      notes: z.string().trim().max(2000).nullable().default(null),
      activeScanAuthorized: z.boolean().default(false),
      authorizationEvidenceId: z.uuid().nullable().default(null),
      isActive: z.boolean().default(true),
    })
    .strict(),
);

export const AssetQuerySchema = z
  .object({ vendorId: z.uuid().optional(), includeVendors: z.stringbool().default(false) })
  .strict();

export const FindingQuerySchema = z
  .object({
    status: z.enum(['OPEN', 'ACCEPTED', 'RESOLVED', 'FALSE_POSITIVE', 'ALL']).default('OPEN'),
    severity: z.enum(SEVERITIES).optional(),
    factor: z.enum(FACTORS).optional(),
    assetId: z.uuid().optional(),
    vendorId: z.uuid().optional(),
    source: z.string().trim().max(50).optional(),
  })
  .strict();

export const UpdateFindingSchema = z
  .object({
    status: z.enum(['OPEN', 'ACCEPTED', 'RESOLVED', 'FALSE_POSITIVE']),
    reason: z.string().trim().max(2000).nullable().default(null),
  })
  .strict()
  .refine((v) => !['ACCEPTED', 'FALSE_POSITIVE'].includes(v.status) || (v.reason?.length ?? 0) >= 5, {
    message: 'Justifique a aceitação ou o falso positivo',
    path: ['reason'],
  });

export const RatingQuerySchema = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    vendorId: z.uuid().optional(),
  })
  .strict();

export const ConnectorSchema = z
  .object({
    name: z.string().trim().min(3).max(150),
    sourceCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_]{2,50}$/, 'Código em maiúsculas (A–Z, 0–9, _)')
      .refine((s) => s !== 'INTERNAL_PASSIVE', 'Código reservado'),
    defaultFactor: z.enum(FACTORS).nullable().default(null),
    expiresInDays: z.number().int().min(1).max(730).default(365),
  })
  .strict();
export const UpdateConnectorSchema = patchOf(
  z
    .object({
      name: z.string().trim().min(3).max(150),
      defaultFactor: z.enum(FACTORS).nullable().default(null),
      isActive: z.boolean().default(true),
    })
    .strict(),
);

const WebhookFinding = z
  .object({
    factor: z.enum(FACTORS).optional(),
    severity: z.enum(SEVERITIES),
    checkCode: z
      .string()
      .trim()
      .regex(/^[A-Z0-9_.:-]{2,100}$/i),
    title: z.string().trim().min(3).max(255),
    fingerprint: z.string().trim().max(200).optional(),
    asset: z.string().trim().toLowerCase().max(255).optional(),
    details: z.record(z.string(), z.unknown()).optional(),
    recommendation: z.string().trim().max(4000).optional(),
    controlCode: z.string().trim().max(30).optional(),
    resolved: z.boolean().optional(),
  })
  .strict();

export const FindingsWebhookSchema = z.preprocess(
  (v) => v ?? {},
  z.object({ findings: z.array(WebhookFinding).min(1).max(500) }).strict(),
);
