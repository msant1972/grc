import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { organizations, userOrganizationRoles, users } from '../../db/generated/schema';
import { hashPassword } from '../auth/password';
import { FrameworksService } from '../frameworks/frameworks.service';
import { scopesFor } from '../rbac/permissions';
import { resolveInherit, ROLE_RULES, type OrgType, type Role } from '../rbac/roles';
import { childPath } from './org-path';

export const ORG_COLUMNS = {
  id: organizations.id,
  parentId: organizations.parentId,
  path: sql<string>`${organizations.path}::text`.as('path'),
  name: organizations.name,
  taxId: organizations.taxId,
  orgType: organizations.orgType,
  nis2Classification: organizations.nis2Classification,
  sector: organizations.sector,
  riskAppetiteThreshold: organizations.riskAppetiteThreshold,
  regulatoryProfile: organizations.regulatoryProfile,
  cyberOfficerUserId: organizations.cyberOfficerUserId,
  contactPoint: organizations.contactPoint,
  qnrcsLevel: organizations.qnrcsLevel,
  qnrcsLevelNotifiedAt: organizations.qnrcsLevelNotifiedAt,
  qnrcsLevelReference: organizations.qnrcsLevelReference,
  qnrcsRiskScore: organizations.qnrcsRiskScore,
  qnrcsPublicGroup: organizations.qnrcsPublicGroup,
  doraEntityType: organizations.doraEntityType,
  doraAuthority: organizations.doraAuthority,
  doraNoWeekendDerogation: organizations.doraNoWeekendDerogation,
  doraSimplifiedFramework: organizations.doraSimplifiedFramework,
  profileDescription: organizations.profileDescription,
  createdAt: organizations.createdAt,
  updatedAt: organizations.updatedAt,
};

export interface OrgInput {
  name: string;
  orgType?: OrgType;
  taxId?: string | null;
  sector?: string | null;
  riskAppetiteThreshold?: number;
  regulatoryProfile?: 'EU' | 'PT';
  cyberOfficerUserId?: string | null;
  contactPoint?: Record<string, unknown> | null;
  qnrcsLevel?: 'BASICO' | 'SUBSTANCIAL' | 'ELEVADO' | null;
  qnrcsLevelNotifiedAt?: string | null;
  qnrcsLevelReference?: string | null;
  qnrcsRiskScore?: number | null;
  qnrcsPublicGroup?: 'A' | 'B' | null;
  doraEntityType?: 'FINANCIAL_ENTITY' | 'ICT_THIRD_PARTY_PROVIDER' | null;
  doraSimplifiedFramework?: boolean;
  doraAuthority?: 'BDP' | 'ASF' | 'CMVM' | null;
  doraNoWeekendDerogation?: boolean;
}

export interface MemberInput {
  email: string;
  fullName?: string;
  initialPassword?: string;
  role: Role;
  inheritToChildren?: boolean;
  expiresAt?: string | null;
}

