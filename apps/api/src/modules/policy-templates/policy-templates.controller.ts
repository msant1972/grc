import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { z } from 'zod';
import { PlatformAdmin, RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import {
  ControlIdsSchema,
  FromTemplateSchema,
  ImportFieldsSchema,
  UpdateTemplateSchema,
} from './policy-templates.schemas';
import { PolicyTemplatesService } from './policy-templates.service';

type I<T extends z.ZodType> = z.infer<T>;

const importUpload = FileInterceptor('file', {
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 10 },
});

/** Catálogo global de templates: só o PLATFORM_SUPER_ADMIN. */
@PlatformAdmin()
@Controller('platform/policy-templates')
export class PlatformPolicyTemplatesController {
  constructor(private readonly svc: PolicyTemplatesService) {}

  @Get()
  list() {
    return this.svc.listAll();
  }

  @Get(':id')
  get(@Param('id', UuidPipe) id: string) {
    return this.svc.getOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateTemplateSchema)) body: I<typeof UpdateTemplateSchema>,
  ) {
    return this.svc.update(id, body);
  }

  @Put(':id/controls')
  setControls(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(ControlIdsSchema)) body: I<typeof ControlIdsSchema>,
  ) {
    return this.svc.setTemplateControls(id, body.controlIds);
  }
}

/** Uso dos templates e ligação das políticas aos controlos, na entidade. */
@RequireTenant()
@Controller('organizations/:orgId')
export class PolicyTemplatesController {
  constructor(private readonly svc: PolicyTemplatesService) {}

  @Get('policy-templates')
  list(@Param('orgId', UuidPipe) orgId: string) {
    return this.svc.listForOrg(orgId);
  }

  @Post('policies/from-template')
  fromTemplate(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(FromTemplateSchema)) body: I<typeof FromTemplateSchema>,
  ) {
    return this.svc.fromTemplate(orgId, body);
  }

  @Post('policies/import')
  @UseInterceptors(importUpload)
  importFile(
    @Param('orgId', UuidPipe) orgId: string,
    @UploadedFile() file: { originalname: string; buffer: Buffer; size: number } | undefined,
    @Body(new ZodPipe(ImportFieldsSchema)) body: I<typeof ImportFieldsSchema>,
  ) {
    return this.svc.importFile(orgId, file, body);
  }

  @Get('policies/:id/controls')
  getControls(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.svc.getPolicyControls(orgId, id);
  }

  @Put('policies/:id/controls')
  setControls(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(ControlIdsSchema)) body: I<typeof ControlIdsSchema>,
  ) {
    return this.svc.setPolicyControls(orgId, id, body.controlIds);
  }

  @Get('controls/:controlId/links')
  @HttpCode(200)
  links(@Param('orgId', UuidPipe) orgId: string, @Param('controlId', UuidPipe) controlId: string) {
    return this.svc.controlLinks(orgId, controlId);
  }
}
