import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import { RequireFreshMfa, RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { ART35_3_CRITERIA, WP248_CRITERIA } from './dpia-screening';
import {
  ActivityControlsSchema,
  ActivityVendorsSchema,
  DpiaSchema,
  DpoOpinionSchema,
  DsrExtendSchema,
  DsrSchema,
  DsrUpdateSchema,
  ProcessingActivitySchema,
  UpdateDpiaSchema,
  UpdateProcessingActivitySchema,
} from './privacy.schemas';
import { PrivacyService } from './privacy.service';

type I<T extends z.ZodType> = z.infer<T>;

/** Privacidade (secção 4.7). Permissões (privacy.manage, policies.local.approve) verificadas no serviço. */
@RequireTenant()
@Controller('organizations/:orgId/privacy')
export class PrivacyController {
  constructor(private readonly svc: PrivacyService) {}

  @Get('dpia-criteria')
  criteria() {
    return { wp248: WP248_CRITERIA, art35_3: ART35_3_CRITERIA };
  }

  @Get('activities')
  activities(@Param('orgId', UuidPipe) orgId: string) {
    return this.svc.activities(orgId);
  }

  @Get('activities/export')
  async exportCsv(@Param('orgId', UuidPipe) orgId: string, @Res({ passthrough: true }) res: Response) {
    const body = await this.svc.exportCsv(orgId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="ropa-${new Date().toISOString().slice(0, 10)}.csv"`,
    );
    return body;
  }

  @Post('activities')
  createActivity(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(ProcessingActivitySchema)) b: I<typeof ProcessingActivitySchema>,
  ) {
    return this.svc.createActivity(orgId, b);
  }

  @Get('activities/:id')
  activity(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.activity(orgId, id);
  }

  @Patch('activities/:id')
  updateActivity(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateProcessingActivitySchema)) b: I<typeof UpdateProcessingActivitySchema>,
  ) {
    return this.svc.updateActivity(orgId, id, b);
  }

  @Delete('activities/:id')
  @HttpCode(204)
  deleteActivity(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.deleteActivity(orgId, id);
  }

  @Put('activities/:id/vendors')
  setVendors(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(ActivityVendorsSchema)) b: I<typeof ActivityVendorsSchema>,
  ) {
    return this.svc.setVendors(orgId, id, b);
  }

  @Put('activities/:id/controls')
  setControls(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(ActivityControlsSchema)) b: I<typeof ActivityControlsSchema>,
  ) {
    return this.svc.setControls(orgId, id, b);
  }

  @Get('dpias')
  dpias(@Param('orgId', UuidPipe) orgId: string) {
    return this.svc.dpiaList(orgId);
  }

  @Post('dpias')
  createDpia(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(DpiaSchema)) b: I<typeof DpiaSchema>,
  ) {
    return this.svc.createDpia(orgId, b);
  }

  @Patch('dpias/:id')
  updateDpia(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateDpiaSchema)) b: I<typeof UpdateDpiaSchema>,
  ) {
    return this.svc.updateDpia(orgId, id, b);
  }

  @Post('dpias/:id/submit')
  submitDpia(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.submitDpia(orgId, id);
  }

  @Put('dpias/:id/dpo-opinion')
  dpoOpinion(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(DpoOpinionSchema)) b: I<typeof DpoOpinionSchema>,
  ) {
    return this.svc.dpoOpinion(orgId, id, b);
  }

  @RequireFreshMfa()
  @Post('dpias/:id/approve')
  approveDpia(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.approveDpia(orgId, id);
  }

  @Get('requests')
  requests(@Param('orgId', UuidPipe) orgId: string) {
    return this.svc.dsrList(orgId);
  }

  @Post('requests')
  createRequest(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(DsrSchema)) b: I<typeof DsrSchema>,
  ) {
    return this.svc.createDsr(orgId, b);
  }

  @Get('requests/:id')
  request(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.dsr(orgId, id);
  }

  @Patch('requests/:id')
  updateRequest(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(DsrUpdateSchema)) b: I<typeof DsrUpdateSchema>,
  ) {
    return this.svc.updateDsr(orgId, id, b);
  }

  @Post('requests/:id/extend')
  extendRequest(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(DsrExtendSchema)) b: I<typeof DsrExtendSchema>,
  ) {
    return this.svc.extendDsr(orgId, id, b);
  }
}
