import { Body, Controller, ForbiddenException, Get, Param, Put } from '@nestjs/common';
import type { z } from 'zod';
import { RequestContext } from '../../common/context/request-context';
import { RequirePermission, RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { can } from '../rbac/permissions';
import { MeasureCheckSchema } from './qnrcs.schemas';
import { QnrcsService } from './qnrcs.service';

@Controller('organizations/:orgId/qnrcs')
export class QnrcsController {
  constructor(
    private readonly svc: QnrcsService,
    private readonly ctx: RequestContext,
  ) {}

  @RequireTenant()
  @Get()
  overview(@Param('orgId', UuidPipe) orgId: string) {
    const roles = this.ctx.tenant.roles;
    if (!can(roles, 'frameworks.scope', 'read') && !can(roles, 'heatmaps.entity.view', 'read'))
      throw new ForbiddenException('Sem permissão para esta ação');
    return this.svc.overview(orgId);
  }

  @RequirePermission('risks.edit', 'write')
  @Put('public-measures/:measureId')
  checkPublic(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('measureId', UuidPipe) measureId: string,
    @Body(new ZodPipe(MeasureCheckSchema)) body: z.infer<typeof MeasureCheckSchema>,
  ) {
    return this.svc.setPublicCheck(orgId, measureId, body);
  }

  @RequirePermission('risks.edit', 'write')
  @Put('measures/:measureId')
  check(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('measureId', UuidPipe) measureId: string,
    @Body(new ZodPipe(MeasureCheckSchema)) body: z.infer<typeof MeasureCheckSchema>,
  ) {
    return this.svc.setCheck(orgId, measureId, body);
  }
}
