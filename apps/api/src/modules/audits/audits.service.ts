import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, lte, ne, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { openStored, storedSize } from '../../common/storage/storage';
import { toCsv } from '../../common/util/csv';
import { notifyRoles, notifyUsers } from '../../common/util/notify';
import {
  auditFindings,
  auditLogs,
  auditRequests,
  audits,
  controlEvidences,
  controlTests,
  evidences,
  frameworkControls,
  frameworks,
  organizationControls,
  organizationFrameworks,
  reportRuns,
  users,
} from '../../db/generated/schema';
import { contentDisposition } from '../evidence/evidence.service';
import { can, canManage, scopesFor } from '../rbac/permissions';
import type { Role } from '../rbac/roles';
import {
  type FindingType,
  type Frequency,
  type TestResult,
  defaultCapaDays,
  expectedPeriods,
  programmeCoverage,
  recommendedSample,
  suggestResult,
  validateResult,
  windowCoverage,
} from './audit-logic';
import type {
  AuditLogQuerySchema,
  AuditPackSchema,
  AuditQuerySchema,
  AuditSchema,
  CapaSchema,
  ControlTestQuerySchema,
  ControlTestSchema,
  FindingSchema,
  ProgrammeQuerySchema,
  RequestSchema,
  ReviewRequestSchema,
  SampleGuideQuerySchema,
  SubmitRequestSchema,
  UpdateAuditSchema,
  UpdateControlTestSchema,
  UpdateFindingSchema,
  UpdateRequestSchema,
  VerifyFindingSchema,
} from './audits.schemas';

type I<T extends z.ZodType> = z.infer<T>;
type Audit = typeof audits.$inferSelect;
type Request = typeof auditRequests.$inferSelect;
type Finding = typeof auditFindings.$inferSelect;
type Test = typeof controlTests.$inferSelect;

/**
 * Controlos efetivos de um referencial: os próprios e os controlos pivô (ISO) para que os seus requisitos estão
 * mapeados (o SOC 2 e a NIS2 reutilizam os controlos ISO através do cross-mapping).
 */
export const inFramework = (frameworkId: string) =>
  sql`(${frameworkControls.frameworkId} = ${frameworkId} OR ${frameworkControls.id} IN (
        SELECT cm.target_control_id FROM control_mappings cm
          JOIN framework_controls s ON s.id = cm.source_control_id
         WHERE s.framework_id = ${frameworkId} AND cm.is_active))`;
/** Requisitos do referencial que mapeiam para o controlo (ex.: "CC7.2, CC4.1"). */
const mappedFrom = (frameworkId: string) =>
  sql<string | null>`(SELECT string_agg(DISTINCT s.control_code, ', ') FROM control_mappings cm
        JOIN framework_controls s ON s.id = cm.source_control_id
       WHERE cm.target_control_id = ${frameworkControls.id} AND s.framework_id = ${frameworkId}
         AND s.framework_id <> ${frameworkControls.frameworkId} AND cm.is_active)`;

const AUDITOR_ROLES: Role[] = ['HOLDING_AUDITOR', 'ENTITY_AUDITOR'];
const AUDITOR_NOTIFY = ['ENTITY_AUDITOR', 'HOLDING_AUDITOR'];
const CISO_NOTIFY = ['SUBSIDIARY_CISO', 'HOLDING_CISO'];
const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const nowSql = () => sql`now()` as unknown as string;

/**
 * Auditoria e garantia (secção 4.8): auditorias por tipo, lista de pedidos do auditor (PBC), constatações com CAPA,
 * testes de desenho e de eficácia operacional, janelas SOC 2 Type II, programa de auditoria interna (ISO 27001 9.2),
 * trilho de auditoria e pedido do pacote de auditoria (gerado de forma assíncrona pelo worker).
 *
 * Independência: o CISO prepara e responde; só os auditores (ou o auditor líder) aceitam entregas e fecham
 * constatações; o responsável de um controlo não pode testar o próprio controlo.
 */
