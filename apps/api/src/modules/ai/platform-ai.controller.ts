import { Body, Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import type { z } from 'zod';
import { PlatformAdmin } from '../../common/decorators/permissions.decorator';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { AiSettingsService } from './ai-settings.service';
import { UpdateAiSettingsSchema } from './ai.schemas';

/** Configuração do LLM (OpenRouter): apenas PLATFORM_SUPER_ADMIN. */
@PlatformAdmin()
@Controller('platform/ai')
export class PlatformAiController {
  constructor(private readonly settings: AiSettingsService) {}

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
