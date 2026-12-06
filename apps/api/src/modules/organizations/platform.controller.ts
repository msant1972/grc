import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import type { z } from 'zod';
import { PlatformAdmin } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { CreateHoldingSchema, HoldingAdminSchema } from './organizations.schemas';
import { PlatformService } from './platform.service';

@PlatformAdmin()
@Controller('platform/holdings')
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get()
  list() {
    return this.platform.listHoldings();
  }

  @Post()
  create(@Body(new ZodPipe(CreateHoldingSchema)) body: z.infer<typeof CreateHoldingSchema>) {
    return this.platform.createHolding(body);
  }

  @Post(':holdingId/admins')
  addAdmin(
    @Param('holdingId', UuidPipe) holdingId: string,
    @Body(new ZodPipe(HoldingAdminSchema)) body: z.infer<typeof HoldingAdminSchema>,
  ) {
    return this.platform.addHoldingAdmin(holdingId, body);
  }
}
