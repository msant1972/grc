import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import {
  aiRequests,
  frameworks,
  platformAiSettings,
  policyTemplates,
  policyVersions,
} from '../../db/generated/schema';
import { GovernanceService } from '../governance/governance.service';
import type { PolicyAiSchema } from './ai.schemas';

type Kind = 'POLICY_ANALYSIS' | 'POLICY_DRAFT';

const LIST_COLUMNS = {
  id: aiRequests.id,
  kind: aiRequests.kind,
  status: aiRequests.status,
  model: aiRequests.model,
  reasoningEffort: aiRequests.reasoningEffort,
  promptTokens: aiRequests.promptTokens,
  completionTokens: aiRequests.completionTokens,
  costUsd: aiRequests.costUsd,
  error: aiRequests.error,
  appliedVersionId: aiRequests.appliedVersionId,
  createdAt: aiRequests.createdAt,
  finishedAt: aiRequests.finishedAt,
};

/** Pedidos de IA sobre políticas da entidade: criação em fila, consulta e aplicação do rascunho gerado. */
@Injectable()
export class AiService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    private readonly gov: GovernanceService,
  ) {}

  async status() {
    const [s] = await this.ctx.db.select().from(platformAiSettings).where(eq(platformAiSettings.id, 1));
    return { enabled: !!s && s.enabled && !!s.apiKeyEnc && !!s.model };
  }

  async enqueue(orgId: string, policyId: string, kind: Kind, input: z.infer<typeof PolicyAiSchema>) {
    const policy = await this.gov.assertCanAuthor(orgId, policyId);
    if (!(await this.status()).enabled)
      throw new ConflictException('A integração de IA não está ativa. Peça ao administrador da plataforma.');
    if (input.versionId) {
      const [v] = await this.ctx.db
        .select({ id: policyVersions.id })
        .from(policyVersions)
        .where(and(eq(policyVersions.id, input.versionId), eq(policyVersions.policyId, policyId)));
      if (!v) throw new NotFoundException('Versão não encontrada');
    }
    if (input.frameworkCodes?.length) {
      const found = await this.ctx.db
        .select({ id: frameworks.id })
        .from(frameworks)
        .where(inArray(frameworks.code, input.frameworkCodes));
      if (found.length !== new Set(input.frameworkCodes).size)
        throw new NotFoundException('Referencial não encontrado');
    }
    // Rascunhos usam o prompt do template indicado ou, por omissão, o da própria política.
    const templateId = kind === 'POLICY_DRAFT' ? (input.templateId ?? policy.templateId ?? null) : null;
    if (input.templateId) {
      const [t] = await this.ctx.db
        .select({ id: policyTemplates.id })
        .from(policyTemplates)
        .where(eq(policyTemplates.id, input.templateId));
      if (!t) throw new NotFoundException('Template não encontrado');
    }
    const [open] = await this.ctx.db
      .select({ id: aiRequests.id })
      .from(aiRequests)
      .where(
        and(
          eq(aiRequests.policyId, policyId),
          eq(aiRequests.kind, kind),
          inArray(aiRequests.status, ['QUEUED', 'RUNNING']),
        ),
      );
    if (open) throw new ConflictException('Já existe um pedido igual em curso para esta política.');

    const [row] = await this.ctx.db
      .insert(aiRequests)
      .values({
        organizationId: orgId,
        kind,
        policyId,
        policyVersionId: input.versionId ?? null,
        templateId,
        input: { frameworkCodes: input.frameworkCodes ?? [], instructions: input.instructions ?? '' },
        requestedBy: this.ctx.user.id,
      })
      .returning(LIST_COLUMNS);
    await this.ctx.db.execute(sql`SELECT pg_notify('ai_requests', ${row!.id})`);
    await this.audit.record({
      action: kind === 'POLICY_ANALYSIS' ? 'AI_POLICY_ANALYSIS' : 'AI_POLICY_DRAFT',
      entityType: 'ai_request',
      entityId: row!.id,
      after: { policyId, frameworkCodes: input.frameworkCodes ?? [], versionId: input.versionId ?? null },
    });
    return row;
  }

  /** Geração a partir de um template (criada ao instanciar a política): a versão 1.0 em rascunho é criada pelo worker. */
  async enqueueTemplateDraft(orgId: string, policyId: string, templateId: string, instructions?: string) {
    const [row] = await this.ctx.db
      .insert(aiRequests)
      .values({
        organizationId: orgId,
        kind: 'POLICY_DRAFT',
        policyId,
        templateId,
        autoApply: true,
        input: { frameworkCodes: [], instructions: instructions ?? '' },
        requestedBy: this.ctx.user.id,
      })
      .returning(LIST_COLUMNS);
    await this.ctx.db.execute(sql`SELECT pg_notify('ai_requests', ${row!.id})`);
    await this.audit.record({
      action: 'AI_POLICY_DRAFT',
      entityType: 'ai_request',
      entityId: row!.id,
      after: { policyId, templateId },
    });
    return row;
  }

  async list(orgId: string, policyId: string) {
    await this.gov.assertCanAuthor(orgId, policyId);
    return this.ctx.db
      .select(LIST_COLUMNS)
      .from(aiRequests)
      .where(and(eq(aiRequests.policyId, policyId), eq(aiRequests.organizationId, orgId)))
      .orderBy(desc(aiRequests.createdAt))
      .limit(20);
  }

  async get(orgId: string, policyId: string, rid: string) {
    await this.gov.assertCanAuthor(orgId, policyId);
    return this.load(orgId, policyId, rid);
  }

  private async load(orgId: string, policyId: string, rid: string) {
    const [r] = await this.ctx.db
      .select()
      .from(aiRequests)
      .where(
        and(eq(aiRequests.id, rid), eq(aiRequests.policyId, policyId), eq(aiRequests.organizationId, orgId)),
      );
    if (!r) throw new NotFoundException('Pedido não encontrado');
    return r;
  }

  /** Cria ou atualiza o rascunho da política com o texto gerado; continua a exigir revisão e aprovação. */
  async apply(orgId: string, policyId: string, rid: string) {
    await this.gov.assertCanAuthor(orgId, policyId);
    const r = await this.load(orgId, policyId, rid);
    if (r.kind !== 'POLICY_DRAFT' || r.status !== 'DONE' || !r.resultMarkdown)
      throw new ConflictException('Só é possível usar um rascunho gerado com sucesso.');
    if (r.appliedVersionId) throw new ConflictException('Este rascunho já foi utilizado.');
    const open = await this.ctx.db
      .select({
        id: policyVersions.id,
        status: policyVersions.status,
        versionNumber: policyVersions.versionNumber,
      })
      .from(policyVersions)
      .where(
        and(
          eq(policyVersions.policyId, policyId),
          inArray(policyVersions.status, ['DRAFT', 'IN_REVIEW', 'APPROVED']),
        ),
      );
    const blocking = open.find((v) => v.status !== 'DRAFT');
    if (blocking)
      throw new ConflictException(
        `A versão ${blocking.versionNumber} está ${blocking.status === 'IN_REVIEW' ? 'em revisão' : 'aprovada por publicar'}. Devolva-a a rascunho ou publique-a antes de usar o texto gerado.`,
      );
    const draft = open[0];
    const input = {
      contentMarkdown: r.resultMarkdown,
      changeSummary: `Gerado com IA (${r.model ?? 'modelo desconhecido'}); requer revisão humana`,
    };
    const version = draft
      ? await this.gov.updateVersion(orgId, draft.id, input)
      : await this.gov.createVersion(orgId, policyId, input);
    await this.ctx.db.update(aiRequests).set({ appliedVersionId: version!.id }).where(eq(aiRequests.id, rid));
    await this.audit.record({
      action: 'AI_DRAFT_APPLIED',
      entityType: 'ai_request',
      entityId: rid,
      after: { policyId, versionId: version!.id },
    });
    return version;
  }
}
