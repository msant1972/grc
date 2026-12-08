import { z } from 'zod';

const scope = z.enum(['MANDATORY_GROUP', 'RECOMMENDED_GROUP', 'LOCAL']);

/** Edição de um template pelo super-admin. */
export const UpdateTemplateSchema = z
  .object({
    name: z.string().trim().min(3).max(255),
    domain: z.string().trim().min(3).max(200),
    domainOrder: z.number().int().min(0).max(99),
    scopeDescription: z.string().trim().min(10).max(4000),
    coveredControls: z.array(z.string().trim().min(2).max(500)).max(40),
    generationPrompt: z.string().trim().min(50).max(30_000),
    reviewCycleMonths: z.number().int().min(1).max(60),
    suggestedScope: scope,
    isActive: z.boolean(),
  })
  .partial()
  .strict();

export const ControlIdsSchema = z.object({ controlIds: z.array(z.uuid()).max(500) }).strict();

export const FromTemplateSchema = z
  .object({
    templateId: z.uuid(),
    code: z.string().trim().min(2).max(50).optional(),
    scope: scope.optional(),
    generate: z.boolean().default(true),
    instructions: z.string().trim().max(4000).optional(),
  })
  .strict();

/** Campos do formulário multipart da importação de uma política já escrita. */
export const ImportFieldsSchema = z
  .object({
    code: z.string().trim().min(2).max(50),
    title: z.string().trim().min(3).max(255),
    scope: scope.default('LOCAL'),
    reviewCycleMonths: z.coerce.number().int().min(1).max(60).default(12),
  })
  .strict();
