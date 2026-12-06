import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import {
  businessProcesses,
  dataSubjectRequests,
  dpias,
  frameworkControls,
  organizationControls,
  processingActivities,
  processingActivityControls,
  processingActivityVendors,
  userOrganizationRoles,
  users,
  vendors,
} from '../../db/generated/schema';
import type { MfaCrypto } from '../auth/mfa-crypto';
import { addMonths } from '../incidents/deadlines';
import { can, canManage } from '../rbac/permissions';
import { type Screening, screenDpia } from './dpia-screening';
import type {
  ActivityControlsSchema,
  ActivityVendorsSchema,
  DpiaSchema,
  DpoOpinionSchema,
  DsrExtendSchema,
  DsrSchema,
  DsrUpdateSchema,
  ProcessingActivitySchema,
  UpdateDpiaSchema,
  UpdateProcessingActivitySchema,
} from './privacy.schemas';

export const PII_CRYPTO = Symbol('PII_CRYPTO');
type Activity = typeof processingActivities.$inferSelect;

const DSR_FLOW: Record<string, string[]> = {
  RECEIVED: ['VERIFYING', 'IN_PROGRESS', 'REJECTED'],
  VERIFYING: ['IN_PROGRESS', 'REJECTED'],
  IN_PROGRESS: ['COMPLETED', 'REJECTED'],
  COMPLETED: [],
  REJECTED: [],
};