/** Tipos de filha permitidos por tipo de mãe (secção 3.1). */
const CHILD_TYPES: Record<OrgType, readonly OrgType[]> = {
  HOLDING: ['SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'],
  SUB_HOLDING: ['SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT'],
  SUBSIDIARY: ['SUBSIDIARY', 'BUSINESS_UNIT'],
  BUSINESS_UNIT: ['BUSINESS_UNIT'],
};

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    private readonly frameworks: FrameworksService,
  ) {}

  async get(orgId: string) {
    const [org] = await this.ctx.db
      .select(ORG_COLUMNS)
      .from(organizations)
      .where(eq(organizations.id, orgId));
    if (!org) throw new NotFoundException('Organização não encontrada');
    return org;
  }

  /** Sub-árvore da organização ativa (limitada pela RLS ao alcance do utilizador). */
  async tree(orgId: string) {
    const root = await this.get(orgId);
    return this.ctx.db
      .select(ORG_COLUMNS)
      .from(organizations)
      .where(sql`${organizations.path} <@ ${root.path}::ltree`)
      .orderBy(asc(organizations.path));
  }

  async createChild(parentId: string, input: OrgInput & { orgType: OrgType }) {
    const parent = await this.get(parentId);
    if (!CHILD_TYPES[parent.orgType as OrgType].includes(input.orgType)) {
      throw new BadRequestException(
        `Uma organização ${parent.orgType} não pode ter filhas do tipo ${input.orgType}`,
      );
    }
    const id = randomUUID();
    // O id novo ainda não consta do alcance RLS calculado pelo guard: acrescenta-se para o RETURNING/leituras seguintes.
    await this.ctx.extendOrgIds([id]);
    const [created] = await this.ctx.db
      .insert(organizations)
      .values({
        id,
        parentId,
        path: childPath(parent.path, id),
        name: input.name,
        orgType: input.orgType,
        taxId: input.taxId ?? null,
        sector: input.sector ?? parent.sector,
        riskAppetiteThreshold: input.riskAppetiteThreshold ?? parent.riskAppetiteThreshold,
        regulatoryProfile: input.regulatoryProfile ?? parent.regulatoryProfile,
        contactPoint: input.contactPoint ?? null,
      })
      .returning({ id: organizations.id });
    const org = await this.get(created!.id);
    await this.audit.record({
      action: 'ORG_CREATED',
      entityType: 'organization',
      entityId: id,
      organizationId: id,
      after: org,
    });
    await this.frameworks.ensureDefaults(id, org.nis2Classification);
    return org;
  }

  async update(orgId: string, input: Partial<OrgInput>) {
    this.assertCanEditOrg();
    const before = await this.get(orgId);
    const patch: Partial<typeof organizations.$inferInsert> = { updatedAt: sql`now()` as unknown as string };
    if (input.name !== undefined) patch.name = input.name;
    if (input.taxId !== undefined) patch.taxId = input.taxId;
    if (input.sector !== undefined) patch.sector = input.sector;
    if (input.riskAppetiteThreshold !== undefined) patch.riskAppetiteThreshold = input.riskAppetiteThreshold;
    if (input.regulatoryProfile !== undefined) patch.regulatoryProfile = input.regulatoryProfile;
    if (input.cyberOfficerUserId !== undefined) patch.cyberOfficerUserId = input.cyberOfficerUserId;
    if (input.contactPoint !== undefined) patch.contactPoint = input.contactPoint;
    if (input.qnrcsLevel !== undefined) {
      patch.qnrcsLevel = input.qnrcsLevel;
      if (input.qnrcsLevel === null) {
        // Sem nível não há notificação associada (CHECK da base de dados).
        patch.qnrcsLevelNotifiedAt = null;
        patch.qnrcsLevelReference = null;
        patch.qnrcsRiskScore = null;
      }
    }
    if (input.qnrcsLevel !== null) {
      if (input.qnrcsLevelNotifiedAt !== undefined) patch.qnrcsLevelNotifiedAt = input.qnrcsLevelNotifiedAt;
      if (input.qnrcsLevelReference !== undefined) patch.qnrcsLevelReference = input.qnrcsLevelReference;
      if (input.qnrcsRiskScore !== undefined) patch.qnrcsRiskScore = input.qnrcsRiskScore;
    }
    if (input.qnrcsPublicGroup !== undefined) patch.qnrcsPublicGroup = input.qnrcsPublicGroup;
    if (input.doraEntityType !== undefined) patch.doraEntityType = input.doraEntityType;
    if (input.doraAuthority !== undefined) patch.doraAuthority = input.doraAuthority;
    if (input.doraNoWeekendDerogation !== undefined)
      patch.doraNoWeekendDerogation = input.doraNoWeekendDerogation;
    if (input.doraSimplifiedFramework !== undefined)
      patch.doraSimplifiedFramework = input.doraSimplifiedFramework;
    await this.ctx.db.update(organizations).set(patch).where(eq(organizations.id, orgId));
    // O nível QNRCS comunicado pelo CNCS e a declaração DORA ativam o referencial correspondente (âmbito manual, sem inferência).
    if (input.qnrcsLevel || input.qnrcsPublicGroup) await this.frameworks.ensureActive(orgId, 'QNRCS');
    if (input.doraEntityType) await this.frameworks.ensureActive(orgId, 'DORA');
    const after = await this.get(orgId);
    await this.audit.record({
      action: 'ORG_UPDATED',
      entityType: 'organization',
      entityId: orgId,
      before,
      after,
    });
    return after;
  }

  async remove(orgId: string) {
    this.assertCanEditOrg();
    const org = await this.get(orgId);
    if (org.orgType === 'HOLDING')
      throw new ForbiddenException('Uma Holding não pode ser removida por esta via');
    const [{ n } = { n: 0 }] = await this.ctx.db
      .select({ n: sql<number>`count(*)::int` })
      .from(organizations)
      .where(eq(organizations.parentId, orgId));
    if (n > 0) throw new ConflictException('A organização tem filhas; remova-as primeiro');
    const blockers = await this.immutableRecords(orgId);
    if (blockers.length) {
      throw new ConflictException(
        `A entidade tem registos que a lei ou a auditoria obrigam a conservar (${blockers.join('; ')}) e não pode ser removida.`,
      );
    }
    await this.audit.record({
      action: 'ORG_DELETED',
      entityType: 'organization',
      entityId: orgId,
      before: org,
    });
    await this.ctx.db.delete(organizations).where(eq(organizations.id, orgId));
  }

  /**
   * Registos protegidos por triggers de imutabilidade ou FKs RESTRICT, que impediriam o DELETE em cascata:
   * enquadramentos NIS2, snapshots da SoA, versões/adendas de políticas aprovadas e comunicações de incidentes.
   */
  private async immutableRecords(orgId: string): Promise<string[]> {
    const res = await this.ctx.db.execute<{
      scoping: number;
      soa: number;
      policies: number;
      addenda: number;
      submissions: number;
    }>(sql`
      SELECT
        (SELECT count(*)::int FROM nis2_scoping_assessments WHERE organization_id = ${orgId}) AS scoping,
        (SELECT count(*)::int FROM soa_snapshots WHERE organization_id = ${orgId}) AS soa,
        (SELECT count(*)::int FROM policy_versions
          WHERE organization_id = ${orgId} AND status IN ('APPROVED', 'PUBLISHED', 'ARCHIVED')) AS policies,
        (SELECT count(*)::int FROM policy_local_addenda
          WHERE organization_id = ${orgId} AND status IN ('APPROVED', 'PUBLISHED', 'ARCHIVED')) AS addenda,
        (SELECT count(*)::int FROM incident_submissions WHERE organization_id = ${orgId}) AS submissions`);
    const r = res.rows[0];
    if (!r) return [];
    const out: string[] = [];
    if (r.scoping) out.push(`${r.scoping} enquadramento(s) NIS2`);
    if (r.soa) out.push(`${r.soa} snapshot(s) da SoA`);
    if (r.policies) out.push(`${r.policies} versão(ões) de política aprovada(s)`);
    if (r.addenda) out.push(`${r.addenda} adenda(s) aprovada(s)`);
    if (r.submissions) out.push(`${r.submissions} comunicação(ões) regulatória(s) de incidentes`);
    return out;
  }

  async listMembers(orgId: string) {
    return this.ctx.db
      .select({
        id: userOrganizationRoles.id,
        userId: users.id,
        email: users.email,
        fullName: users.fullName,
        isActive: users.isActive,
        mfaEnabled: users.mfaEnabled,
        role: userOrganizationRoles.role,
        inheritToChildren: userOrganizationRoles.inheritToChildren,
        expiresAt: userOrganizationRoles.expiresAt,
        createdAt: userOrganizationRoles.createdAt,
      })
      .from(userOrganizationRoles)
      .innerJoin(users, eq(users.id, userOrganizationRoles.userId))
      .where(eq(userOrganizationRoles.organizationId, orgId))
      .orderBy(asc(users.fullName), asc(userOrganizationRoles.role));
  }

  /** Atribui um papel; cria o utilizador se ainda não existir (inscrição MFA obrigatória no primeiro login). */
  async addMember(orgId: string, input: MemberInput) {
    const org = await this.get(orgId);
    const rule = ROLE_RULES[input.role];
    if (!rule.allowedOrgTypes.includes(org.orgType as OrgType)) {
      throw new BadRequestException(
        `O papel ${input.role} não pode ser atribuído numa organização ${org.orgType}`,
      );
    }
    const userId = await this.findOrCreateUser(input);
    const [assignment] = await this.ctx.db
      .insert(userOrganizationRoles)
      .values({
        userId,
        organizationId: orgId,
        role: input.role,
        inheritToChildren: resolveInherit(input.role, input.inheritToChildren),
        expiresAt: input.expiresAt ?? null,
      })
      .returning();
    await this.audit.record({
      action: 'ROLE_ASSIGNED',
      entityType: 'user_organization_role',
      entityId: assignment!.id,
      after: assignment,
    });
    return assignment;
  }

  async removeMember(orgId: string, assignmentId: string) {
    const [a] = await this.ctx.db
      .select()
      .from(userOrganizationRoles)
      .where(
        and(eq(userOrganizationRoles.id, assignmentId), eq(userOrganizationRoles.organizationId, orgId)),
      );
    if (!a) throw new NotFoundException('Atribuição não encontrada');
    if (a.userId === this.ctx.user.id)
      throw new ConflictException('Não pode remover os seus próprios papéis');
    await this.audit.record({
      action: 'ROLE_REVOKED',
      entityType: 'user_organization_role',
      entityId: a.id,
      before: a,
    });
    await this.ctx.db.delete(userOrganizationRoles).where(eq(userOrganizationRoles.id, a.id));
  }

  /**
   * "Criar/Editar Sub-empresas": FULL (HOLDING_ADMIN) edita qualquer organização do alcance;
   * CHILDREN_ONLY (SUBSIDIARY_ADMIN) só edita filhas, ou seja, quando o papel vem de uma ascendente.
   */
  /** Perfil descritivo da entidade: editável por quem gere os riscos/controlos da própria entidade (CISO, administradores). */
  async updateProfile(orgId: string, profileDescription: string | null) {
    const scopes = scopesFor(this.ctx.tenant.roles, 'risks.edit');
    if (!scopes.some((s) => s === 'FULL' || s === 'GROUP' || s === 'LOCAL'))
      throw new ForbiddenException('Sem permissão para editar o perfil da entidade');
    const before = await this.get(orgId);
    await this.ctx.db
      .update(organizations)
      .set({ profileDescription: profileDescription || null, updatedAt: sql`now()` as unknown as string })
      .where(eq(organizations.id, orgId));
    await this.audit.record({
      action: 'ORG_PROFILE_UPDATED',
      entityType: 'organization',
      entityId: orgId,
      before: { profileDescription: before.profileDescription },
      after: { profileDescription: profileDescription || null },
    });
    return this.get(orgId);
  }

  private assertCanEditOrg() {
    const t = this.ctx.tenant;
    const scopes = scopesFor(t.roles, 'org.manage');
    if (scopes.includes('FULL')) return;
    if (scopes.includes('CHILDREN_ONLY') && t.inheritedRoles.includes('SUBSIDIARY_ADMIN')) return;
    throw new ForbiddenException('Só pode editar organizações filhas');
  }

  private async findOrCreateUser(input: MemberInput): Promise<string> {
    const email = input.email.toLowerCase();
    const [existing] = await this.ctx.db
      .select({ id: users.id })
      .from(users)
      .where(eq(sql`lower(${users.email})`, email));
    if (existing) return existing.id;
    if (!input.fullName || !input.initialPassword) {
      throw new BadRequestException('Utilizador novo: fullName e initialPassword são obrigatórios');
    }
    const [u] = await this.ctx.db
      .insert(users)
      .values({ email, fullName: input.fullName, passwordHash: await hashPassword(input.initialPassword) })
      .returning({ id: users.id });
    await this.audit.record({
      action: 'USER_CREATED',
      entityType: 'user',
      entityId: u!.id,
      after: { email, fullName: input.fullName },
    });
    return u!.id;
  }
}
