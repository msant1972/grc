import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { organizations } from '../../db/generated/schema';
import { FrameworksService } from '../frameworks/frameworks.service';
import { orgLabel } from './org-path';
import { ORG_COLUMNS, OrganizationsService, type OrgInput } from './organizations.service';

/**
 * Operações do PLATFORM_SUPER_ADMIN: criar Holdings e nomear o primeiro HOLDING_ADMIN.
 * O super-admin não atua dentro dos tenants (secção 3.4); cada operação abre explicitamente só a Holding em causa.
 */
@Injectable()
export class PlatformService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    private readonly orgs: OrganizationsService,
    private readonly frameworks: FrameworksService,
  ) {}

  listHoldings() {
    return this.ctx.db
      .select(ORG_COLUMNS)
      .from(organizations)
      .where(isNull(organizations.parentId))
      .orderBy(asc(organizations.name));
  }

  async createHolding(input: OrgInput) {
    const id = randomUUID();
    await this.ctx.db.insert(organizations).values({
      id,
      parentId: null,
      path: orgLabel(id),
      name: input.name,
      orgType: 'HOLDING',
      taxId: input.taxId ?? null,
      sector: input.sector ?? null,
      riskAppetiteThreshold: input.riskAppetiteThreshold ?? 9,
      regulatoryProfile: input.regulatoryProfile ?? 'PT',
      contactPoint: input.contactPoint ?? null,
    });
    const [org] = await this.ctx.db.select(ORG_COLUMNS).from(organizations).where(eq(organizations.id, id));
    await this.audit.record({
      action: 'HOLDING_CREATED',
      entityType: 'organization',
      entityId: id,
      organizationId: null,
      after: org,
    });
    await this.ctx.extendOrgIds([id]);
    await this.frameworks.ensureDefaults(id, null);
    return org;
  }

  async addHoldingAdmin(
    holdingId: string,
    input: { email: string; fullName?: string; initialPassword?: string },
  ) {
    const [holding] = await this.ctx.db
      .select({ id: organizations.id })
      .from(organizations)
      .where(
        and(
          eq(organizations.id, holdingId),
          isNull(organizations.parentId),
          eq(organizations.orgType, 'HOLDING'),
        ),
      );
    if (!holding) throw new NotFoundException('Holding não encontrada');
    await this.ctx.extendOrgIds([holdingId]);
    return this.orgs.addMember(holdingId, { ...input, role: 'HOLDING_ADMIN', inheritToChildren: true });
  }
}
