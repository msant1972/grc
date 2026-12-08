import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { canonicalJson, sha256 } from '../../common/util/hash';
import {
  auditFindings,
  controlExceptions,
  managementReviews,
  organizations,
  policies,
  policyAcknowledgments,
  policyLocalAddenda,
  policyVersions,
  risks,
  securityIncidents,
  securityObjectives,
  trainingRecords,
  userOrganizationRoles,
  users,
} from '../../db/generated/schema';
import { can, canManage } from '../rbac/permissions';
import type {
  AddendumSchema,
  CampaignSchema,
  ContactsSchema,
  ObjectiveSchema,
  PolicySchema,
  ReviewSchema,
  TrainingSchema,
  UpdateObjectiveSchema,
  UpdatePolicySchema,
  UpdateReviewSchema,
  UpdateTrainingSchema,
  VersionSchema,
} from './governance.schemas';

type Policy = typeof policies.$inferSelect;
type Version = typeof policyVersions.$inferSelect;
const GROUP_SCOPES = ['MANDATORY_GROUP', 'RECOMMENDED_GROUP'];
const BOARD_ROLES = ['HOLDING_BOARD_MEMBER', 'ENTITY_BOARD_MEMBER'];
const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
function addMonthsDate(d: string, n: number) {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCMonth(x.getUTCMonth() + n);
  return x.toISOString().slice(0, 10);
}

/**
 * Governação (secção 4.4): políticas com ciclo rascunho → revisão → aprovação (MFA recente, hash SHA-256 e IP) →
 * publicação; políticas de grupo herdadas pelas subsidiárias com adendas locais; campanhas de tomada de conhecimento;
 * formação (NIS2 Art. 20.º, n.º 2); revisão pela direção (ISO 27001 9.3); objetivos (6.2); pontos de contacto.
 */
