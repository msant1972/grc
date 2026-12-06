import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import { loadConfig } from '../../config';

export type TokenType = 'access' | 'mfa_pending' | 'mfa_enroll';

export interface AccessClaims {
  sub: string;
  typ: 'access';
  email: string;
  sa: boolean;
  /** Epoch (s) da última verificação MFA nesta sessão; 0 após refresh. */
  mfa_at: number;
  sid: string;
}

export interface MfaClaims {
  sub: string;
  typ: 'mfa_pending' | 'mfa_enroll';
}

const MFA_TOKEN_TTL = 300;

@Injectable()
export class TokenService {
  private readonly config = loadConfig();

  constructor(private readonly jwt: JwtService) {}

  signAccess(claims: Omit<AccessClaims, 'typ'>): { token: string; expiresIn: number } {
    const expiresIn = this.config.JWT_ACCESS_TTL_SECONDS;
    return { token: this.jwt.sign({ ...claims, typ: 'access' }, { expiresIn }), expiresIn };
  }

  signMfa(userId: string, typ: MfaClaims['typ']): string {
    return this.jwt.sign({ sub: userId, typ }, { expiresIn: MFA_TOKEN_TTL });
  }

  verifyAccess(token: string): AccessClaims {
    const claims = this.verify(token);
    if (claims.typ !== 'access') throw new UnauthorizedException();
    return claims as unknown as AccessClaims;
  }

  verifyMfa(token: string): MfaClaims {
    const claims = this.verify(token);
    if (claims.typ !== 'mfa_pending' && claims.typ !== 'mfa_enroll')
      throw new UnauthorizedException('Token MFA inválido');
    return claims as unknown as MfaClaims;
  }

  private verify(token: string): Record<string, unknown> {
    try {
      return this.jwt.verify(token, { algorithms: ['HS256'] });
    } catch {
      throw new UnauthorizedException('Token inválido ou expirado');
    }
  }
}

/** Token opaco (refresh, CSRF): 256 bits aleatórios em base64url. */
export function opaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
