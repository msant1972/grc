import { z } from 'zod';
import { REASONING_EFFORTS } from './openrouter';

export const UpdateAiSettingsSchema = z
  .object({
    enabled: z.boolean(),
    /** Omitido = mantém a chave atual; null = remove. */
    apiKey: z.string().trim().min(16).max(500).nullable(),
    model: z
      .string()
      .trim()
      .regex(/^[\w.-]+\/[\w.:+-]+$/, 'Identificador de modelo inválido (ex.: anthropic/claude-sonnet-4.5)')
      .max(200),
    reasoningEnabled: z.boolean(),
    reasoningEffort: z.enum(REASONING_EFFORTS),
    maxOutputTokens: z.number().int().min(256).max(128_000),
    temperature: z.number().min(0).max(2).nullable(),
  })
  .partial()
  .strict();

export const PolicyAiSchema = z
  .object({
    versionId: z.uuid().optional(),
    templateId: z.uuid().optional(),
    frameworkCodes: z.array(z.string().trim().min(1).max(50)).max(10).optional(),
    instructions: z.string().trim().max(4000).optional(),
  })
  .strict();

export const LogsQuerySchema = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    organizationId: z.uuid().optional(),
    status: z.enum(['OK', 'ERROR']).optional(),
    kind: z.enum(['POLICY_ANALYSIS', 'POLICY_DRAFT', 'TEST']).optional(),
    q: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(10).max(200).default(50),
  })
  .strict();
