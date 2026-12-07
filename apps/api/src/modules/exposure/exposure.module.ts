import { Module } from '@nestjs/common';
import { ExposureController, FindingsWebhookController } from './exposure.controller';
import { ExposureService, NET_DEPS } from './exposure.service';
import { realDeps } from './passive-checks';

@Module({
  controllers: [ExposureController, FindingsWebhookController],
  providers: [ExposureService, { provide: NET_DEPS, useValue: realDeps }],
})
export class ExposureModule {}
