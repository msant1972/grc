import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import {
  businessProcesses,
  organizationControls,
  organizations,
  processingActivityVendors,
  userOrganizationRoles,
  users,
  vendorAssessments,
  vendorAssuranceReports,
  vendors,
} from '../../db/generated/schema';
import { addMonths } from '../incidents/deadlines';
import { can, canManage, hasScope } from '../rbac/permissions';
import {
  type Answer,
  type ClauseKey,
  type ClauseState,
  CONTRACT_CLAUSES,
  QUESTIONNAIRE,
  REVIEW_MONTHS,
  type Tier,
  contractGaps,
  inherentRisk,
  questionnaireScore,
  residualRisk,
  tierOf,
} from './vendor-tiering';
import type {
  AssessmentSchema,
  AssuranceReportSchema,
  UpdateAssessmentSchema,
  UpdateAssuranceReportSchema,
  UpdateVendorSchema,
  VendorQuerySchema,
  VendorSchema,
} from './vendors.schemas';

type Vendor = typeof vendors.$inferSelect;
const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Gestão de risco de terceiros (secção 4.6; NIS2 Art. 21.º, n.º 2, al. d); ISO 27001 A.5.19–A.5.22).
 * Fornecedores partilhados pela Holding (is_group_shared) são visíveis, só para leitura, em toda a sub-árvore.
 */
