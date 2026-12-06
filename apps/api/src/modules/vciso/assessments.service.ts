import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { CATALOG_DIR } from '../../db/catalog';
import {
  assessmentResponses,
  frameworks,
  maturityAssessments,
  organizationControls,
  remediationTasks,
  riskControlLinks,
  risks,
  users,
} from '../../db/generated/schema';
import { CatalogService } from '../frameworks/catalog.service';
import { FrameworksService } from '../frameworks/frameworks.service';
import { controlsToInstantiate, effectiveStatus, type CatalogFramework } from '../frameworks/scoring';
import { canManage, hasScope } from '../rbac/permissions';
import {
  isGovernanceControl,
  priorityScore,
  severityOf,
  statusFromMaturity,
  WAVE_DAYS,
  waveOf,
} from './roadmap';
import type {
  AnswersSchema,
  CreateAssessmentSchema,
  TaskQuerySchema,
  UpdateTaskSchema,
} from './vciso.schemas';

interface Question {
  id: string;
  domain: string;
  question: string;
  controls: string[];
  evidence: string[];
}
interface Questionnaire {
  framework: string;
  version: string;
  scale: { level: number; label: string; description: string }[];
  questions: Question[];
}

let questionnaireCache: Questionnaire | null = null;
function questionnaire(): Questionnaire {
  questionnaireCache ??= JSON.parse(
    readFileSync(join(CATALOG_DIR, 'questionnaires', 'iso27001.json'), 'utf8'),
  ) as Questionnaire;
  return questionnaireCache;
}

const addDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** Diagnóstico de maturidade (CMMI 0–5) e Plano de Remediação em 3 vagas (secção 4.2). */
@Injectable()
export class AssessmentsService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    private readonly catalog: CatalogService,
    private readonly frameworks: FrameworksService,
  ) {}

  async list(orgId: string) {
    const rows = await this.ctx.db
      .select({
        id: maturityAssessments.id,
        title: maturityAssessments.title,
        frameworkCode: frameworks.code,
        frameworkName: frameworks.name,
        targetMaturity: maturityAssessments.targetMaturity,
        status: maturityAssessments.status,
        completedAt: maturityAssessments.completedAt,
        createdAt: maturityAssessments.createdAt,
        responses: sql<number>`(select count(*)::int from ${assessmentResponses} r where r.assessment_id = ${maturityAssessments.id})`,
        averageMaturity: sql<
          string | null
        >`(select round(avg(r.current_maturity), 2) from ${assessmentResponses} r where r.assessment_id = ${maturityAssessments.id})`,
        tasks: sql<number>`(select count(*)::int from ${remediationTasks} t where t.assessment_id = ${maturityAssessments.id})`,
      })
      .from(maturityAssessments)
      .innerJoin(frameworks, eq(frameworks.id, maturityAssessments.frameworkId))
      .where(eq(maturityAssessments.organizationId, orgId))
      .orderBy(desc(maturityAssessments.createdAt));
    return rows.map((r) => ({
      ...r,
      averageMaturity: r.averageMaturity === null ? null : Number(r.averageMaturity),
    }));
  }

  async create(orgId: string, input: z.infer<typeof CreateAssessmentSchema>) {
    const fw = await this.catalog.framework(input.framework);
    const scope = await this.frameworks.scopeRow(orgId, fw.code);
    if (!scope) throw new BadRequestException('O referencial não está no âmbito da entidade');
    const [row] = await this.ctx.db
      .insert(maturityAssessments)
      .values({
        organizationId: orgId,
        frameworkId: fw.id,
        title: input.title,
        targetMaturity: input.targetMaturity,
        createdBy: this.ctx.user.id,
      })
      .returning();
    await this.audit.record({
      action: 'ASSESSMENT_CREATED',
      entityType: 'maturity_assessment',
      entityId: row!.id,
      after: row,
    });
    return this.get(orgId, row!.id);
  }

  /** Diagnóstico com os itens avaliáveis (controlos a instanciar), perguntas do questionário e respostas. */
  async get(orgId: string, id: string) {
    const { row, fw } = await this.load(orgId, id);
    const scope = await this.frameworks.scopeRow(orgId, fw.code);
    const itemIds = new Set(controlsToInstantiate(fw, scope?.soc2Categories ?? null));
    const responses = await this.ctx.db
      .select()
      .from(assessmentResponses)
      .where(eq(assessmentResponses.assessmentId, id));
    const byControl = new Map(responses.map((r) => [r.controlId, r]));
    const state = (await this.frameworks.loadState([orgId])).get(orgId) ?? new Map();

    const items = [];
    for (const cid of itemIds) {
      const c = await this.catalog.control(cid);
      if (!c) continue;
      const s = state.get(cid);
      const r = byControl.get(cid);
      items.push({
        controlId: cid,
        code: c.code,
        title: c.title,
        domain: c.domain,
        weight: c.weight,
        pivot: c.frameworkCode !== fw.code || fw.isPivot,
        sortOrder: c.sortOrder,
        isApplicable: s?.isApplicable ?? true,
        status: effectiveStatus(s),
        currentMaturity: r?.currentMaturity ?? null,
        notes: r?.notes ?? null,
      });
    }
    items.sort((a, b) => Number(b.pivot === false) - Number(a.pivot === false) || a.sortOrder - b.sortOrder);

    const codeToId = await this.pivotCodeMap();
    const q = questionnaire();
    const questions = q.questions
      .map((qq) => ({
        ...qq,
        controlIds: qq.controls
          .map((code) => codeToId.get(code))
          .filter((x): x is string => !!x && itemIds.has(x)),
      }))
      .filter((qq) => qq.controlIds.length > 0);
    const answered = items.filter((i) => i.currentMaturity !== null);

    return {
      ...row,
      framework: { code: fw.code, name: fw.name, shortName: fw.shortName, isPivot: fw.isPivot },
      scale: q.scale,
      questions,
      answers: row.questionnaireAnswers as Record<string, number>,
      items,
      progress: { answered: answered.length, total: items.length },
      averageMaturity: answered.length
        ? Math.round((answered.reduce((a, i) => a + i.currentMaturity!, 0) / answered.length) * 100) / 100
        : null,
    };
  }

  /** Grava respostas: o questionário pré-preenche os controlos de cada pergunta; as respostas por controlo prevalecem. */
  async saveAnswers(orgId: string, id: string, input: z.infer<typeof AnswersSchema>) {
    const { row, fw } = await this.load(orgId, id);
    if (row.status !== 'IN_PROGRESS') throw new ConflictException('O diagnóstico já foi concluído');
    const scope = await this.frameworks.scopeRow(orgId, fw.code);
    const itemIds = new Set(controlsToInstantiate(fw, scope?.soc2Categories ?? null));

    const upserts = new Map<string, { level: number; notes?: string | null }>();
    const answers = { ...(row.questionnaireAnswers as Record<string, number>) };
    if (input.answers) {
      const codeToId = await this.pivotCodeMap();
      const known = new Map(questionnaire().questions.map((q) => [q.id, q]));
      for (const [qid, level] of Object.entries(input.answers)) {
        const q = known.get(qid);
        if (!q) throw new BadRequestException(`Pergunta desconhecida: ${qid}`);
        answers[qid] = level;
        for (const code of q.controls) {
          const cid = codeToId.get(code);
          if (cid && itemIds.has(cid)) upserts.set(cid, { level });
        }
      }
    }
    for (const r of input.responses ?? []) {
      if (!itemIds.has(r.controlId))
        throw new BadRequestException('Controlo fora do âmbito deste diagnóstico');
      upserts.set(r.controlId, { level: r.currentMaturity, notes: r.notes });
    }

    if (upserts.size) {
      await this.ctx.db
        .insert(assessmentResponses)
        .values(
          [...upserts].map(([controlId, v]) => ({
            organizationId: orgId,
            assessmentId: id,
            controlId,
            currentMaturity: v.level,
            notes: v.notes ?? null,
          })),
        )
        .onConflictDoUpdate({
          target: [assessmentResponses.assessmentId, assessmentResponses.controlId],
          set: {
            currentMaturity: sql`excluded.current_maturity`,
            notes: sql`coalesce(excluded.notes, ${assessmentResponses.notes})`,
          },
        });
    }
    if (input.answers) {
      await this.ctx.db
        .update(maturityAssessments)
        .set({ questionnaireAnswers: answers })
        .where(eq(maturityAssessments.id, id));
    }
    await this.audit.record({
      action: 'ASSESSMENT_ANSWERED',
      entityType: 'maturity_assessment',
      entityId: id,
      after: { answers: input.answers ?? null, responses: upserts.size },
    });
    return this.get(orgId, id);
  }

  /**
   * Conclui o diagnóstico e pré-preenche o estado dos controlos a partir da maturidade:
   * 0 → NOT_STARTED; 1–2 → IN_PROGRESS; ≥ 3 → NEEDS_REVIEW (IMPLEMENTED só com evidência válida).
   * Nunca rebaixa um controlo já efetivamente IMPLEMENTED quando a maturidade é ≥ 3.
   */
  async complete(orgId: string, id: string) {
    const { row } = await this.load(orgId, id);
    if (row.status !== 'IN_PROGRESS') throw new ConflictException('O diagnóstico já foi concluído');
    const responses = await this.ctx.db
      .select()
      .from(assessmentResponses)
      .where(eq(assessmentResponses.assessmentId, id));
    if (!responses.length)
      throw new BadRequestException('Responda a pelo menos uma pergunta antes de concluir');

    const state = (await this.frameworks.loadState([orgId])).get(orgId) ?? new Map();
    let updated = 0;
    for (const r of responses) {
      const s = state.get(r.controlId);
      if (!s || !s.isApplicable) continue;
      const next = statusFromMaturity(r.currentMaturity, s.hasValidEvidence);
      if (r.currentMaturity >= 3 && effectiveStatus(s) === 'IMPLEMENTED') continue;
      if (next === s.status) continue;
      await this.ctx.db
        .update(organizationControls)
        .set({ implementationStatus: next, updatedAt: sql`now()` as unknown as string })
        .where(eq(organizationControls.id, s.id));
      updated++;
    }
    const [after] = await this.ctx.db
      .update(maturityAssessments)
      .set({ status: 'COMPLETED', completedAt: sql`now()` as unknown as string })
      .where(eq(maturityAssessments.id, id))
      .returning();
    await this.audit.record({
      action: 'ASSESSMENT_COMPLETED',
      entityType: 'maturity_assessment',
      entityId: id,
      before: { status: row.status },
      after: { status: after!.status, controlsUpdated: updated },
    });
    return { ...(await this.get(orgId, id)), controlsUpdated: updated };
  }

  /**
   * Gera (ou regenera) o Plano de Remediação do diagnóstico: uma tarefa por controlo aplicável com lacuna
   * (maturidade atual < alvo), com PriorityScore, vaga, severidade e data-limite. Regenerar substitui as tarefas
   * ainda por iniciar (TODO) e preserva as que já estão em curso.
   */
  async generateRoadmap(orgId: string, id: string) {
    const { row, fw } = await this.load(orgId, id);
    const responses = await this.ctx.db
      .select()
      .from(assessmentResponses)
      .where(eq(assessmentResponses.assessmentId, id));
    if (!responses.length) throw new BadRequestException('O diagnóstico não tem respostas');

    const state = (await this.frameworks.loadState([orgId])).get(orgId) ?? new Map();
    const wReg = await this.regulatoryWeights(orgId);
    const riskByControl = await this.maxRiskByControl(orgId);

    const existing = await this.ctx.db
      .select({
        id: remediationTasks.id,
        controlId: remediationTasks.controlId,
        status: remediationTasks.status,
      })
      .from(remediationTasks)
      .where(and(eq(remediationTasks.organizationId, orgId), eq(remediationTasks.assessmentId, id)));
    const keep = new Set(existing.filter((t) => t.status !== 'TODO').map((t) => t.controlId));
    const drop = existing.filter((t) => t.status === 'TODO').map((t) => t.id);
    if (drop.length) await this.ctx.db.delete(remediationTasks).where(inArray(remediationTasks.id, drop));

    const target = row.targetMaturity;
    const values: (typeof remediationTasks.$inferInsert)[] = [];
    for (const r of responses) {
      if (r.currentMaturity >= target || keep.has(r.controlId)) continue;
      const s = state.get(r.controlId);
      if (s && !s.isApplicable) continue;
      const c = await this.catalog.control(r.controlId);
      if (!c) continue;
      const cfw = c.frameworkCode === fw.code ? fw : await this.catalog.pivot();
      const score = priorityScore({
        regulatoryWeight: Math.max(c.weight, wReg.get(r.controlId) ?? 0),
        maxRisk: s ? (riskByControl.get(s.id) ?? null) : null,
        current: r.currentMaturity,
        target,
      });
      const gap = target - r.currentMaturity;
      const wave = waveOf(score, {
        governance: isGovernanceControl(c.code, cfw.isPivot),
        gap,
        technical: c.code.startsWith('A.8.'),
      });
      values.push({
        organizationId: orgId,
        assessmentId: id,
        controlId: r.controlId,
        title: `${c.code} — ${c.title}`.slice(0, 255),
        actionPlan:
          `Elevar a maturidade de ${r.currentMaturity} para ${target} (CMMI).` +
          (r.notes ? `\nNotas do diagnóstico: ${r.notes}` : '') +
          (c.description ? `\nRequisito: ${c.description}` : ''),
        priorityScore: score.toFixed(2),
        wave,
        severity: severityOf(score),
        status: 'TODO',
        assigneeId: s?.ownerUserId ?? null,
        dueDate: addDays(WAVE_DAYS[wave]),
        currentMaturity: r.currentMaturity,
        targetMaturity: target,
      });
    }
    if (values.length) await this.ctx.db.insert(remediationTasks).values(values);
    await this.audit.record({
      action: 'ROADMAP_GENERATED',
      entityType: 'maturity_assessment',
      entityId: id,
      after: { created: values.length, replaced: drop.length, kept: keep.size },
    });
    return {
      created: values.length,
      replaced: drop.length,
      kept: keep.size,
      tasks: await this.tasks(orgId, { assessmentId: id }),
    };
  }

  // ---------------------------------------------------------------------------
  // Tarefas de remediação
  // ---------------------------------------------------------------------------

  async tasks(orgId: string, q: z.infer<typeof TaskQuerySchema> & { assessmentId?: string }) {
    const conds = [eq(remediationTasks.organizationId, orgId)];
    if (q.wave) conds.push(eq(remediationTasks.wave, q.wave));
    if (q.status) conds.push(eq(remediationTasks.status, q.status));
    if (q.assessmentId) conds.push(eq(remediationTasks.assessmentId, q.assessmentId));
    const rows = await this.ctx.db
      .select({
        id: remediationTasks.id,
        assessmentId: remediationTasks.assessmentId,
        controlId: remediationTasks.controlId,
        riskId: remediationTasks.riskId,
        title: remediationTasks.title,
        actionPlan: remediationTasks.actionPlan,
        priorityScore: remediationTasks.priorityScore,
        wave: remediationTasks.wave,
        severity: remediationTasks.severity,
        status: remediationTasks.status,
        assigneeId: remediationTasks.assigneeId,
        assigneeName: users.fullName,
        dueDate: remediationTasks.dueDate,
        currentMaturity: remediationTasks.currentMaturity,
        targetMaturity: remediationTasks.targetMaturity,
        createdAt: remediationTasks.createdAt,
      })
      .from(remediationTasks)
      .leftJoin(users, eq(users.id, remediationTasks.assigneeId))
      .where(and(...conds))
      .orderBy(asc(remediationTasks.wave), desc(remediationTasks.priorityScore));
    return rows.map((r) => ({ ...r, priorityScore: Number(r.priorityScore) }));
  }

  /** Atualiza uma tarefa; com alcance ASSIGNED (CONTROL_OWNER) só as próprias e sem reatribuir. */
  async updateTask(orgId: string, taskId: string, input: z.infer<typeof UpdateTaskSchema>) {
    const [before] = await this.ctx.db
      .select()
      .from(remediationTasks)
      .where(and(eq(remediationTasks.id, taskId), eq(remediationTasks.organizationId, orgId)));
    if (!before) throw new NotFoundException('Tarefa não encontrada');
    const roles = this.ctx.tenant.roles;
    if (!canManage(roles, 'risks.edit')) {
      if (!hasScope(roles, 'risks.edit', 'ASSIGNED') || before.assigneeId !== this.ctx.user.id) {
        throw new ForbiddenException('Só pode atualizar as tarefas que lhe estão atribuídas');
      }
      if (input.assigneeId !== undefined || input.dueDate !== undefined) {
        throw new ForbiddenException('Não pode reatribuir nem alterar a data-limite');
      }
    }
    if (input.assigneeId) await this.assertAssignable(orgId, input.assigneeId);
    const patch: Partial<typeof remediationTasks.$inferInsert> = {};
    if (input.status !== undefined) patch.status = input.status;
    if (input.assigneeId !== undefined) patch.assigneeId = input.assigneeId;
    if (input.dueDate !== undefined) patch.dueDate = input.dueDate;
    if (!Object.keys(patch).length) return before;
    const [after] = await this.ctx.db
      .update(remediationTasks)
      .set(patch)
      .where(eq(remediationTasks.id, taskId))
      .returning();
    await this.audit.record({
      action: 'REMEDIATION_TASK_UPDATED',
      entityType: 'remediation_task',
      entityId: taskId,
      before,
      after,
    });
    return { ...after!, priorityScore: Number(after!.priorityScore) };
  }

  // ---------------------------------------------------------------------------
  // Auxiliares
  // ---------------------------------------------------------------------------

  private async load(
    orgId: string,
    id: string,
  ): Promise<{ row: typeof maturityAssessments.$inferSelect; fw: CatalogFramework }> {
    const [row] = await this.ctx.db
      .select()
      .from(maturityAssessments)
      .where(and(eq(maturityAssessments.id, id), eq(maturityAssessments.organizationId, orgId)));
    if (!row) throw new NotFoundException('Diagnóstico não encontrado');
    const fw = (await this.catalog.frameworks()).find((f) => f.id === row.frameworkId);
    if (!fw) throw new NotFoundException('Referencial do diagnóstico não encontrado');
    return { row, fw };
  }

  private async pivotCodeMap(): Promise<Map<string, string>> {
    const pivot = await this.catalog.pivot();
    return new Map(pivot.requirements.map((r) => [r.code, r.id]));
  }

  /**
   * W_reg de cada controlo do pivô: o maior regulatory_weight entre os requisitos dos referenciais em âmbito que o
   * mapeiam FULL ou PARTIAL (um controlo exigido pela NIS2 herda o peso regulatório do requisito).
   */
  private async regulatoryWeights(orgId: string): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const scopes = await this.frameworks.listScope(orgId);
    for (const s of scopes) {
      const fw = await this.catalog.framework(s.framework.code);
      if (fw.isPivot) continue;
      for (const r of fw.requirements) {
        for (const m of fw.mappings.get(r.id) ?? []) {
          if (m.strength === 'RELATED') continue;
          out.set(m.targetId, Math.max(out.get(m.targetId) ?? 0, r.weight));
        }
      }
    }
    return out;
  }

  /** Maior risco (residual, ou inerente se não avaliado) por organization_control ligado. */
  private async maxRiskByControl(orgId: string): Promise<Map<string, number>> {
    const rows = await this.ctx.db
      .select({
        orgControlId: riskControlLinks.organizationControlId,
        score: sql<number>`max(coalesce(${risks.residualLikelihood} * ${risks.residualImpact}, ${risks.inherentLikelihood} * ${risks.inherentImpact}))::int`,
      })
      .from(riskControlLinks)
      .innerJoin(risks, eq(risks.id, riskControlLinks.riskId))
      .where(and(eq(riskControlLinks.organizationId, orgId), sql`${risks.status} <> 'CLOSED'`))
      .groupBy(riskControlLinks.organizationControlId);
    return new Map(rows.map((r) => [r.orgControlId, Number(r.score)]));
  }

  private async assertAssignable(orgId: string, userId: string) {
    const owners = await this.frameworks.assignableOwners(orgId);
    if (!owners.some((o) => o.id === userId))
      throw new BadRequestException('O responsável tem de ter um papel ativo na entidade');
  }
}