@Injectable()
export class AuditsService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
  ) {}

  private get roles() {
    return this.ctx.tenant.roles;
  }
  private get me() {
    return this.ctx.user.id;
  }

  /** Quem exporta o pacote de auditoria (que contém tudo) também consulta as auditorias. */
  private get packExporter() {
    return canManage(this.roles, 'auditpack.export');
  }
  private assertRead() {
    if (!can(this.roles, 'audits.manage', 'read') && !this.packExporter)
      throw new ForbiddenException('Sem permissão para esta ação');
  }
  /** Leitura completa (não apenas os registos atribuídos). */
  private get fullRead() {
    return scopesFor(this.roles, 'audits.manage').some((s) => s !== 'ASSIGNED') || this.packExporter;
  }
  private assertManage() {
    if (!canManage(this.roles, 'audits.manage'))
      throw new ForbiddenException('Sem permissão para gerir auditorias');
  }
  private isAuditorOf(a: Pick<Audit, 'leadAuditorId'>) {
    return this.roles.some((r) => AUDITOR_ROLES.includes(r)) || a.leadAuditorId === this.me;
  }
  private assertAuditor(a: Pick<Audit, 'leadAuditorId'>) {
    if (!this.isAuditorOf(a))
      throw new ForbiddenException('Só o auditor (ou o auditor líder da auditoria) pode realizar esta ação');
  }

  // --------------------------------------------------------------------------
  // Auditorias
  // --------------------------------------------------------------------------
  async list(orgId: string, q: I<typeof AuditQuerySchema>) {
    this.assertRead();
    const assignedOnly = !this.fullRead;
    const rows = await this.ctx.db
      .select({
        a: audits,
        framework: frameworks.code,
        frameworkName: frameworks.shortName,
        leadName: users.fullName,
      })
      .from(audits)
      .innerJoin(frameworks, eq(frameworks.id, audits.frameworkId))
      .leftJoin(users, eq(users.id, audits.leadAuditorId))
      .where(
        and(
          eq(audits.organizationId, orgId),
          q.status ? eq(audits.status, q.status) : undefined,
          q.auditType ? eq(audits.auditType, q.auditType) : undefined,
          q.year ? sql`extract(year from ${audits.scheduledDate}) = ${q.year}` : undefined,
          assignedOnly
            ? sql`(${audits.id} IN (SELECT audit_id FROM audit_requests WHERE assignee_id = ${this.me})
                   OR ${audits.id} IN (SELECT audit_id FROM audit_findings WHERE owner_user_id = ${this.me}))`
            : undefined,
        ),
      )
      .orderBy(desc(audits.scheduledDate));
    const ids = rows.map((r) => r.a.id);
    const reqStats = ids.length
      ? await this.ctx.db
          .select({ auditId: auditRequests.auditId, status: auditRequests.status, n: count() })
          .from(auditRequests)
          .where(inArray(auditRequests.auditId, ids))
          .groupBy(auditRequests.auditId, auditRequests.status)
      : [];
    const findStats = ids.length
      ? await this.ctx.db
          .select({
            auditId: auditFindings.auditId,
            type: auditFindings.findingType,
            status: auditFindings.status,
            n: count(),
          })
          .from(auditFindings)
          .where(inArray(auditFindings.auditId, ids))
          .groupBy(auditFindings.auditId, auditFindings.findingType, auditFindings.status)
      : [];
    return rows.map(({ a, ...rest }) => {
      const rs = reqStats.filter((s) => s.auditId === a.id);
      const fs = findStats.filter((s) => s.auditId === a.id);
      const sum = (xs: { n: number }[]) => xs.reduce((t, x) => t + Number(x.n), 0);
      return {
        ...a,
        ...rest,
        requests: {
          total: sum(rs),
          open: sum(rs.filter((s) => s.status === 'OPEN' || s.status === 'RETURNED')),
          submitted: sum(rs.filter((s) => s.status === 'SUBMITTED')),
          accepted: sum(rs.filter((s) => s.status === 'ACCEPTED')),
        },
        findings: {
          total: sum(fs),
          open: sum(fs.filter((s) => s.status !== 'VERIFIED_CLOSED')),
          majorOpen: sum(fs.filter((s) => s.type === 'MAJOR_NC' && s.status !== 'VERIFIED_CLOSED')),
        },
      };
    });
  }

  async get(orgId: string, id: string) {
    this.assertRead();
    const a = await this.load(orgId, id);
    if (!this.fullRead) await this.assertAssignedTo(a.id);
    const [fw] = await this.ctx.db.select().from(frameworks).where(eq(frameworks.id, a.frameworkId));
    const [lead] = a.leadAuditorId
      ? await this.ctx.db
          .select({ fullName: users.fullName, email: users.email })
          .from(users)
          .where(eq(users.id, a.leadAuditorId))
      : [];
    return {
      ...a,
      framework: fw ? { id: fw.id, code: fw.code, name: fw.shortName ?? fw.name } : null,
      lead: lead ?? null,
      canManage: canManage(this.roles, 'audits.manage'),
      isAuditor: this.isAuditorOf(a),
    };
  }

  async create(orgId: string, b: I<typeof AuditSchema>) {
    this.assertManage();
    await this.validateAudit(orgId, b);
    const [row] = await this.ctx.db
      .insert(audits)
      .values({ organizationId: orgId, ...b, createdBy: this.me })
      .returning();
    await this.audit.record({ action: 'AUDIT_CREATE', entityType: 'audits', entityId: row!.id, after: row });
    if (row!.leadAuditorId)
      await notifyUsers(
        this.ctx.db,
        orgId,
        [row!.leadAuditorId],
        'ASSIGNMENT',
        `Auditor líder: ${row!.title}`,
        `/audits?id=${row!.id}`,
      );
    return this.get(orgId, row!.id);
  }

  async update(orgId: string, id: string, b: I<typeof UpdateAuditSchema>) {
    this.assertManage();
    const before = await this.load(orgId, id);
    if (before.status === 'COMPLETED' && b.status !== 'IN_PROGRESS')
      throw new ConflictException('Auditoria concluída: reabra-a (estado "em curso") para a alterar');
    const merged = { ...before, ...b };
    await this.validateAudit(orgId, {
      ...merged,
      leadAuditorId: b.leadAuditorId === undefined ? undefined : b.leadAuditorId,
    });
    const order = { PLANNED: 0, IN_PROGRESS: 1, COMPLETED: 2 } as const;
    if (b.status && b.status !== before.status) {
      const from = order[before.status as keyof typeof order];
      const to = order[b.status];
      const reopen = before.status === 'COMPLETED' && b.status === 'IN_PROGRESS';
      if (to < from && !reopen) throw new ConflictException('Transição de estado inválida');
      if (b.status === 'COMPLETED') {
        if (before.auditType.startsWith('SOC2') && !merged.opinion)
          throw new BadRequestException('Uma auditoria SOC 2 só é concluída com a opinião do auditor');
        const [open] = await this.ctx.db
          .select({ n: count() })
          .from(auditRequests)
          .where(
            and(
              eq(auditRequests.auditId, id),
              inArray(auditRequests.status, ['OPEN', 'SUBMITTED', 'RETURNED']),
            ),
          );
        if (Number(open?.n ?? 0) > 0)
          throw new ConflictException(
            'Existem pedidos PBC por fechar: aceite-os ou remova-os antes de concluir',
          );
      }
    }
    const [after] = await this.ctx.db
      .update(audits)
      .set({
        ...b,
        ...(b.status === 'COMPLETED' && before.status !== 'COMPLETED' ? { completedAt: nowSql() } : {}),
        ...(b.status === 'IN_PROGRESS' && before.status === 'COMPLETED' ? { completedAt: null } : {}),
      })
      .where(eq(audits.id, id))
      .returning();
    await this.audit.record({ action: 'AUDIT_UPDATE', entityType: 'audits', entityId: id, before, after });
    if (b.leadAuditorId && b.leadAuditorId !== before.leadAuditorId)
      await notifyUsers(
        this.ctx.db,
        orgId,
        [b.leadAuditorId],
        'ASSIGNMENT',
        `Auditor líder: ${after!.title}`,
        `/audits?id=${id}`,
      );
    return this.get(orgId, id);
  }

  async remove(orgId: string, id: string) {
    this.assertManage();
    const a = await this.load(orgId, id);
    if (a.status !== 'PLANNED') throw new ConflictException('Só auditorias planeadas podem ser removidas');
    const [r] = await this.ctx.db
      .select({ n: count() })
      .from(auditRequests)
      .where(eq(auditRequests.auditId, id));
    const [f] = await this.ctx.db
      .select({ n: count() })
      .from(auditFindings)
      .where(eq(auditFindings.auditId, id));
    if (Number(r?.n) + Number(f?.n) > 0)
      throw new ConflictException('A auditoria já tem pedidos ou constatações');
    await this.ctx.db.delete(audits).where(eq(audits.id, id));
    await this.audit.record({ action: 'AUDIT_DELETE', entityType: 'audits', entityId: id, before: a });
  }

  private async validateAudit(
    orgId: string,
    b: Partial<Pick<Audit, 'auditType' | 'frameworkId' | 'periodStart' | 'periodEnd' | 'scheduledDate'>> & {
      leadAuditorId?: string | null;
    },
  ) {
    if (b.frameworkId) {
      const [fw] = await this.ctx.db
        .select({ code: frameworks.code })
        .from(organizationFrameworks)
        .innerJoin(frameworks, eq(frameworks.id, organizationFrameworks.frameworkId))
        .where(
          and(
            eq(organizationFrameworks.organizationId, orgId),
            eq(organizationFrameworks.frameworkId, b.frameworkId),
          ),
        );
      if (!fw) throw new BadRequestException('O referencial não está no âmbito da entidade');
      if (b.auditType?.startsWith('SOC2') && !fw.code.startsWith('SOC2'))
        throw new BadRequestException('Uma auditoria SOC 2 tem de usar o referencial SOC 2');
    }
    if (b.periodStart && b.periodEnd && b.periodEnd <= b.periodStart)
      throw new BadRequestException('O fim do período tem de ser posterior ao início');
    if (b.auditType === 'SOC2_TYPE_II') {
      if (!b.periodStart || !b.periodEnd)
        throw new BadRequestException('SOC 2 Type II exige a janela de observação (início e fim)');
      const months = (Date.parse(b.periodEnd) - Date.parse(b.periodStart)) / (30.44 * 86_400_000);
      if (months < 2.9 || months > 12.5)
        throw new BadRequestException('A janela de observação SOC 2 Type II deve ter entre 3 e 12 meses');
    }
    if (b.leadAuditorId) {
      const roles = await this.rolesOf(b.leadAuditorId, orgId);
      if (!roles.some((r) => AUDITOR_ROLES.includes(r)))
        throw new BadRequestException(
          'O auditor líder tem de ter o papel de auditor na entidade ou na Holding',
        );
    }
  }

  // --------------------------------------------------------------------------
  // Programa de auditoria interna e cobertura SOC 2
  // --------------------------------------------------------------------------
  async programme(orgId: string, q: I<typeof ProgrammeQuerySchema>) {
    this.assertRead();
    if (!this.fullRead) throw new ForbiddenException('Sem permissão para esta ação');
    const fws = await this.ctx.db
      .select({ id: frameworks.id, code: frameworks.code, name: frameworks.shortName })
      .from(organizationFrameworks)
      .innerJoin(frameworks, eq(frameworks.id, organizationFrameworks.frameworkId))
      .where(
        and(
          eq(organizationFrameworks.organizationId, orgId),
          q.frameworkId ? eq(frameworks.id, q.frameworkId) : undefined,
        ),
      )
      .orderBy(asc(frameworks.code));
    const t = today();
    const lastTests = await this.ctx.db
      .select({ oc: controlTests.organizationControlId, last: sql<string>`max(${controlTests.testedAt})` })
      .from(controlTests)
      .where(
        and(
          eq(controlTests.organizationId, orgId),
          ne(controlTests.result, 'PENDING'),
          isNotNull(controlTests.testedAt),
        ),
      )
      .groupBy(controlTests.organizationControlId);
    const lastBy = new Map(lastTests.map((r) => [r.oc, r.last]));
    const year = Number(t.slice(0, 4));
    const yearAudits = await this.ctx.db
      .select({
        id: audits.id,
        title: audits.title,
        auditType: audits.auditType,
        frameworkId: audits.frameworkId,
        status: audits.status,
        scheduledDate: audits.scheduledDate,
      })
      .from(audits)
      .where(and(eq(audits.organizationId, orgId), sql`extract(year from ${audits.scheduledDate}) = ${year}`))
      .orderBy(asc(audits.scheduledDate));

    const out = [];
    for (const fw of fws) {
      const controls = await this.ctx.db
        .select({
          id: organizationControls.id,
          code: frameworkControls.controlCode,
          title: frameworkControls.title,
        })
        .from(organizationControls)
        .innerJoin(frameworkControls, eq(frameworkControls.id, organizationControls.controlId))
        .where(
          and(
            eq(organizationControls.organizationId, orgId),
            eq(organizationControls.isApplicable, true),
            inFramework(fw.id),
          ),
        )
        .orderBy(asc(frameworkControls.sortOrder));
      const cov = programmeCoverage(
        controls.map((c) => ({ ...c, lastTestedAt: lastBy.get(c.id) ?? null })),
        q.cycleMonths,
        t,
      );
      const audited = yearAudits.filter((a) => a.frameworkId === fw.id);
      const alerts: string[] = [];
      if (!audited.some((a) => a.auditType.startsWith('INTERNAL')))
        alerts.push(
          `Sem auditoria interna planeada em ${year} (ISO 27001, 9.2: auditorias a intervalos planeados)`,
        );
      if (cov.neverTested) alerts.push(`${cov.neverTested} controlos aplicáveis nunca foram testados`);
      // Ritmo esperado: no fim de cada ano do ciclo, pelo menos a fração proporcional dos controlos testada.
      const expected = Math.min(1, 12 / q.cycleMonths);
      if (cov.total && cov.ratio < expected)
        alerts.push(
          `Cobertura de ${Math.round(cov.ratio * 100)}% abaixo do ritmo necessário (${Math.round(expected * 100)}% por ano para cobrir o ciclo de ${q.cycleMonths} meses)`,
        );
      out.push({
        framework: fw,
        ...cov,
        uncovered: cov.uncovered.slice(0, 50),
        audits: audited,
        alerts,
      });
    }
    const [overdueFindings] = await this.ctx.db
      .select({ n: count() })
      .from(auditFindings)
      .where(
        and(
          eq(auditFindings.organizationId, orgId),
          ne(auditFindings.status, 'VERIFIED_CLOSED'),
          sql`${auditFindings.dueDate} < current_date`,
        ),
      );
    const [overdueRequests] = await this.ctx.db
      .select({ n: count() })
      .from(auditRequests)
      .where(
        and(
          eq(auditRequests.organizationId, orgId),
          inArray(auditRequests.status, ['OPEN', 'RETURNED']),
          sql`${auditRequests.dueDate} < current_date`,
        ),
      );
    return {
      year,
      cycleMonths: q.cycleMonths,
      frameworks: out,
      overdueFindings: Number(overdueFindings?.n ?? 0),
      overdueRequests: Number(overdueRequests?.n ?? 0),
    };
  }

  /**
   * Janela SOC 2 Type II: para cada controlo aplicável do referencial, as ocorrências esperadas pela frequência e as
   * que têm evidência datada (valid_from) dentro do período; lacunas primeiro.
   */
  async soc2Coverage(orgId: string, id: string) {
    this.assertRead();
    if (!this.fullRead) throw new ForbiddenException('Sem permissão para esta ação');
    const a = await this.load(orgId, id);
    if (!a.periodStart || !a.periodEnd)
      throw new BadRequestException('A auditoria não tem janela de observação');
    const controls = await this.ctx.db
      .select({
        id: organizationControls.id,
        code: frameworkControls.controlCode,
        title: frameworkControls.title,
        frequency: organizationControls.controlFrequency,
        mappedFrom: mappedFrom(a.frameworkId),
      })
      .from(organizationControls)
      .innerJoin(frameworkControls, eq(frameworkControls.id, organizationControls.controlId))
      .where(
        and(
          eq(organizationControls.organizationId, orgId),
          eq(organizationControls.isApplicable, true),
          inFramework(a.frameworkId),
        ),
      )
      .orderBy(asc(frameworkControls.sortOrder));
    const ev = controls.length
      ? await this.ctx.db
          .select({ oc: controlEvidences.organizationControlId, d: evidences.validFrom })
          .from(controlEvidences)
          .innerJoin(evidences, eq(evidences.id, controlEvidences.evidenceId))
          .where(
            and(
              eq(controlEvidences.organizationId, orgId),
              inArray(
                controlEvidences.organizationControlId,
                controls.map((c) => c.id),
              ),
              ne(evidences.status, 'REJECTED'),
              gte(evidences.validFrom, a.periodStart),
              lte(evidences.validFrom, a.periodEnd),
            ),
          )
      : [];
    const tests = controls.length
      ? await this.ctx.db
          .select({
            oc: controlTests.organizationControlId,
            result: controlTests.result,
            testType: controlTests.testType,
          })
          .from(controlTests)
          .where(and(eq(controlTests.organizationId, orgId), eq(controlTests.auditId, id)))
      : [];
    const rows = controls.map((c) => {
      const periods = expectedPeriods(c.frequency as Frequency | null, a.periodStart!, a.periodEnd!);
      const cov = windowCoverage(
        periods,
        ev.filter((e) => e.oc === c.id).map((e) => e.d),
      );
      const toe = tests.find((t) => t.oc === c.id && t.testType === 'OPERATING_EFFECTIVENESS');
      return {
        organizationControlId: c.id,
        code: c.code,
        title: c.title,
        mappedFrom: c.mappedFrom,
        frequency: c.frequency,
        frequencyMissing: !c.frequency,
        expected: cov.expected,
        covered: cov.covered,
        ratio: cov.ratio,
        missingCount: cov.missing.length,
        missing: cov.missing.slice(0, 12).map((p) => p.label),
        evidenceCount: ev.filter((e) => e.oc === c.id).length,
        toeResult: (toe?.result as TestResult | undefined) ?? null,
      };
    });
    rows.sort((x, y) => x.ratio - y.ratio || x.code.localeCompare(y.code, 'pt', { numeric: true }));
    return {
      window: { start: a.periodStart, end: a.periodEnd },
      summary: {
        controls: rows.length,
        fullyCovered: rows.filter((r) => r.ratio === 1).length,
        withGaps: rows.filter((r) => r.ratio < 1).length,
        withoutFrequency: rows.filter((r) => r.frequencyMissing).length,
        overallRatio: rows.length
          ? Math.round(
              (rows.reduce((t, r) => t + r.covered, 0) /
                Math.max(
                  1,
                  rows.reduce((t, r) => t + r.expected, 0),
                )) *
                1000,
            ) / 1000
          : 1,
      },
      controls: rows,
    };
  }

  // --------------------------------------------------------------------------
  // PBC — lista de pedidos do auditor
  // --------------------------------------------------------------------------
  async requests(orgId: string, auditId: string) {
    this.assertRead();
    await this.load(orgId, auditId);
    const assignedOnly = !this.fullRead;
    const rows = await this.ctx.db
      .select({
        r: auditRequests,
        assigneeName: users.fullName,
        code: frameworkControls.controlCode,
        controlTitle: frameworkControls.title,
      })
      .from(auditRequests)
      .leftJoin(users, eq(users.id, auditRequests.assigneeId))
      .leftJoin(organizationControls, eq(organizationControls.id, auditRequests.organizationControlId))
      .leftJoin(frameworkControls, eq(frameworkControls.id, organizationControls.controlId))
      .where(
        and(
          eq(auditRequests.organizationId, orgId),
          eq(auditRequests.auditId, auditId),
          assignedOnly ? eq(auditRequests.assigneeId, this.me) : undefined,
        ),
      )
      .orderBy(asc(auditRequests.dueDate), asc(auditRequests.createdAt));
    const evIds = [...new Set(rows.flatMap((r) => r.r.evidenceIds))];
    const evs = evIds.length
      ? await this.ctx.db
          .select({
            id: evidences.id,
            title: evidences.title,
            status: evidences.status,
            sha256Hash: evidences.sha256Hash,
          })
          .from(evidences)
          .where(and(eq(evidences.organizationId, orgId), inArray(evidences.id, evIds)))
      : [];
    const t = today();
    return rows.map(({ r, ...rest }) => ({
      ...r,
      ...rest,
      evidences: r.evidenceIds.map(
        (id) => evs.find((e) => e.id === id) ?? { id, title: '(removida)', status: null, sha256Hash: null },
      ),
      overdue: !!r.dueDate && r.dueDate < t && (r.status === 'OPEN' || r.status === 'RETURNED'),
    }));
  }

  /** Pedidos PBC atribuídos ao utilizador nesta entidade e ainda por entregar. */
  async myRequests(orgId: string) {
    if (!can(this.roles, 'audits.manage', 'read') && !can(this.roles, 'evidence.submit', 'write'))
      throw new ForbiddenException('Sem permissão para esta ação');
    return this.ctx.db
      .select({ r: auditRequests, auditTitle: audits.title })
      .from(auditRequests)
      .innerJoin(audits, eq(audits.id, auditRequests.auditId))
      .where(
        and(
          eq(auditRequests.organizationId, orgId),
          eq(auditRequests.assigneeId, this.me),
          inArray(auditRequests.status, ['OPEN', 'RETURNED']),
        ),
      )
      .orderBy(asc(auditRequests.dueDate));
  }

  async createRequest(orgId: string, auditId: string, b: I<typeof RequestSchema>) {
    const a = await this.load(orgId, auditId);
    if (!canManage(this.roles, 'audits.manage') && !this.isAuditorOf(a))
      throw new ForbiddenException('Sem permissão para criar pedidos');
    if (a.status === 'COMPLETED') throw new ConflictException('A auditoria está concluída');
    await this.validateRequestRefs(orgId, b);
    const [row] = await this.ctx.db
      .insert(auditRequests)
      .values({ organizationId: orgId, auditId, ...b, evidenceIds: [] })
      .returning();
    await this.audit.record({
      action: 'PBC_CREATE',
      entityType: 'audit_requests',
      entityId: row!.id,
      after: row,
    });
    if (row!.assigneeId)
      await notifyUsers(
        this.ctx.db,
        orgId,
        [row!.assigneeId],
        'ASSIGNMENT',
        `Pedido de auditoria (${a.title}): ${row!.description.slice(0, 120)}`,
        `/audits?id=${auditId}&tab=pbc`,
      );
    return row;
  }

  async updateRequest(orgId: string, auditId: string, requestId: string, b: I<typeof UpdateRequestSchema>) {
    const a = await this.load(orgId, auditId);
    if (!canManage(this.roles, 'audits.manage') && !this.isAuditorOf(a))
      throw new ForbiddenException('Sem permissão para alterar pedidos');
    const before = await this.loadRequest(orgId, auditId, requestId);
    if (before.status === 'ACCEPTED') throw new ConflictException('Pedido já aceite');
    await this.validateRequestRefs(orgId, b);
    const [after] = await this.ctx.db
      .update(auditRequests)
      .set(b)
      .where(eq(auditRequests.id, requestId))
      .returning();
    await this.audit.record({
      action: 'PBC_UPDATE',
      entityType: 'audit_requests',
      entityId: requestId,
      before,
      after,
    });
    if (b.assigneeId && b.assigneeId !== before.assigneeId)
      await notifyUsers(
        this.ctx.db,
        orgId,
        [b.assigneeId],
        'ASSIGNMENT',
        `Pedido de auditoria (${a.title}): ${after!.description.slice(0, 120)}`,
        `/audits?id=${auditId}&tab=pbc`,
      );
    return after;
  }

  async removeRequest(orgId: string, auditId: string, requestId: string) {
    const a = await this.load(orgId, auditId);
    if (!canManage(this.roles, 'audits.manage') && !this.isAuditorOf(a))
      throw new ForbiddenException('Sem permissão para remover pedidos');
    const before = await this.loadRequest(orgId, auditId, requestId);
    if (before.status !== 'OPEN' || before.evidenceIds.length)
      throw new ConflictException('Só pedidos em aberto e sem entregas podem ser removidos');
    await this.ctx.db.delete(auditRequests).where(eq(auditRequests.id, requestId));
    await this.audit.record({
      action: 'PBC_DELETE',
      entityType: 'audit_requests',
      entityId: requestId,
      before,
    });
  }

  /** Entrega das evidências pelo responsável (ou pelo CISO). */
  async submitRequest(orgId: string, auditId: string, requestId: string, b: I<typeof SubmitRequestSchema>) {
    const a = await this.load(orgId, auditId);
    const before = await this.loadRequest(orgId, auditId, requestId);
    const isAssignee = before.assigneeId === this.me;
    if (!isAssignee && !canManage(this.roles, 'audits.manage'))
      throw new ForbiddenException('Só o responsável do pedido ou o CISO podem entregar');
    if (!['OPEN', 'RETURNED'].includes(before.status))
      throw new ConflictException('O pedido não está à espera de entrega');
    if (a.status === 'COMPLETED') throw new ConflictException('A auditoria está concluída');
    const ids = [...new Set(b.evidenceIds)];
    const evs = await this.ctx.db
      .select({ id: evidences.id, status: evidences.status })
      .from(evidences)
      .where(and(eq(evidences.organizationId, orgId), inArray(evidences.id, ids)));
    if (evs.length !== ids.length) throw new BadRequestException('Evidência fora do âmbito da entidade');
    if (evs.some((e) => e.status === 'REJECTED' || e.status === 'EXPIRED'))
      throw new BadRequestException('Não pode entregar evidências expiradas ou rejeitadas');
    const [after] = await this.ctx.db
      .update(auditRequests)
      .set({
        status: 'SUBMITTED',
        evidenceIds: ids,
        submittedAt: nowSql(),
        submittedBy: this.me,
        submissionNote: b.note ?? null,
        reviewComment: null,
      })
      .where(eq(auditRequests.id, requestId))
      .returning();
    await this.audit.record({
      action: 'PBC_SUBMIT',
      entityType: 'audit_requests',
      entityId: requestId,
      before,
      after,
    });
    const title = `Entrega para revisão (${a.title}): ${before.description.slice(0, 120)}`;
    await notifyRoles(
      this.ctx.db,
      orgId,
      AUDITOR_NOTIFY,
      true,
      'APPROVAL',
      title,
      `/audits?id=${auditId}&tab=pbc`,
    );
    if (a.leadAuditorId)
      await notifyUsers(
        this.ctx.db,
        orgId,
        [a.leadAuditorId],
        'APPROVAL',
        title,
        `/audits?id=${auditId}&tab=pbc`,
      );
    return after;
  }

  /** Revisão pelo auditor: aceitar ou devolver com comentário. */
  async reviewRequest(orgId: string, auditId: string, requestId: string, b: I<typeof ReviewRequestSchema>) {
    const a = await this.load(orgId, auditId);
    this.assertAuditor(a);
    const before = await this.loadRequest(orgId, auditId, requestId);
    if (before.status !== 'SUBMITTED') throw new ConflictException('O pedido não está entregue');
    if (before.submittedBy === this.me)
      throw new ForbiddenException('Não pode rever uma entrega feita por si');
    const [after] = await this.ctx.db
      .update(auditRequests)
      .set({
        status: b.decision === 'ACCEPT' ? 'ACCEPTED' : 'RETURNED',
        reviewedAt: nowSql(),
        reviewedBy: this.me,
        reviewComment: b.comment ?? null,
      })
      .where(eq(auditRequests.id, requestId))
      .returning();
    await this.audit.record({
      action: b.decision === 'ACCEPT' ? 'PBC_ACCEPT' : 'PBC_RETURN',
      entityType: 'audit_requests',
      entityId: requestId,
      before,
      after,
    });
    await notifyUsers(
      this.ctx.db,
      orgId,
      [before.assigneeId, before.submittedBy],
      b.decision === 'ACCEPT' ? 'APPROVAL' : 'DEADLINE',
      `${b.decision === 'ACCEPT' ? 'Entrega aceite' : 'Entrega devolvida'} (${a.title}): ${before.description.slice(0, 100)}`,
      `/audits?id=${auditId}&tab=pbc`,
    );
    return after;
  }

  private async validateRequestRefs(
    orgId: string,
    b: { organizationControlId?: string | null; assigneeId?: string | null },
  ) {
    if (b.organizationControlId) await this.assertOrgControl(orgId, b.organizationControlId);
    if (b.assigneeId && !(await this.rolesOf(b.assigneeId, orgId)).length)
      throw new BadRequestException('O responsável tem de ter um papel ativo na entidade');
  }

  // --------------------------------------------------------------------------
  // Constatações e CAPA
  // --------------------------------------------------------------------------
  async findings(orgId: string, auditId: string) {
    this.assertRead();
    await this.load(orgId, auditId);
    const rows = await this.ctx.db
      .select({
        f: auditFindings,
        ownerName: users.fullName,
        code: frameworkControls.controlCode,
        controlTitle: frameworkControls.title,
      })
      .from(auditFindings)
      .leftJoin(users, eq(users.id, auditFindings.ownerUserId))
      .leftJoin(frameworkControls, eq(frameworkControls.id, auditFindings.controlId))
      .where(
        and(
          eq(auditFindings.organizationId, orgId),
          eq(auditFindings.auditId, auditId),
          !this.fullRead ? eq(auditFindings.ownerUserId, this.me) : undefined,
        ),
      )
      .orderBy(
        sql`CASE ${auditFindings.findingType} WHEN 'MAJOR_NC' THEN 0 WHEN 'MINOR_NC' THEN 1 WHEN 'OBSERVATION' THEN 2 ELSE 3 END`,
        asc(auditFindings.createdAt),
      );
    const t = today();
    return rows.map(({ f, ...rest }) => ({
      ...f,
      ...rest,
      overdue: !!f.dueDate && f.dueDate < t && f.status !== 'VERIFIED_CLOSED',
    }));
  }

  async createFinding(orgId: string, auditId: string, b: I<typeof FindingSchema>) {
    const a = await this.load(orgId, auditId);
    if (!canManage(this.roles, 'audits.manage') && !this.isAuditorOf(a))
      throw new ForbiddenException('Sem permissão para registar constatações');
    let controlId: string | null = null;
    if (b.organizationControlId)
      controlId = (await this.assertOrgControl(orgId, b.organizationControlId)).controlId;
    if (b.ownerUserId && !(await this.rolesOf(b.ownerUserId, orgId)).length)
      throw new BadRequestException('O responsável tem de ter um papel ativo na entidade');
    const days = defaultCapaDays(b.findingType as FindingType);
    const [row] = await this.ctx.db
      .insert(auditFindings)
      .values({
        organizationId: orgId,
        auditId,
        ...b,
        controlId,
        dueDate: b.dueDate ?? (days ? plusDays(days) : null),
        createdBy: this.me,
      })
      .returning();
    await this.audit.record({
      action: 'FINDING_CREATE',
      entityType: 'audit_findings',
      entityId: row!.id,
      after: row,
    });
    // Uma não conformidade maior retira o controlo do estado "implementado" até à verificação da correção.
    if (b.findingType === 'MAJOR_NC' && b.organizationControlId)
      await this.degradeControl(orgId, b.organizationControlId, `NC maior: ${a.title}`);
    if (row!.ownerUserId)
      await notifyUsers(
        this.ctx.db,
        orgId,
        [row!.ownerUserId],
        'ASSIGNMENT',
        `Constatação de auditoria (${labelOf(row!.findingType)}): ${row!.description.slice(0, 100)}`,
        `/audits?id=${auditId}&tab=findings`,
      );
    if (b.findingType === 'MAJOR_NC')
      await notifyRoles(
        this.ctx.db,
        orgId,
        CISO_NOTIFY,
        true,
        'DEADLINE',
        `NC maior em ${a.title}`,
        `/audits?id=${auditId}&tab=findings`,
      );
    return row;
  }

  async updateFinding(orgId: string, auditId: string, findingId: string, b: I<typeof UpdateFindingSchema>) {
    const a = await this.load(orgId, auditId);
    const before = await this.loadFinding(orgId, auditId, findingId);
    const isOwner = before.ownerUserId === this.me;
    const manager = canManage(this.roles, 'audits.manage') || this.isAuditorOf(a);
    if (!manager && !isOwner) throw new ForbiddenException('Sem permissão para alterar a constatação');
    if (before.status === 'VERIFIED_CLOSED') throw new ConflictException('Constatação fechada');
    // O responsável só preenche a análise de causa e a ação corretiva.
    if (!manager && Object.keys(b).some((k) => k !== 'rootCause' && k !== 'correctiveAction'))
      throw new ForbiddenException('Só pode preencher a causa raiz e a ação corretiva');
    // A classificação é do auditor (independência).
    if (b.findingType && b.findingType !== before.findingType && !this.isAuditorOf(a))
      throw new ForbiddenException('Só o auditor pode reclassificar a constatação');
    const patch: Partial<Finding> = { ...b };
    if (b.organizationControlId !== undefined)
      patch.controlId = b.organizationControlId
        ? (await this.assertOrgControl(orgId, b.organizationControlId)).controlId
        : null;
    if (b.ownerUserId && !(await this.rolesOf(b.ownerUserId, orgId)).length)
      throw new BadRequestException('O responsável tem de ter um papel ativo na entidade');
    const [after] = await this.ctx.db
      .update(auditFindings)
      .set(patch)
      .where(eq(auditFindings.id, findingId))
      .returning();
    await this.audit.record({
      action: 'FINDING_UPDATE',
      entityType: 'audit_findings',
      entityId: findingId,
      before,
      after,
    });
    if (b.ownerUserId && b.ownerUserId !== before.ownerUserId)
      await notifyUsers(
        this.ctx.db,
        orgId,
        [b.ownerUserId],
        'ASSIGNMENT',
        `Constatação de auditoria atribuída: ${after!.description.slice(0, 100)}`,
        `/audits?id=${auditId}&tab=findings`,
      );
    return after;
  }

  /** Submissão da CAPA (análise de causa raiz e ação corretiva) pelo responsável. */
  async submitCapa(orgId: string, auditId: string, findingId: string, b: I<typeof CapaSchema>) {
    const a = await this.load(orgId, auditId);
    const before = await this.loadFinding(orgId, auditId, findingId);
    if (before.ownerUserId !== this.me && !canManage(this.roles, 'audits.manage'))
      throw new ForbiddenException('Só o responsável ou o CISO podem submeter a ação corretiva');
    if (before.status !== 'OPEN') throw new ConflictException('A constatação não está em aberto');
    const [after] = await this.ctx.db
      .update(auditFindings)
      .set({ ...b, status: 'CAPA_SUBMITTED', capaSubmittedAt: nowSql() })
      .where(eq(auditFindings.id, findingId))
      .returning();
    await this.audit.record({
      action: 'FINDING_CAPA',
      entityType: 'audit_findings',
      entityId: findingId,
      before,
      after,
    });
    const title = `Ação corretiva para verificação (${a.title}): ${before.description.slice(0, 100)}`;
    await notifyRoles(
      this.ctx.db,
      orgId,
      AUDITOR_NOTIFY,
      true,
      'APPROVAL',
      title,
      `/audits?id=${auditId}&tab=findings`,
    );
    if (a.leadAuditorId)
      await notifyUsers(
        this.ctx.db,
        orgId,
        [a.leadAuditorId],
        'APPROVAL',
        title,
        `/audits?id=${auditId}&tab=findings`,
      );
    return after;
  }

  /** Verificação da eficácia da correção pelo auditor: fecha, ou reabre com notas. */
  async verifyFinding(orgId: string, auditId: string, findingId: string, b: I<typeof VerifyFindingSchema>) {
    const a = await this.load(orgId, auditId);
    this.assertAuditor(a);
    const before = await this.loadFinding(orgId, auditId, findingId);
    const informative = before.findingType === 'OBSERVATION' || before.findingType === 'OFI';
    if (
      b.decision === 'CLOSE' &&
      before.status !== 'CAPA_SUBMITTED' &&
      !(informative && before.status === 'OPEN')
    )
      throw new ConflictException('Uma não conformidade só fecha depois de submetida a ação corretiva');
    if (b.decision === 'REOPEN' && before.status !== 'CAPA_SUBMITTED')
      throw new ConflictException('Só uma ação corretiva submetida pode ser devolvida');
    const [after] = await this.ctx.db
      .update(auditFindings)
      .set(
        b.decision === 'CLOSE'
          ? {
              status: 'VERIFIED_CLOSED',
              verifiedAt: nowSql(),
              verifiedBy: this.me,
              verificationNotes: b.notes ?? null,
            }
          : { status: 'OPEN', verificationNotes: b.notes ?? null, capaSubmittedAt: null },
      )
      .where(eq(auditFindings.id, findingId))
      .returning();
    await this.audit.record({
      action: b.decision === 'CLOSE' ? 'FINDING_CLOSE' : 'FINDING_REOPEN',
      entityType: 'audit_findings',
      entityId: findingId,
      before,
      after,
    });
    if (before.ownerUserId)
      await notifyUsers(
        this.ctx.db,
        orgId,
        [before.ownerUserId],
        b.decision === 'CLOSE' ? 'APPROVAL' : 'DEADLINE',
        `${b.decision === 'CLOSE' ? 'Constatação fechada' : 'Ação corretiva devolvida'}: ${before.description.slice(0, 100)}`,
        `/audits?id=${auditId}&tab=findings`,
      );
    return after;
  }

  // --------------------------------------------------------------------------
  // Testes de controlos (ToD / ToE)
  // --------------------------------------------------------------------------
  async tests(orgId: string, q: I<typeof ControlTestQuerySchema>) {
    this.assertRead();
    const rows = await this.ctx.db
      .select({
        t: controlTests,
        code: frameworkControls.controlCode,
        controlTitle: frameworkControls.title,
        framework: frameworks.code,
        testerName: users.fullName,
        auditTitle: audits.title,
        controlOwnerId: organizationControls.ownerUserId,
      })
      .from(controlTests)
      .innerJoin(organizationControls, eq(organizationControls.id, controlTests.organizationControlId))
      .innerJoin(frameworkControls, eq(frameworkControls.id, organizationControls.controlId))
      .innerJoin(frameworks, eq(frameworks.id, frameworkControls.frameworkId))
      .leftJoin(users, eq(users.id, controlTests.testedBy))
      .leftJoin(audits, eq(audits.id, controlTests.auditId))
      .where(
        and(
          eq(controlTests.organizationId, orgId),
          q.auditId ? eq(controlTests.auditId, q.auditId) : undefined,
          q.organizationControlId
            ? eq(controlTests.organizationControlId, q.organizationControlId)
            : undefined,
          !this.fullRead ? eq(organizationControls.ownerUserId, this.me) : undefined,
        ),
      )
      .orderBy(desc(controlTests.createdAt))
      .limit(500);
    return rows.map(({ t, ...rest }) => ({
      ...t,
      ...rest,
      recommendedSample: recommendedSample(t.controlFrequency as Frequency | null, t.populationSize),
      suggestedResult:
        t.sampleSize != null ? suggestResult(t.testType as 'DESIGN', t.sampleSize, t.exceptionsFound) : null,
    }));
  }

  /** Orientação para a amostra: população esperada pela frequência e dimensão recomendada. */
  async sampleGuide(orgId: string, q: I<typeof SampleGuideQuerySchema>) {
    this.assertRead();
    const oc = await this.assertOrgControl(orgId, q.organizationControlId);
    const freq = oc.controlFrequency as Frequency | null;
    const population =
      q.periodStart && q.periodEnd && freq && !['CONTINUOUS', 'AD_HOC'].includes(freq)
        ? expectedPeriods(freq, q.periodStart, q.periodEnd).length
        : null;
    return { frequency: freq, population, recommended: recommendedSample(freq, population) };
  }

  async createTest(orgId: string, b: I<typeof ControlTestSchema>) {
    this.assertManage();
    const oc = await this.assertOrgControl(orgId, b.organizationControlId);
    if (oc.ownerUserId === this.me)
      throw new ForbiddenException('O responsável do controlo não o pode testar (independência)');
    await this.validateTest(orgId, b);
    const frequency = b.controlFrequency ?? (oc.controlFrequency as Frequency | null) ?? null;
    const population =
      b.populationSize ??
      (b.testType === 'OPERATING_EFFECTIVENESS' &&
      b.periodStart &&
      b.periodEnd &&
      frequency &&
      !['CONTINUOUS', 'AD_HOC'].includes(frequency)
        ? expectedPeriods(frequency, b.periodStart, b.periodEnd).length
        : null);
    const [row] = await this.ctx.db
      .insert(controlTests)
      .values({
        organizationId: orgId,
        ...b,
        controlFrequency: frequency,
        populationSize: population,
        sampleSize:
          b.sampleSize ?? (b.testType === 'DESIGN' ? 1 : recommendedSample(frequency, population).min),
        createdBy: this.me,
      })
      .returning();
    await this.audit.record({
      action: 'CONTROL_TEST_CREATE',
      entityType: 'control_tests',
      entityId: row!.id,
      after: row,
    });
    return row;
  }

  async updateTest(orgId: string, id: string, b: I<typeof UpdateControlTestSchema>) {
    this.assertManage();
    const before = await this.loadTest(orgId, id);
    if (before.result !== 'PENDING')
      throw new ConflictException('Teste concluído: os resultados são imutáveis');
    const oc = await this.assertOrgControl(orgId, before.organizationControlId);
    if (oc.ownerUserId === this.me)
      throw new ForbiddenException('O responsável do controlo não o pode testar (independência)');
    const merged = { ...before, ...b };
    await this.validateTest(orgId, merged);
    const exceptions = merged.exceptionsFound ?? 0;
    if (merged.sampleSize != null && exceptions > merged.sampleSize)
      throw new BadRequestException('As exceções não podem exceder a amostra');
    if (
      merged.populationSize != null &&
      merged.sampleSize != null &&
      merged.sampleSize > merged.populationSize
    )
      throw new BadRequestException('A amostra não pode exceder a população');
    const concluding = b.result && b.result !== 'PENDING';
    if (concluding) {
      const err = validateResult(b.result as TestResult, exceptions);
      if (err) throw new BadRequestException(err);
      if (exceptions > 0 && !merged.exceptionsDescription)
        throw new BadRequestException('Descreva as exceções encontradas');
      if (!merged.conclusion) throw new BadRequestException('Registe a conclusão do teste');
      if (merged.testType === 'OPERATING_EFFECTIVENESS' && !merged.sampleEvidenceIds?.length)
        throw new BadRequestException(
          'Um teste de eficácia operacional tem de referenciar as evidências da amostra',
        );
    }
    const [after] = await this.ctx.db
      .update(controlTests)
      .set({ ...b, ...(concluding ? { testedBy: this.me, testedAt: nowSql() } : {}) })
      .where(eq(controlTests.id, id))
      .returning();
    await this.audit.record({
      action: concluding ? 'CONTROL_TEST_CONCLUDED' : 'CONTROL_TEST_UPDATE',
      entityType: 'control_tests',
      entityId: id,
      before,
      after,
    });
    if (b.result === 'FAILED') {
      await this.degradeControl(orgId, before.organizationControlId, 'Teste de controlo falhado');
      if (oc.ownerUserId)
        await notifyUsers(
          this.ctx.db,
          orgId,
          [oc.ownerUserId],
          'DEADLINE',
          `Teste falhado no controlo ${oc.code}: rever a implementação`,
          `/audits?tab=tests&test=${id}`,
        );
    }
    return after;
  }

  async removeTest(orgId: string, id: string) {
    this.assertManage();
    const before = await this.loadTest(orgId, id);
    if (before.result !== 'PENDING') throw new ConflictException('Teste concluído: não pode ser removido');
    await this.ctx.db.delete(controlTests).where(eq(controlTests.id, id));
    await this.audit.record({
      action: 'CONTROL_TEST_DELETE',
      entityType: 'control_tests',
      entityId: id,
      before,
    });
  }

  private async validateTest(
    orgId: string,
    b: {
      auditId?: string | null;
      testType?: string;
      periodStart?: string | null;
      periodEnd?: string | null;
      sampleEvidenceIds?: string[];
    },
  ) {
    if (b.auditId) await this.load(orgId, b.auditId);
    if (b.testType === 'OPERATING_EFFECTIVENESS' && (!b.periodStart || !b.periodEnd))
      throw new BadRequestException('Um teste de eficácia operacional exige o período testado');
    if (b.periodStart && b.periodEnd && b.periodEnd < b.periodStart)
      throw new BadRequestException('O fim do período tem de ser posterior ao início');
    const ids = [...new Set(b.sampleEvidenceIds ?? [])];
    if (ids.length) {
      const found = await this.ctx.db
        .select({ id: evidences.id })
        .from(evidences)
        .where(and(eq(evidences.organizationId, orgId), inArray(evidences.id, ids)));
      if (found.length !== ids.length) throw new BadRequestException('Evidência fora do âmbito da entidade');
    }
  }

  // --------------------------------------------------------------------------
  // Trilho de auditoria (audit_logs, imutável)
  // --------------------------------------------------------------------------
  private assertLogs() {
    const ok =
      scopesFor(this.roles, 'audits.manage').some((s) => s !== 'ASSIGNED') ||
      canManage(this.roles, 'auditpack.export');
    if (!ok) throw new ForbiddenException('Sem permissão para consultar o trilho de auditoria');
  }

  private logWhere(orgId: string, q: Omit<I<typeof AuditLogQuerySchema>, 'page' | 'pageSize'>) {
    return and(
      eq(auditLogs.organizationId, orgId),
      q.entityType ? eq(auditLogs.entityType, q.entityType) : undefined,
      q.action ? ilike(auditLogs.action, `%${q.action}%`) : undefined,
      q.userId ? eq(auditLogs.userId, q.userId) : undefined,
      q.entityId ? eq(auditLogs.entityId, q.entityId) : undefined,
      q.from ? gte(auditLogs.createdAt, `${q.from}T00:00:00Z`) : undefined,
      q.to ? sql`${auditLogs.createdAt} < (${q.to}::date + 1)` : undefined,
    );
  }

  async logs(orgId: string, q: I<typeof AuditLogQuerySchema>) {
    this.assertLogs();
    const where = this.logWhere(orgId, q);
    const [{ n } = { n: 0 }] = await this.ctx.db.select({ n: count() }).from(auditLogs).where(where);
    const items = await this.ctx.db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        userId: auditLogs.userId,
        userName: users.fullName,
        userEmail: users.email,
        ipAddress: auditLogs.ipAddress,
        payloadDiff: auditLogs.payloadDiff,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.userId))
      .where(where)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    const types = await this.ctx.db
      .selectDistinct({ t: auditLogs.entityType })
      .from(auditLogs)
      .where(eq(auditLogs.organizationId, orgId))
      .orderBy(asc(auditLogs.entityType));
    return {
      total: Number(n),
      page: q.page,
      pageSize: q.pageSize,
      items: items.map((i) => ({ ...i, id: String(i.id) })),
      entityTypes: types.map((t) => t.t),
    };
  }

  async logsCsv(orgId: string, q: I<typeof AuditLogQuerySchema>) {
    this.assertLogs();
    const rows = await this.ctx.db
      .select({
        createdAt: auditLogs.createdAt,
        userEmail: users.email,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        ip: auditLogs.ipAddress,
        diff: auditLogs.payloadDiff,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.userId))
      .where(this.logWhere(orgId, q))
      .orderBy(desc(auditLogs.createdAt))
      .limit(50_000);
    await this.audit.record({
      action: 'AUDIT_LOG_EXPORT',
      entityType: 'audit_logs',
      entityId: orgId,
      after: { ...q, rows: rows.length },
    });
    return toCsv(
      ['Data/hora', 'Utilizador', 'Ação', 'Entidade', 'Id', 'IP', 'Alterações'],
      rows.map((r) => [
        r.createdAt,
        r.userEmail ?? 'sistema',
        r.action,
        r.entityType,
        r.entityId,
        r.ip,
        r.diff,
      ]),
    );
  }

  // --------------------------------------------------------------------------
  // Pacote de auditoria (assíncrono, gerado pelo worker)
  // --------------------------------------------------------------------------
  private assertPack() {
    if (!canManage(this.roles, 'auditpack.export'))
      throw new ForbiddenException('Sem permissão para exportar o pacote de auditoria');
  }

  async requestPack(orgId: string, b: I<typeof AuditPackSchema>) {
    this.assertPack();
    let frameworkId = b.frameworkId;
    if (b.auditId) {
      const a = await this.load(orgId, b.auditId);
      if (frameworkId && frameworkId !== a.frameworkId)
        throw new BadRequestException('O referencial não corresponde à auditoria');
      frameworkId = a.frameworkId;
    }
    const [fw] = await this.ctx.db
      .select({ id: organizationFrameworks.frameworkId })
      .from(organizationFrameworks)
      .where(
        and(
          eq(organizationFrameworks.organizationId, orgId),
          eq(organizationFrameworks.frameworkId, frameworkId!),
        ),
      );
    if (!fw) throw new BadRequestException('O referencial não está no âmbito da entidade');
    const [running] = await this.ctx.db
      .select({ id: reportRuns.id })
      .from(reportRuns)
      .where(
        and(
          eq(reportRuns.organizationId, orgId),
          eq(reportRuns.reportType, 'AUDIT_PACK'),
          inArray(reportRuns.status, ['QUEUED', 'RUNNING']),
          eq(reportRuns.requestedBy, this.me),
        ),
      )
      .limit(1);
    if (running) throw new ConflictException('Já tem um pacote de auditoria em preparação');
    const [run] = await this.ctx.db
      .insert(reportRuns)
      .values({
        organizationId: orgId,
        reportType: 'AUDIT_PACK',
        parameters: { frameworkId, auditId: b.auditId ?? null },
        requestedBy: this.me,
      })
      .returning();
    // O worker escuta este canal; a notificação só é entregue no COMMIT da transação do pedido.
    await this.ctx.db.execute(sql`SELECT pg_notify('report_runs', ${run!.id})`);
    await this.audit.record({
      action: 'AUDIT_PACK_REQUESTED',
      entityType: 'report_runs',
      entityId: run!.id,
      after: run,
    });
    return run;
  }

  async runs(orgId: string) {
    if (!canManage(this.roles, 'auditpack.export') && !canManage(this.roles, 'reports.manage'))
      throw new ForbiddenException('Sem permissão para esta ação');
    return this.ctx.db
      .select({ r: reportRuns, requesterName: users.fullName })
      .from(reportRuns)
      .leftJoin(users, eq(users.id, reportRuns.requestedBy))
      .where(eq(reportRuns.organizationId, orgId))
      .orderBy(desc(reportRuns.createdAt))
      .limit(100)
      .then((rows) =>
        rows.map(({ r, requesterName }) => {
          const { filePath: _p, ...rest } = r;
          return {
            ...rest,
            requesterName,
            fileSizeBytes: r.fileSizeBytes == null ? null : Number(r.fileSizeBytes),
          };
        }),
      );
  }

  async downloadRun(orgId: string, runId: string) {
    const [r] = await this.ctx.db
      .select()
      .from(reportRuns)
      .where(and(eq(reportRuns.id, runId), eq(reportRuns.organizationId, orgId)));
    if (!r) throw new NotFoundException('Execução não encontrada');
    const allowed =
      r.reportType === 'AUDIT_PACK'
        ? canManage(this.roles, 'auditpack.export')
        : canManage(this.roles, 'reports.manage');
    if (!allowed && r.requestedBy !== this.me) throw new ForbiddenException('Sem permissão para esta ação');
    if (r.status !== 'COMPLETED' || !r.filePath)
      throw new ConflictException('O ficheiro ainda não está disponível');
    if ((await storedSize(r.filePath)) === null)
      throw new NotFoundException('Ficheiro em falta no armazenamento');
    await this.audit.record({ action: 'REPORT_DOWNLOADED', entityType: 'report_runs', entityId: runId });
    const name = `${r.reportType === 'AUDIT_PACK' ? 'pacote-auditoria' : 'relatorio'}-${r.createdAt.slice(0, 10)}-${runId.slice(0, 8)}.zip`;
    return new StreamableFile(openStored(r.filePath), {
      type: 'application/zip',
      length: r.fileSizeBytes == null ? undefined : Number(r.fileSizeBytes),
      disposition: contentDisposition(name),
    });
  }

  // --------------------------------------------------------------------------
  private async load(orgId: string, id: string): Promise<Audit> {
    const [a] = await this.ctx.db
      .select()
      .from(audits)
      .where(and(eq(audits.id, id), eq(audits.organizationId, orgId)));
    if (!a) throw new NotFoundException('Auditoria não encontrada');
    return a;
  }

  private async loadRequest(orgId: string, auditId: string, id: string): Promise<Request> {
    const [r] = await this.ctx.db
      .select()
      .from(auditRequests)
      .where(
        and(
          eq(auditRequests.id, id),
          eq(auditRequests.auditId, auditId),
          eq(auditRequests.organizationId, orgId),
        ),
      );
    if (!r) throw new NotFoundException('Pedido não encontrado');
    return r;
  }

  private async loadFinding(orgId: string, auditId: string, id: string): Promise<Finding> {
    const [f] = await this.ctx.db
      .select()
      .from(auditFindings)
      .where(
        and(
          eq(auditFindings.id, id),
          eq(auditFindings.auditId, auditId),
          eq(auditFindings.organizationId, orgId),
        ),
      );
    if (!f) throw new NotFoundException('Constatação não encontrada');
    return f;
  }

  private async loadTest(orgId: string, id: string): Promise<Test> {
    const [t] = await this.ctx.db
      .select()
      .from(controlTests)
      .where(and(eq(controlTests.id, id), eq(controlTests.organizationId, orgId)));
    if (!t) throw new NotFoundException('Teste não encontrado');
    return t;
  }

  private async assertAssignedTo(auditId: string) {
    const [r] = await this.ctx.db
      .select({ id: auditRequests.id })
      .from(auditRequests)
      .where(and(eq(auditRequests.auditId, auditId), eq(auditRequests.assigneeId, this.me)))
      .limit(1);
    const [f] = await this.ctx.db
      .select({ id: auditFindings.id })
      .from(auditFindings)
      .where(and(eq(auditFindings.auditId, auditId), eq(auditFindings.ownerUserId, this.me)))
      .limit(1);
    if (!r && !f) throw new NotFoundException('Auditoria não encontrada');
  }

  private async assertOrgControl(orgId: string, id: string) {
    const [oc] = await this.ctx.db
      .select({
        id: organizationControls.id,
        controlId: organizationControls.controlId,
        ownerUserId: organizationControls.ownerUserId,
        controlFrequency: organizationControls.controlFrequency,
        status: organizationControls.implementationStatus,
        code: frameworkControls.controlCode,
      })
      .from(organizationControls)
      .innerJoin(frameworkControls, eq(frameworkControls.id, organizationControls.controlId))
      .where(and(eq(organizationControls.id, id), eq(organizationControls.organizationId, orgId)));
    if (!oc) throw new BadRequestException('Controlo fora do âmbito da entidade');
    return oc;
  }

  /** Controlo implementado passa a NEEDS_REVIEW (NC maior ou teste falhado). */
  private async degradeControl(orgId: string, organizationControlId: string, reason: string) {
    const [before] = await this.ctx.db
      .select()
      .from(organizationControls)
      .where(
        and(
          eq(organizationControls.id, organizationControlId),
          eq(organizationControls.organizationId, orgId),
        ),
      );
    if (!before || before.implementationStatus !== 'IMPLEMENTED') return;
    const [after] = await this.ctx.db
      .update(organizationControls)
      .set({ implementationStatus: 'NEEDS_REVIEW', updatedAt: nowSql() })
      .where(eq(organizationControls.id, organizationControlId))
      .returning();
    await this.audit.record({
      action: 'CONTROL_STATUS_UPDATED',
      entityType: 'organization_control',
      entityId: organizationControlId,
      before,
      after: { ...after, reason },
    });
  }

  /** Papéis efetivos (diretos e herdados) de um utilizador na entidade. */
  private async rolesOf(userId: string, orgId: string): Promise<Role[]> {
    const r = await this.ctx.db.execute(
      sql`SELECT roles FROM auth_org_context(${userId}::uuid, ${orgId}::uuid)`,
    );
    return ((r.rows[0] as { roles: Role[] | null } | undefined)?.roles ?? []) as Role[];
  }
}

const labelOf = (t: string) =>
  ({
    MAJOR_NC: 'NC maior',
    MINOR_NC: 'NC menor',
    OBSERVATION: 'observação',
    OFI: 'oportunidade de melhoria',
  })[t] ?? t;
