import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Put,
  Post,
  Query,
} from '@nestjs/common';
import { aliasedTable, and, asc, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { RequestContext } from '../../common/context/request-context';
import { RequirePermission, RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { ROOT_DB } from '../../db/db.module';
import { controlMappings, frameworkControls } from '../../db/generated/schema';
import type { Db } from '../../db/types';
import { can } from '../rbac/permissions';
import { CatalogService } from './catalog.service';
import {
  ActivateFrameworkSchema,
  CascadeSchema,
  FrameworkQuerySchema,
  MappingsQuerySchema,
  SetActiveSchema,
  UpdateControlSchema,
  UpdateFrameworkScopeSchema,
} from './frameworks.schemas';
import { FrameworksService, MANDATORY_FRAMEWORKS } from './frameworks.service';

const CODE = /^[A-Za-z0-9_.-]{1,50}$/;

/** Catálogo normativo global (leitura para qualquer utilizador autenticado). */
@Controller('frameworks')
export class FrameworksCatalogController {
  constructor(
    private readonly catalog: CatalogService,
    @Inject(ROOT_DB) private readonly db: Db,
  ) {}

  @Get()
  async list() {
    return (await this.catalog.frameworks()).map((f) => ({
      code: f.code,
      name: f.name,
      shortName: f.shortName,
      version: f.version,
      type: f.type,
      isPivot: f.isPivot,
      mandatory: MANDATORY_FRAMEWORKS.includes(f.code),
      description: f.description,
      requirements: f.requirements.length,
      ownControls: f.requirements.filter((r) => r.own).length,
      mappedRequirements: f.requirements.filter((r) => f.mappings.has(r.id)).length,
      mappingVersion: f.isPivot ? null : f.mappingVersion,
    }));
  }

  @Get(':code/controls')
  async controls(@Param('code') code: string) {
    const fw = await this.catalog.framework(this.code(code));
    const measures = await this.catalog.allMeasures();
    return fw.groups.map((g) => ({
      code: g.code,
      title: g.title,
      tscCategory: g.tscCategory,
      requirements: fw.requirements
        .filter((r) => r.domain === g.code)
        .map((r) => ({
          measures: measures.get(r.id) ?? [],
          id: r.id,
          code: r.code,
          title: r.title,
          description: r.description,
          weight: r.weight,
          own: r.own,
          tscCategory: r.tscCategory,
        })),
    }));
  }

  /** Mapeamentos ativos (ou de uma versão) do referencial para o pivô. */
  @Get(':code/mappings')
  async mappings(
    @Param('code') code: string,
    @Query(new ZodPipe(MappingsQuerySchema)) q: z.infer<typeof MappingsQuerySchema>,
  ) {
    const fw = await this.catalog.framework(this.code(code));
    const target = await (q.target ? this.catalog.framework(this.code(q.target)) : this.catalog.pivot());
    const src = aliasedTable(frameworkControls, 'src');
    const tgt = aliasedTable(frameworkControls, 'tgt');
    return this.db
      .select({
        sourceCode: src.controlCode,
        sourceTitle: src.title,
        targetCode: tgt.controlCode,
        targetTitle: tgt.title,
        strength: controlMappings.mappingStrength,
        rationale: controlMappings.rationale,
        version: controlMappings.mappingVersion,
        isActive: controlMappings.isActive,
      })
      .from(controlMappings)
      .innerJoin(src, eq(src.id, controlMappings.sourceControlId))
      .innerJoin(tgt, eq(tgt.id, controlMappings.targetControlId))
      .where(
        and(
          eq(src.frameworkId, fw.id),
          eq(tgt.frameworkId, target.id),
          q.version ? eq(controlMappings.mappingVersion, q.version) : eq(controlMappings.isActive, true),
        ),
      )
      .orderBy(asc(src.sortOrder), asc(tgt.sortOrder));
  }

  private code(c: string) {
    if (!CODE.test(c)) throw new BadRequestException('Código de referencial inválido');
    return c;
  }
}

/** Âmbito de referenciais da entidade, cumprimento cruzado e controlos (o TenantGuard valida :orgId). */
@Controller('organizations/:orgId')
export class OrganizationFrameworksController {
  constructor(
    private readonly svc: FrameworksService,
    private readonly ctx: RequestContext,
  ) {}

  @RequireTenant()
  @Get('frameworks')
  list(@Param('orgId', UuidPipe) orgId: string) {
    this.assertCanView();
    return this.svc.listScope(orgId);
  }

  @RequirePermission('frameworks.scope', 'write')
  @Post('frameworks')
  activate(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(ActivateFrameworkSchema)) body: z.infer<typeof ActivateFrameworkSchema>,
  ) {
    return this.svc.activate(orgId, body);
  }

  @RequirePermission('frameworks.scope', 'write')
  @Patch('frameworks/:code')
  update(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('code') code: string,
    @Body(new ZodPipe(UpdateFrameworkScopeSchema)) body: z.infer<typeof UpdateFrameworkScopeSchema>,
  ) {
    return this.svc.updateScope(orgId, code, body);
  }

  @RequirePermission('frameworks.scope', 'write')
  @Put('frameworks/:code/active')
  setActive(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('code') code: string,
    @Body(new ZodPipe(SetActiveSchema)) body: z.infer<typeof SetActiveSchema>,
  ) {
    return this.svc.setActive(orgId, code, body.active);
  }

  @RequirePermission('frameworks.scope', 'write')
  @Delete('frameworks/:code')
  @HttpCode(204)
  remove(@Param('orgId', UuidPipe) orgId: string, @Param('code') code: string) {
    return this.svc.deactivate(orgId, code);
  }

  @RequireTenant()
  @Get('compliance')
  compliance(
    @Param('orgId', UuidPipe) orgId: string,
    @Query(new ZodPipe(FrameworkQuerySchema)) q: z.infer<typeof FrameworkQuerySchema>,
  ) {
    this.assertCanView();
    return this.svc.compliance(orgId, q.framework);
  }

  @RequirePermission('dashboards.group.view', 'read')
  @Get('compliance/rollup')
  rollup(
    @Param('orgId', UuidPipe) orgId: string,
    @Query(new ZodPipe(FrameworkQuerySchema)) q: z.infer<typeof FrameworkQuerySchema>,
  ) {
    return this.svc.rollup(orgId, q.framework);
  }

  @RequirePermission('frameworks.scope', 'write')
  @Post('controls/cascade')
  cascade(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(CascadeSchema)) body: z.infer<typeof CascadeSchema>,
  ) {
    return this.svc.cascade(orgId, body);
  }

  /** Utilizadores com papel ativo na entidade, para atribuir responsáveis de controlos. */
  @RequirePermission('risks.edit', 'write')
  @Get('controls/assignable-owners')
  assignableOwners(@Param('orgId', UuidPipe) orgId: string) {
    return this.svc.assignableOwners(orgId);
  }

  @RequirePermission('risks.edit', 'write')
  @Patch('controls/:controlId')
  updateControl(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('controlId', UuidPipe) controlId: string,
    @Body(new ZodPipe(UpdateControlSchema)) body: z.infer<typeof UpdateControlSchema>,
  ) {
    return this.svc.updateControl(orgId, controlId, body);
  }

  /** Âmbito e cumprimento: quem gere ou lê o âmbito, ou quem vê os heatmaps da entidade (inclui CONTROL_OWNER). */
  private assertCanView() {
    const roles = this.ctx.tenant.roles;
    if (!can(roles, 'frameworks.scope', 'read') && !can(roles, 'heatmaps.entity.view', 'read')) {
      throw new ForbiddenException('Sem permissão para esta ação');
    }
  }
}
