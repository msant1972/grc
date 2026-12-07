import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import type { z } from 'zod';
import { RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import {
  AgreementSchema,
  CreateReportSchema,
  UpdateAgreementSchema,
  UpdateReportSchema,
} from './rjc.schemas';
import { RjcService } from './rjc.service';

/** RJC (DL n.º 125/2025). Permissões (incidents.manage) verificadas no serviço. */
@RequireTenant()
@Controller('organizations/:orgId/rjc')
export class RjcController {
  constructor(private readonly svc: RjcService) {}

  @Get('status')
  status(@Param('orgId', UuidPipe) orgId: string) {
    return this.svc.status(orgId);
  }

  @Get('annual-reports')
  reports(@Param('orgId', UuidPipe) orgId: string) {
    return this.svc.listReports(orgId);
  }

  @Post('annual-reports')
  createReport(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(CreateReportSchema)) b: z.infer<typeof CreateReportSchema>,
  ) {
    return this.svc.createReport(orgId, b);
  }

  @Get('annual-reports/:id')
  report(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.getReport(orgId, id);
  }

  @Get('annual-reports/:id/export')
  exportReport(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.exportReport(orgId, id);
  }

  @Post('annual-reports/:id/refresh')
  refresh(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.refreshReport(orgId, id);
  }

  @Patch('annual-reports/:id')
  updateReport(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateReportSchema)) b: z.infer<typeof UpdateReportSchema>,
  ) {
    return this.svc.updateReport(orgId, id, b);
  }

  @Delete('annual-reports/:id')
  @HttpCode(204)
  deleteReport(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.deleteReport(orgId, id);
  }

  @Get('agreements')
  agreements(@Param('orgId', UuidPipe) orgId: string) {
    return this.svc.listAgreements(orgId);
  }

  @Post('agreements')
  createAgreement(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(AgreementSchema)) b: z.infer<typeof AgreementSchema>,
  ) {
    return this.svc.createAgreement(orgId, b);
  }

  @Patch('agreements/:id')
  updateAgreement(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateAgreementSchema)) b: z.infer<typeof UpdateAgreementSchema>,
  ) {
    return this.svc.updateAgreement(orgId, id, b);
  }

  @Delete('agreements/:id')
  @HttpCode(204)
  deleteAgreement(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.deleteAgreement(orgId, id);
  }
}
