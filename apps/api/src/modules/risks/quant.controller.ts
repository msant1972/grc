import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import type { z } from 'zod';
import { RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { QuantSchema, UpdateQuantSchema } from './quant.schemas';
import { QuantService } from './quant.service';

type I<T extends z.ZodType> = z.infer<T>;
const Org = () => Param('orgId', UuidPipe);
const Id = () => Param('id', UuidPipe);

/** Quantificação financeira do risco e suscetibilidade a ransomware (secção 4.3, componentes C8/C9). */
@RequireTenant()
@Controller('organizations/:orgId')
export class QuantController {
  constructor(private readonly svc: QuantService) {}

  @Get('risk-quantifications')
  list(@Org() orgId: string) {
    return this.svc.list(orgId);
  }

  @Get('risk-quantifications/:id')
  get(@Org() orgId: string, @Id() id: string) {
    return this.svc.get(orgId, id);
  }

  @Post('risk-quantifications')
  create(@Org() orgId: string, @Body(new ZodPipe(QuantSchema)) b: I<typeof QuantSchema>) {
    return this.svc.create(orgId, b);
  }

  @Patch('risk-quantifications/:id')
  update(
    @Org() orgId: string,
    @Id() id: string,
    @Body(new ZodPipe(UpdateQuantSchema)) b: I<typeof UpdateQuantSchema>,
  ) {
    return this.svc.update(orgId, id, b);
  }

  @Post('risk-quantifications/:id/simulate')
  @HttpCode(200)
  simulate(@Org() orgId: string, @Id() id: string) {
    return this.svc.simulate(orgId, id);
  }

  @Delete('risk-quantifications/:id')
  @HttpCode(204)
  remove(@Org() orgId: string, @Id() id: string) {
    return this.svc.remove(orgId, id);
  }

  @Get('ransomware-susceptibility')
  ransomware(@Org() orgId: string) {
    return this.svc.ransomware(orgId);
  }
}
