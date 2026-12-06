import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import type { z } from 'zod';
import { RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import {
  AssessmentSchema,
  AssuranceReportSchema,
  UpdateAssessmentSchema,
  UpdateAssuranceReportSchema,
  UpdateVendorSchema,
  VendorQuerySchema,
  VendorSchema,
} from './vendors.schemas';
import { VendorsService } from './vendors.service';

type I<T extends z.ZodType> = z.infer<T>;

/** Fornecedores (TPRM). Permissão risks.edit verificada no serviço (inclui "Atribuídos" para o responsável). */
@RequireTenant()
@Controller('organizations/:orgId/vendors')
export class VendorsController {
  constructor(private readonly svc: VendorsService) {}

  @Get()
  list(
    @Param('orgId', UuidPipe) orgId: string,
    @Query(new ZodPipe(VendorQuerySchema)) q: I<typeof VendorQuerySchema>,
  ) {
    return this.svc.list(orgId, q);
  }

  @Post()
  create(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(VendorSchema)) b: I<typeof VendorSchema>,
  ) {
    return this.svc.create(orgId, b);
  }

  @Get(':id')
  get(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.get(orgId, id);
  }

  @Patch(':id')
  update(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateVendorSchema)) b: I<typeof UpdateVendorSchema>,
  ) {
    return this.svc.update(orgId, id, b);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.remove(orgId, id);
  }

  @Post(':id/assessments')
  createAssessment(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(AssessmentSchema)) b: I<typeof AssessmentSchema>,
  ) {
    return this.svc.createAssessment(orgId, id, b);
  }

  @Patch(':id/assessments/:vendorAssessmentId')
  updateAssessment(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Param('vendorAssessmentId', UuidPipe) aid: string,
    @Body(new ZodPipe(UpdateAssessmentSchema)) b: I<typeof UpdateAssessmentSchema>,
  ) {
    return this.svc.updateAssessment(orgId, id, aid, b);
  }

  @Post(':id/assurance-reports')
  createReport(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(AssuranceReportSchema)) b: I<typeof AssuranceReportSchema>,
  ) {
    return this.svc.createReport(orgId, id, b);
  }

  @Patch(':id/assurance-reports/:reportId')
  updateReport(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Param('reportId', UuidPipe) rid: string,
    @Body(new ZodPipe(UpdateAssuranceReportSchema)) b: I<typeof UpdateAssuranceReportSchema>,
  ) {
    return this.svc.updateReport(orgId, id, rid, b);
  }

  @Delete(':id/assurance-reports/:reportId')
  @HttpCode(204)
  deleteReport(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Param('reportId', UuidPipe) rid: string,
  ) {
    return this.svc.deleteReport(orgId, id, rid);
  }
}
