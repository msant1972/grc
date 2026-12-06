import { type CanActivate, type ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuthService } from '../../modules/auth/auth.service';
import { TokenService } from '../../modules/auth/tokens';
import { RequestContext } from '../context/request-context';
import { IS_PUBLIC } from '../decorators/public.decorator';

/** Guard global 1/4: valida o access token (Bearer) e a sessão. */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly auth: AuthService,
    private readonly ctx: RequestContext,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    this.ctx.set('ip', req.ip);
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;

    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Autenticação necessária');
    const claims = this.tokens.verifyAccess(header.slice(7));
    if (!(await this.auth.isSessionActive(claims.sid))) throw new UnauthorizedException('Sessão terminada');

    this.ctx.set('user', { id: claims.sub, email: claims.email, isSuperAdmin: claims.sa, mfaAt: claims.mfa_at });
    this.ctx.set('sessionId', claims.sid);
    return true;
  }
}
