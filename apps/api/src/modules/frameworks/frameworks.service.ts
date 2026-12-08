import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import {
  controlEvidences,
  evidences,
  frameworks,
  organizationControls,
  organizationFrameworks,
  organizations,
  userOrganizationRoles,
  users,
} from '../../db/generated/schema';
import { scopesFor } from '../rbac/permissions';
import { CatalogService } from './catalog.service';
import type { z } from 'zod';
import type {
  ActivateFrameworkSchema,
  CascadeSchema,
  UpdateControlSchema,
  UpdateFrameworkScopeSchema,
} from './frameworks.schemas';
import {
  controlsToInstantiate,
  effectiveStatus,
  performanceLevel,
  scoreFramework,
  type CatalogFramework,
  type ControlStatus,
  type OrgControlState,
} from './scoring';

type ActivateInput = z.infer<typeof ActivateFrameworkSchema>;
type ScopeInput = z.infer<typeof UpdateFrameworkScopeSchema>;
type CascadeInput = z.infer<typeof CascadeSchema>;
type ControlInput = z.infer<typeof UpdateControlSchema>;
type Origin = 'LOCAL' | 'RECOMMENDED_GROUP' | 'MANDATORY_GROUP';

/** Referenciais obrigatórios em todas as entidades (ligam-se na criação e ninguém os retira). Hoje nenhum: todos são opcionais. */
export const MANDATORY_FRAMEWORKS: readonly string[] = [];

const ORIGIN_RANK: Record<Origin, number> = { LOCAL: 0, RECOMMENDED_GROUP: 1, MANDATORY_GROUP: 2 };

