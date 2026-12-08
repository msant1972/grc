import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import type { z } from 'zod';
import { RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { AiService } from './ai.service';
import { PolicyAiSchema } from './ai.schemas';

type Body_ = z.infer<typeof PolicyAiSchema>;

/** Análise e geração de políticas com IA. Os pedidos correm no worker; o frontend consulta o estado. */
@RequireTenant()
@Controller('organizations/:orgId')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('ai/status')
  status() {
    return this.ai.status();
  }

  @Post('policies/:id/ai/analyze')
  @HttpCode(202)
  analyze(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(PolicyAiSchema)) body: Body_,
  ) {
    return this.ai.enqueue(orgId, id, 'POLICY_ANALYSIS', body);
  }

  @Post('policies/:id/ai/draft')
  @HttpCode(202)
  draft(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(PolicyAiSchema)) body: Body_,
  ) {
    return this.ai.enqueue(orgId, id, 'POLICY_DRAFT', body);
  }

  @Get('policies/:id/ai/requests')
  list(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.ai.list(orgId, id);
  }

  @Get('policies/:id/ai/requests/:rid')
  get(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Param('rid', UuidPipe) rid: string,
  ) {
    return this.ai.get(orgId, id, rid);
  }

  @Post('policies/:id/ai/requests/:rid/apply')
  @HttpCode(200)
  apply(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Param('rid', UuidPipe) rid: string,
  ) {
    return this.ai.apply(orgId, id, rid);
  }
}
