import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import type { z } from 'zod';
import { PlatformAdmin } from '../../common/decorators/permissions.decorator';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { AiLogsService } from './ai-logs.service';
import { AiSettingsService } from './ai-settings.service';
import { LogsQuerySchema, UpdateAiSettingsSchema } from './ai.schemas';

/** Configuração do LLM (OpenRouter): apenas PLATFORM_SUPER_ADMIN. */
@PlatformAdmin()
@Controller('platform/ai')
export class PlatformAiController {
  constructor(
    private readonly settings: AiSettingsService,
    private readonly logs: AiLogsService,
  ) {}

  @Get('logs')
  listLogs(@Query(new ZodPipe(LogsQuerySchema)) q: z.infer<typeof LogsQuerySchema>) {
    return this.logs.list(q);
  }

  @Get('logs/:id')
  logDetail(@Param('id', UuidPipe) id: string) {
    return this.logs.detail(id);
  }

  @Get('costs')
  costs(@Query('month') month?: string) {
    return this.logs.costs(month);
  }

  @Get()
  get() {
    return this.settings.get();
  }

  @Put()
  update(@Body(new ZodPipe(UpdateAiSettingsSchema)) body: z.infer<typeof UpdateAiSettingsSchema>) {
    return this.settings.update(body);
  }

  @Get('models')
  models() {
    return this.settings.listModels();
  }

  @Post('test')
  @HttpCode(200)
  test() {
    return this.settings.test();
  }
}
