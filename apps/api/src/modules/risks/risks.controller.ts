import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import type { z } from 'zod';
import { RequestContext } from '../../common/context/request-context';
import {
  RequireFreshMfa,
  RequirePermission,
  RequireTenant,
} from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { can } from '../rbac/permissions';
import { AssetsExcelService } from './assets-excel.service';
import { ExceptionsService } from './exceptions.service';
import {
  AcceptRiskSchema,
  AssetSchema,
  ExceptionDecisionSchema,
  ExceptionQuerySchema,
  ExceptionSchema,
  ProcessSchema,
  RiskControlsSchema,
  RiskQuerySchema,
  RiskSchema,
  SoaApplicabilitySchema,
  SoaExportQuerySchema,
  UpdateAssetSchema,
  UpdateProcessSchema,
  UpdateRiskSchema,
} from './risks.schemas';
import { RisksService } from './risks.service';
import { SoaService } from './soa.service';

/** BIA, ativos, riscos (secção 4.3), exceções e Declaração de Aplicabilidade da entidade. */
@Controller('organizations/:orgId')
export class RisksController {
  constructor(
    private readonly risks: RisksService,
    private readonly exceptions: ExceptionsService,
    private readonly soa: SoaService,
    private readonly excel: AssetsExcelService,
    private readonly ctx: RequestContext,
  ) {}

  // --- BIA -------------------------------------------------------------------

  @RequirePermission('risks.edit', 'read')
  @Get('bia/processes')
  processes(@Param('orgId', UuidPipe) orgId: string) {
    return this.risks.processes(orgId);
  }

