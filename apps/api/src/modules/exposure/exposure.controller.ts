import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import type { z } from 'zod';
import { Public } from '../../common/decorators/public.decorator';
import { RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import {
  AssetQuerySchema,
  AssetSchema,
  ConnectorSchema,
  FindingQuerySchema,
  RatingQuerySchema,
  UpdateAssetSchema,
  UpdateConnectorSchema,
  UpdateFindingSchema,
} from './exposure.schemas';
import { ExposureService } from './exposure.service';
import { z as zod } from 'zod';

type I<T extends z.ZodType> = z.infer<T>;
const Org = () => Param('orgId', UuidPipe);
const Id = () => Param('id', UuidPipe);
const SummaryQuerySchema = zod.object({ vendorId: zod.uuid().optional() }).strict();

/** Superfície de ataque externa, problemas de segurança, rating e conectores (secção 4.12). */
@RequireTenant()
@Controller('organizations/:orgId')
export class ExposureController {
  constructor(private readonly svc: ExposureService) {}

  @Get('external-assets')
  assets(@Org() orgId: string, @Query(new ZodPipe(AssetQuerySchema)) q: I<typeof AssetQuerySchema>) {
    return this.svc.assets(orgId, q);
  }

  @Post('external-assets')
  createAsset(@Org() orgId: string, @Body(new ZodPipe(AssetSchema)) b: I<typeof AssetSchema>) {
    return this.svc.createAsset(orgId, b);
  }

  @Patch('external-assets/:id')
  updateAsset(
    @Org() orgId: string,
    @Id() id: string,
    @Body(new ZodPipe(UpdateAssetSchema)) b: I<typeof UpdateAssetSchema>,
  ) {
    return this.svc.updateAsset(orgId, id, b);
  }

  @Delete('external-assets/:id')
  @HttpCode(204)
  removeAsset(@Org() orgId: string, @Id() id: string) {
    return this.svc.removeAsset(orgId, id);
  }

  @Post('external-assets/:id/verify')
  @HttpCode(200)
  verify(@Org() orgId: string, @Id() id: string) {
    return this.svc.verifyAsset(orgId, id);
  }

  @Post('external-assets/:id/scan')
  @HttpCode(202)
  scan(@Org() orgId: string, @Id() id: string) {
    return this.svc.scanAsset(orgId, id);
  }

  @Get('security-findings')
  findings(@Org() orgId: string, @Query(new ZodPipe(FindingQuerySchema)) q: I<typeof FindingQuerySchema>) {
    return this.svc.findings(orgId, q);
  }

  @Patch('security-findings/:id')
  updateFinding(
    @Org() orgId: string,
    @Id() id: string,
    @Body(new ZodPipe(UpdateFindingSchema)) b: I<typeof UpdateFindingSchema>,
  ) {
    return this.svc.updateFinding(orgId, id, b);
  }

  @Post('security-findings/:id/task')
  createTask(@Org() orgId: string, @Id() id: string) {
    return this.svc.createTask(orgId, id);
  }

  @Get('security-ratings')
  ratings(@Org() orgId: string, @Query(new ZodPipe(RatingQuerySchema)) q: I<typeof RatingQuerySchema>) {
    return this.svc.ratings(orgId, q);
  }

  @Get('exposure/summary')
  summary(@Org() orgId: string, @Query(new ZodPipe(SummaryQuerySchema)) q: I<typeof SummaryQuerySchema>) {
    return this.svc.summary(orgId, q.vendorId);
  }

  @Get('finding-connectors')
  connectors(@Org() orgId: string) {
    return this.svc.connectors(orgId);
  }

  @Post('finding-connectors')
  createConnector(@Org() orgId: string, @Body(new ZodPipe(ConnectorSchema)) b: I<typeof ConnectorSchema>) {
    return this.svc.createConnector(orgId, b);
  }

  @Patch('finding-connectors/:id')
  updateConnector(
    @Org() orgId: string,
    @Id() id: string,
    @Body(new ZodPipe(UpdateConnectorSchema)) b: I<typeof UpdateConnectorSchema>,
  ) {
    return this.svc.updateConnector(orgId, id, b);
  }

  @Post('finding-connectors/:id/rotate')
  rotate(@Org() orgId: string, @Id() id: string) {
    return this.svc.rotateConnector(orgId, id);
  }

  @Delete('finding-connectors/:id')
  @HttpCode(204)
  removeConnector(@Org() orgId: string, @Id() id: string) {
    return this.svc.removeConnector(orgId, id);
  }
}

/** Conectores externos de problemas (scanners, dark web): autenticados pelo token Bearer do conector. */
@Controller('integrations/webhooks')
export class FindingsWebhookController {
  constructor(private readonly svc: ExposureService) {}

  @Public()
  @Post('findings')
  @HttpCode(200)
  ingest(@Headers('authorization') auth: string | undefined, @Body() body: unknown) {
    return this.svc.ingest(auth, body);
  }
}
