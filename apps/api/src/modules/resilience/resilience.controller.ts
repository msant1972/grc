import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import type { z } from 'zod';
import { RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { ResilienceTestSchema, UpdateResilienceTestSchema } from './resilience.schemas';
import { ResilienceService } from './resilience.service';

/** Programa de testes de resiliência DORA. Permissões (risks.edit) verificadas no serviço. */
@RequireTenant()
@Controller('organizations/:orgId/resilience-tests')
export class ResilienceController {
  constructor(private readonly svc: ResilienceService) {}

  @Get()
  list(@Param('orgId', UuidPipe) orgId: string) {
    return this.svc.list(orgId);
  }

  @Post()
  create(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(ResilienceTestSchema)) b: z.infer<typeof ResilienceTestSchema>,
  ) {
    return this.svc.create(orgId, b);
  }

  @Patch(':id')
  update(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateResilienceTestSchema)) b: z.infer<typeof UpdateResilienceTestSchema>,
  ) {
    return this.svc.update(orgId, id, b);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.remove(orgId, id);
  }
}