/** Âmbito de referenciais por entidade, instanciação de controlos, cumprimento cruzado e roll-up (secção 4.1). */
@Injectable()
export class FrameworksService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    private readonly catalog: CatalogService,
  ) {}

  // ---------------------------------------------------------------------------
  // Âmbito
  // ---------------------------------------------------------------------------

  async listScope(orgId: string) {
    const rows = await this.scopeRows([orgId]);
    const state = await this.loadState([orgId]);
    return Promise.all(
      rows.map(async (r) => {
        const fw = await this.catalog.framework(r.frameworkCode);
        const s = scoreFramework(fw, state.get(orgId) ?? new Map(), r.soc2Categories);
        return {
          ...this.scopeDto(r, fw),
          score: s.score,
          level: performanceLevel(s.score),
          counts: s.counts,
        };
      }),
    );
  }

  async activate(orgId: string, input: ActivateInput, origin: Origin = 'LOCAL') {
    const fw = await this.catalog.framework(input.framework);
    const existing = await this.scopeRow(orgId, fw.code);
    if (existing) throw new ConflictException(`${fw.shortName} já está no âmbito desta entidade`);
    const soc2 = this.normalizeSoc2(fw, input.soc2Categories);
    const [row] = await this.ctx.db
      .insert(organizationFrameworks)
      .values({
        organizationId: orgId,
        frameworkId: fw.id,
        scopeStatement: input.scopeStatement ?? null,
        soc2Categories: soc2,
        targetScore: String(input.targetScore ?? 85),
        targetDate: input.targetDate ?? null,
        certificationStatus: input.certificationStatus ?? 'READINESS',
        certifiedUntil: input.certifiedUntil ?? null,
        scopeOrigin: origin,
      })
      .returning();
    const created = await this.instantiate(orgId, fw, soc2, origin);
    await this.audit.record({
      action: 'FRAMEWORK_ACTIVATED',
      entityType: 'organization_framework',
      entityId: row!.id,
      organizationId: orgId,
      after: { framework: fw.code, scopeOrigin: origin, controlsCreated: created },
    });
    return { ...(await this.scopeDtoFor(orgId, fw.code)), controlsCreated: created };
  }

  async updateScope(orgId: string, code: string, input: ScopeInput) {
    const fw = await this.catalog.framework(code);
    const before = await this.scopeRow(orgId, fw.code);
    if (!before) throw new NotFoundException(`${fw.shortName} não está no âmbito desta entidade`);
    const patch: Partial<typeof organizationFrameworks.$inferInsert> = {};
    if (input.scopeStatement !== undefined) patch.scopeStatement = input.scopeStatement;
    if (input.targetScore !== undefined) patch.targetScore = String(input.targetScore);
    if (input.targetDate !== undefined) patch.targetDate = input.targetDate;
    if (input.certificationStatus !== undefined) patch.certificationStatus = input.certificationStatus;
    if (input.certifiedUntil !== undefined) patch.certifiedUntil = input.certifiedUntil;
    if (input.soc2Categories !== undefined)
      patch.soc2Categories = this.normalizeSoc2(fw, input.soc2Categories);
    if (Object.keys(patch).length) {
      await this.ctx.db
        .update(organizationFrameworks)
        .set(patch)
        .where(eq(organizationFrameworks.id, before.id));
    }
    // Categorias SOC 2 novas trazem requisitos novos.
    if (patch.soc2Categories)
      await this.instantiate(orgId, fw, patch.soc2Categories, before.scopeOrigin as Origin);
    const after = await this.scopeRow(orgId, fw.code);
    await this.audit.record({
      action: 'FRAMEWORK_SCOPE_UPDATED',
      entityType: 'organization_framework',
      entityId: before.id,
      before,
      after,
    });
    return this.scopeDtoFor(orgId, fw.code);
  }

  /**
   * Interruptor do cartão «Referenciais»: idempotente. Quem tem o âmbito de grupo liga-o como imposto pelo grupo
   * (a entidade deixa de o poder retirar sozinha); caso contrário fica local.
   */
  async setActive(orgId: string, code: string, active: boolean) {
    const fw = await this.catalog.framework(code);
    const existing = await this.scopeRow(orgId, fw.code);
    if (active) {
      if (existing) return this.scopeDtoFor(orgId, fw.code);
      return this.activate(orgId, { framework: fw.code }, this.hasGroupScope() ? 'MANDATORY_GROUP' : 'LOCAL');
    }
    if (existing) await this.deactivate(orgId, fw.code);
    return { framework: fw.code, active: false };
  }

  /** Retira o referencial do âmbito. Os controlos e o seu histórico mantêm-se (podem servir outros referenciais). */
  async deactivate(orgId: string, code: string) {
    const fw = await this.catalog.framework(code);
    const row = await this.scopeRow(orgId, fw.code);
    if (!row) throw new NotFoundException(`${fw.shortName} não está no âmbito desta entidade`);
    if (MANDATORY_FRAMEWORKS.includes(fw.code))
      throw new ConflictException(
        `${fw.shortName} é obrigatória em todas as entidades e não pode ser retirada`,
      );
    if (row.scopeOrigin === 'MANDATORY_GROUP' && !this.hasGroupScope()) {
      throw new ForbiddenException('Referencial imposto pela Holding: só o grupo o pode retirar');
    }
    await this.ctx.db.delete(organizationFrameworks).where(eq(organizationFrameworks.id, row.id));
    await this.audit.record({
      action: 'FRAMEWORK_DEACTIVATED',
      entityType: 'organization_framework',
      entityId: row.id,
      before: row,
    });
  }

  /**
   * POST /organizations/:orgId/controls/cascade — a Holding impõe (MANDATORY_GROUP) ou recomenda um referencial à
   * sub-árvore: ativa-o nas entidades em falta e marca a origem dos controlos (sem nunca baixar a precedência).
   */
  async cascade(orgId: string, input: CascadeInput) {
    if (!this.hasGroupScope()) throw new ForbiddenException('A propagação exige o âmbito de grupo');
    const fw = await this.catalog.framework(input.framework);
    const [root] = await this.ctx.db
      .select({ path: organizations.path })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    if (!root) throw new NotFoundException('Organização não encontrada');
    const subtree = await this.ctx.db
      .select({ id: organizations.id })
      .from(organizations)
      .where(sql`${organizations.path} <@ ${root.path}::ltree`);
    const inSubtree = new Set(subtree.map((o) => o.id));
    const targets = input.organizationIds ?? [...inSubtree];
    const outside = targets.filter((id) => !inSubtree.has(id));
    if (outside.length)
      throw new BadRequestException('Só é possível propagar para a sub-árvore da organização ativa');

    const origin = input.scopeOrigin;
    let activated = 0;
    let controls = 0;
    for (const target of targets) {
      const row = await this.scopeRow(target, fw.code);
      if (!row) {
        await this.ctx.db.insert(organizationFrameworks).values({
          organizationId: target,
          frameworkId: fw.id,
          soc2Categories: this.normalizeSoc2(fw, null),
          certificationStatus: 'READINESS',
          scopeOrigin: origin,
        });
        activated++;
      } else if (ORIGIN_RANK[origin] > ORIGIN_RANK[row.scopeOrigin as Origin]) {
        await this.ctx.db
          .update(organizationFrameworks)
          .set({ scopeOrigin: origin })
          .where(eq(organizationFrameworks.id, row.id));
      }
      controls += await this.instantiate(
        target,
        fw,
        row?.soc2Categories ?? this.normalizeSoc2(fw, null),
        origin,
      );
    }
    await this.audit.record({
      action: 'FRAMEWORK_CASCADED',
      entityType: 'framework',
      entityId: fw.id,
      organizationId: orgId,
      after: {
        framework: fw.code,
        scopeOrigin: origin,
        organizations: targets.length,
        activated,
        controlsCreated: controls,
      },
    });
    return {
      framework: fw.code,
      scopeOrigin: origin,
      organizations: targets.length,
      activated,
      controlsCreated: controls,
    };
  }

  /** Garante o referencial no âmbito da entidade (idempotente; ignora se o catálogo não o tem). */
  async ensureActive(orgId: string, code: string) {
    const fw = (await this.catalog.frameworks()).find((f) => f.code === code);
    if (!fw || (await this.scopeRow(orgId, code))) return;
    await this.activate(orgId, { framework: code });
  }

  /** Ativação automática (secção 4.1): RGPD em todas as entidades; NIS2 quando o enquadramento é ESSENTIAL/IMPORTANT. */
  async ensureDefaults(orgId: string, nis2Classification: string | null) {
    const wanted = [...MANDATORY_FRAMEWORKS, 'GDPR'];
    if (nis2Classification === 'ESSENTIAL' || nis2Classification === 'IMPORTANT') wanted.push('NIS2');
    for (const code of wanted) {
      const fw = (await this.catalog.frameworks()).find((f) => f.code === code);
      if (!fw || (await this.scopeRow(orgId, code))) continue;
      await this.activate(orgId, { framework: code });
    }
  }

  // ---------------------------------------------------------------------------
  // Cumprimento e matriz de rastreabilidade
  // ---------------------------------------------------------------------------

  async compliance(orgId: string, code: string) {
    const fw = await this.catalog.framework(code);
    const scope = await this.scopeRow(orgId, fw.code);
    if (!scope) throw new NotFoundException(`${fw.shortName} não está no âmbito desta entidade`);
    const state = (await this.loadState([orgId])).get(orgId) ?? new Map<string, OrgControlState>();
    const result = scoreFramework(fw, state, scope.soc2Categories);

    const ownerIds = [
      ...new Set([...state.values()].map((s) => s.ownerUserId).filter((x): x is string => !!x)),
    ];
    const owners = ownerIds.length
      ? await this.ctx.db
          .select({ id: users.id, fullName: users.fullName })
          .from(users)
          .where(inArray(users.id, ownerIds))
      : [];
    const ownerName = new Map(owners.map((o) => [o.id, o.fullName]));

    const domains = await Promise.all(
      result.domains.map(async (d) => {
        const group = fw.groups.find((g) => g.code === d.code)!;
        return {
          code: d.code,
          title: group.title,
          score: d.score,
          level: performanceLevel(d.score),
          requirements: await Promise.all(
            d.requirements.map(async (r) => {
              const req = fw.requirements.find((x) => x.id === r.controlId)!;
              return {
                id: req.id,
                code: req.code,
                title: req.title,
                description: req.description,
                weight: req.weight,
                own: req.own,
                tscCategory: req.tscCategory,
                score: r.score,
                level: performanceLevel(r.score),
                controls: await Promise.all(
                  r.terms.map(async (t) => {
                    const c = (await this.catalog.control(t.controlId))!;
                    const s = state.get(t.controlId);
                    return {
                      orgControlId: t.orgControlId,
                      controlId: t.controlId,
                      code: c.code,
                      title: c.title,
                      description: c.description,
                      frameworkCode: c.frameworkCode,
                      own: t.own,
                      strength: t.strength,
                      weight: t.weight,
                      status: t.status,
                      effectiveStatus: t.effectiveStatus,
                      isApplicable: t.isApplicable,
                      hasValidEvidence: s?.hasValidEvidence ?? false,
                      scopeOrigin: s?.scopeOrigin ?? null,
                      owner: s?.ownerUserId
                        ? { id: s.ownerUserId, fullName: ownerName.get(s.ownerUserId) ?? null }
                        : null,
                      dueDate: s?.dueDate ?? null,
                      justification: s?.justification ?? null,
                    };
                  }),
                ),
              };
            }),
          ),
        };
      }),
    );

    return {
      framework: this.frameworkDto(fw),
      scope: this.scopeDto(scope, fw),
      mappingVersion: fw.isPivot ? null : fw.mappingVersion,
      score: result.score,
      level: performanceLevel(result.score),
      counts: result.counts,
      domains,
    };
  }

  /** Roll-up da Holding: pontuação de cada entidade da sub-árvore com o referencial em âmbito e a média simples. */
  async rollup(orgId: string, code: string) {
    const fw = await this.catalog.framework(code);
    const [root] = await this.ctx.db
      .select({ path: organizations.path })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    if (!root) throw new NotFoundException('Organização não encontrada');
    const orgs = await this.ctx.db
      .select({
        id: organizations.id,
        name: organizations.name,
        orgType: organizations.orgType,
        nis2Classification: organizations.nis2Classification,
        depth: sql<number>`nlevel(${organizations.path})`,
      })
      .from(organizations)
      .where(sql`${organizations.path} <@ ${root.path}::ltree`)
      .orderBy(asc(organizations.path));
    const ids = orgs.map((o) => o.id);
    const scopes = new Map(
      (await this.scopeRows(ids))
        .filter((r) => r.frameworkCode === fw.code)
        .map((r) => [r.organizationId, r]),
    );
    const state = await this.loadState(ids.filter((id) => scopes.has(id)));
    const entities = orgs.map((o) => {
      const scope = scopes.get(o.id);
      const s = scope ? scoreFramework(fw, state.get(o.id) ?? new Map(), scope.soc2Categories) : null;
      return {
        ...o,
        inScope: !!scope,
        certificationStatus: scope?.certificationStatus ?? null,
        scopeOrigin: scope?.scopeOrigin ?? null,
        targetScore: scope ? Number(scope.targetScore) : null,
        score: s?.score ?? null,
        level: performanceLevel(s?.score ?? null),
      };
    });
    const scored = entities.filter((e) => e.score !== null);
    const average = scored.length
      ? Math.round((scored.reduce((a, e) => a + e.score!, 0) / scored.length) * 100) / 100
      : null;
    return { framework: this.frameworkDto(fw), average, level: performanceLevel(average), entities };
  }

  // ---------------------------------------------------------------------------
  // Controlos
  // ---------------------------------------------------------------------------

  async assignableOwners(orgId: string) {
    const rows = await this.ctx.db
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
    return rows;
  }

  async updateControl(orgId: string, orgControlId: string, input: ControlInput) {
    const [before] = await this.ctx.db
      .select()
      .from(organizationControls)
      .where(and(eq(organizationControls.id, orgControlId), eq(organizationControls.organizationId, orgId)));
    if (!before) throw new NotFoundException('Controlo não encontrado');

    // CONTROL_OWNER ("Atribuídos"): só os controlos de que é responsável e sem reatribuir.
    const scopes = scopesFor(this.ctx.tenant.roles, 'risks.edit');
    const onlyAssigned = !scopes.some((s) => s === 'FULL' || s === 'GROUP' || s === 'LOCAL');
    if (onlyAssigned) {
      if (before.ownerUserId !== this.ctx.user.id)
        throw new ForbiddenException('Só pode atualizar controlos de que é responsável');
      if (input.ownerUserId !== undefined && input.ownerUserId !== before.ownerUserId) {
        throw new ForbiddenException('Não pode reatribuir o responsável do controlo');
      }
    }

    if (input.ownerUserId) {
      const [member] = await this.ctx.db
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
      if (!member) throw new BadRequestException('O responsável tem de ter um papel nesta entidade');
    }

    const patch: Partial<typeof organizationControls.$inferInsert> = {
      updatedAt: sql`now()` as unknown as string,
    };
    let statusAdjusted = false;
    if (input.implementationStatus !== undefined) {
      let status: ControlStatus = input.implementationStatus;
      // Um controlo marcado IMPLEMENTED sem evidência válida é gravado como NEEDS_REVIEW (secção 4.1).
      if (status === 'IMPLEMENTED' && !(await this.hasValidEvidence(orgControlId))) {
        status = 'NEEDS_REVIEW';
        statusAdjusted = true;
      }
      patch.implementationStatus = status;
    }
    if (input.ownerUserId !== undefined) patch.ownerUserId = input.ownerUserId;
    if (input.dueDate !== undefined) patch.dueDate = input.dueDate;
    if (input.justification !== undefined) patch.justification = input.justification;
    if (input.controlFrequency !== undefined) patch.controlFrequency = input.controlFrequency;

    const [after] = await this.ctx.db
      .update(organizationControls)
      .set(patch)
      .where(eq(organizationControls.id, orgControlId))
      .returning();
    await this.audit.record({
      action:
        before.implementationStatus !== after!.implementationStatus
          ? 'CONTROL_STATUS_UPDATED'
          : 'CONTROL_UPDATED',
      entityType: 'organization_control',
      entityId: orgControlId,
      before,
      after,
    });
    const valid = await this.hasValidEvidence(orgControlId);
    return {
      ...after!,
      hasValidEvidence: valid,
      effectiveStatus: effectiveStatus({
        status: after!.implementationStatus as ControlStatus,
        hasValidEvidence: valid,
      }),
      statusAdjusted,
      ...(statusAdjusted
        ? {
            message:
              'Sem evidência válida: o controlo fica em revisão (NEEDS_REVIEW) até ser associada uma evidência.',
          }
        : {}),
    };
  }

  // ---------------------------------------------------------------------------
  // Auxiliares
  // ---------------------------------------------------------------------------

  private hasGroupScope(): boolean {
    return scopesFor(this.ctx.tenant.roles, 'frameworks.scope').includes('GROUP');
  }

  private normalizeSoc2(fw: CatalogFramework, cats: string[] | null | undefined): string[] | null {
    if (fw.code !== 'SOC2_TSC_2017') {
      if (cats?.length) throw new BadRequestException('soc2Categories só se aplica ao SOC 2');
      return null;
    }
    return [...new Set(['SECURITY', ...(cats ?? [])])];
  }

  /** Cria os organization_controls em falta e eleva a origem (LOCAL < RECOMMENDED_GROUP < MANDATORY_GROUP). */
  private async instantiate(
    orgId: string,
    fw: CatalogFramework,
    soc2: string[] | null,
    origin: Origin,
  ): Promise<number> {
    const ids = controlsToInstantiate(fw, soc2);
    if (!ids.length) return 0;
    const inserted = await this.ctx.db
      .insert(organizationControls)
      .values(ids.map((controlId) => ({ organizationId: orgId, controlId, scopeOrigin: origin })))
      .onConflictDoNothing({ target: [organizationControls.organizationId, organizationControls.controlId] })
      .returning({ id: organizationControls.id });
    if (origin !== 'LOCAL') {
      const lower = (Object.keys(ORIGIN_RANK) as Origin[]).filter(
        (o) => ORIGIN_RANK[o] < ORIGIN_RANK[origin],
      );
      await this.ctx.db
        .update(organizationControls)
        .set({ scopeOrigin: origin })
        .where(
          and(
            eq(organizationControls.organizationId, orgId),
            inArray(organizationControls.controlId, ids),
            inArray(organizationControls.scopeOrigin, lower),
          ),
        );
    }
    return inserted.length;
  }

  private validEvidenceExists(orgControlIdSql: unknown) {
    return sql<boolean>`exists (
      select 1 from ${controlEvidences} ce join ${evidences} e on e.id = ce.evidence_id
      where ce.organization_control_id = ${orgControlIdSql}
        and e.status in ('VALID', 'EXPIRING_SOON')
        and (e.valid_until is null or e.valid_until >= current_date))`;
  }

  private async hasValidEvidence(orgControlId: string): Promise<boolean> {
    const res = await this.ctx.db.execute<{ ok: boolean }>(
      sql`select ${this.validEvidenceExists(orgControlId)} as ok`,
    );
    return !!res.rows[0]?.ok;
  }

  /** Estado dos controlos por organização (filtrado pela RLS), com a validade das evidências. */
  async loadState(orgIds: string[]): Promise<Map<string, Map<string, OrgControlState>>> {
    const out = new Map<string, Map<string, OrgControlState>>();
    if (!orgIds.length) return out;
    const rows = await this.ctx.db
      .select({
        id: organizationControls.id,
        organizationId: organizationControls.organizationId,
        controlId: organizationControls.controlId,
        status: organizationControls.implementationStatus,
        isApplicable: organizationControls.isApplicable,
        ownerUserId: organizationControls.ownerUserId,
        dueDate: organizationControls.dueDate,
        scopeOrigin: organizationControls.scopeOrigin,
        justification: organizationControls.justification,
        // Referência qualificada: dentro da subconsulta, "id" resolveria para evidences.id.
        hasValidEvidence: this.validEvidenceExists(sql`organization_controls.id`),
      })
      .from(organizationControls)
      .where(inArray(organizationControls.organizationId, orgIds));
    for (const r of rows) {
      const m = out.get(r.organizationId) ?? new Map<string, OrgControlState>();
      m.set(r.controlId, { ...r, status: r.status as ControlStatus, hasValidEvidence: !!r.hasValidEvidence });
      out.set(r.organizationId, m);
    }
    return out;
  }

  private scopeRows(orgIds: string[]) {
    return this.ctx.db
      .select({
        id: organizationFrameworks.id,
        organizationId: organizationFrameworks.organizationId,
        frameworkCode: frameworks.code,
        scopeStatement: organizationFrameworks.scopeStatement,
        soc2Categories: organizationFrameworks.soc2Categories,
        targetScore: organizationFrameworks.targetScore,
        targetDate: organizationFrameworks.targetDate,
        certificationStatus: organizationFrameworks.certificationStatus,
        certifiedUntil: organizationFrameworks.certifiedUntil,
        scopeOrigin: organizationFrameworks.scopeOrigin,
        createdAt: organizationFrameworks.createdAt,
      })
      .from(organizationFrameworks)
      .innerJoin(frameworks, eq(frameworks.id, organizationFrameworks.frameworkId))
      .where(inArray(organizationFrameworks.organizationId, orgIds))
      .orderBy(sql`${frameworks.isPivot} desc`, asc(frameworks.code));
  }

  /** Âmbito da entidade para um referencial (ou undefined), usado pelos módulos vCISO e SoA. */
  async scopeRow(orgId: string, code: string) {
    return (await this.scopeRows([orgId])).find((r) => r.frameworkCode === code);
  }

  private async scopeDtoFor(orgId: string, code: string) {
    const row = await this.scopeRow(orgId, code);
    return this.scopeDto(row!, await this.catalog.framework(code));
  }

  private frameworkDto(fw: CatalogFramework) {
    return {
      code: fw.code,
      name: fw.name,
      shortName: fw.shortName,
      version: fw.version,
      type: fw.type,
      isPivot: fw.isPivot,
      mandatory: MANDATORY_FRAMEWORKS.includes(fw.code),
    };
  }

  private scopeDto(r: Awaited<ReturnType<FrameworksService['scopeRows']>>[number], fw: CatalogFramework) {
    return {
      id: r.id,
      framework: this.frameworkDto(fw),
      scopeStatement: r.scopeStatement,
      soc2Categories: r.soc2Categories,
      targetScore: Number(r.targetScore),
      targetDate: r.targetDate,
      certificationStatus: r.certificationStatus,
      certifiedUntil: r.certifiedUntil,
      scopeOrigin: r.scopeOrigin,
      createdAt: r.createdAt,
    };
  }
}
