import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { can } from '../../modules/rbac/permissions';
import { RequestContext } from '../context/request-context';
import { FRESH_MFA, PERMISSION, PLATFORM_ADMIN, type PermissionMeta } from '../decorators/permissions.decorator';
import { IS_PUBLIC } from '../decorators/public.decorator';

/** Guard global 3/4: rotas de plataforma, matriz de permissões (3.4) e MFA recente. */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly ctx: RequestContext,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    if (this.reflector.getAllAndOverride<boolean>(PLATFORM_ADMIN, targets) && !this.ctx.user.isSuperAdmin) {
      throw new ForbiddenException('Reservado ao administrador da plataforma');
    }

    const perm = this.reflector.getAllAndOverride<PermissionMeta | undefined>(PERMISSION, targets);
    if (perm && !can(this.ctx.tenant.roles, perm.action, perm.mode)) {
      throw new ForbiddenException('Sem permissão para esta ação');
    }

    const maxAge = this.reflector.getAllAndOverride<number | undefined>(FRESH_MFA, targets);
    if (maxAge !== undefined) {
      const age = Math.floor(Date.now() / 1000) - this.ctx.user.mfaAt;
      if (!this.ctx.user.mfaAt || age > maxAge) {
        throw new UnauthorizedException({ message: 'É necessária nova verificação MFA', code: 'MFA_STEP_UP_REQUIRED' });
      }
    }
    return true;
  }
}
