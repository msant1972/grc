import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import { RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import {
  AuditLogQuerySchema,
  AuditPackSchema,
  AuditQuerySchema,
  AuditSchema,
  CapaSchema,
  ControlTestQuerySchema,
  ControlTestSchema,
  FindingSchema,
  ProgrammeQuerySchema,
  RequestSchema,
  ReviewRequestSchema,
  SampleGuideQuerySchema,
  SubmitRequestSchema,
  UpdateAuditSchema,
  UpdateControlTestSchema,
  UpdateFindingSchema,
  UpdateRequestSchema,
  VerifyFindingSchema,
} from './audits.schemas';
import { AuditsService } from './audits.service';

type I<T extends z.ZodType> = z.infer<T>;
const Org = () => Param('orgId', UuidPipe);
const Audit = () => Param('auditId', UuidPipe);

/** Auditorias, PBC, constatações, testes de controlos, trilho de auditoria e pacote de auditoria (secção 4.8). */
@RequireTenant()
@Controller('organizations/:orgId')
export class AuditsController {
  constructor(private readonly svc: AuditsService) {}

  @Get('audits')
  list(@Org() orgId: string, @Query(new ZodPipe(AuditQuerySchema)) q: I<typeof AuditQuerySchema>) {
    return this.svc.list(orgId, q);
  }

  @Post('audits')
  create(@Org() orgId: string, @Body(new ZodPipe(AuditSchema)) b: I<typeof AuditSchema>) {
    return this.svc.create(orgId, b);
  }

  @Get('audit-programme')
  programme(
    @Org() orgId: string,
    @Query(new ZodPipe(ProgrammeQuerySchema)) q: I<typeof ProgrammeQuerySchema>,
  ) {
    return this.svc.programme(orgId, q);
  }

  @Get('audit-requests/mine')
  mine(@Org() orgId: string) {
    return this.svc.myRequests(orgId);
  }

  @Get('audits/:auditId')
  get(@Org() orgId: string, @Audit() id: string) {
    return this.svc.get(orgId, id);
  }

  @Patch('audits/:auditId')
  update(
    @Org() orgId: string,
    @Audit() id: string,
    @Body(new ZodPipe(UpdateAuditSchema)) b: I<typeof UpdateAuditSchema>,
  ) {
    return this.svc.update(orgId, id, b);
  }

  @Delete('audits/:auditId')
  @HttpCode(204)
  remove(@Org() orgId: string, @Audit() id: string) {
    return this.svc.remove(orgId, id);
  }

  @Get('audits/:auditId/soc2-coverage')
  soc2(@Org() orgId: string, @Audit() id: string) {
    return this.svc.soc2Coverage(orgId, id);
  }

  // PBC
  @Get('audits/:auditId/requests')
  requests(@Org() orgId: string, @Audit() id: string) {
    return this.svc.requests(orgId, id);
  }

  @Post('audits/:auditId/requests')
  createRequest(
    @Org() orgId: string,
    @Audit() id: string,
    @Body(new ZodPipe(RequestSchema)) b: I<typeof RequestSchema>,
  ) {
    return this.svc.createRequest(orgId, id, b);
  }

  @Patch('audits/:auditId/requests/:requestId')
  updateRequest(
    @Org() orgId: string,
    @Audit() id: string,
    @Param('requestId', UuidPipe) rid: string,
    @Body(new ZodPipe(UpdateRequestSchema)) b: I<typeof UpdateRequestSchema>,
  ) {
    return this.svc.updateRequest(orgId, id, rid, b);
  }

  @Delete('audits/:auditId/requests/:requestId')
  @HttpCode(204)
  removeRequest(@Org() orgId: string, @Audit() id: string, @Param('requestId', UuidPipe) rid: string) {
    return this.svc.removeRequest(orgId, id, rid);
  }

  @Post('audits/:auditId/requests/:requestId/submit')
  submitRequest(
    @Org() orgId: string,
    @Audit() id: string,
    @Param('requestId', UuidPipe) rid: string,
    @Body(new ZodPipe(SubmitRequestSchema)) b: I<typeof SubmitRequestSchema>,
  ) {
    return this.svc.submitRequest(orgId, id, rid, b);
  }

  @Post('audits/:auditId/requests/:requestId/review')
  reviewRequest(
    @Org() orgId: string,
    @Audit() id: string,
    @Param('requestId', UuidPipe) rid: string,
    @Body(new ZodPipe(ReviewRequestSchema)) b: I<typeof ReviewRequestSchema>,
  ) {
    return this.svc.reviewRequest(orgId, id, rid, b);
  }

  // Constatações
  @Get('audits/:auditId/findings')
  findings(@Org() orgId: string, @Audit() id: string) {
    return this.svc.findings(orgId, id);
  }

  @Post('audits/:auditId/findings')
  createFinding(
    @Org() orgId: string,
    @Audit() id: string,
    @Body(new ZodPipe(FindingSchema)) b: I<typeof FindingSchema>,
  ) {
    return this.svc.createFinding(orgId, id, b);
  }

  @Patch('audits/:auditId/findings/:findingId')
  updateFinding(
    @Org() orgId: string,
    @Audit() id: string,
    @Param('findingId', UuidPipe) fid: string,
    @Body(new ZodPipe(UpdateFindingSchema)) b: I<typeof UpdateFindingSchema>,
  ) {
    return this.svc.updateFinding(orgId, id, fid, b);
  }

  @Post('audits/:auditId/findings/:findingId/capa')
  capa(
    @Org() orgId: string,
    @Audit() id: string,
    @Param('findingId', UuidPipe) fid: string,
    @Body(new ZodPipe(CapaSchema)) b: I<typeof CapaSchema>,
  ) {
    return this.svc.submitCapa(orgId, id, fid, b);
  }

  @Post('audits/:auditId/findings/:findingId/verify')
  verify(
    @Org() orgId: string,
    @Audit() id: string,
    @Param('findingId', UuidPipe) fid: string,
    @Body(new ZodPipe(VerifyFindingSchema)) b: I<typeof VerifyFindingSchema>,
  ) {
    return this.svc.verifyFinding(orgId, id, fid, b);
  }

  // Testes de controlos
  @Get('control-tests')
  tests(
    @Org() orgId: string,
    @Query(new ZodPipe(ControlTestQuerySchema)) q: I<typeof ControlTestQuerySchema>,
  ) {
    return this.svc.tests(orgId, q);
  }

  @Get('control-tests/sample-guide')
  sampleGuide(
    @Org() orgId: string,
    @Query(new ZodPipe(SampleGuideQuerySchema)) q: I<typeof SampleGuideQuerySchema>,
  ) {
    return this.svc.sampleGuide(orgId, q);
  }

  @Post('control-tests')
  createTest(@Org() orgId: string, @Body(new ZodPipe(ControlTestSchema)) b: I<typeof ControlTestSchema>) {
    return this.svc.createTest(orgId, b);
  }

  @Patch('control-tests/:testId')
  updateTest(
    @Org() orgId: string,
    @Param('testId', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateControlTestSchema)) b: I<typeof UpdateControlTestSchema>,
  ) {
    return this.svc.updateTest(orgId, id, b);
  }

  @Delete('control-tests/:testId')
  @HttpCode(204)
  removeTest(@Org() orgId: string, @Param('testId', UuidPipe) id: string) {
    return this.svc.removeTest(orgId, id);
  }

  // Trilho de auditoria
  @Get('audit-logs')
  logs(@Org() orgId: string, @Query(new ZodPipe(AuditLogQuerySchema)) q: I<typeof AuditLogQuerySchema>) {
    return this.svc.logs(orgId, q);
  }

  @Get('audit-logs/export')
  async logsCsv(
    @Org() orgId: string,
    @Query(new ZodPipe(AuditLogQuerySchema)) q: I<typeof AuditLogQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const body = await this.svc.logsCsv(orgId, q);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="trilho-auditoria-${new Date().toISOString().slice(0, 10)}.csv"`,
    );
    return body;
  }

  // Pacote de auditoria e execuções de relatórios
  @Post('reports/audit-pack')
  @HttpCode(202)
  pack(@Org() orgId: string, @Body(new ZodPipe(AuditPackSchema)) b: I<typeof AuditPackSchema>) {
    return this.svc.requestPack(orgId, b);
  }

  @Get('reports/runs')
  runs(@Org() orgId: string) {
    return this.svc.runs(orgId);
  }

  @Get('reports/runs/:runId/download')
  download(@Org() orgId: string, @Param('runId', UuidPipe) id: string) {
    return this.svc.downloadRun(orgId, id);
  }
}
