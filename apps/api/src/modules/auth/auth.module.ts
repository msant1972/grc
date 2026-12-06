import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { loadConfig } from '../../config';
import { AuthController } from './auth.controller';
import { AuthService, MFA_CRYPTO } from './auth.service';
import { MfaCrypto } from './mfa-crypto';
import { TokenService } from './tokens';

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: loadConfig().JWT_SECRET,
        signOptions: { algorithm: 'HS256', issuer: 'vciso-api' },
        verifyOptions: { issuer: 'vciso-api' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    TokenService,
    { provide: MFA_CRYPTO, useFactory: () => new MfaCrypto(loadConfig().MFA_KEY_FILE) },
  ],
  exports: [AuthService, TokenService],
})
export class AuthModule {}
