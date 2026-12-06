import { BadRequestException, type CanActivate, type ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { RbacService } from '../../modules/rbac/rbac.service';
import { RequestContext } from '../context/request-context';
import { REQUIRE_TENANT } from '../decorators/permissions.decorator';
import { IS_PUBLIC } from '../decorators/public.decorator';
import { isUuid } from '../pipes/uuid-param.pipe';

export const ORG_HEADER = 'x-organization-id';

/**
 * Guard global 2/4: resolve a organização ativa (parâmetro :orgId ou cabeçalho X-Organization-Id), valida o acesso
 * do utilizador (papéis diretos ou herdados) e guarda no contexto as organizações autorizadas para a RLS.
 */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rbac: RbacService,
    private readonly ctx: RequestContext,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()])) return true;
    const req = context.switchToHttp().getRequest<Request>();
    const required = this.reflector.getAllAndOverride<boolean>(REQUIRE_TENANT, [context.getHandler(), context.getClass()]);

    const fromParam = req.params?.orgId as string | undefined;
    const rawHeader = req.headers[ORG_HEADER];
    const fromHeader = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;

    if (fromParam && fromHeader && fromParam.toLowerCase() !== fromHeader.toLowerCase()) {
      throw new BadRequestException('X-Organization-Id não coincide com a organização do URL');
    }
    const orgId = fromParam ?? fromHeader;
    if (!orgId) {
      if (required || fromParam !== undefined) throw new BadRequestException('Organização ativa em falta (X-Organization-Id)');
      return true;
    }
    if (!isUuid(orgId)) throw new BadRequestException('Identificador de organização inválido');

    const tenant = await this.rbac.resolveTenant(this.ctx.user.id, orgId.toLowerCase());
    if (!tenant) throw new ForbiddenException('Sem acesso a esta organização');
    this.ctx.set('tenant', tenant);
    return true;
  }
}
