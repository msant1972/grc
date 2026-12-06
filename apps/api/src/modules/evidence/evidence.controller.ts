import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { z } from 'zod';
import { RequireTenant } from '../../common/decorators/permissions.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import {
  CollectorSchema,
  EvidenceQuerySchema,
  LinkControlSchema,
  RejectEvidenceSchema,
  UpdateCollectorSchema,
  UpdateEvidenceSchema,
  UploadFieldsSchema,
  WebhookBodySchema,
} from './evidence.schemas';
import { EvidenceService, type UploadedFile as File } from './evidence.service';

type I<T extends z.ZodType> = z.infer<T>;

/** Limite do multer (memória): o serviço volta a verificar contra a configuração. */
const MAX_BYTES = Number(process.env.EVIDENCE_MAX_BYTES ?? 50 * 1024 * 1024);
const upload = FileInterceptor('file', { limits: { fileSize: MAX_BYTES, files: 1, fields: 20 } });

/** Cofre de evidências. Permissão evidence.submit verificada no serviço. */
@RequireTenant()
@Controller('organizations/:orgId')
export class EvidenceController {
  constructor(private readonly svc: EvidenceService) {}

  @Get('evidences')
  list(
    @Param('orgId', UuidPipe) orgId: string,
    @Query(new ZodPipe(EvidenceQuerySchema)) q: I<typeof EvidenceQuerySchema>,
  ) {
    return this.svc.list(orgId, q);
  }

  @Get('evidences/controls')
  controls(@Param('orgId', UuidPipe) orgId: string) {
    return this.svc.controls(orgId);
  }

  @Post('evidences/upload')
  @UseInterceptors(upload)
  upload(
    @Param('orgId', UuidPipe) orgId: string,
    @UploadedFile() file: File | undefined,
    @Body(new ZodPipe(UploadFieldsSchema)) b: I<typeof UploadFieldsSchema>,
  ) {
    return this.svc.upload(orgId, file, b);
  }

  @Get('evidences/:id')
  get(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.get(orgId, id);
  }

  @Patch('evidences/:id')
  update(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateEvidenceSchema)) b: I<typeof UpdateEvidenceSchema>,
  ) {
    return this.svc.update(orgId, id, b);
  }

  @Delete('evidences/:id')
  @HttpCode(204)
  remove(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.remove(orgId, id);
  }

  @Post('evidences/:id/reject')
  reject(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(RejectEvidenceSchema)) b: I<typeof RejectEvidenceSchema>,
  ) {
    return this.svc.reject(orgId, id, b.reason);
  }

  @Post('evidences/:id/controls')
  link(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(LinkControlSchema)) b: I<typeof LinkControlSchema>,
  ) {
    return this.svc.linkControl(orgId, id, b.organizationControlId);
  }

  @Delete('evidences/:id/controls/:organizationControlId')
  unlink(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Param('organizationControlId', UuidPipe) ocId: string,
  ) {
    return this.svc.unlinkControl(orgId, id, ocId);
  }

  @Get('evidences/:id/download')
  download(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.download(orgId, id);
  }

  @Get('evidences/:id/verify')
  verify(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.verify(orgId, id);
  }

  // Coletores automáticos
  @Get('evidence-collectors')
  collectors(@Param('orgId', UuidPipe) orgId: string) {
    return this.svc.collectors(orgId);
  }

  @Post('evidence-collectors')
  createCollector(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(CollectorSchema)) b: I<typeof CollectorSchema>,
  ) {
    return this.svc.createCollector(orgId, b);
  }

  @Patch('evidence-collectors/:collectorId')
  updateCollector(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('collectorId', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateCollectorSchema)) b: I<typeof UpdateCollectorSchema>,
  ) {
    return this.svc.updateCollector(orgId, id, b);
  }

  @Post('evidence-collectors/:collectorId/rotate')
  rotate(@Param('orgId', UuidPipe) orgId: string, @Param('collectorId', UuidPipe) id: string) {
    return this.svc.rotateCollector(orgId, id);
  }

  @Delete('evidence-collectors/:collectorId')
  @HttpCode(204)
  removeCollector(@Param('orgId', UuidPipe) orgId: string, @Param('collectorId', UuidPipe) id: string) {
    return this.svc.removeCollector(orgId, id);
  }
}

/** Recolha automática de evidências (secção 4.7): autenticada pelo token Bearer do coletor, não por JWT. */
@Controller('integrations/webhooks')
export class EvidenceWebhookController {
  constructor(private readonly svc: EvidenceService) {}

  @Public()
  @Post('evidence')
  @HttpCode(201)
  @UseInterceptors(upload)
  ingest(
    @Headers('authorization') auth: string | undefined,
    @UploadedFile() file: File | undefined,
    @Body(new ZodPipe(WebhookBodySchema)) b: I<typeof WebhookBodySchema>,
  ) {
    return this.svc.ingest(auth, file, b);
  }
}
