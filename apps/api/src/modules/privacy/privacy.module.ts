import { Module } from '@nestjs/common';
import { loadConfig } from '../../config';
import { MfaCrypto } from '../auth/mfa-crypto';
import { PrivacyController } from './privacy.controller';
import { PII_CRYPTO, PrivacyService } from './privacy.service';

@Module({
  controllers: [PrivacyController],
  providers: [
    PrivacyService,
    { provide: PII_CRYPTO, useFactory: () => new MfaCrypto(loadConfig().MFA_KEY_FILE) },
  ],
})
export class PrivacyModule {}
