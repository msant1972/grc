import { z } from 'zod';
import { SIZE_INDEPENDENT_BASES } from './nis2-scoping';

const money = z.number().min(0).max(1e13);

export const ScopingSchema = z
  .object({
    annex: z.enum(['ANNEX_I', 'ANNEX_II', 'NONE']),
    sector: z.string().trim().max(100).nullish(),
    subsector: z.string().trim().max(100).nullish(),
    entityType: z.string().trim().max(100).nullish(),
    sizeIndependentBasis: z.enum(SIZE_INDEPENDENT_BASES).nullish(),
    /** Dados próprios da entidade (não consolidados). */
    employees: z.number().int().min(0).max(10_000_000).nullish(),
    annualTurnoverEur: money.nullish(),
    balanceSheetEur: money.nullish(),
    /** Efeito de grupo (Rec. 2003/361/CE): por omissão usa os totais da árvore. */
    groupEffect: z.boolean().default(true),
    independenceJustification: z.string().trim().max(5000).nullish(),
  })
  .strict()
  .refine((v) => v.groupEffect || (v.independenceJustification?.length ?? 0) >= 20, {
    message: 'Sem efeito de grupo é obrigatória a justificação do grau de independência (≥ 20 caracteres)',
    path: ['independenceJustification'],
  });

export const AuthorityQualificationSchema = z
  .object({
    qualification: z.enum(['ESSENTIAL', 'IMPORTANT', 'OUT_OF_SCOPE']),
    decidedAt: z.iso.date(),
  })
  .strict();

export const CreateAssessmentSchema = z
  .object({
    framework: z.string().trim().min(1).max(50),
    title: z.string().trim().min(3).max(255),
    targetMaturity: z.number().int().min(1).max(5).default(3),
  })
  .strict();

export const AnswersSchema = z
  .object({
    /** Respostas ao questionário guiado (id da pergunta -> nível 0–5); pré-preenchem os controlos da pergunta. */
    answers: z.record(z.string().max(50), z.number().int().min(0).max(5)).optional(),
    /** Respostas por controlo (id do framework_control -> nível), que prevalecem sobre o questionário. */
    responses: z
      .array(
        z
          .object({
            controlId: z.uuid(),
            currentMaturity: z.number().int().min(0).max(5),
            notes: z.string().max(5000).nullish(),
          })
          .strict(),
      )
      .max(500)
      .optional(),
  })
  .strict();

export const TaskQuerySchema = z
  .object({
    wave: z.enum(['WAVE_1_30D', 'WAVE_2_90D', 'WAVE_3_180D']).optional(),
    status: z.enum(['TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE']).optional(),
  })
  .strict();

export const UpdateTaskSchema = z
  .object({
    status: z.enum(['TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE']).optional(),
    assigneeId: z.uuid().nullish(),
    dueDate: z.iso.date().nullish(),
  })
  .strict();