const csv = (v: unknown) => {
  const s =
    v === null || v === undefined
      ? ''
      : Array.isArray(v)
        ? v.join('; ')
        : typeof v === 'object'
          ? JSON.stringify(v)
          : String(v);
  // Neutraliza fórmulas (CSV injection) e escapa aspas.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

/**
 * Privacidade (secção 4.7): Registo das Atividades de Tratamento (Art. 30.º) com triagem de AIPD, AIPD (Art. 35.º)
 * com parecer do DPO e consulta prévia (Art. 36.º), e pedidos de titulares (Art. 12.º, n.º 3: 1 mês, prorrogável
 * por mais 2 meses com fundamentação comunicada dentro do primeiro mês). Os dados identificativos do requerente são
 * cifrados (AES-256-GCM) e só são decifrados na consulta individual, que fica registada na auditoria.
 */
@Injectable()
export class PrivacyService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    @Inject(PII_CRYPTO) private readonly crypto: MfaCrypto,
  ) {}

  private get roles() {
    return this.ctx.tenant.roles;
  }

  private assertRead() {
    if (!can(this.roles, 'privacy.manage', 'read'))
      throw new ForbiddenException('Sem permissão para esta ação');
  }

  private assertManage() {
    if (!canManage(this.roles, 'privacy.manage'))
      throw new ForbiddenException('Reservado ao Encarregado de Proteção de Dados');
  }

  private canAuthorDpia() {
    return canManage(this.roles, 'privacy.manage') || canManage(this.roles, 'risks.edit');
  }

  // --- RoPA -------------------------------------------------------------------

  async activities(orgId: string) {
    this.assertRead();
    const rows = await this.ctx.db
      .select({ a: processingActivities, ownerName: users.fullName, processName: businessProcesses.name })
      .from(processingActivities)
      .leftJoin(users, eq(users.id, processingActivities.ownerUserId))
      .leftJoin(businessProcesses, eq(businessProcesses.id, processingActivities.businessProcessId))
      .where(eq(processingActivities.organizationId, orgId))
      .orderBy(asc(processingActivities.name));
    const ids = rows.map((r) => r.a.id);
    const dp = ids.length
      ? await this.ctx.db
          .select({
            id: dpias.id,
            activityId: dpias.processingActivityId,
            status: dpias.status,
            residualRisk: dpias.residualRisk,
          })
          .from(dpias)
          .where(inArray(dpias.processingActivityId, ids))
          .orderBy(desc(dpias.createdAt))
      : [];
    const vcount = ids.length
      ? await this.ctx.db
          .select({
            activityId: processingActivityVendors.processingActivityId,
            n: sql<number>`count(*)::int`,
            noDpa: sql<number>`count(*) FILTER (WHERE NOT ${processingActivityVendors.dpaSigned})::int`,
          })
          .from(processingActivityVendors)
          .where(inArray(processingActivityVendors.processingActivityId, ids))
          .groupBy(processingActivityVendors.processingActivityId)
      : [];
    return rows.map(({ a, ownerName, processName }) => {
      const d = dp.find((x) => x.activityId === a.id) ?? null;
      const v = vcount.find((x) => x.activityId === a.id);
      return {
        ...a,
        ownerName,
        processName,
        screening: screenDpia(a.dpiaScreening as Screening),
        dpia: d,
        dpiaGap: !!a.dpiaRequired && (!d || d.status !== 'APPROVED'),
        vendorCount: v?.n ?? 0,
        vendorsWithoutDpa: v?.noDpa ?? 0,
      };
    });
  }

  async activity(orgId: string, id: string) {
    this.assertRead();
    const a = await this.loadActivity(orgId, id);
    const [vs, cs, dp] = await Promise.all([
      this.ctx.db
        .select({
          vendorId: vendors.id,
          name: vendors.name,
          tier: vendors.tier,
          dpaSigned: processingActivityVendors.dpaSigned,
        })
        .from(processingActivityVendors)
        .innerJoin(vendors, eq(vendors.id, processingActivityVendors.vendorId))
        .where(eq(processingActivityVendors.processingActivityId, id)),
      this.ctx.db
        .select({
          organizationControlId: organizationControls.id,
          controlCode: frameworkControls.controlCode,
          title: frameworkControls.title,
          status: organizationControls.implementationStatus,
        })
        .from(processingActivityControls)
        .innerJoin(
          organizationControls,
          eq(organizationControls.id, processingActivityControls.organizationControlId),
        )
        .innerJoin(frameworkControls, eq(frameworkControls.id, organizationControls.controlId))
        .where(eq(processingActivityControls.processingActivityId, id)),
      this.ctx.db
        .select()
        .from(dpias)
        .where(eq(dpias.processingActivityId, id))
        .orderBy(desc(dpias.createdAt)),
    ]);
    return {
      ...a,
      screening: screenDpia(a.dpiaScreening as Screening),
      vendors: vs,
      controls: cs,
      dpias: dp,
    };
  }

  async createActivity(orgId: string, input: z.infer<typeof ProcessingActivitySchema>) {
    this.assertManage();
    await this.assertRefs(orgId, input);
    const screening = screenDpia(input.dpiaScreening as Screening);
    const [row] = await this.ctx.db
      .insert(processingActivities)
      .values({
        ...input,
        organizationId: orgId,
        dpiaScreening: input.dpiaScreening,
        dpiaRequired: screening.required || input.specialCategories || null,
      })
      .returning();
    await this.audit.record({
      action: 'ROPA_CREATE',
      entityType: 'processing_activity',
      entityId: row!.id,
      after: row,
    });
    return this.activity(orgId, row!.id);
  }

  async updateActivity(orgId: string, id: string, input: z.infer<typeof UpdateProcessingActivitySchema>) {
    this.assertManage();
    const before = await this.loadActivity(orgId, id);
    await this.assertRefs(orgId, input);
    const patch: Partial<Activity> = { ...input } as Partial<Activity>;
    const screening = screenDpia((input.dpiaScreening ?? before.dpiaScreening) as Screening);
    patch.dpiaRequired = screening.required || (input.specialCategories ?? before.specialCategories);
    const [after] = await this.ctx.db
      .update(processingActivities)
      .set(patch)
      .where(eq(processingActivities.id, id))
      .returning();
    // Uma alteração material do tratamento obriga a rever a AIPD aprovada (Art. 35.º, n.º 11).
    const material = [
      'purposes',
      'personalDataCategories',
      'dataSubjectCategories',
      'specialCategories',
      'internationalTransfers',
      'dpiaScreening',
    ] as const;
    if (
      material.some((k) => input[k] !== undefined && JSON.stringify(input[k]) !== JSON.stringify(before[k]))
    )
      await this.ctx.db
        .update(dpias)
        .set({ status: 'REQUIRES_REVIEW' })
        .where(and(eq(dpias.processingActivityId, id), eq(dpias.status, 'APPROVED')));
    await this.audit.record({
      action: 'ROPA_UPDATE',
      entityType: 'processing_activity',
      entityId: id,
      before,
      after,
    });
    return this.activity(orgId, id);
  }

  async deleteActivity(orgId: string, id: string) {
    this.assertManage();
    const before = await this.loadActivity(orgId, id);
    const [d] = await this.ctx.db
      .select({ id: dpias.id })
      .from(dpias)
      .where(eq(dpias.processingActivityId, id))
      .limit(1);
    if (d) throw new ConflictException('A atividade tem AIPD associadas; não pode ser removida');
    await this.ctx.db
      .delete(processingActivityVendors)
      .where(eq(processingActivityVendors.processingActivityId, id));
    await this.ctx.db
      .delete(processingActivityControls)
      .where(eq(processingActivityControls.processingActivityId, id));
    await this.ctx.db.delete(processingActivities).where(eq(processingActivities.id, id));
    await this.audit.record({
      action: 'ROPA_DELETE',
      entityType: 'processing_activity',
      entityId: id,
      before,
    });
  }

  async setVendors(orgId: string, id: string, input: z.infer<typeof ActivityVendorsSchema>) {
    this.assertManage();
    await this.loadActivity(orgId, id);
    const ids = [...new Set(input.vendors.map((v) => v.vendorId))];
    if (ids.length) {
      const visible = await this.ctx.db
        .select({ id: vendors.id })
        .from(vendors)
        .where(
          and(
            inArray(vendors.id, ids),
            or(eq(vendors.organizationId, orgId), eq(vendors.isGroupShared, true)),
          ),
        );
      if (visible.length !== ids.length)
        throw new BadRequestException('Fornecedor inexistente ou não partilhado com a entidade');
    }
    await this.ctx.db
      .delete(processingActivityVendors)
      .where(eq(processingActivityVendors.processingActivityId, id));
    if (ids.length)
      await this.ctx.db.insert(processingActivityVendors).values(
        ids.map((vendorId) => ({
          organizationId: orgId,
          processingActivityId: id,
          vendorId,
          dpaSigned: input.vendors.find((v) => v.vendorId === vendorId)!.dpaSigned,
        })),
      );
    await this.audit.record({
      action: 'ROPA_VENDORS_SET',
      entityType: 'processing_activity',
      entityId: id,
      after: input,
    });
    return this.activity(orgId, id);
  }

  async setControls(orgId: string, id: string, input: z.infer<typeof ActivityControlsSchema>) {
    this.assertManage();
    await this.loadActivity(orgId, id);
    const ids = [...new Set(input.organizationControlIds)];
    if (ids.length) {
      const own = await this.ctx.db
        .select({ id: organizationControls.id })
        .from(organizationControls)
        .where(and(inArray(organizationControls.id, ids), eq(organizationControls.organizationId, orgId)));
      if (own.length !== ids.length) throw new BadRequestException('Controlo inexistente nesta entidade');
    }
    await this.ctx.db
      .delete(processingActivityControls)
      .where(eq(processingActivityControls.processingActivityId, id));
    if (ids.length)
      await this.ctx.db
        .insert(processingActivityControls)
        .values(
          ids.map((organizationControlId) => ({
            organizationId: orgId,
            processingActivityId: id,
            organizationControlId,
          })),
        );
    await this.audit.record({
      action: 'ROPA_CONTROLS_SET',
      entityType: 'processing_activity',
      entityId: id,
      after: input,
    });
    return this.activity(orgId, id);
  }

  /** Exportação do RoPA (Art. 30.º) em CSV, com BOM para abrir corretamente no Excel. */
  async exportCsv(orgId: string) {
    const rows = await this.activities(orgId);
    const header = [
      'Nome',
      'Papel',
      'Finalidades',
      'Fundamento de licitude',
      'Categorias de titulares',
      'Categorias de dados',
      'Categorias especiais',
      'Destinatários',
      'Transferências internacionais',
      'Prazo de conservação',
      'Medidas de segurança',
      'Origem dos dados',
      'Responsável',
      'AIPD obrigatória',
      'Estado da AIPD',
      'Próxima revisão',
    ];
    const lines = rows.map((r) =>
      [
        r.name,
        r.role,
        r.purposes,
        r.lawfulBasis,
        r.dataSubjectCategories,
        r.personalDataCategories,
        r.specialCategories ? 'Sim' : 'Não',
        r.recipients,
        r.internationalTransfers,
        r.retentionPeriod,
        r.securityMeasuresSummary,
        r.dataSource,
        r.ownerName,
        r.dpiaRequired ? 'Sim' : 'Não',
        r.dpia?.status ?? '',
        r.nextReviewDate,
      ]
        .map(csv)
        .join(';'),
    );
    await this.audit.record({ action: 'ROPA_EXPORT', entityType: 'organization', entityId: orgId });
    return `﻿${[header.map(csv).join(';'), ...lines].join('\r\n')}\r\n`;
  }

  // --- AIPD -------------------------------------------------------------------

  async dpiaList(orgId: string) {
    this.assertRead();
    const rows = await this.ctx.db
      .select({ d: dpias, activityName: processingActivities.name, approvedByName: users.fullName })
      .from(dpias)
      .innerJoin(processingActivities, eq(processingActivities.id, dpias.processingActivityId))
      .leftJoin(users, eq(users.id, dpias.approvedBy))
      .where(eq(dpias.organizationId, orgId))
      .orderBy(desc(dpias.createdAt));
    return rows.map(({ d, activityName, approvedByName }) => ({ ...d, activityName, approvedByName }));
  }

  async createDpia(orgId: string, input: z.infer<typeof DpiaSchema>) {
    if (!this.canAuthorDpia()) throw new ForbiddenException('Sem permissão');
    await this.loadActivity(orgId, input.processingActivityId);
    const [open] = await this.ctx.db
      .select({ id: dpias.id })
      .from(dpias)
      .where(
        and(
          eq(dpias.processingActivityId, input.processingActivityId),
          inArray(dpias.status, ['DRAFT', 'IN_REVIEW']),
        ),
      );
    if (open) throw new ConflictException('Já existe uma AIPD em curso para esta atividade');
    const [row] = await this.ctx.db
      .insert(dpias)
      .values({
        ...input,
        organizationId: orgId,
        priorConsultationRequired: input.residualRisk === 'HIGH',
        createdBy: this.ctx.user.id,
      })
      .returning();
    await this.audit.record({ action: 'DPIA_CREATE', entityType: 'dpia', entityId: row!.id, after: row });
    return row;
  }

  async updateDpia(orgId: string, id: string, input: z.infer<typeof UpdateDpiaSchema>) {
    if (!this.canAuthorDpia()) throw new ForbiddenException('Sem permissão');
    const before = await this.loadDpia(orgId, id);
    if (!['DRAFT', 'REQUIRES_REVIEW'].includes(before.status))
      throw new ConflictException('Só AIPD em rascunho ou a rever podem ser editadas');
    const patch: Partial<typeof dpias.$inferSelect> = {
      ...input,
      status: 'DRAFT',
      dpoOpinion: null,
      dpoOpinionAt: null,
    };
    if (input.residualRisk) patch.priorConsultationRequired = input.residualRisk === 'HIGH';
    const [after] = await this.ctx.db.update(dpias).set(patch).where(eq(dpias.id, id)).returning();
    await this.audit.record({ action: 'DPIA_UPDATE', entityType: 'dpia', entityId: id, before, after });
    return after;
  }

  async submitDpia(orgId: string, id: string) {
    if (!this.canAuthorDpia()) throw new ForbiddenException('Sem permissão');
    const before = await this.loadDpia(orgId, id);
    if (!['DRAFT', 'REQUIRES_REVIEW'].includes(before.status))
      throw new ConflictException('A AIPD não está em rascunho');
    const [after] = await this.ctx.db
      .update(dpias)
      .set({ status: 'IN_REVIEW' })
      .where(eq(dpias.id, id))
      .returning();
    await this.notify(
      orgId,
      ['DPO'],
      'APPROVAL',
      `AIPD para parecer: ${before.title ?? ''}`,
      `/privacy?tab=dpia&id=${id}`,
    );
    await this.audit.record({ action: 'DPIA_SUBMIT', entityType: 'dpia', entityId: id, before, after });
    return after;
  }

  /** Parecer do DPO (Art. 35.º, n.º 2) — obrigatório antes da aprovação. */
  async dpoOpinion(orgId: string, id: string, input: z.infer<typeof DpoOpinionSchema>) {
    this.assertManage();
    const before = await this.loadDpia(orgId, id);
    if (before.status !== 'IN_REVIEW') throw new ConflictException('O parecer é dado sobre AIPD em revisão');
    const [after] = await this.ctx.db
      .update(dpias)
      .set({ dpoOpinion: input.opinion, dpoOpinionAt: new Date().toISOString() })
      .where(eq(dpias.id, id))
      .returning();
    await this.audit.record({ action: 'DPIA_DPO_OPINION', entityType: 'dpia', entityId: id, before, after });
    return after;
  }

  async approveDpia(orgId: string, id: string) {
    if (!canManage(this.roles, 'policies.local.approve'))
      throw new ForbiddenException('A AIPD é aprovada pelo responsável pelo tratamento (direção ou CISO)');
    const before = await this.loadDpia(orgId, id);
    if (before.status !== 'IN_REVIEW') throw new ConflictException('Só AIPD em revisão podem ser aprovadas');
    if (!before.dpoOpinion) throw new BadRequestException('Falta o parecer do DPO (Art. 35.º, n.º 2)');
    const now = new Date();
    const [after] = await this.ctx.db
      .update(dpias)
      .set({
        status: 'APPROVED',
        approvedBy: this.ctx.user.id,
        approvedAt: now.toISOString(),
        nextReviewDate: addMonths(now, 12).toISOString().slice(0, 10),
      })
      .where(eq(dpias.id, id))
      .returning();
    await this.audit.record({ action: 'DPIA_APPROVE', entityType: 'dpia', entityId: id, before, after });
    return after;
  }

  // --- Pedidos de titulares ---------------------------------------------------

  async dsrList(orgId: string) {
    this.assertRead();
    const rows = await this.ctx.db
      .select({
        id: dataSubjectRequests.id,
        requestType: dataSubjectRequests.requestType,
        requesterReference: dataSubjectRequests.requesterReference,
        receivedAt: dataSubjectRequests.receivedAt,
        identityVerifiedAt: dataSubjectRequests.identityVerifiedAt,
        dueAt: dataSubjectRequests.dueAt,
        extendedDueAt: dataSubjectRequests.extendedDueAt,
        status: dataSubjectRequests.status,
        closedAt: dataSubjectRequests.closedAt,
        assigneeId: dataSubjectRequests.assigneeId,
        assigneeName: users.fullName,
      })
      .from(dataSubjectRequests)
      .leftJoin(users, eq(users.id, dataSubjectRequests.assigneeId))
      .where(eq(dataSubjectRequests.organizationId, orgId))
      .orderBy(desc(dataSubjectRequests.receivedAt));
    const now = Date.now();
    return rows.map((r) => {
      const due = r.extendedDueAt ?? r.dueAt;
      const open = !r.closedAt;
      return {
        ...r,
        effectiveDueAt: due,
        daysLeft: open ? Math.ceil((Date.parse(due) - now) / 86_400_000) : null,
        overdue: open && Date.parse(due) < now,
      };
    });
  }

  async dsr(orgId: string, id: string) {
    this.assertRead();
    const r = await this.loadDsr(orgId, id);
    const details = r.requesterDetailsEnc
      ? JSON.parse(this.crypto.decrypt(Buffer.from(r.requesterDetailsEnc), `dsr:${r.id}`))
      : {};
    await this.audit.record({ action: 'DSR_VIEW_PII', entityType: 'data_subject_request', entityId: id });
    const { requesterDetailsEnc: _enc, ...rest } = r;
    return { ...rest, requesterDetails: details };
  }

  async createDsr(orgId: string, input: z.infer<typeof DsrSchema>) {
    this.assertManage();
    if (input.assigneeId) await this.assertMember(orgId, input.assigneeId);
    const received = new Date(input.receivedAt);
    if (received > new Date(Date.now() + 5 * 60_000))
      throw new BadRequestException('A data de receção não pode ser futura');
    const id = randomUUID();
    const enc = this.crypto.encrypt(JSON.stringify(input.requesterDetails), `dsr:${id}`);
    const [row] = await this.ctx.db
      .insert(dataSubjectRequests)
      .values({
        id,
        organizationId: orgId,
        requestType: input.requestType,
        requesterReference: input.requesterReference,
        requesterDetailsEnc: enc,
        receivedAt: received.toISOString(),
        dueAt: addMonths(received, 1).toISOString(),
        assigneeId: input.assigneeId ?? null,
      })
      .returning({ id: dataSubjectRequests.id, dueAt: dataSubjectRequests.dueAt });
    await this.audit.record({
      action: 'DSR_CREATE',
      entityType: 'data_subject_request',
      entityId: id,
      after: {
        requestType: input.requestType,
        requesterReference: input.requesterReference,
        dueAt: row!.dueAt,
      },
    });
    return this.dsr(orgId, id);
  }

  async updateDsr(orgId: string, id: string, input: z.infer<typeof DsrUpdateSchema>) {
    this.assertManage();
    const before = await this.loadDsr(orgId, id);
    if (before.closedAt) throw new ConflictException('Pedido encerrado');
    const patch: Partial<typeof dataSubjectRequests.$inferSelect> = {};
    if (input.assigneeId !== undefined) {
      if (input.assigneeId) await this.assertMember(orgId, input.assigneeId);
      patch.assigneeId = input.assigneeId;
    }
    if (input.identityVerified)
      patch.identityVerifiedAt = before.identityVerifiedAt ?? new Date().toISOString();
    if (input.responseSummary !== undefined) patch.responseSummary = input.responseSummary;
    if (input.status && input.status !== before.status) {
      if (!DSR_FLOW[before.status]?.includes(input.status))
        throw new ConflictException(`Transição inválida: ${before.status} → ${input.status}`);
      if (input.status === 'COMPLETED' && !(patch.identityVerifiedAt ?? before.identityVerifiedAt))
        throw new BadRequestException('Verifique a identidade do titular antes de concluir');
      if (
        (input.status === 'COMPLETED' || input.status === 'REJECTED') &&
        !(input.responseSummary ?? before.responseSummary)?.trim()
      )
        throw new BadRequestException(
          'Registe a resposta dada ao titular (ou os motivos da recusa, Art. 12.º, n.º 4)',
        );
      patch.status = input.status;
      if (input.status === 'COMPLETED' || input.status === 'REJECTED')
        patch.closedAt = new Date().toISOString();
    }
    const [after] = await this.ctx.db
      .update(dataSubjectRequests)
      .set(patch)
      .where(eq(dataSubjectRequests.id, id))
      .returning({ id: dataSubjectRequests.id, status: dataSubjectRequests.status });
    await this.audit.record({
      action: 'DSR_UPDATE',
      entityType: 'data_subject_request',
      entityId: id,
      before: { status: before.status },
      after: { ...after, ...patch },
    });
    return this.dsr(orgId, id);
  }

  /** Prorrogação (Art. 12.º, n.º 3): até 2 meses, uma vez, decidida e fundamentada antes do fim do primeiro mês. */
  async extendDsr(orgId: string, id: string, input: z.infer<typeof DsrExtendSchema>) {
    this.assertManage();
    const before = await this.loadDsr(orgId, id);
    if (before.closedAt) throw new ConflictException('Pedido encerrado');
    if (before.extendedDueAt) throw new ConflictException('O prazo já foi prorrogado');
    if (Date.now() > Date.parse(before.dueAt))
      throw new BadRequestException(
        'A prorrogação tem de ser comunicada ao titular dentro do prazo inicial de 1 mês',
      );
    const extended = addMonths(new Date(before.dueAt), input.months).toISOString();
    await this.ctx.db
      .update(dataSubjectRequests)
      .set({ extendedDueAt: extended, extensionReason: input.reason })
      .where(eq(dataSubjectRequests.id, id));
    await this.audit.record({
      action: 'DSR_EXTEND',
      entityType: 'data_subject_request',
      entityId: id,
      after: { extendedDueAt: extended, reason: input.reason },
    });
    return this.dsr(orgId, id);
  }

  // --- Internos ---------------------------------------------------------------

  private async loadActivity(orgId: string, id: string) {
    const [a] = await this.ctx.db
      .select()
      .from(processingActivities)
      .where(and(eq(processingActivities.id, id), eq(processingActivities.organizationId, orgId)));
    if (!a) throw new NotFoundException('Atividade de tratamento não encontrada');
    return a;
  }

  private async loadDpia(orgId: string, id: string) {
    const [d] = await this.ctx.db
      .select()
      .from(dpias)
      .where(and(eq(dpias.id, id), eq(dpias.organizationId, orgId)));
    if (!d) throw new NotFoundException('AIPD não encontrada');
    return d;
  }

  private async loadDsr(orgId: string, id: string) {
    const [r] = await this.ctx.db
      .select()
      .from(dataSubjectRequests)
      .where(and(eq(dataSubjectRequests.id, id), eq(dataSubjectRequests.organizationId, orgId)));
    if (!r) throw new NotFoundException('Pedido não encontrado');
    return r;
  }

  private async assertRefs(
    orgId: string,
    input: { businessProcessId?: string | null; ownerUserId?: string | null },
  ) {
    if (input.ownerUserId) await this.assertMember(orgId, input.ownerUserId);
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

  private async assertMember(orgId: string, userId: string) {
    const [r] = await this.ctx.db
      .select({ id: userOrganizationRoles.id })
      .from(userOrganizationRoles)
      .where(
        and(
          eq(userOrganizationRoles.organizationId, orgId),
          eq(userOrganizationRoles.userId, userId),
          or(isNull(userOrganizationRoles.expiresAt), gt(userOrganizationRoles.expiresAt, sql`now()`)),
        ),
      )
      .limit(1);
    if (!r) throw new BadRequestException('O utilizador tem de ter um papel ativo na entidade');
  }

  private async notify(orgId: string, roles: string[], category: string, title: string, link: string) {
    await this.ctx.db.execute(
      sql`SELECT app_notify_roles(${orgId}::uuid, ${`{${roles.join(',')}}`}::text[], true, ${category}, ${title}, ${link})`,
    );
  }
}
