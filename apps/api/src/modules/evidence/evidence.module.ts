import { Module } from '@nestjs/common';
import { EvidenceController, EvidenceWebhookController } from './evidence.controller';
import { EvidenceService } from './evidence.service';

@Module({
  controllers: [EvidenceController, EvidenceWebhookController],
  providers: [EvidenceService],
  exports: [EvidenceService],
})
export class EvidenceModule {}