@Injectable()
export class GovernanceService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
  ) {}

  private get roles() {
    return this.ctx.tenant.roles;
  }

  // --- Permissões ------------------------------------------------------------

  private isGroup(p: Pick<Policy, 'scope'>) {
    return GROUP_SCOPES.includes(p.scope);
  }

  private canAuthor(p: Pick<Policy, 'scope'>) {
    return this.isGroup(p)
      ? can(this.roles, 'policies.group.publish', 'write') ||
          can(this.roles, 'policies.group.approve', 'write')
      : canManage(this.roles, 'policies.local.approve') || canManage(this.roles, 'risks.edit');
  }

  /** Política própria da entidade em que o utilizador pode redigir (usado pelo módulo AI). */
  async assertCanAuthor(orgId: string, policyId: string): Promise<Policy> {
    const p = await this.loadPolicy(orgId, policyId, true);
    if (!this.canAuthor(p)) throw new ForbiddenException('Sem permissão para editar esta política');
    return p;
  }

  private canApprove(p: Pick<Policy, 'scope'>) {
    return this.isGroup(p)
      ? canManage(this.roles, 'policies.group.approve')
      : canManage(this.roles, 'policies.local.approve');
  }

  private canPublish(p: Pick<Policy, 'scope'>) {
    return this.isGroup(p)
      ? canManage(this.roles, 'policies.group.publish')
      : canManage(this.roles, 'policies.local.approve') || canManage(this.roles, 'risks.edit');
  }

  /** Gestão do SGSI local (formação, objetivos, revisões, campanhas, contactos). */
  private govManage() {
    return (
      canManage(this.roles, 'policies.local.approve') ||
      canManage(this.roles, 'risks.edit') ||
      canManage(this.roles, 'users.manage')
    );
  }

  private assertGovManage() {
    if (!this.govManage()) throw new ForbiddenException('Sem permissão para esta ação');
  }

  // --- Políticas -------------------------------------------------------------

  async listPolicies(orgId: string) {
    const ancestors = this.ctx.tenant.ancestorOrgIds;
    const rows = await this.ctx.db
      .select({ p: policies, ownerName: organizations.name })
      .from(policies)
      .innerJoin(organizations, eq(organizations.id, policies.organizationId))
      .where(
        or(
          eq(policies.organizationId, orgId),
          ancestors.length
            ? and(inArray(policies.organizationId, ancestors), inArray(policies.scope, GROUP_SCOPES))
            : undefined,
        ),
      )
      .orderBy(asc(policies.code));
    if (!rows.length) return [];
    const ids = rows.map((r) => r.p.id);
    const versions = await this.ctx.db
      .select({
        id: policyVersions.id,
        policyId: policyVersions.policyId,
        versionNumber: policyVersions.versionNumber,
        status: policyVersions.status,
        createdAt: policyVersions.createdAt,
        publishedAt: policyVersions.publishedAt,
      })
      .from(policyVersions)
      .where(inArray(policyVersions.policyId, ids))
      .orderBy(desc(policyVersions.createdAt));
    const published = versions.filter((v) => v.status === 'PUBLISHED').map((v) => v.id);
    const acks = published.length
      ? await this.ctx.db
          .select({
            versionId: policyAcknowledgments.policyVersionId,
            total: count(),
            done: sql<number>`count(${policyAcknowledgments.acknowledgedAt})::int`,
            mine: sql<number>`count(*) FILTER (WHERE ${policyAcknowledgments.userId} = ${this.ctx.user.id} AND ${policyAcknowledgments.acknowledgedAt} IS NULL)::int`,
          })
          .from(policyAcknowledgments)
          .where(
            and(
              inArray(policyAcknowledgments.policyVersionId, published),
              eq(policyAcknowledgments.organizationId, orgId),
            ),
          )
          .groupBy(policyAcknowledgments.policyVersionId)
      : [];
    const addenda = published.length
      ? await this.ctx.db
          .select({ versionId: policyLocalAddenda.policyVersionId, status: policyLocalAddenda.status })
          .from(policyLocalAddenda)
          .where(
            and(
              inArray(policyLocalAddenda.policyVersionId, published),
              eq(policyLocalAddenda.organizationId, orgId),
            ),
          )
      : [];
    const t = today();
    return rows.map(({ p, ownerName }) => {
      const vs = versions.filter((v) => v.policyId === p.id);
      const current = vs.find((v) => v.status === 'PUBLISHED') ?? null;
      const ack = current ? acks.find((a) => a.versionId === current.id) : undefined;
      return {
        ...p,
        ownerName,
        inherited: p.organizationId !== orgId,
        currentVersion: current,
        latestVersion: vs[0] ?? null,
        reviewOverdue: !!p.nextReviewDate && p.nextReviewDate < t,
        acknowledgments: ack
          ? { total: Number(ack.total), done: Number(ack.done), pendingForMe: Number(ack.mine) > 0 }
          : null,
        addendumStatus: current ? (addenda.find((a) => a.versionId === current.id)?.status ?? null) : null,
      };
    });
  }

  async getPolicy(orgId: string, id: string) {
    const p = await this.loadPolicy(orgId, id, false);
    const approver = users;
    const versions = await this.ctx.db
      .select({ v: policyVersions, approvedByName: approver.fullName })
      .from(policyVersions)
      .leftJoin(approver, eq(approver.id, policyVersions.approvedBy))
      .where(eq(policyVersions.policyId, id))
      .orderBy(desc(policyVersions.createdAt));
    const versionIds = versions.map((v) => v.v.id);
    const addenda = versionIds.length
      ? await this.ctx.db
          .select()
          .from(policyLocalAddenda)
          .where(
            and(
              inArray(policyLocalAddenda.policyVersionId, versionIds),
              eq(policyLocalAddenda.organizationId, orgId),
            ),
          )
      : [];
    const inherited = p.organizationId !== orgId;
    return {
      ...p,
      inherited,
      versions: versions.map(({ v, approvedByName }) => ({
        ...v,
        approvedByName,
        addendum: addenda.find((a) => a.policyVersionId === v.id) ?? null,
      })),
      can: {
        author: !inherited && this.canAuthor(p),
        approve: !inherited && this.canApprove(p),
        publish: !inherited && this.canPublish(p),
        addendum:
          inherited &&
          (canManage(this.roles, 'policies.local.approve') || canManage(this.roles, 'risks.edit')),
        approveAddendum: inherited && canManage(this.roles, 'policies.local.approve'),
        campaign: this.govManage(),
      },
    };
  }

  async createPolicy(orgId: string, input: z.infer<typeof PolicySchema>) {
    const [org] = await this.ctx.db
      .select({ orgType: organizations.orgType })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    if (this.isGroup(input) && org?.orgType !== 'HOLDING')
      throw new BadRequestException('Políticas de grupo só podem ser criadas na Holding');
    if (!this.canAuthor(input)) throw new ForbiddenException('Sem permissão para criar esta política');
    const [dup] = await this.ctx.db
      .select({ id: policies.id })
      .from(policies)
      .where(and(eq(policies.organizationId, orgId), eq(policies.code, input.code)));
    if (dup) throw new ConflictException('Já existe uma política com este código');
    const [p] = await this.ctx.db
      .insert(policies)
      .values({
        organizationId: orgId,
        code: input.code,
        title: input.title,
        scope: input.scope,
        reviewCycleMonths: input.reviewCycleMonths,
      })
      .returning();
    if (input.contentMarkdown)
      await this.ctx.db.insert(policyVersions).values({
        organizationId: orgId,
        policyId: p!.id,
        versionNumber: '1.0',
        contentMarkdown: input.contentMarkdown,
        changeSummary: 'Versão inicial',
        createdBy: this.ctx.user.id,
      });
    await this.audit.record({ action: 'POLICY_CREATE', entityType: 'policy', entityId: p!.id, after: p });
    return this.getPolicy(orgId, p!.id);
  }

  /** Elimina uma política que nunca foi aprovada (só rascunhos / em revisão); as aprovadas são imutáveis. */
  async deletePolicy(orgId: string, id: string) {
    const before = await this.assertCanAuthor(orgId, id);
    if (before.organizationId !== orgId) throw new ForbiddenException('Sem permissão para eliminar esta política');
    const vs = await this.ctx.db
      .select({ n: policyVersions.versionNumber, status: policyVersions.status })
      .from(policyVersions)
      .where(eq(policyVersions.policyId, id));
    const locked = vs.find((v) => ['APPROVED', 'PUBLISHED', 'ARCHIVED'].includes(v.status));
    if (locked)
      throw new ConflictException(
        `A versão ${locked.n} já foi aprovada: as versões aprovadas são imutáveis e a política não pode ser eliminada.`,
      );
    await this.ctx.db.delete(policies).where(eq(policies.id, id));
    await this.audit.record({ action: 'POLICY_DELETE', entityType: 'policy', entityId: id, before });
    return { deleted: true };
  }

  async updatePolicy(orgId: string, id: string, input: z.infer<typeof UpdatePolicySchema>) {
    const before = await this.loadPolicy(orgId, id, true);
    if (!this.canAuthor(before)) throw new ForbiddenException('Sem permissão para editar esta política');
    const patch: Partial<Policy> = { ...input };
    if (input.reviewCycleMonths && before.nextReviewDate) {
      const [pub] = await this.ctx.db
        .select({ publishedAt: policyVersions.publishedAt })
        .from(policyVersions)
        .where(and(eq(policyVersions.policyId, id), eq(policyVersions.status, 'PUBLISHED')));
      if (pub?.publishedAt)
        patch.nextReviewDate = addMonthsDate(pub.publishedAt.slice(0, 10), input.reviewCycleMonths);
    }
    const [after] = await this.ctx.db.update(policies).set(patch).where(eq(policies.id, id)).returning();
    await this.audit.record({ action: 'POLICY_UPDATE', entityType: 'policy', entityId: id, before, after });
    return this.getPolicy(orgId, id);
  }

  async createVersion(orgId: string, policyId: string, input: z.infer<typeof VersionSchema>) {
    const p = await this.loadPolicy(orgId, policyId, true);
    if (!this.canAuthor(p)) throw new ForbiddenException('Sem permissão para editar esta política');
    const all = await this.ctx.db
      .select({ status: policyVersions.status, versionNumber: policyVersions.versionNumber })
      .from(policyVersions)
      .where(eq(policyVersions.policyId, policyId));
    if (all.some((v) => v.status === 'DRAFT' || v.status === 'IN_REVIEW' || v.status === 'APPROVED'))
      throw new ConflictException(
        'Já existe uma versão em curso (rascunho, revisão ou aprovada por publicar)',
      );
    const major = Math.max(0, ...all.map((v) => Number.parseInt(v.versionNumber, 10) || 0)) + 1;
    const [v] = await this.ctx.db
      .insert(policyVersions)
      .values({
        organizationId: orgId,
        policyId,
        versionNumber: `${major}.0`,
        contentMarkdown: input.contentMarkdown,
        changeSummary: input.changeSummary ?? null,
        createdBy: this.ctx.user.id,
      })
      .returning();
    await this.audit.record({
      action: 'POLICY_VERSION_CREATE',
      entityType: 'policy_version',
      entityId: v!.id,
      after: v,
    });
    return v;
  }

  async updateVersion(orgId: string, vid: string, input: z.infer<typeof VersionSchema>) {
    const { v, p } = await this.loadVersion(orgId, vid, true);
    if (!this.canAuthor(p)) throw new ForbiddenException('Sem permissão para editar esta política');
    if (v.status !== 'DRAFT') throw new ConflictException('Só rascunhos podem ser editados');
    const [after] = await this.ctx.db
      .update(policyVersions)
      .set({ contentMarkdown: input.contentMarkdown, changeSummary: input.changeSummary ?? null })
      .where(eq(policyVersions.id, vid))
      .returning();
    await this.audit.record({
      action: 'POLICY_VERSION_UPDATE',
      entityType: 'policy_version',
      entityId: vid,
      before: v,
      after,
    });
    return after;
  }

  async transitionVersion(orgId: string, vid: string, action: 'submit' | 'return' | 'approve' | 'publish') {
    const { v, p } = await this.loadVersion(orgId, vid, true);
    const now = new Date().toISOString();
    let patch: Partial<Version>;
    switch (action) {
      case 'submit':
        if (!this.canAuthor(p)) throw new ForbiddenException('Sem permissão');
        if (v.status !== 'DRAFT')
          throw new ConflictException('Só rascunhos podem ser submetidos para revisão');
        patch = { status: 'IN_REVIEW' };
        break;
      case 'return':
        if (!this.canApprove(p)) throw new ForbiddenException('Sem permissão para rever esta política');
        if (v.status !== 'IN_REVIEW') throw new ConflictException('A versão não está em revisão');
        patch = { status: 'DRAFT' };
        break;
      case 'approve':
        if (!this.canApprove(p))
          throw new ForbiddenException(
            this.isGroup(p)
              ? 'Políticas de grupo são aprovadas pelo administrador, pelo CISO ou pelo órgão de direção da Holding'
              : 'Sem permissão para aprovar políticas locais',
          );
        if (v.status !== 'IN_REVIEW')
          throw new ConflictException('Só versões em revisão podem ser aprovadas');
        patch = {
          status: 'APPROVED',
          approvedBy: this.ctx.user.id,
          approvedAt: now,
          approvalIp: this.ctx.ip ?? null,
          sha256Hash: sha256(
            canonicalJson({
              policyId: p.id,
              code: p.code,
              versionNumber: v.versionNumber,
              content: v.contentMarkdown,
            }),
          ),
        };
        break;
      case 'publish':
        if (!this.canPublish(p)) throw new ForbiddenException('Sem permissão para publicar esta política');
        if (v.status !== 'APPROVED') throw new ConflictException('Só versões aprovadas podem ser publicadas');
        await this.ctx.db
          .update(policyVersions)
          .set({ status: 'ARCHIVED' })
          .where(and(eq(policyVersions.policyId, p.id), eq(policyVersions.status, 'PUBLISHED')));
        patch = { status: 'PUBLISHED', publishedAt: now };
        await this.ctx.db
          .update(policies)
          .set({ nextReviewDate: addMonthsDate(today(), p.reviewCycleMonths) })
          .where(eq(policies.id, p.id));
        break;
    }
    const [after] = await this.ctx.db
      .update(policyVersions)
      .set(patch)
      .where(eq(policyVersions.id, vid))
      .returning();
    await this.audit.record({
      action: `POLICY_VERSION_${action.toUpperCase()}`,
      entityType: 'policy_version',
      entityId: vid,
      before: { status: v.status },
      after: { status: after!.status, sha256Hash: after!.sha256Hash },
    });
    if (action === 'submit')
      await this.notify(
        orgId,
        this.isGroup(p)
          ? ['HOLDING_CISO', 'HOLDING_BOARD_MEMBER']
          : ['SUBSIDIARY_CISO', 'ENTITY_BOARD_MEMBER', 'HOLDING_CISO'],
        false,
        'APPROVAL',
        `Política ${p.code} v${v.versionNumber} para aprovação`,
        `/policies?id=${p.id}`,
      );
    return after;
  }

  // --- Adendas locais a políticas de grupo ----------------------------------

  async putAddendum(orgId: string, vid: string, input: z.infer<typeof AddendumSchema>) {
    const { v, p } = await this.loadVersion(orgId, vid, false);
    if (p.organizationId === orgId || !this.isGroup(p))
      throw new BadRequestException('Adendas só se aplicam a políticas de grupo herdadas');
    if (v.status !== 'PUBLISHED') throw new ConflictException('Só versões publicadas aceitam adendas');
    if (!canManage(this.roles, 'policies.local.approve') && !canManage(this.roles, 'risks.edit'))
      throw new ForbiddenException('Sem permissão');
    const [existing] = await this.ctx.db
      .select()
      .from(policyLocalAddenda)
      .where(and(eq(policyLocalAddenda.policyVersionId, vid), eq(policyLocalAddenda.organizationId, orgId)));
    if (existing && existing.status !== 'DRAFT')
      throw new ConflictException('A adenda já foi submetida ou aprovada');
    const [row] = existing
      ? await this.ctx.db
          .update(policyLocalAddenda)
          .set({ contentMarkdown: input.contentMarkdown })
          .where(eq(policyLocalAddenda.id, existing.id))
          .returning()
      : await this.ctx.db
          .insert(policyLocalAddenda)
          .values({
            policyVersionId: vid,
            organizationId: orgId,
            contentMarkdown: input.contentMarkdown,
            createdBy: this.ctx.user.id,
          })
          .returning();
    await this.audit.record({
      action: 'POLICY_ADDENDUM_SAVE',
      entityType: 'policy_local_addendum',
      entityId: row!.id,
      before: existing,
      after: row,
    });
    return row;
  }

  async transitionAddendum(orgId: string, vid: string, action: 'submit' | 'return' | 'approve' | 'publish') {
    const { p } = await this.loadVersion(orgId, vid, false);
    const [a] = await this.ctx.db
      .select()
      .from(policyLocalAddenda)
      .where(and(eq(policyLocalAddenda.policyVersionId, vid), eq(policyLocalAddenda.organizationId, orgId)));
    if (!a) throw new NotFoundException('Adenda não encontrada');
    const approver = canManage(this.roles, 'policies.local.approve');
    const author = approver || canManage(this.roles, 'risks.edit');
    const expect: Record<typeof action, [string, string, boolean]> = {
      submit: ['DRAFT', 'IN_REVIEW', author],
      return: ['IN_REVIEW', 'DRAFT', approver],
      approve: ['IN_REVIEW', 'APPROVED', approver],
      publish: ['APPROVED', 'PUBLISHED', author],
    };
    const [from, to, allowed] = expect[action];
    if (!allowed) throw new ForbiddenException('Sem permissão');
    if (a.status !== from) throw new ConflictException(`A adenda tem de estar em ${from}`);
    const patch: Partial<typeof policyLocalAddenda.$inferSelect> = { status: to };
    if (action === 'approve')
      Object.assign(patch, {
        approvedBy: this.ctx.user.id,
        approvedAt: new Date().toISOString(),
        approvalIp: this.ctx.ip ?? null,
        sha256Hash: sha256(
          canonicalJson({
            policyVersionId: vid,
            code: p.code,
            organizationId: orgId,
            content: a.contentMarkdown,
          }),
        ),
      });
    if (action === 'publish') patch.publishedAt = new Date().toISOString();
    const [after] = await this.ctx.db
      .update(policyLocalAddenda)
      .set(patch)
      .where(eq(policyLocalAddenda.id, a.id))
      .returning();
    await this.audit.record({
      action: `POLICY_ADDENDUM_${action.toUpperCase()}`,
      entityType: 'policy_local_addendum',
      entityId: a.id,
      before: { status: a.status },
      after: { status: to, sha256Hash: after!.sha256Hash },
    });
    return after;
  }

  // --- Tomada de conhecimento -------------------------------------------------

  async campaign(orgId: string, vid: string, input: z.infer<typeof CampaignSchema>) {
    this.assertGovManage();
    const { v, p } = await this.loadVersion(orgId, vid, false);
    if (v.status !== 'PUBLISHED')
      throw new ConflictException('Só versões publicadas podem ser enviadas para tomada de conhecimento');
    const members = await this.members(orgId);
    const targets = members.filter((m) => !input.boardOnly || m.board);
    if (targets.length)
      await this.ctx.db
        .insert(policyAcknowledgments)
        .values(
          targets.map((m) => ({
            policyVersionId: vid,
            organizationId: orgId,
            userId: m.id,
            isBoardMember: m.board,
          })),
        )
        .onConflictDoNothing();
    const n = await this.notify(
      orgId,
      input.boardOnly ? BOARD_ROLES : ALL_ROLES,
      false,
      'ASSIGNMENT',
      `Tomada de conhecimento: ${p.code} — ${p.title}`,
      `/policies?id=${p.id}`,
    );
    await this.audit.record({
      action: 'POLICY_ACK_CAMPAIGN',
      entityType: 'policy_version',
      entityId: vid,
      after: { requested: targets.length, notified: n },
    });
    return { requested: targets.length, notified: n };
  }

  async acknowledge(orgId: string, vid: string) {
    const { v } = await this.loadVersion(orgId, vid, false);
    if (v.status !== 'PUBLISHED') throw new ConflictException('Só versões publicadas podem ser assinadas');
    const board = this.roles.some((r) => BOARD_ROLES.includes(r));
    const now = new Date().toISOString();
    const [row] = await this.ctx.db
      .insert(policyAcknowledgments)
      .values({
        policyVersionId: vid,
        organizationId: orgId,
        userId: this.ctx.user.id,
        isBoardMember: board,
        acknowledgedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          policyAcknowledgments.policyVersionId,
          policyAcknowledgments.organizationId,
          policyAcknowledgments.userId,
        ],
        set: { acknowledgedAt: sql`coalesce(${policyAcknowledgments.acknowledgedAt}, ${now}::timestamptz)` },
      })
      .returning();
    await this.audit.record({
      action: 'POLICY_ACKNOWLEDGE',
      entityType: 'policy_version',
      entityId: vid,
      after: row,
    });
    return row;
  }

  async acknowledgments(orgId: string, vid: string) {
    await this.loadVersion(orgId, vid, false);
    return this.ctx.db
      .select({
        userId: policyAcknowledgments.userId,
        fullName: users.fullName,
        email: users.email,
        isBoardMember: policyAcknowledgments.isBoardMember,
        requestedAt: policyAcknowledgments.requestedAt,
        acknowledgedAt: policyAcknowledgments.acknowledgedAt,
      })
      .from(policyAcknowledgments)
      .innerJoin(users, eq(users.id, policyAcknowledgments.userId))
      .where(
        and(eq(policyAcknowledgments.policyVersionId, vid), eq(policyAcknowledgments.organizationId, orgId)),
      )
      .orderBy(asc(users.fullName));
  }

  async myPendingAcknowledgments(orgId: string) {
    return this.ctx.db
      .select({
        policyVersionId: policyAcknowledgments.policyVersionId,
        requestedAt: policyAcknowledgments.requestedAt,
        policyId: policies.id,
        code: policies.code,
        title: policies.title,
        versionNumber: policyVersions.versionNumber,
      })
      .from(policyAcknowledgments)
      .innerJoin(policyVersions, eq(policyVersions.id, policyAcknowledgments.policyVersionId))
      .innerJoin(policies, eq(policies.id, policyVersions.policyId))
      .where(
        and(
          eq(policyAcknowledgments.organizationId, orgId),
          eq(policyAcknowledgments.userId, this.ctx.user.id),
          isNull(policyAcknowledgments.acknowledgedAt),
          eq(policyVersions.status, 'PUBLISHED'),
        ),
      )
      .orderBy(asc(policyAcknowledgments.requestedAt));
  }

  // --- Formação ---------------------------------------------------------------

  async training(orgId: string) {
    const rows = await this.ctx.db
      .select({ t: trainingRecords, fullName: users.fullName, email: users.email })
      .from(trainingRecords)
      .innerJoin(users, eq(users.id, trainingRecords.userId))
      .where(eq(trainingRecords.organizationId, orgId))
      .orderBy(desc(trainingRecords.createdAt));
    const members = await this.members(orgId);
    const t = today();
    const soon = plusDays(30);
    const valid = (r: (typeof rows)[number]['t']) => !!r.completedAt && (!r.validUntil || r.validUntil >= t);
    const covered = (aud: string | null, ids: string[]) =>
      ids.filter((id) => rows.some((r) => r.t.userId === id && (!aud || r.t.audience === aud) && valid(r.t)))
        .length;
    const board = members.filter((m) => m.board).map((m) => m.id);
    const all = members.map((m) => m.id);
    return {
      records: rows.map(({ t: r, fullName, email }) => ({
        ...r,
        fullName,
        email,
        state: !r.completedAt
          ? 'PENDING'
          : r.validUntil && r.validUntil < t
            ? 'EXPIRED'
            : r.validUntil && r.validUntil <= soon
              ? 'EXPIRING'
              : 'VALID',
      })),
      stats: {
        members: all.length,
        trained: covered(null, all),
        coverage: all.length ? Math.round((100 * covered(null, all)) / all.length) : 0,
        boardMembers: board.length,
        boardTrained: covered('BOARD', board),
        boardCoverage: board.length ? Math.round((100 * covered('BOARD', board)) / board.length) : 0,
        expiringSoon: rows.filter((r) => r.t.validUntil && r.t.validUntil >= t && r.t.validUntil <= soon)
          .length,
        expired: rows.filter((r) => r.t.validUntil && r.t.validUntil < t).length,
      },
      can: { manage: this.govManage() },
    };
  }

  async createTraining(orgId: string, input: z.infer<typeof TrainingSchema>) {
    this.assertGovManage();
    await this.assertMember(orgId, input.userId);
    const [row] = await this.ctx.db
      .insert(trainingRecords)
      .values({
        organizationId: orgId,
        userId: input.userId,
        courseName: input.courseName,
        audience: input.audience,
        completedAt: input.completedAt ?? null,
        validUntil: input.validUntil ?? null,
        createdBy: this.ctx.user.id,
      })
      .returning();
    await this.audit.record({
      action: 'TRAINING_CREATE',
      entityType: 'training_record',
      entityId: row!.id,
      after: row,
    });
    return row;
  }

  async updateTraining(orgId: string, id: string, input: z.infer<typeof UpdateTrainingSchema>) {
    this.assertGovManage();
    const before = await this.loadOwned(trainingRecords, orgId, id, 'Registo de formação');
    const [after] = await this.ctx.db
      .update(trainingRecords)
      .set(input)
      .where(eq(trainingRecords.id, id))
      .returning();
    await this.audit.record({
      action: 'TRAINING_UPDATE',
      entityType: 'training_record',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  async deleteTraining(orgId: string, id: string) {
    this.assertGovManage();
    const before = await this.loadOwned(trainingRecords, orgId, id, 'Registo de formação');
    await this.ctx.db.delete(trainingRecords).where(eq(trainingRecords.id, id));
    await this.audit.record({
      action: 'TRAINING_DELETE',
      entityType: 'training_record',
      entityId: id,
      before,
    });
  }

  // --- Revisão pela direção (ISO/IEC 27001:2022, 9.3) ------------------------

  async reviews(orgId: string) {
    const rows = await this.ctx.db
      .select({ r: managementReviews, approvedByName: users.fullName })
      .from(managementReviews)
      .leftJoin(users, eq(users.id, managementReviews.approvedBy))
      .where(eq(managementReviews.organizationId, orgId))
      .orderBy(desc(managementReviews.reviewDate));
    return rows.map(({ r, approvedByName }) => ({ ...r, approvedByName }));
  }

  /** Entradas 9.3.2 pré-preenchidas a partir dos dados da plataforma desde a última revisão aprovada. */
  async agenda(orgId: string) {
    const [last] = await this.ctx.db
      .select()
      .from(managementReviews)
      .where(
        and(eq(managementReviews.organizationId, orgId), sql`${managementReviews.approvedAt} IS NOT NULL`),
      )
      .orderBy(desc(managementReviews.reviewDate))
      .limit(1);
    const since = last?.reviewDate ?? addMonthsDate(today(), -12);
    const [org] = await this.ctx.db
      .select({ appetite: organizations.riskAppetiteThreshold })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    const appetite = org?.appetite ?? 9;
    const score = sql<number>`coalesce(${risks.residualLikelihood} * ${risks.residualImpact}, ${risks.inherentLikelihood} * ${risks.inherentImpact})`;

    const [riskStats] = await this.ctx.db
      .select({
        open: sql<number>`count(*) FILTER (WHERE ${risks.status} <> 'CLOSED')::int`,
        aboveAppetite: sql<number>`count(*) FILTER (WHERE ${risks.status} <> 'CLOSED' AND ${score} > ${appetite})::int`,
        accepted: sql<number>`count(*) FILTER (WHERE ${risks.acceptedAt} IS NOT NULL)::int`,
      })
      .from(risks)
      .where(eq(risks.organizationId, orgId));
    const [excStats] = await this.ctx.db
      .select({
        active: sql<number>`count(*) FILTER (WHERE ${controlExceptions.status} = 'APPROVED' AND ${controlExceptions.expiresAt} >= current_date)::int`,
        expiringSoon: sql<number>`count(*) FILTER (WHERE ${controlExceptions.status} = 'APPROVED' AND ${controlExceptions.expiresAt} BETWEEN current_date AND current_date + 30)::int`,
      })
      .from(controlExceptions)
      .where(eq(controlExceptions.organizationId, orgId));
    const incidents = await this.ctx.db
      .select({
        severity: securityIncidents.severity,
        n: count(),
        significant: sql<number>`count(*) FILTER (WHERE ${securityIncidents.isNis2Significant})::int`,
        breaches: sql<number>`count(*) FILTER (WHERE ${securityIncidents.isPersonalDataBreach})::int`,
      })
      .from(securityIncidents)
      .where(and(eq(securityIncidents.organizationId, orgId), gte(securityIncidents.detectedAt, since)))
      .groupBy(securityIncidents.severity);
    const findings = await this.ctx.db
      .select({ type: auditFindings.findingType, n: count() })
      .from(auditFindings)
      .where(and(eq(auditFindings.organizationId, orgId), ne(auditFindings.status, 'CLOSED')))
      .groupBy(auditFindings.findingType);
    const objectives = await this.ctx.db
      .select({ status: securityObjectives.status, n: count() })
      .from(securityObjectives)
      .where(eq(securityObjectives.organizationId, orgId))
      .groupBy(securityObjectives.status);
    const policiesList = await this.listPolicies(orgId);
    const training = await this.training(orgId);

    return {
      since,
      previousReview: last ? { id: last.id, reviewDate: last.reviewDate, decisions: last.decisions } : null,
      inputs: {
        a_previousActions: last?.decisions ?? 'Primeira revisão registada na plataforma.',
        b_changes: {
          policiesPublishedSince: policiesList
            .filter(
              (p) => p.currentVersion?.publishedAt && p.currentVersion.publishedAt.slice(0, 10) >= since,
            )
            .map((p) => p.code),
          policiesReviewOverdue: policiesList.filter((p) => p.reviewOverdue).map((p) => p.code),
        },
        c_performance: {
          incidents: incidents.map((i) => ({
            severity: i.severity,
            count: Number(i.n),
            significant: i.significant,
            breaches: i.breaches,
          })),
          openFindings: findings.map((f) => ({ type: f.type, count: Number(f.n) })),
          objectives: objectives.map((o) => ({ status: o.status, count: Number(o.n) })),
          training: training.stats,
        },
        d_interestedParties: '',
        e_riskAssessment: { ...riskStats, appetite, exceptions: excStats },
        f_improvementOpportunities: '',
      },
    };
  }

  async createReview(orgId: string, input: z.infer<typeof ReviewSchema>) {
    this.assertGovManage();
    for (const a of input.attendees) await this.assertMember(orgId, a, true);
    const [row] = await this.ctx.db
      .insert(managementReviews)
      .values({ organizationId: orgId, ...input, createdBy: this.ctx.user.id })
      .returning();
    await this.audit.record({
      action: 'MGMT_REVIEW_CREATE',
      entityType: 'management_review',
      entityId: row!.id,
      after: row,
    });
    return row;
  }

  async updateReview(orgId: string, id: string, input: z.infer<typeof UpdateReviewSchema>) {
    this.assertGovManage();
    const before = await this.loadOwned(managementReviews, orgId, id, 'Revisão');
    if (before.approvedAt) throw new ConflictException('Revisão aprovada: não pode ser alterada');
    for (const a of input.attendees ?? []) await this.assertMember(orgId, a, true);
    const [after] = await this.ctx.db
      .update(managementReviews)
      .set(input)
      .where(eq(managementReviews.id, id))
      .returning();
    await this.audit.record({
      action: 'MGMT_REVIEW_UPDATE',
      entityType: 'management_review',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  async approveReview(orgId: string, id: string) {
    if (!canManage(this.roles, 'policies.local.approve'))
      throw new ForbiddenException('A revisão é aprovada pelo órgão de direção ou pelo CISO');
    const before = await this.loadOwned(managementReviews, orgId, id, 'Revisão');
    if (before.approvedAt) throw new ConflictException('Revisão já aprovada');
    if (!before.decisions.trim())
      throw new BadRequestException('Registe as decisões (saídas 9.3.3) antes de aprovar');
    const [after] = await this.ctx.db
      .update(managementReviews)
      .set({ approvedBy: this.ctx.user.id, approvedAt: new Date().toISOString() })
      .where(eq(managementReviews.id, id))
      .returning();
    await this.audit.record({
      action: 'MGMT_REVIEW_APPROVE',
      entityType: 'management_review',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  // --- Objetivos (6.2) --------------------------------------------------------

  async objectives(orgId: string) {
    const rows = await this.ctx.db
      .select({ o: securityObjectives, ownerName: users.fullName })
      .from(securityObjectives)
      .leftJoin(users, eq(users.id, securityObjectives.ownerUserId))
      .where(eq(securityObjectives.organizationId, orgId))
      .orderBy(asc(securityObjectives.dueDate), asc(securityObjectives.title));
    return rows.map(({ o, ownerName }) => ({ ...o, ownerName }));
  }

  private objectiveValues(input: z.infer<typeof UpdateObjectiveSchema>) {
    const { targetValue, currentValue, ...rest } = input;
    return {
      ...rest,
      ...(targetValue !== undefined
        ? { targetValue: targetValue === null ? null : String(targetValue) }
        : {}),
      ...(currentValue !== undefined
        ? { currentValue: currentValue === null ? null : String(currentValue) }
        : {}),
    };
  }

  async createObjective(orgId: string, input: z.infer<typeof ObjectiveSchema>) {
    this.assertGovManage();
    if (input.ownerUserId) await this.assertMember(orgId, input.ownerUserId);
    const [row] = await this.ctx.db
      .insert(securityObjectives)
      .values({ organizationId: orgId, ...this.objectiveValues(input), title: input.title })
      .returning();
    await this.audit.record({
      action: 'OBJECTIVE_CREATE',
      entityType: 'security_objective',
      entityId: row!.id,
      after: row,
    });
    return row;
  }

  async updateObjective(orgId: string, id: string, input: z.infer<typeof UpdateObjectiveSchema>) {
    this.assertGovManage();
    const before = await this.loadOwned(securityObjectives, orgId, id, 'Objetivo');
    if (input.ownerUserId) await this.assertMember(orgId, input.ownerUserId);
    const [after] = await this.ctx.db
      .update(securityObjectives)
      .set(this.objectiveValues(input))
      .where(eq(securityObjectives.id, id))
      .returning();
    await this.audit.record({
      action: 'OBJECTIVE_UPDATE',
      entityType: 'security_objective',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  async deleteObjective(orgId: string, id: string) {
    this.assertGovManage();
    const before = await this.loadOwned(securityObjectives, orgId, id, 'Objetivo');
    await this.ctx.db.delete(securityObjectives).where(eq(securityObjectives.id, id));
    await this.audit.record({
      action: 'OBJECTIVE_DELETE',
      entityType: 'security_objective',
      entityId: id,
      before,
    });
  }

  // --- Pontos de contacto (NIS2: responsável de cibersegurança e ponto de contacto) ---

  async contacts(orgId: string) {
    const [org] = await this.ctx.db
      .select({
        cyberOfficerUserId: organizations.cyberOfficerUserId,
        contactPoint: organizations.contactPoint,
        vendorNotificationHours: organizations.vendorNotificationHours,
        cyberOfficerNotifiedAt: organizations.cyberOfficerNotifiedAt,
        contactPointNotifiedAt: organizations.contactPointNotifiedAt,
        cyberOfficerName: users.fullName,
        cyberOfficerEmail: users.email,
      })
      .from(organizations)
      .leftJoin(users, eq(users.id, organizations.cyberOfficerUserId))
      .where(eq(organizations.id, orgId));
    if (!org) throw new NotFoundException('Organização não encontrada');
    return { ...org, can: { manage: this.govManage() } };
  }

  async updateContacts(orgId: string, input: z.infer<typeof ContactsSchema>) {
    this.assertGovManage();
    if (input.cyberOfficerUserId) await this.assertMember(orgId, input.cyberOfficerUserId);
    const before = await this.contacts(orgId);
    // Mudar o responsável de cibersegurança invalida a comunicação anterior (art. 31.º, n.º 5), salvo nova data.
    const reset =
      input.cyberOfficerUserId !== undefined &&
      input.cyberOfficerUserId !== before.cyberOfficerUserId &&
      input.cyberOfficerNotifiedAt === undefined
        ? { cyberOfficerNotifiedAt: null }
        : {};
    await this.ctx.db
      .update(organizations)
      .set({ ...input, ...reset, updatedAt: new Date().toISOString() })
      .where(eq(organizations.id, orgId));
    const after = await this.contacts(orgId);
    await this.audit.record({
      action: 'GOVERNANCE_CONTACTS_UPDATE',
      entityType: 'organization',
      entityId: orgId,
      before,
      after,
    });
    return after;
  }

  /** Pessoas com papel ativo na entidade (para escolher responsáveis, formandos e participantes). */
  async people(orgId: string) {
    return this.ctx.db
      .selectDistinct({ id: users.id, fullName: users.fullName, email: users.email })
      .from(userOrganizationRoles)
      .innerJoin(users, eq(users.id, userOrganizationRoles.userId))
      .where(
        and(
          eq(userOrganizationRoles.organizationId, orgId),
          eq(users.isActive, true),
          or(isNull(userOrganizationRoles.expiresAt), gt(userOrganizationRoles.expiresAt, sql`now()`)),
        ),
      )
      .orderBy(asc(users.fullName));
  }

  // --- Internos ---------------------------------------------------------------

  /** Política da entidade (owned) ou de grupo herdada de um ascendente (só leitura). */
  private async loadPolicy(orgId: string, id: string, owned: boolean): Promise<Policy> {
    const [p] = await this.ctx.db.select().from(policies).where(eq(policies.id, id));
    const visible =
      p &&
      (p.organizationId === orgId ||
        (!owned && this.ctx.tenant.ancestorOrgIds.includes(p.organizationId) && this.isGroup(p)));
    if (!visible) throw new NotFoundException('Política não encontrada');
    return p!;
  }

  private async loadVersion(orgId: string, vid: string, owned: boolean) {
    const [v] = await this.ctx.db.select().from(policyVersions).where(eq(policyVersions.id, vid));
    if (!v) throw new NotFoundException('Versão não encontrada');
    const p = await this.loadPolicy(orgId, v.policyId, owned);
    return { v, p };
  }

  private async loadOwned<
    T extends typeof trainingRecords | typeof managementReviews | typeof securityObjectives,
  >(table: T, orgId: string, id: string, label: string): Promise<T['$inferSelect']> {
    const [row] = await this.ctx.db
      .select()
      .from(table as typeof trainingRecords)
      .where(
        and(
          eq((table as typeof trainingRecords).id, id),
          eq((table as typeof trainingRecords).organizationId, orgId),
        ),
      );
    if (!row) throw new NotFoundException(`${label} não encontrado(a)`);
    return row as T['$inferSelect'];
  }

  /** Utilizadores com papel ativo na entidade (diretos). */
  private async members(orgId: string) {
    const rows = await this.ctx.db
      .select({ id: users.id, role: userOrganizationRoles.role })
      .from(userOrganizationRoles)
      .innerJoin(users, eq(users.id, userOrganizationRoles.userId))
      .where(
        and(
          eq(userOrganizationRoles.organizationId, orgId),
          eq(users.isActive, true),
          or(isNull(userOrganizationRoles.expiresAt), gt(userOrganizationRoles.expiresAt, sql`now()`)),
        ),
      );
    const map = new Map<string, { id: string; board: boolean }>();
    for (const r of rows) {
      const m = map.get(r.id) ?? { id: r.id, board: false };
      m.board ||= BOARD_ROLES.includes(r.role);
      map.set(r.id, m);
    }
    return [...map.values()];
  }

  /**
   * Papel ativo na entidade. Com `allowInherited`, aceita também papéis herdados de uma ascendente (p. ex. o CISO do
   * grupo numa revisão pela direção da subsidiária) — verificados por auth_org_context, porque a RLS esconde as
   * atribuições das organizações ascendentes.
   */
  private async assertMember(orgId: string, userId: string, allowInherited = false) {
    if (allowInherited) {
      const r = await this.ctx.db.execute(
        sql`SELECT roles FROM auth_org_context(${userId}::uuid, ${orgId}::uuid)`,
      );
      const roles = (r.rows[0] as { roles: string[] | null } | undefined)?.roles ?? [];
      if (roles.length) return;
      throw new BadRequestException('O utilizador tem de ter um papel ativo na entidade');
    }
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

  private async notify(
    orgId: string,
    roles: string[],
    ancestors: boolean,
    category: string,
    title: string,
    link: string,
  ) {
    const r = await this.ctx.db.execute(
      sql`SELECT app_notify_roles(${orgId}::uuid, ${`{${roles.join(',')}}`}::text[], ${ancestors}, ${category}, ${title}, ${link}) AS n`,
    );
    return Number((r.rows[0] as { n: number } | undefined)?.n ?? 0);
  }
}

const ALL_ROLES = [
  'HOLDING_ADMIN',
  'HOLDING_CISO',
  'HOLDING_BOARD_MEMBER',
  'HOLDING_AUDITOR',
  'SUBSIDIARY_ADMIN',
  'SUBSIDIARY_CISO',
  'ENTITY_BOARD_MEMBER',
  'CONTROL_OWNER',
  'INCIDENT_RESPONDER',
  'DPO',
  'ENTITY_AUDITOR',
];
