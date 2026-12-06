import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { aliasedTable, and, desc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import {
  controlExceptions,
  frameworkControls,
  organizationControls,
  risks,
  users,
} from '../../db/generated/schema';
import { canManage, hasScope } from '../rbac/permissions';
import type { ExceptionDecisionSchema, ExceptionQuerySchema, ExceptionSchema } from './risks.schemas';

/** Prazo máximo de uma exceção (meses). */
export const MAX_EXCEPTION_MONTHS = 12;

/**
 * Exceções temporárias a controlos (secção 4.3): pedidas por quem tem alcance "Pedir" ou superior, aprovadas pelo
 * CISO local (ou de grupo). Controlos impostos pela Holding (MANDATORY_GROUP) só com aprovação de grupo.
 * A expiração automática corre no worker (jobs/exceptions-expiry.ts).
 */
@Injectable()
export class ExceptionsService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
  ) {}

  async list(orgId: string, q: z.infer<typeof ExceptionQuerySchema>) {
    const requester = aliasedTable(users, 'requester');
    const approver = aliasedTable(users, 'approver');
    const rows = await this.ctx.db
      .select({
        e: controlExceptions,
        controlCode: frameworkControls.controlCode,
        controlTitle: frameworkControls.title,
        scopeOrigin: organizationControls.scopeOrigin,
        riskTitle: risks.title,
        requestedByName: requester.fullName,
        approvedByName: approver.fullName,
      })
      .from(controlExceptions)
      .leftJoin(organizationControls, eq(organizationControls.id, controlExceptions.organizationControlId))
      .leftJoin(frameworkControls, eq(frameworkControls.id, organizationControls.controlId))
      .leftJoin(risks, eq(risks.id, controlExceptions.riskId))
      .leftJoin(requester, eq(requester.id, controlExceptions.requestedBy))
      .leftJoin(approver, eq(approver.id, controlExceptions.approvedBy))
      .where(
        and(
          eq(controlExceptions.organizationId, orgId),
          q.status ? eq(controlExceptions.status, q.status) : undefined,
        ),
      )
      .orderBy(desc(controlExceptions.createdAt));
    const today = new Date().toISOString().slice(0, 10);
    return rows.map(({ e, ...rest }) => ({
      ...e,
      ...rest,
      // Até o worker correr, uma exceção aprovada já vencida é apresentada como expirada.
      effectiveStatus: e.status === 'APPROVED' && e.expiresAt < today ? 'EXPIRED' : e.status,
      daysToExpiry: Math.ceil((Date.parse(e.expiresAt) - Date.parse(today)) / 86_400_000),
    }));
  }

  async request(orgId: string, input: z.infer<typeof ExceptionSchema>) {
    const today = new Date();
    const max = new Date(today);
    max.setMonth(max.getMonth() + MAX_EXCEPTION_MONTHS);
    const exp = new Date(`${input.expiresAt}T00:00:00Z`);
    if (exp <= today) throw new BadRequestException('A data de expiração tem de ser futura');
    if (exp > max)
      throw new BadRequestException(`Uma exceção não pode exceder ${MAX_EXCEPTION_MONTHS} meses`);

    const [ctl] = await this.ctx.db
      .select({ id: organizationControls.id, ownerUserId: organizationControls.ownerUserId })
      .from(organizationControls)
      .where(
        and(
          eq(organizationControls.id, input.organizationControlId),
          eq(organizationControls.organizationId, orgId),
        ),
      );
    if (!ctl) throw new BadRequestException('Controlo inexistente nesta entidade');
    if (input.riskId) {
      const [r] = await this.ctx.db
        .select({ id: risks.id })
        .from(risks)
        .where(and(eq(risks.id, input.riskId), eq(risks.organizationId, orgId)));
      if (!r) throw new BadRequestException('Risco inexistente nesta entidade');
    }
    const [open] = await this.ctx.db
      .select({ id: controlExceptions.id })
      .from(controlExceptions)
      .where(
        and(
          eq(controlExceptions.organizationControlId, ctl.id),
          sql`${controlExceptions.status} in ('REQUESTED', 'APPROVED')`,
          sql`${controlExceptions.expiresAt} >= current_date`,
        ),
      );
    if (open) throw new ConflictException('Já existe uma exceção pendente ou ativa para este controlo');

    const [row] = await this.ctx.db
      .insert(controlExceptions)
      .values({
        organizationId: orgId,
        organizationControlId: ctl.id,
        riskId: input.riskId ?? null,
        justification: input.justification,
        compensatingControls: input.compensatingControls ?? null,
        expiresAt: input.expiresAt,
        requestedBy: this.ctx.user.id,
      })
      .returning();
    await this.audit.record({
      action: 'EXCEPTION_REQUESTED',
      entityType: 'control_exception',
      entityId: row!.id,
      after: row,
    });
    return row;
  }

  /** Decisão (aprovar/recusar) com segregação de funções: quem pede não aprova. */
  async decide(orgId: string, id: string, input: z.infer<typeof ExceptionDecisionSchema>) {
    const roles = this.ctx.tenant.roles;
    if (!canManage(roles, 'exceptions.approve'))
      throw new ForbiddenException('Sem permissão para aprovar exceções');
    const [row] = await this.ctx.db
      .select({ e: controlExceptions, scopeOrigin: organizationControls.scopeOrigin })
      .from(controlExceptions)
      .leftJoin(organizationControls, eq(organizationControls.id, controlExceptions.organizationControlId))
      .where(and(eq(controlExceptions.id, id), eq(controlExceptions.organizationId, orgId)));
    if (!row) throw new NotFoundException('Exceção não encontrada');
    const before = row.e;
    if (before.status !== 'REQUESTED') throw new ConflictException('A exceção já foi decidida');
    if (before.requestedBy === this.ctx.user.id)
      throw new ForbiddenException('Quem pede a exceção não a pode aprovar');
    if (row.scopeOrigin === 'MANDATORY_GROUP' && !hasScope(roles, 'exceptions.approve', 'GROUP')) {
      throw new ForbiddenException('Controlo imposto pela Holding: a exceção exige aprovação de grupo');
    }
    if (input.decision === 'APPROVED' && before.expiresAt < new Date().toISOString().slice(0, 10)) {
      throw new ConflictException('O prazo pedido já expirou');
    }
    const [after] = await this.ctx.db
      .update(controlExceptions)
      .set({
        status: input.decision,
        approvedBy: this.ctx.user.id,
        approvedAt: sql`now()` as unknown as string,
        decisionNotes: input.notes ?? null,
      })
      .where(eq(controlExceptions.id, id))
      .returning();
    await this.audit.record({
      action: input.decision === 'APPROVED' ? 'EXCEPTION_APPROVED' : 'EXCEPTION_REJECTED',
      entityType: 'control_exception',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  /** Revogação antecipada de uma exceção aprovada (por quem a pode aprovar). */
  async revoke(orgId: string, id: string) {
    if (!canManage(this.ctx.tenant.roles, 'exceptions.approve'))
      throw new ForbiddenException('Sem permissão para revogar exceções');
    const [before] = await this.ctx.db
      .select()
      .from(controlExceptions)
      .where(and(eq(controlExceptions.id, id), eq(controlExceptions.organizationId, orgId)));
    if (!before) throw new NotFoundException('Exceção não encontrada');
    if (before.status !== 'APPROVED')
      throw new ConflictException('Só uma exceção aprovada pode ser revogada');
    const [after] = await this.ctx.db
      .update(controlExceptions)
      .set({ status: 'REVOKED' })
      .where(eq(controlExceptions.id, id))
      .returning();
    await this.audit.record({
      action: 'EXCEPTION_REVOKED',
      entityType: 'control_exception',
      entityId: id,
      before,
      after,
    });
    return after;
  }
}
