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
import {
  assets,
  businessProcesses,
  frameworkControls,
  organizationControls,
  organizations,
  riskControlLinks,
  risks,
  users,
} from '../../db/generated/schema';
import { FrameworksService } from '../frameworks/frameworks.service';
import { canManage, hasScope } from '../rbac/permissions';
import {
  assetCriticality,
  criticalityFromMtpd,
  currentScore,
  type ImpactMatrix,
  mtpdHours,
  nonMonotonicDimension,
  riskLevel,
  suggestedRto,
} from './risk-math';
import type {
  AcceptRiskSchema,
  AssetSchema,
  ProcessSchema,
  RiskControlsSchema,
  RiskQuerySchema,
  RiskSchema,
  UpdateAssetSchema,
  UpdateProcessSchema,
  UpdateRiskSchema,
} from './risks.schemas';

type Risk = typeof risks.$inferSelect;

/** BIA, inventário de ativos e registo de riscos com matriz 5×5 (secção 4.3). */
@Injectable()
export class RisksService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    private readonly frameworks: FrameworksService,
  ) {}

  // ---------------------------------------------------------------------------
  // BIA — processos de negócio
  // ---------------------------------------------------------------------------

  async processes(orgId: string) {
    const rows = await this.ctx.db
      .select({
        p: businessProcesses,
        ownerName: users.fullName,
        assets: sql<number>`(select count(*)::int from ${assets} a where a.business_process_id = ${businessProcesses.id})`,
      })
      .from(businessProcesses)
      .leftJoin(users, eq(users.id, businessProcesses.ownerUserId))
      .where(eq(businessProcesses.organizationId, orgId))
      .orderBy(asc(businessProcesses.mtpdHours), asc(businessProcesses.name));
    return rows.map((r) => ({
      ...r.p,
      ownerName: r.ownerName,
      assets: r.assets,
      suggestedRtoHours: suggestedRto(r.p.mtpdHours),
    }));
  }

  async createProcess(orgId: string, input: z.infer<typeof ProcessSchema>) {
    this.assertManage();
    if (input.ownerUserId) await this.assertMember(orgId, input.ownerUserId);
    const values = this.biaValues(input.impactMatrix, input.rtoHours, input.rpoHours);
    const [row] = await this.ctx.db
      .insert(businessProcesses)
      .values({
        organizationId: orgId,
        name: input.name,
        department: input.department ?? null,
        ownerUserId: input.ownerUserId ?? null,
        ...values,
      })
      .returning();
    await this.audit.record({
      action: 'BIA_PROCESS_CREATED',
      entityType: 'business_process',
      entityId: row!.id,
      after: row,
    });
    return { ...row!, suggestedRtoHours: suggestedRto(row!.mtpdHours) };
  }

  async updateProcess(orgId: string, id: string, input: z.infer<typeof UpdateProcessSchema>) {
    const [before] = await this.ctx.db
      .select()
      .from(businessProcesses)
      .where(and(eq(businessProcesses.id, id), eq(businessProcesses.organizationId, orgId)));
    if (!before) throw new NotFoundException('Processo não encontrado');
    this.assertManageOrOwner(before.ownerUserId, input.ownerUserId);
    if (input.ownerUserId) await this.assertMember(orgId, input.ownerUserId);
    const patch: Partial<typeof businessProcesses.$inferInsert> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.department !== undefined) patch.department = input.department;
    if (input.ownerUserId !== undefined) patch.ownerUserId = input.ownerUserId;
    if (input.impactMatrix || input.rtoHours !== undefined || input.rpoHours !== undefined) {
      const matrix = input.impactMatrix ?? (before.impactMatrix as ImpactMatrix);
      Object.assign(
        patch,
        this.biaValues(
          matrix,
          input.rtoHours === undefined ? (input.impactMatrix ? null : before.rtoHours) : input.rtoHours,
          input.rpoHours === undefined ? (input.impactMatrix ? null : before.rpoHours) : input.rpoHours,
        ),
      );
    }
    if (!Object.keys(patch).length) return before;
    const [after] = await this.ctx.db
      .update(businessProcesses)
      .set(patch)
      .where(eq(businessProcesses.id, id))
      .returning();
    await this.audit.record({
      action: 'BIA_PROCESS_UPDATED',
      entityType: 'business_process',
      entityId: id,
      before,
      after,
    });
    return { ...after!, suggestedRtoHours: suggestedRto(after!.mtpdHours) };
  }

  async deleteProcess(orgId: string, id: string) {
    this.assertManage();
    const [before] = await this.ctx.db
      .delete(businessProcesses)
      .where(and(eq(businessProcesses.id, id), eq(businessProcesses.organizationId, orgId)))
      .returning();
    if (!before) throw new NotFoundException('Processo não encontrado');
    await this.audit.record({
      action: 'BIA_PROCESS_DELETED',
      entityType: 'business_process',
      entityId: id,
      before,
    });
  }

  /** MTPD derivado da matriz; RTO sugerido (75 % do MTPD) quando omitido; RPO por omissão = RTO; RTO ≤ MTPD. */
  private biaValues(matrix: ImpactMatrix, rto: number | null | undefined, rpo: number | null | undefined) {
    const bad = nonMonotonicDimension(matrix);
    if (bad) throw new BadRequestException(`O impacto não pode diminuir com o tempo de interrupção (${bad})`);
    const mtpd = mtpdHours(matrix);
    const rtoHours = rto ?? suggestedRto(mtpd);
    if (rtoHours > mtpd)
      throw new BadRequestException(`O RTO (${rtoHours} h) não pode exceder o MTPD (${mtpd} h)`);
    return {
      impactMatrix: matrix,
      mtpdHours: mtpd,
      rtoHours,
      rpoHours: rpo ?? rtoHours,
      criticality: criticalityFromMtpd(mtpd),
    };
  }

  // ---------------------------------------------------------------------------
  // Ativos
  // ---------------------------------------------------------------------------

  async assets(orgId: string) {
    const rows = await this.ctx.db
      .select({
        a: assets,
        processName: businessProcesses.name,
        processCriticality: businessProcesses.criticality,
        ownerName: users.fullName,
        risks: sql<number>`(select count(*)::int from ${risks} r where r.asset_id = ${assets.id})`,
      })
      .from(assets)
      .leftJoin(businessProcesses, eq(businessProcesses.id, assets.businessProcessId))
      .leftJoin(users, eq(users.id, assets.ownerUserId))
      .where(eq(assets.organizationId, orgId))
      .orderBy(asc(assets.name));
    return rows.map((r) => ({
      ...r.a,
      criticality: assetCriticality(r.a.confidentiality, r.a.integrity, r.a.availability),
      processName: r.processName,
      processCriticality: r.processCriticality,
      ownerName: r.ownerName,
      risks: r.risks,
    }));
  }

  async createAsset(orgId: string, input: z.infer<typeof AssetSchema>) {
    this.assertManage();
    if (input.businessProcessId) await this.assertProcess(orgId, input.businessProcessId);
    if (input.ownerUserId) await this.assertMember(orgId, input.ownerUserId);
    const [row] = await this.ctx.db
      .insert(assets)
      .values({
        ...input,
        organizationId: orgId,
        businessProcessId: input.businessProcessId ?? null,
        ownerUserId: input.ownerUserId ?? null,
      })
      .returning();
    await this.audit.record({ action: 'ASSET_CREATED', entityType: 'asset', entityId: row!.id, after: row });
    return {
      ...row!,
      criticality: assetCriticality(row!.confidentiality, row!.integrity, row!.availability),
    };
  }

  async updateAsset(orgId: string, id: string, input: z.infer<typeof UpdateAssetSchema>) {
    const [before] = await this.ctx.db
      .select()
      .from(assets)
      .where(and(eq(assets.id, id), eq(assets.organizationId, orgId)));
    if (!before) throw new NotFoundException('Ativo não encontrado');
    this.assertManageOrOwner(before.ownerUserId, input.ownerUserId);
    if (input.businessProcessId) await this.assertProcess(orgId, input.businessProcessId);
    if (input.ownerUserId) await this.assertMember(orgId, input.ownerUserId);
    if (!Object.keys(input).length) return before;
    const [after] = await this.ctx.db.update(assets).set(input).where(eq(assets.id, id)).returning();
    await this.audit.record({ action: 'ASSET_UPDATED', entityType: 'asset', entityId: id, before, after });
    return {
      ...after!,
      criticality: assetCriticality(after!.confidentiality, after!.integrity, after!.availability),
    };
  }

  async deleteAsset(orgId: string, id: string) {
    this.assertManage();
    const [before] = await this.ctx.db
      .delete(assets)
      .where(and(eq(assets.id, id), eq(assets.organizationId, orgId)))
      .returning();
    if (!before) throw new NotFoundException('Ativo não encontrado');
    await this.audit.record({ action: 'ASSET_DELETED', entityType: 'asset', entityId: id, before });
  }

  // ---------------------------------------------------------------------------
  // Riscos
  // ---------------------------------------------------------------------------

  async risks(orgId: string, q: z.infer<typeof RiskQuerySchema>) {
    const rows = await this.ctx.db
      .select({ r: risks, assetName: assets.name, ownerName: users.fullName })
      .from(risks)
      .leftJoin(assets, eq(assets.id, risks.assetId))
      .leftJoin(users, eq(users.id, risks.ownerUserId))
      .where(and(eq(risks.organizationId, orgId), q.status ? eq(risks.status, q.status) : undefined))
      .orderBy(
        desc(
          sql`coalesce(${risks.residualLikelihood} * ${risks.residualImpact}, ${risks.inherentLikelihood} * ${risks.inherentImpact})`,
        ),
        asc(risks.title),
      );
    const links = await this.linkCounts(orgId);
    const appetite = await this.appetite(orgId);
    return rows
      .map((x) =>
        this.riskDto(
          x.r,
          { assetName: x.assetName, ownerName: x.ownerName, controls: links.get(x.r.id) ?? 0 },
          appetite,
        ),
      )
      .filter((r) => {
        if (q.level && r.level !== q.level) return false;
        const residual = q.view === 'residual';
        const l = residual ? (r.residualLikelihood ?? r.inherentLikelihood) : r.inherentLikelihood;
        const i = residual ? (r.residualImpact ?? r.inherentImpact) : r.inherentImpact;
        if (q.likelihood && l !== q.likelihood) return false;
        if (q.impact && i !== q.impact) return false;
        return true;
      });
  }

  /** Heatmap 5×5: contagem de riscos (não fechados) por célula, inerente e residual. */
  async heatmap(orgId: string) {
    const rows = await this.ctx.db
      .select()
      .from(risks)
      .where(and(eq(risks.organizationId, orgId), sql`${risks.status} <> 'CLOSED'`));
    const grid = () => Array.from({ length: 5 }, () => Array<number>(5).fill(0));
    const inherent = grid();
    const residual = grid();
    for (const r of rows) {
      inherent[r.inherentLikelihood - 1]![r.inherentImpact - 1]!++;
      residual[(r.residualLikelihood ?? r.inherentLikelihood) - 1]![
        (r.residualImpact ?? r.inherentImpact) - 1
      ]!++;
    }
    const byLevel = { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 };
    for (const r of rows) byLevel[riskLevel(currentScore(r))]++;
    return { appetiteThreshold: await this.appetite(orgId), total: rows.length, byLevel, inherent, residual };
  }

  async risk(orgId: string, id: string) {
    const r = await this.loadRisk(orgId, id);
    const [asset] = r.assetId
      ? await this.ctx.db.select({ name: assets.name }).from(assets).where(eq(assets.id, r.assetId))
      : [];
    const controls = await this.ctx.db
      .select({
        organizationControlId: organizationControls.id,
        code: frameworkControls.controlCode,
        title: frameworkControls.title,
        status: organizationControls.implementationStatus,
      })
      .from(riskControlLinks)
      .innerJoin(organizationControls, eq(organizationControls.id, riskControlLinks.organizationControlId))
      .innerJoin(frameworkControls, eq(frameworkControls.id, organizationControls.controlId))
      .where(eq(riskControlLinks.riskId, id))
      .orderBy(asc(frameworkControls.sortOrder));
    const names = await this.userNames([r.ownerUserId, r.acceptedBy, r.holdingApprovedBy]);
    return {
      ...this.riskDto(
        r,
        {
          assetName: asset?.name ?? null,
          ownerName: names.get(r.ownerUserId ?? '') ?? null,
          controls: controls.length,
        },
        await this.appetite(orgId),
      ),
      acceptedByName: names.get(r.acceptedBy ?? '') ?? null,
      holdingApprovedByName: names.get(r.holdingApprovedBy ?? '') ?? null,
      linkedControls: controls,
    };
  }

  async createRisk(orgId: string, input: z.infer<typeof RiskSchema>) {
    this.assertManage();
    if (input.assetId) await this.assertAsset(orgId, input.assetId);
    if (input.ownerUserId) await this.assertMember(orgId, input.ownerUserId);
    const [row] = await this.ctx.db
      .insert(risks)
      .values({
        organizationId: orgId,
        title: input.title,
        threatDescription: input.threatDescription ?? null,
        assetId: input.assetId ?? null,
        inherentLikelihood: input.inherentLikelihood,
        inherentImpact: input.inherentImpact,
        residualLikelihood: input.residualLikelihood ?? null,
        residualImpact: input.residualImpact ?? null,
        treatmentStrategy: input.treatmentStrategy ?? null,
        treatmentPlan: input.treatmentPlan ?? null,
        ownerUserId: input.ownerUserId ?? null,
        status: input.status ?? 'OPEN',
      })
      .returning();
    await this.audit.record({ action: 'RISK_CREATED', entityType: 'risk', entityId: row!.id, after: row });
    return this.risk(orgId, row!.id);
  }

  /**
   * Atualiza um risco. Alterar a avaliação (P/I) ou a estratégia de um risco aceite revoga a aceitação: o risco
   * volta a OPEN e tem de ser novamente aceite.
   */
  async updateRisk(orgId: string, id: string, input: z.infer<typeof UpdateRiskSchema>) {
    const before = await this.loadRisk(orgId, id);
    this.assertManageOrOwner(before.ownerUserId, input.ownerUserId);
    if (input.assetId) await this.assertAsset(orgId, input.assetId);
    if (input.ownerUserId) await this.assertMember(orgId, input.ownerUserId);
    const next = { ...before, ...input };
    if ((next.residualLikelihood == null) !== (next.residualImpact == null)) {
      throw new BadRequestException('A probabilidade e o impacto residuais indicam-se em conjunto');
    }
    const patch: Partial<typeof risks.$inferInsert> = { ...input };
    const reassessed = (
      [
        'inherentLikelihood',
        'inherentImpact',
        'residualLikelihood',
        'residualImpact',
        'treatmentStrategy',
      ] as const
    ).some((k) => input[k] !== undefined && input[k] !== before[k]);
    if (before.status === 'ACCEPTED' || before.acceptedBy) {
      if (reassessed || (input.status && input.status !== 'CLOSED')) {
        Object.assign(patch, {
          acceptedBy: null,
          acceptedAt: null,
          holdingApprovedBy: null,
          acceptanceJustification: null,
        });
        if (!input.status) patch.status = 'OPEN';
        if (input.treatmentStrategy === undefined && before.treatmentStrategy === 'ACCEPT')
          patch.treatmentStrategy = null;
      }
    }
    if (!Object.keys(patch).length) return this.risk(orgId, id);
    const [after] = await this.ctx.db.update(risks).set(patch).where(eq(risks.id, id)).returning();
    await this.audit.record({ action: 'RISK_UPDATED', entityType: 'risk', entityId: id, before, after });
    return this.risk(orgId, id);
  }

  async deleteRisk(orgId: string, id: string) {
    this.assertManage();
    const [before] = await this.ctx.db
      .delete(risks)
      .where(and(eq(risks.id, id), eq(risks.organizationId, orgId)))
      .returning();
    if (!before) throw new NotFoundException('Risco não encontrado');
    await this.audit.record({ action: 'RISK_DELETED', entityType: 'risk', entityId: id, before });
  }

  /** Substitui os controlos (organization_controls da entidade) que mitigam o risco. */
  async setControls(orgId: string, id: string, input: z.infer<typeof RiskControlsSchema>) {
    const before = await this.loadRisk(orgId, id);
    this.assertManageOrOwner(before.ownerUserId, undefined);
    const ids = [...new Set(input.organizationControlIds)];
    if (ids.length) {
      const found = await this.ctx.db
        .select({ id: organizationControls.id })
        .from(organizationControls)
        .where(and(eq(organizationControls.organizationId, orgId), inArray(organizationControls.id, ids)));
      if (found.length !== ids.length) throw new BadRequestException('Controlo inexistente nesta entidade');
    }
    const prev = await this.ctx.db
      .select({ id: riskControlLinks.organizationControlId })
      .from(riskControlLinks)
      .where(eq(riskControlLinks.riskId, id));
    await this.ctx.db
      .delete(riskControlLinks)
      .where(and(eq(riskControlLinks.riskId, id), eq(riskControlLinks.organizationId, orgId)));
    if (ids.length) {
      await this.ctx.db
        .insert(riskControlLinks)
        .values(ids.map((c) => ({ organizationId: orgId, riskId: id, organizationControlId: c })));
    }
    await this.audit.record({
      action: 'RISK_CONTROLS_LINKED',
      entityType: 'risk',
      entityId: id,
      before: { controls: prev.map((p) => p.id) },
      after: { controls: ids },
    });
    return this.risk(orgId, id);
  }

  /**
   * Aceitação formal do risco (ISO/IEC 27001:2022, 6.1.3 f): pelo proprietário do risco. Acima do apetite de risco
   * da entidade exige ainda a aprovação do HOLDING_CISO; até lá o risco fica OPEN com a aceitação pendente.
   */
  async accept(orgId: string, id: string, input: z.infer<typeof AcceptRiskSchema>) {
    const before = await this.loadRisk(orgId, id);
    if (before.status === 'CLOSED') throw new ConflictException('Não é possível aceitar um risco fechado');
    if (before.status === 'ACCEPTED') throw new ConflictException('O risco já foi aceite');
    if (!before.ownerUserId || before.ownerUserId !== this.ctx.user.id) {
      throw new ForbiddenException('Só o proprietário do risco o pode aceitar');
    }
    const appetite = await this.appetite(orgId);
    const aboveAppetite = currentScore(before) > appetite;
    const isHoldingCiso = this.ctx.tenant.roles.includes('HOLDING_CISO');
    const patch: Partial<typeof risks.$inferInsert> = {
      acceptedBy: this.ctx.user.id,
      acceptedAt: sql`now()` as unknown as string,
      acceptanceJustification: input.justification,
      treatmentStrategy: 'ACCEPT',
      status: !aboveAppetite || isHoldingCiso ? 'ACCEPTED' : 'OPEN',
      holdingApprovedBy: aboveAppetite && isHoldingCiso ? this.ctx.user.id : null,
    };
    const [after] = await this.ctx.db.update(risks).set(patch).where(eq(risks.id, id)).returning();
    await this.audit.record({ action: 'RISK_ACCEPTED', entityType: 'risk', entityId: id, before, after });
    return { ...(await this.risk(orgId, id)), pendingHoldingApproval: after!.status !== 'ACCEPTED' };
  }

  /** Aprovação excecional pelo HOLDING_CISO da aceitação de um risco acima do apetite. */
  async holdingApprove(orgId: string, id: string) {
    if (!this.ctx.tenant.roles.includes('HOLDING_CISO')) {
      throw new ForbiddenException('A aceitação acima do apetite de risco exige o CISO da Holding');
    }
    const before = await this.loadRisk(orgId, id);
    if (!before.acceptedBy || before.status === 'ACCEPTED')
      throw new ConflictException('Não há aceitação pendente de aprovação');
    const [after] = await this.ctx.db
      .update(risks)
      .set({ holdingApprovedBy: this.ctx.user.id, status: 'ACCEPTED' })
      .where(eq(risks.id, id))
      .returning();
    await this.audit.record({
      action: 'RISK_ACCEPTANCE_HOLDING_APPROVED',
      entityType: 'risk',
      entityId: id,
      before,
      after,
    });
    return this.risk(orgId, id);
  }

  // ---------------------------------------------------------------------------
  // Auxiliares
  // ---------------------------------------------------------------------------

  private riskDto(
    r: Risk,
    extra: { assetName: string | null; ownerName: string | null; controls: number },
    appetite: number,
  ) {
    const inherentScore = r.inherentLikelihood * r.inherentImpact;
    const residualScore =
      r.residualLikelihood && r.residualImpact ? r.residualLikelihood * r.residualImpact : null;
    const score = residualScore ?? inherentScore;
    return {
      ...r,
      ...extra,
      inherentScore,
      inherentLevel: riskLevel(inherentScore),
      residualScore,
      residualLevel: residualScore === null ? null : riskLevel(residualScore),
      score,
      level: riskLevel(score),
      aboveAppetite: score > appetite,
      pendingHoldingApproval: !!r.acceptedBy && r.status !== 'ACCEPTED' && r.status !== 'CLOSED',
    };
  }

  private async loadRisk(orgId: string, id: string): Promise<Risk> {
    const [r] = await this.ctx.db
      .select()
      .from(risks)
      .where(and(eq(risks.id, id), eq(risks.organizationId, orgId)));
    if (!r) throw new NotFoundException('Risco não encontrado');
    return r;
  }

  private async appetite(orgId: string): Promise<number> {
    const [o] = await this.ctx.db
      .select({ t: organizations.riskAppetiteThreshold })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    return o?.t ?? 9;
  }

  private async linkCounts(orgId: string): Promise<Map<string, number>> {
    const rows = await this.ctx.db
      .select({ riskId: riskControlLinks.riskId, n: sql<number>`count(*)::int` })
      .from(riskControlLinks)
      .where(eq(riskControlLinks.organizationId, orgId))
      .groupBy(riskControlLinks.riskId);
    return new Map(rows.map((r) => [r.riskId, r.n]));
  }

  private async userNames(ids: (string | null)[]): Promise<Map<string, string>> {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    if (!list.length) return new Map();
    const rows = await this.ctx.db
      .select({ id: users.id, name: users.fullName })
      .from(users)
      .where(inArray(users.id, list));
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  /** Criar e remover exige gestão plena; ASSIGNED (CONTROL_OWNER) só edita os registos de que é responsável. */
  private assertManage() {
    if (!canManage(this.ctx.tenant.roles, 'risks.edit'))
      throw new ForbiddenException('Sem permissão para esta ação');
  }

  private assertManageOrOwner(ownerUserId: string | null, newOwner: string | null | undefined) {
    const roles = this.ctx.tenant.roles;
    if (canManage(roles, 'risks.edit')) return;
    if (!hasScope(roles, 'risks.edit', 'ASSIGNED') || ownerUserId !== this.ctx.user.id) {
      throw new ForbiddenException('Só pode editar os registos de que é responsável');
    }
    if (newOwner !== undefined && newOwner !== ownerUserId)
      throw new ForbiddenException('Não pode reatribuir o responsável');
  }

  private async assertMember(orgId: string, userId: string) {
    const owners = await this.frameworks.assignableOwners(orgId);
    if (!owners.some((o) => o.id === userId))
      throw new BadRequestException('O responsável tem de ter um papel ativo na entidade');
  }

  private async assertProcess(orgId: string, id: string) {
    const [p] = await this.ctx.db
      .select({ id: businessProcesses.id })
      .from(businessProcesses)
      .where(and(eq(businessProcesses.id, id), eq(businessProcesses.organizationId, orgId)));
    if (!p) throw new BadRequestException('Processo de negócio inexistente nesta entidade');
  }

  private async assertAsset(orgId: string, id: string) {
    const [a] = await this.ctx.db
      .select({ id: assets.id })
      .from(assets)
      .where(and(eq(assets.id, id), eq(assets.organizationId, orgId)));
    if (!a) throw new BadRequestException('Ativo inexistente nesta entidade');
  }
}