@Injectable()
export class VendorsService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
  ) {}

  private get roles() {
    return this.ctx.tenant.roles;
  }

  private assertRead() {
    if (!can(this.roles, 'risks.edit', 'read')) throw new ForbiddenException('Sem permissão para esta ação');
  }

  /** Gestão plena, ou "Atribuídos" (CONTROL_OWNER) sobre os fornecedores de que é responsável. */
  private assertWrite(v?: Pick<Vendor, 'ownerUserId'>) {
    if (canManage(this.roles, 'risks.edit')) return;
    if (v && hasScope(this.roles, 'risks.edit', 'ASSIGNED') && v.ownerUserId === this.ctx.user.id) return;
    throw new ForbiddenException('Sem permissão para gerir este fornecedor');
  }

  async list(orgId: string, q: z.infer<typeof VendorQuerySchema>) {
    this.assertRead();
    const rows = await this.ctx.db
      .select({ v: vendors, ownerName: users.fullName, orgName: organizations.name })
      .from(vendors)
      .innerJoin(organizations, eq(organizations.id, vendors.organizationId))
      .leftJoin(users, eq(users.id, vendors.ownerUserId))
      .where(
        and(
          or(
            eq(vendors.organizationId, orgId),
            this.ctx.tenant.ancestorOrgIds.length
              ? and(
                  inArray(vendors.organizationId, this.ctx.tenant.ancestorOrgIds),
                  eq(vendors.isGroupShared, true),
                )
              : undefined,
          ),
          q.tier ? eq(vendors.tier, q.tier) : undefined,
        ),
      )
      .orderBy(asc(vendors.tier), desc(vendors.inherentRiskScore), asc(vendors.name));
    const ids = rows.map((r) => r.v.id);
    const reports = ids.length
      ? await this.ctx.db
          .select({
            vendorId: vendorAssuranceReports.vendorId,
            validUntil: vendorAssuranceReports.validUntil,
            reportType: vendorAssuranceReports.reportType,
          })
          .from(vendorAssuranceReports)
          .where(inArray(vendorAssuranceReports.vendorId, ids))
      : [];
    const [org] = await this.ctx.db
      .select({ hours: organizations.vendorNotificationHours })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    const t = day(new Date());
    const soon = day(new Date(Date.now() + 60 * 86_400_000));
    return rows.map(({ v, ownerName, orgName }) => {
      const rs = reports.filter((r) => r.vendorId === v.id && r.validUntil);
      const { gaps } = contractGaps(
        v.tier as Tier,
        v.processesPersonalData,
        v.contractClausesStatus as Record<ClauseKey, ClauseState>,
        org?.hours ?? 12,
      );
      return {
        ...v,
        ownerName,
        orgName,
        inherited: v.organizationId !== orgId,
        reviewOverdue: !!v.nextReviewDate && v.nextReviewDate < t && v.status !== 'OFFBOARDED',
        contractGaps: gaps.length,
        assuranceExpiring: rs.filter((r) => r.validUntil! >= t && r.validUntil! <= soon).length,
        assuranceExpired: rs.filter((r) => r.validUntil! < t).length,
      };
    });
  }

  async get(orgId: string, id: string) {
    this.assertRead();
    const v = await this.load(orgId, id, false);
    const reviewer = users;
    const [assessments, reports, activities, org] = await Promise.all([
      this.ctx.db
        .select({ a: vendorAssessments, reviewedByName: reviewer.fullName })
        .from(vendorAssessments)
        .leftJoin(reviewer, eq(reviewer.id, vendorAssessments.reviewedBy))
        .where(eq(vendorAssessments.vendorId, id))
        .orderBy(desc(vendorAssessments.createdAt)),
      this.ctx.db
        .select()
        .from(vendorAssuranceReports)
        .where(eq(vendorAssuranceReports.vendorId, id))
        .orderBy(desc(vendorAssuranceReports.validUntil)),
      // Atividades de tratamento da entidade ativa que usam o fornecedor.
      this.ctx.db
        .select({
          processingActivityId: processingActivityVendors.processingActivityId,
          dpaSigned: processingActivityVendors.dpaSigned,
        })
        .from(processingActivityVendors)
        .where(
          and(
            eq(processingActivityVendors.vendorId, id),
            eq(processingActivityVendors.organizationId, orgId),
          ),
        ),
      this.ctx.db
        .select({ hours: organizations.vendorNotificationHours })
        .from(organizations)
        .where(eq(organizations.id, v.organizationId)),
    ]);
    const hours = org[0]?.hours ?? 12;
    const contract = contractGaps(
      v.tier as Tier,
      v.processesPersonalData,
      v.contractClausesStatus as Record<ClauseKey, ClauseState>,
      hours,
    );
    const inherited = v.organizationId !== orgId;
    return {
      ...v,
      inherited,
      notificationHoursRequired: hours,
      contract: {
        ...contract,
        clauses: CONTRACT_CLAUSES.map((c) => ({
          key: c.key,
          label: c.label,
          required: contract.required.includes(c.key),
        })),
      },
      assessments: assessments.map(({ a, reviewedByName }) => ({ ...a, reviewedByName })),
      assuranceReports: reports,
      processingActivities: activities,
      questionnaire: QUESTIONNAIRE,
      reviewMonths: REVIEW_MONTHS[v.tier as Tier],
      can: { manage: !inherited && this.canWrite(v) },
    };
  }

  private canWrite(v: Pick<Vendor, 'ownerUserId'>) {
    try {
      this.assertWrite(v);
      return true;
    } catch {
      return false;
    }
  }

  async create(orgId: string, input: z.infer<typeof VendorSchema>) {
    this.assertWrite();
    await this.assertRefs(orgId, input);
    await this.assertShareable(orgId, input.isGroupShared);
    const tier = tierOf(input);
    const [row] = await this.ctx.db
      .insert(vendors)
      .values({
        ...input,
        organizationId: orgId,
        tier,
        inherentRiskScore: inherentRisk(input),
        nextReviewDate: day(addMonths(new Date(), REVIEW_MONTHS[tier])),
      })
      .returning();
    await this.audit.record({ action: 'VENDOR_CREATE', entityType: 'vendor', entityId: row!.id, after: row });
    return this.get(orgId, row!.id);
  }

  async update(orgId: string, id: string, input: z.infer<typeof UpdateVendorSchema>) {
    const before = await this.load(orgId, id, true);
    this.assertWrite(before);
    if (
      input.ownerUserId !== undefined &&
      input.ownerUserId !== before.ownerUserId &&
      !canManage(this.roles, 'risks.edit')
    )
      throw new ForbiddenException('Só a gestão pode reatribuir o fornecedor');
    await this.assertRefs(orgId, input);
    if (input.isGroupShared !== undefined) await this.assertShareable(orgId, input.isGroupShared);
    const dims = {
      dataAccessLevel: input.dataAccessLevel ?? before.dataAccessLevel,
      operationalDependency: input.operationalDependency ?? before.operationalDependency,
      networkAccess: input.networkAccess ?? before.networkAccess,
    };
    const tier = tierOf(dims);
    const inherent = inherentRisk(dims);
    const patch: Partial<Vendor> = { ...input, tier, inherentRiskScore: inherent } as Partial<Vendor>;
    if (tier !== before.tier) {
      const [last] = await this.ctx.db
        .select({ completedAt: vendorAssessments.completedAt })
        .from(vendorAssessments)
        .where(and(eq(vendorAssessments.vendorId, id), sql`${vendorAssessments.completedAt} IS NOT NULL`))
        .orderBy(desc(vendorAssessments.completedAt))
        .limit(1);
      patch.nextReviewDate = day(
        addMonths(last?.completedAt ? new Date(last.completedAt) : new Date(), REVIEW_MONTHS[tier]),
      );
    }
    if (inherent !== before.inherentRiskScore) patch.residualRiskScore = await this.residualFor(id, inherent);
    const [after] = await this.ctx.db.update(vendors).set(patch).where(eq(vendors.id, id)).returning();
    await this.audit.record({ action: 'VENDOR_UPDATE', entityType: 'vendor', entityId: id, before, after });
    return this.get(orgId, id);
  }

  async remove(orgId: string, id: string) {
    const before = await this.load(orgId, id, true);
    if (!canManage(this.roles, 'risks.edit')) throw new ForbiddenException('Sem permissão');
    const [used] = await this.ctx.db
      .select({ id: processingActivityVendors.vendorId })
      .from(processingActivityVendors)
      .where(eq(processingActivityVendors.vendorId, id))
      .limit(1);
    if (used)
      throw new ConflictException(
        'O fornecedor está associado a atividades de tratamento; altere o estado para OFFBOARDED',
      );
    await this.ctx.db.delete(vendors).where(eq(vendors.id, id));
    await this.audit.record({ action: 'VENDOR_DELETE', entityType: 'vendor', entityId: id, before });
  }

  // --- Avaliações -------------------------------------------------------------

  async createAssessment(orgId: string, vendorId: string, input: z.infer<typeof AssessmentSchema>) {
    const v = await this.load(orgId, vendorId, true);
    this.assertWrite(v);
    const score = questionnaireScore(input.responses as Record<string, Answer>);
    const [row] = await this.ctx.db
      .insert(vendorAssessments)
      .values({
        organizationId: orgId,
        vendorId,
        questionnaireName: input.questionnaireName,
        responses: { answers: input.responses, notes: input.notes ?? null },
        calculatedScore: String(score),
      })
      .returning();
    if (input.complete) await this.complete(v, row!.id, score);
    await this.audit.record({
      action: 'VENDOR_ASSESSMENT_CREATE',
      entityType: 'vendor_assessment',
      entityId: row!.id,
      after: row,
    });
    return this.get(orgId, vendorId);
  }

  async updateAssessment(
    orgId: string,
    vendorId: string,
    id: string,
    input: z.infer<typeof UpdateAssessmentSchema>,
  ) {
    const v = await this.load(orgId, vendorId, true);
    this.assertWrite(v);
    const [before] = await this.ctx.db
      .select()
      .from(vendorAssessments)
      .where(and(eq(vendorAssessments.id, id), eq(vendorAssessments.vendorId, vendorId)));
    if (!before) throw new NotFoundException('Avaliação não encontrada');
    if (before.completedAt) throw new ConflictException('Avaliação concluída: crie uma nova avaliação');
    const prev = before.responses as { answers?: Record<string, Answer>; notes?: string | null };
    const answers = input.responses ?? prev.answers ?? {};
    const score = questionnaireScore(answers);
    const [after] = await this.ctx.db
      .update(vendorAssessments)
      .set({
        questionnaireName: input.questionnaireName ?? before.questionnaireName,
        responses: { answers, notes: input.notes === undefined ? (prev.notes ?? null) : input.notes },
        calculatedScore: String(score),
      })
      .where(eq(vendorAssessments.id, id))
      .returning();
    if (input.complete) await this.complete(v, id, score);
    await this.audit.record({
      action: 'VENDOR_ASSESSMENT_UPDATE',
      entityType: 'vendor_assessment',
      entityId: id,
      before,
      after,
    });
    return this.get(orgId, vendorId);
  }

  private async complete(v: Vendor, assessmentId: string, score: number) {
    const now = new Date();
    await this.ctx.db
      .update(vendorAssessments)
      .set({ completedAt: now.toISOString(), reviewedBy: this.ctx.user.id })
      .where(eq(vendorAssessments.id, assessmentId));
    await this.ctx.db
      .update(vendors)
      .set({
        residualRiskScore: residualRisk(v.inherentRiskScore, score),
        nextReviewDate: day(addMonths(now, REVIEW_MONTHS[v.tier as Tier])),
        status: v.status === 'ONBOARDING' || v.status === 'UNDER_REVIEW' ? 'ACTIVE' : v.status,
      })
      .where(eq(vendors.id, v.id));
  }

  // --- Relatórios de garantia (SOC 2, ISO 27001, testes de intrusão) ----------

  async createReport(orgId: string, vendorId: string, input: z.infer<typeof AssuranceReportSchema>) {
    const v = await this.load(orgId, vendorId, true);
    this.assertWrite(v);
    this.checkPeriod(input);
    await this.assertControls(orgId, input.cuecs ?? []);
    const [row] = await this.ctx.db
      .insert(vendorAssuranceReports)
      .values({
        ...input,
        organizationId: orgId,
        vendorId,
        reviewedBy: this.ctx.user.id,
        reviewedAt: new Date().toISOString(),
      })
      .returning();
    await this.refreshCertFlags(vendorId);
    await this.audit.record({
      action: 'VENDOR_REPORT_CREATE',
      entityType: 'vendor_assurance_report',
      entityId: row!.id,
      after: row,
    });
    return this.get(orgId, vendorId);
  }

  async updateReport(
    orgId: string,
    vendorId: string,
    id: string,
    input: z.infer<typeof UpdateAssuranceReportSchema>,
  ) {
    const v = await this.load(orgId, vendorId, true);
    this.assertWrite(v);
    const before = await this.loadReport(vendorId, id);
    this.checkPeriod({ ...before, ...input });
    if (input.cuecs) await this.assertControls(orgId, input.cuecs);
    const [after] = await this.ctx.db
      .update(vendorAssuranceReports)
      .set({ ...input, reviewedBy: this.ctx.user.id, reviewedAt: new Date().toISOString() })
      .where(eq(vendorAssuranceReports.id, id))
      .returning();
    await this.refreshCertFlags(vendorId);
    await this.audit.record({
      action: 'VENDOR_REPORT_UPDATE',
      entityType: 'vendor_assurance_report',
      entityId: id,
      before,
      after,
    });
    return this.get(orgId, vendorId);
  }

  async deleteReport(orgId: string, vendorId: string, id: string) {
    const v = await this.load(orgId, vendorId, true);
    this.assertWrite(v);
    const before = await this.loadReport(vendorId, id);
    await this.ctx.db.delete(vendorAssuranceReports).where(eq(vendorAssuranceReports.id, id));
    await this.refreshCertFlags(vendorId);
    await this.audit.record({
      action: 'VENDOR_REPORT_DELETE',
      entityType: 'vendor_assurance_report',
      entityId: id,
      before,
    });
  }

  // --- Internos ---------------------------------------------------------------

  private async load(orgId: string, id: string, owned: boolean): Promise<Vendor> {
    const [v] = await this.ctx.db.select().from(vendors).where(eq(vendors.id, id));
    const ok =
      v &&
      (v.organizationId === orgId ||
        (!owned && v.isGroupShared && this.ctx.tenant.ancestorOrgIds.includes(v.organizationId)));
    if (!ok) throw new NotFoundException('Fornecedor não encontrado');
    return v!;
  }

  private async loadReport(vendorId: string, id: string) {
    const [r] = await this.ctx.db
      .select()
      .from(vendorAssuranceReports)
      .where(and(eq(vendorAssuranceReports.id, id), eq(vendorAssuranceReports.vendorId, vendorId)));
    if (!r) throw new NotFoundException('Relatório não encontrado');
    return r;
  }

  private checkPeriod(r: { reportType?: string; periodStart?: string | null; periodEnd?: string | null }) {
    if (r.periodStart && r.periodEnd && r.periodStart > r.periodEnd)
      throw new BadRequestException('Período inválido');
    if (r.reportType === 'SOC2_TYPE_II' && (!r.periodStart || !r.periodEnd))
      throw new BadRequestException('Um relatório SOC 2 Tipo II cobre um período: indique início e fim');
  }

  /** has_iso27001 / has_soc2 refletem relatórios válidos e sem opinião adversa. */
  private async refreshCertFlags(vendorId: string) {
    const t = day(new Date());
    const valid = sql`(${vendorAssuranceReports.validUntil} IS NULL OR ${vendorAssuranceReports.validUntil} >= ${t}) AND coalesce(${vendorAssuranceReports.opinion}, '') NOT IN ('ADVERSE', 'DISCLAIMER')`;
    const [f] = await this.ctx.db
      .select({
        iso: sql<boolean>`bool_or(${vendorAssuranceReports.reportType} = 'ISO27001_CERTIFICATE' AND ${valid})`,
        soc2: sql<boolean>`bool_or(${vendorAssuranceReports.reportType} IN ('SOC2_TYPE_I', 'SOC2_TYPE_II') AND ${valid})`,
      })
      .from(vendorAssuranceReports)
      .where(eq(vendorAssuranceReports.vendorId, vendorId));
    await this.ctx.db
      .update(vendors)
      .set({ hasIso27001: !!f?.iso, hasSoc2: !!f?.soc2 })
      .where(eq(vendors.id, vendorId));
  }

  private async residualFor(vendorId: string, inherent: number) {
    const [last] = await this.ctx.db
      .select({ score: vendorAssessments.calculatedScore })
      .from(vendorAssessments)
      .where(and(eq(vendorAssessments.vendorId, vendorId), sql`${vendorAssessments.completedAt} IS NOT NULL`))
      .orderBy(desc(vendorAssessments.completedAt))
      .limit(1);
    return last?.score != null ? residualRisk(inherent, Number(last.score)) : null;
  }

  private async assertShareable(orgId: string, shared: boolean) {
    if (!shared) return;
    const [org] = await this.ctx.db
      .select({ orgType: organizations.orgType })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    if (org?.orgType !== 'HOLDING')
      throw new BadRequestException('Só a Holding pode partilhar fornecedores com o grupo');
  }

  private async assertControls(orgId: string, cuecs: { organizationControlId?: string | null }[]) {
    const ids = [...new Set(cuecs.map((c) => c.organizationControlId).filter((x): x is string => !!x))];
    if (!ids.length) return;
    const own = await this.ctx.db
      .select({ id: organizationControls.id })
      .from(organizationControls)
      .where(and(inArray(organizationControls.id, ids), eq(organizationControls.organizationId, orgId)));
    if (own.length !== ids.length) throw new BadRequestException('Controlo inexistente nesta entidade');
  }

  private async assertRefs(
    orgId: string,
    input: { businessProcessId?: string | null; ownerUserId?: string | null },
  ) {
    if (input.ownerUserId) {
      const [r] = await this.ctx.db
        .select({ id: userOrganizationRoles.id })
        .from(userOrganizationRoles)
        .where(
          and(
            eq(userOrganizationRoles.organizationId, orgId),
            eq(userOrganizationRoles.userId, input.ownerUserId),
            or(isNull(userOrganizationRoles.expiresAt), gt(userOrganizationRoles.expiresAt, sql`now()`)),
          ),
        )
        .limit(1);
      if (!r) throw new BadRequestException('O responsável tem de ter um papel ativo na entidade');
    }
    if (input.businessProcessId) {
      const [p] = await this.ctx.db
        .select({ id: businessProcesses.id })
        .from(businessProcesses)
        .where(
          and(eq(businessProcesses.id, input.businessProcessId), eq(businessProcesses.organizationId, orgId)),
        );
      if (!p) throw new BadRequestException('Processo de negócio inexistente nesta entidade');
    }
  }
}
