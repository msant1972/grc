import { Module } from '@nestjs/common';
import { loadConfig } from '../../config';
import { MfaCrypto } from '../auth/mfa-crypto';
import { GovernanceModule } from '../governance/governance.module';
import { AI_CRYPTO, AI_FETCH, AiSettingsService } from './ai-settings.service';
import { AiLogsService } from './ai-logs.service';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { PlatformAiController } from './platform-ai.controller';

@Module({
  imports: [GovernanceModule],
  controllers: [PlatformAiController, AiController],
  exports: [AiService],
  providers: [
    AiService,
    AiSettingsService,
    AiLogsService,
    { provide: AI_CRYPTO, useFactory: () => new MfaCrypto(loadConfig().MFA_KEY_FILE) },
    { provide: AI_FETCH, useValue: (...a: Parameters<typeof fetch>) => fetch(...a) },
  ],
})
export class AiModule {}
