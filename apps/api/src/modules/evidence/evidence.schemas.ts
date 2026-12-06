import { z } from 'zod';
import { patchOf } from '../../common/util/zod';

const date = z.iso.date();
const uuidList = z
  .string()
  .trim()
  .max(20_000)
  .transform((s) => (s ? s.split(/[,\s]+/).filter(Boolean) : []))
  .pipe(z.array(z.uuid()).max(200));

/** Campos do formulário multipart (chegam como texto). */
export const UploadFieldsSchema = z
  .object({
    title: z.string().trim().min(2).max(255),
    description: z.string().trim().max(5000).optional(),
    validFrom: date.optional(),
    validUntil: date.optional(),
    organizationControlIds: uuidList.optional(),
  })
  .strict();

export const EvidenceQuerySchema = z
  .object({
    status: z.enum(['VALID', 'EXPIRING_SOON', 'EXPIRED', 'REJECTED']).optional(),
    sourceType: z.enum(['MANUAL_UPLOAD', 'API_WEBHOOK', 'SYSTEM_GENERATED']).optional(),
    organizationControlId: z.uuid().optional(),
    q: z.string().trim().max(100).optional(),
  })
  .strict();

export const UpdateEvidenceSchema = z
  .object({
    title: z.string().trim().min(2).max(255).optional(),
    description: z.string().trim().max(5000).nullish(),
    validFrom: date.optional(),
    validUntil: date.nullish(),
  })
  .strict();

export const RejectEvidenceSchema = z.object({ reason: z.string().trim().min(5).max(2000) }).strict();

export const LinkControlSchema = z.object({ organizationControlId: z.uuid() }).strict();

export const CollectorSchema = z
  .object({
    name: z.string().trim().min(2).max(150),
    organizationControlId: z.uuid(),
    validityDays: z.number().int().min(1).max(730).default(30),
    /** Prazo de rotação obrigatória do token (dias). */
    expiresInDays: z.number().int().min(1).max(365).default(365),
  })
  .strict();

export const UpdateCollectorSchema = patchOf(
  z.object({
    name: z.string().trim().min(2).max(150),
    validityDays: z.number().int().min(1).max(730),
    isActive: z.boolean(),
  }),
);

/** O corpo pode faltar (envio só com ficheiro, ou pedido sem autenticação, que deve receber 401 e não 400). */
export const WebhookBodySchema = z.preprocess(
  (v) => v ?? {},
  z
    .object({
      title: z.string().trim().min(2).max(255).optional(),
      /** Conteúdo JSON a guardar como evidência (alternativa a enviar um ficheiro multipart). */
      data: z.unknown().optional(),
    })
    .passthrough(),
);
