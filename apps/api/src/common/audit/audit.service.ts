import { Injectable } from '@nestjs/common';
import { auditLogs } from '../../db/generated/schema';
import { RequestContext } from '../context/request-context';
import { sanitize } from './sanitize';

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId: string;
  organizationId?: string | null;
  before?: unknown;
  after?: unknown;
}

/** Grava no trilho imutável (audit_logs) dentro da transação do pedido. */
@Injectable()
export class AuditService {
  constructor(private readonly ctx: RequestContext) {}

  async record(entry: AuditEntry): Promise<void> {
    const before = entry.before === undefined ? undefined : sanitize(entry.before);
    const after = entry.after === undefined ? undefined : sanitize(entry.after);
    await this.ctx.db.insert(auditLogs).values({
      organizationId: entry.organizationId === undefined ? (this.ctx.maybeTenant?.activeOrgId ?? null) : entry.organizationId,
      userId: this.ctx.maybeUser?.id ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      payloadDiff: before !== undefined || after !== undefined ? { before: before ?? null, after: after ?? null } : null,
      ipAddress: this.ctx.ip ?? null,
    });
    this.ctx.set('auditRecorded', true);
  }
}