  @RequirePermission('risks.edit', 'write')
  @Post('bia/processes')
  createProcess(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(ProcessSchema)) body: z.infer<typeof ProcessSchema>,
  ) {
    return this.risks.createProcess(orgId, body);
  }

  @RequirePermission('risks.edit', 'write')
  @Patch('bia/processes/:processId')
  updateProcess(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('processId', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateProcessSchema)) body: z.infer<typeof UpdateProcessSchema>,
  ) {
    return this.risks.updateProcess(orgId, id, body);
  }

  @RequirePermission('risks.edit', 'write')
  @Delete('bia/processes/:processId')
  @HttpCode(204)
  deleteProcess(@Param('orgId', UuidPipe) orgId: string, @Param('processId', UuidPipe) id: string) {
    return this.risks.deleteProcess(orgId, id);
  }

  // --- Ativos ----------------------------------------------------------------

  @RequirePermission('risks.edit', 'read')
  @Get('assets')
  assets(@Param('orgId', UuidPipe) orgId: string) {
    return this.risks.assets(orgId);
  }

  @RequirePermission('risks.edit', 'read')
  @Get('assets/export')
  async exportAssets(@Param('orgId', UuidPipe) orgId: string) {
    const { filename, body } = await this.excel.export(orgId);
    return new StreamableFile(body, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="${filename}"`,
    });
  }

  @RequirePermission('risks.edit', 'write')
  @Post('assets/import')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 5 } }))
  importAssets(
    @Param('orgId', UuidPipe) orgId: string,
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
  ) {
    return this.excel.import(orgId, file);
  }

  @RequirePermission('risks.edit', 'write')
  @Post('assets')
  createAsset(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(AssetSchema)) body: z.infer<typeof AssetSchema>,
  ) {
    return this.risks.createAsset(orgId, body);
  }

  @RequirePermission('risks.edit', 'write')
  @Patch('assets/:assetId')
  updateAsset(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('assetId', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateAssetSchema)) body: z.infer<typeof UpdateAssetSchema>,
  ) {
    return this.risks.updateAsset(orgId, id, body);
  }

  @RequirePermission('risks.edit', 'write')
  @Delete('assets/:assetId')
  @HttpCode(204)
  deleteAsset(@Param('orgId', UuidPipe) orgId: string, @Param('assetId', UuidPipe) id: string) {
    return this.risks.deleteAsset(orgId, id);
  }

  // --- Riscos ----------------------------------------------------------------

  @RequirePermission('risks.edit', 'read')
  @Get('risks/heatmap')
  heatmap(@Param('orgId', UuidPipe) orgId: string) {
    return this.risks.heatmap(orgId);
  }

  @RequirePermission('risks.edit', 'read')
  @Get('risks')
  list(
    @Param('orgId', UuidPipe) orgId: string,
    @Query(new ZodPipe(RiskQuerySchema)) q: z.infer<typeof RiskQuerySchema>,
  ) {
    return this.risks.risks(orgId, q);
  }

  @RequirePermission('risks.edit', 'write')
  @Post('risks')
  create(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(RiskSchema)) body: z.infer<typeof RiskSchema>,
  ) {
    return this.risks.createRisk(orgId, body);
  }

  @RequirePermission('risks.edit', 'read')
  @Get('risks/:riskId')
  get(@Param('orgId', UuidPipe) orgId: string, @Param('riskId', UuidPipe) id: string) {
    return this.risks.risk(orgId, id);
  }

  @RequirePermission('risks.edit', 'write')
  @Patch('risks/:riskId')
  update(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('riskId', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateRiskSchema)) body: z.infer<typeof UpdateRiskSchema>,
  ) {
    return this.risks.updateRisk(orgId, id, body);
  }

  @RequirePermission('risks.edit', 'write')
  @Delete('risks/:riskId')
  @HttpCode(204)
  remove(@Param('orgId', UuidPipe) orgId: string, @Param('riskId', UuidPipe) id: string) {
    return this.risks.deleteRisk(orgId, id);
  }

  @RequirePermission('risks.edit', 'write')
  @Put('risks/:riskId/controls')
  controls(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('riskId', UuidPipe) id: string,
    @Body(new ZodPipe(RiskControlsSchema)) body: z.infer<typeof RiskControlsSchema>,
  ) {
    return this.risks.setControls(orgId, id, body);
  }

  /** Aceitação pelo proprietário do risco (verificado no serviço); a leitura basta como permissão de rota. */
  @RequirePermission('risks.edit', 'read')
  @Post('risks/:riskId/accept')
  accept(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('riskId', UuidPipe) id: string,
    @Body(new ZodPipe(AcceptRiskSchema)) body: z.infer<typeof AcceptRiskSchema>,
  ) {
    return this.risks.accept(orgId, id, body);
  }

  @RequirePermission('risks.edit', 'write')
  @Post('risks/:riskId/holding-approval')
  holdingApproval(@Param('orgId', UuidPipe) orgId: string, @Param('riskId', UuidPipe) id: string) {
    return this.risks.holdingApprove(orgId, id);
  }

  // --- Exceções --------------------------------------------------------------

  @RequirePermission('exceptions.approve', 'read')
  @Get('exceptions')
  listExceptions(
    @Param('orgId', UuidPipe) orgId: string,
    @Query(new ZodPipe(ExceptionQuerySchema)) q: z.infer<typeof ExceptionQuerySchema>,
  ) {
    return this.exceptions.list(orgId, q);
  }

  /** Pedir: alcance REQUEST (CONTROL_OWNER) ou superior. */
  @RequirePermission('exceptions.approve', 'write')
  @Post('exceptions')
  requestException(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(ExceptionSchema)) body: z.infer<typeof ExceptionSchema>,
  ) {
    return this.exceptions.request(orgId, body);
  }

  @RequirePermission('exceptions.approve', 'write')
  @Post('exceptions/:exceptionId/decision')
  decide(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('exceptionId', UuidPipe) id: string,
    @Body(new ZodPipe(ExceptionDecisionSchema)) body: z.infer<typeof ExceptionDecisionSchema>,
  ) {
    return this.exceptions.decide(orgId, id, body);
  }

  @RequirePermission('exceptions.approve', 'write')
  @Post('exceptions/:exceptionId/revoke')
  revoke(@Param('orgId', UuidPipe) orgId: string, @Param('exceptionId', UuidPipe) id: string) {
    return this.exceptions.revoke(orgId, id);
  }

  // --- Declaração de Aplicabilidade -------------------------------------------

  @RequireTenant()
  @Get('soa')
  current(@Param('orgId', UuidPipe) orgId: string) {
    this.assertSoaView();
    return this.soa.current(orgId);
  }

  @RequirePermission('frameworks.scope', 'write')
  @Patch('soa/controls/:controlId')
  applicability(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('controlId', UuidPipe) controlId: string,
    @Body(new ZodPipe(SoaApplicabilitySchema)) body: z.infer<typeof SoaApplicabilitySchema>,
  ) {
    return this.soa.setApplicability(orgId, controlId, body);
  }

  @RequirePermission('policies.local.approve', 'write')
  @RequireFreshMfa()
  @Post('soa/publish')
  publish(@Param('orgId', UuidPipe) orgId: string) {
    return this.soa.publish(orgId);
  }

  @RequireTenant()
  @Get('soa/snapshots')
  snapshots(@Param('orgId', UuidPipe) orgId: string) {
    this.assertSoaView();
    return this.soa.snapshots(orgId);
  }

  @RequireTenant()
  @Get('soa/snapshots/:snapshotId')
  snapshot(@Param('orgId', UuidPipe) orgId: string, @Param('snapshotId', UuidPipe) id: string) {
    this.assertSoaView();
    return this.soa.snapshot(orgId, id);
  }

  @RequireTenant()
  @Get('soa/snapshots/:snapshotId/export')
  async export(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('snapshotId', UuidPipe) id: string,
    @Query(new ZodPipe(SoaExportQuerySchema)) q: z.infer<typeof SoaExportQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.assertSoaView();
    if (q.format === 'csv') {
      const { filename, body } = await this.soa.exportCsv(orgId, id);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return body;
    }
    const s = await this.soa.snapshot(orgId, id);
    res.setHeader('Content-Disposition', `attachment; filename="soa-${s.versionLabel}.json"`);
    return {
      versionLabel: s.versionLabel,
      sha256Hash: s.sha256Hash,
      integrityVerified: s.integrityVerified,
      data: s.snapshotData,
    };
  }

  private assertSoaView() {
    const roles = this.ctx.tenant.roles;
    if (
      !can(roles, 'frameworks.scope', 'read') &&
      !can(roles, 'policies.local.approve', 'read') &&
      !can(roles, 'heatmaps.entity.view', 'read')
    ) {
      throw new ForbiddenException('Sem permissão para esta ação');
    }
  }
}
