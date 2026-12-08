import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { detectFileType } from '../../common/storage/file-type';
import {
  controlEvidences,
  evidences,
  frameworkControls,
  frameworks,
  organizationControls,
  policies,
  policyControls,
  policyTemplateControls,
  policyTemplates,
  policyVersions,
} from '../../db/generated/schema';
import { AiService } from '../ai/ai.service';
import { GovernanceService } from '../governance/governance.service';
import { IMPORT_EXTENSIONS, toMarkdown } from './document-import';
import type {
  FromTemplateSchema,
  ImportFieldsSchema,
  UpdateTemplateSchema,
} from './policy-templates.schemas';

const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

interface UploadedFile {
  originalname: string;
  buffer: Buffer;
  size: number;
}

const CONTROL_COLUMNS = {
  id: frameworkControls.id,
  controlCode: frameworkControls.controlCode,
  title: frameworkControls.title,
  frameworkCode: frameworks.code,
  frameworkName: frameworks.shortName,
};

/** Catálogo global de templates de políticas, instanciação nas entidades, importação e ligação a controlos. */
@Injectable()
export class PolicyTemplatesService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    private readonly gov: GovernanceService,
    private readonly ai: AiService,
  ) {}

  // --- Plataforma (super-admin) ---------------------------------------------------------------

  async listAll() {
    const rows = await this.ctx.db
      .select({
        id: policyTemplates.id,
        code: policyTemplates.code,
        domain: policyTemplates.domain,
        domainOrder: policyTemplates.domainOrder,
        sortOrder: policyTemplates.sortOrder,
        name: policyTemplates.name,
        scopeDescription: policyTemplates.scopeDescription,
        suggestedScope: policyTemplates.suggestedScope,
        reviewCycleMonths: policyTemplates.reviewCycleMonths,
        isActive: policyTemplates.isActive,
        updatedAt: policyTemplates.updatedAt,
        controlCount: sql<number>`(select count(*)::int from ${policyTemplateControls} c where c.template_id = ${policyTemplates.id})`,
      })
      .from(policyTemplates)
      .orderBy(asc(policyTemplates.domainOrder), asc(policyTemplates.sortOrder));
    return rows;
  }

  async getOne(id: string) {
    const [t] = await this.ctx.db.select().from(policyTemplates).where(eq(policyTemplates.id, id));
    if (!t) throw new NotFoundException('Template não encontrado');
    const controls = await this.ctx.db
      .select(CONTROL_COLUMNS)
      .from(policyTemplateControls)
      .innerJoin(frameworkControls, eq(frameworkControls.id, policyTemplateControls.controlId))
      .innerJoin(frameworks, eq(frameworks.id, frameworkControls.frameworkId))
      .where(eq(policyTemplateControls.templateId, id))
      .orderBy(asc(frameworks.code), asc(frameworkControls.sortOrder));
    return { ...t, controls };
  }

  async update(id: string, input: z.infer<typeof UpdateTemplateSchema>) {
    const before = await this.getOne(id);
    const patch: Partial<typeof policyTemplates.$inferInsert> = {
      updatedBy: this.ctx.user.id,
      updatedAt: new Date().toISOString(),
    };
    if (input.name !== undefined) patch.name = input.name;
    if (input.domain !== undefined) patch.domain = input.domain;
    if (input.domainOrder !== undefined) patch.domainOrder = input.domainOrder;
    if (input.scopeDescription !== undefined) patch.scopeDescription = input.scopeDescription;
    if (input.coveredControls !== undefined) patch.coveredControls = input.coveredControls;
    if (input.generationPrompt !== undefined) patch.generationPrompt = input.generationPrompt;
    if (input.reviewCycleMonths !== undefined) patch.reviewCycleMonths = input.reviewCycleMonths;
    if (input.suggestedScope !== undefined) patch.suggestedScope = input.suggestedScope;
    if (input.isActive !== undefined) patch.isActive = input.isActive;
    await this.ctx.db.update(policyTemplates).set(patch).where(eq(policyTemplates.id, id));
    const after = await this.getOne(id);
    const { controls: _b, ...b } = before;
    const { controls: _a, ...a } = after;
    await this.audit.record({
      action: 'POLICY_TEMPLATE_UPDATE',
      entityType: 'policy_template',
      entityId: id,
      organizationId: null,
      before: { ...b, generationPrompt: b.generationPrompt.length },
      after: { ...a, generationPrompt: a.generationPrompt.length },
    });
    return after;
  }

  async setTemplateControls(id: string, controlIds: string[]) {
    await this.getOne(id);
    const ids = [...new Set(controlIds)];
    await this.assertControlsExist(ids);
    await this.ctx.db.delete(policyTemplateControls).where(eq(policyTemplateControls.templateId, id));
    if (ids.length)
      await this.ctx.db
        .insert(policyTemplateControls)
        .values(ids.map((controlId) => ({ templateId: id, controlId })));
    await this.ctx.db
      .update(policyTemplates)
      .set({ updatedBy: this.ctx.user.id, updatedAt: new Date().toISOString() })
      .where(eq(policyTemplates.id, id));
    await this.audit.record({
      action: 'POLICY_TEMPLATE_CONTROLS',
      entityType: 'policy_template',
      entityId: id,
      organizationId: null,
      after: { controls: ids.length },
    });
    return this.getOne(id);
  }

  // --- Entidade -------------------------------------------------------------------------------

  /** Templates ativos (sem o prompt), com indicação das políticas já criadas na entidade. */
  async listForOrg(orgId: string) {
    const rows = await this.ctx.db
      .select({
        id: policyTemplates.id,
        code: policyTemplates.code,
        domain: policyTemplates.domain,
        domainOrder: policyTemplates.domainOrder,
        sortOrder: policyTemplates.sortOrder,
        name: policyTemplates.name,
        scopeDescription: policyTemplates.scopeDescription,
        coveredControls: policyTemplates.coveredControls,
        suggestedScope: policyTemplates.suggestedScope,
      })
      .from(policyTemplates)
      .where(eq(policyTemplates.isActive, true))
      .orderBy(asc(policyTemplates.domainOrder), asc(policyTemplates.sortOrder));
    const used = await this.ctx.db
      .select({ templateId: policies.templateId, policyId: policies.id })
      .from(policies)
      .where(and(eq(policies.organizationId, orgId), isNotNull(policies.templateId)));
    const byTemplate = new Map(used.map((u) => [u.templateId!, u.policyId]));
    return rows.map((r) => ({ ...r, policyId: byTemplate.get(r.id) ?? null }));
  }

  async fromTemplate(orgId: string, input: z.infer<typeof FromTemplateSchema>) {
    const [t] = await this.ctx.db
      .select()
      .from(policyTemplates)
      .where(and(eq(policyTemplates.id, input.templateId), eq(policyTemplates.isActive, true)));
    if (!t) throw new NotFoundException('Template não encontrado');
    const created = await this.gov.createPolicy(orgId, {
      code: input.code ?? t.code,
      title: t.name,
      scope: input.scope ?? (t.suggestedScope as 'LOCAL' | 'MANDATORY_GROUP' | 'RECOMMENDED_GROUP'),
      reviewCycleMonths: t.reviewCycleMonths,
    });
    await this.ctx.db
      .update(policies)
      .set({ templateId: t.id, source: 'TEMPLATE' })
      .where(eq(policies.id, created.id));
    const linked = await this.ctx.db
      .select({ controlId: policyTemplateControls.controlId })
      .from(policyTemplateControls)
      .where(eq(policyTemplateControls.templateId, t.id));
    if (linked.length)
      await this.ctx.db
        .insert(policyControls)
        .values(linked.map((l) => ({ policyId: created.id, organizationId: orgId, controlId: l.controlId })));
    await this.audit.record({
      action: 'POLICY_FROM_TEMPLATE',
      entityType: 'policy',
      entityId: created.id,
      after: { templateId: t.id, templateCode: t.code, controls: linked.length },
    });
    let request = null;
    const aiAvailable = (await this.ai.status()).enabled;
    if (input.generate && aiAvailable)
      request = await this.ai.enqueueTemplateDraft(orgId, created.id, t.id, input.instructions);
    return { policyId: created.id, request, aiAvailable };
  }

  async importFile(orgId: string, file: UploadedFile | undefined, f: z.infer<typeof ImportFieldsSchema>) {
    if (!file) throw new BadRequestException('Ficheiro em falta (campo "file")');
    if (file.size > MAX_IMPORT_BYTES) throw new PayloadTooLargeException('O ficheiro excede 10 MB');
    const type = detectFileType(file.buffer, file.originalname);
    if (!type || !(IMPORT_EXTENSIONS as readonly string[]).includes(type.ext))
      throw new UnsupportedMediaTypeException(
        `Formato não aceite. Carregue um ficheiro ${IMPORT_EXTENSIONS.join(', ').toUpperCase()}.`,
      );
    const markdown = await toMarkdown(file.buffer, type.ext);
    if (markdown.length < 10) throw new BadRequestException('O documento não tem texto utilizável.');
    if (markdown.length > 200_000)
      throw new BadRequestException('O texto excede o limite de 200 000 caracteres.');
    const created = await this.gov.createPolicy(orgId, {
      code: f.code,
      title: f.title,
      scope: f.scope,
      reviewCycleMonths: f.reviewCycleMonths,
      contentMarkdown: markdown,
    });
    await this.ctx.db.update(policies).set({ source: 'UPLOAD' }).where(eq(policies.id, created.id));
    await this.ctx.db
      .update(policyVersions)
      .set({
        changeSummary: `Importado de ${file.originalname.slice(0, 200)} (${type.ext.toUpperCase()}); rever a formatação`,
      })
      .where(eq(policyVersions.policyId, created.id));
    await this.audit.record({
      action: 'POLICY_IMPORTED',
      entityType: 'policy',
      entityId: created.id,
      after: { filename: file.originalname.slice(0, 200), format: type.ext, characters: markdown.length },
    });
    return { policyId: created.id };
  }

  // --- Ligação política ↔ controlos -------------------------------------------------------------

  async getPolicyControls(orgId: string, policyId: string) {
    await this.visiblePolicy(orgId, policyId);
    return this.ctx.db
      .select(CONTROL_COLUMNS)
      .from(policyControls)
      .innerJoin(frameworkControls, eq(frameworkControls.id, policyControls.controlId))
      .innerJoin(frameworks, eq(frameworks.id, frameworkControls.frameworkId))
      .where(eq(policyControls.policyId, policyId))
      .orderBy(asc(frameworks.code), asc(frameworkControls.sortOrder));
  }

  async setPolicyControls(orgId: string, policyId: string, controlIds: string[]) {
    await this.gov.assertCanAuthor(orgId, policyId);
    const ids = [...new Set(controlIds)];
    await this.assertControlsExist(ids);
    await this.ctx.db.delete(policyControls).where(eq(policyControls.policyId, policyId));
    if (ids.length)
      await this.ctx.db
        .insert(policyControls)
        .values(ids.map((controlId) => ({ policyId, organizationId: orgId, controlId })));
    await this.audit.record({
      action: 'POLICY_CONTROLS_UPDATE',
      entityType: 'policy',
      entityId: policyId,
      after: { controls: ids.length },
    });
    return this.getPolicyControls(orgId, policyId);
  }

  /** Políticas e evidências ligadas a um requisito (controlo do catálogo) na entidade. */
  async controlLinks(orgId: string, controlId: string) {
    const [ctl] = await this.ctx.db
      .select({ id: frameworkControls.id })
      .from(frameworkControls)
      .where(eq(frameworkControls.id, controlId));
    if (!ctl) throw new NotFoundException('Controlo não encontrado');
    const ancestors = this.ctx.tenant.ancestorOrgIds;
    const pols = await this.ctx.db
      .select({
        id: policies.id,
        code: policies.code,
        title: policies.title,
        scope: policies.scope,
        organizationId: policies.organizationId,
      })
      .from(policyControls)
      .innerJoin(policies, eq(policies.id, policyControls.policyId))
      .where(eq(policyControls.controlId, controlId));
    const visible = pols.filter(
      (p) => p.organizationId === orgId || (ancestors.includes(p.organizationId) && p.scope !== 'LOCAL'),
    );
    const versions = visible.length
      ? await this.ctx.db
          .select({
            policyId: policyVersions.policyId,
            status: policyVersions.status,
            number: policyVersions.versionNumber,
          })
          .from(policyVersions)
          .where(
            inArray(
              policyVersions.policyId,
              visible.map((p) => p.id),
            ),
          )
      : [];
    const rank = ['PUBLISHED', 'APPROVED', 'IN_REVIEW', 'DRAFT', 'ARCHIVED'];
    const policiesOut = visible.map((p) => {
      const best = versions
        .filter((v) => v.policyId === p.id)
        .sort((a, b) => rank.indexOf(a.status) - rank.indexOf(b.status))[0];
      return {
        id: p.id,
        code: p.code,
        title: p.title,
        scope: p.scope,
        inherited: p.organizationId !== orgId,
        versionStatus: best?.status ?? null,
        versionNumber: best?.number ?? null,
      };
    });
    const evs = await this.ctx.db
      .select({
        id: evidences.id,
        title: evidences.title,
        status: evidences.status,
        validUntil: evidences.validUntil,
      })
      .from(controlEvidences)
      .innerJoin(organizationControls, eq(organizationControls.id, controlEvidences.organizationControlId))
      .innerJoin(evidences, eq(evidences.id, controlEvidences.evidenceId))
      .where(
        and(eq(organizationControls.organizationId, orgId), eq(organizationControls.controlId, controlId)),
      );
    return { policies: policiesOut, evidences: evs };
  }

  // --- Auxiliares -------------------------------------------------------------------------------

  private async visiblePolicy(orgId: string, policyId: string) {
    const [p] = await this.ctx.db.select().from(policies).where(eq(policies.id, policyId));
    const ok =
      p &&
      (p.organizationId === orgId ||
        (this.ctx.tenant.ancestorOrgIds.includes(p.organizationId) && p.scope !== 'LOCAL'));
    if (!ok) throw new NotFoundException('Política não encontrada');
    return p!;
  }

  private async assertControlsExist(ids: string[]) {
    if (!ids.length) return;
    const found = await this.ctx.db
      .select({ id: frameworkControls.id })
      .from(frameworkControls)
      .where(inArray(frameworkControls.id, ids));
    if (found.length !== ids.length) throw new ConflictException('Há controlos que não existem no catálogo');
  }
}
