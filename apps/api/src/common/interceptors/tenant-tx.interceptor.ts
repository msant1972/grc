import { type CallHandler, type ExecutionContext, Inject, Injectable, type NestInterceptor } from '@nestjs/common';
import { from, lastValueFrom, type Observable } from 'rxjs';
import { ROOT_DB } from '../../db/db.module';
import { withTenantTx } from '../../db/tenant-tx';
import type { Db } from '../../db/types';
import { RequestContext } from '../context/request-context';

/**
 * Interceptor global 1/2: cada pedido autenticado corre numa transação com o contexto RLS
 * (app.user_id, app.org_ids, app.ancestor_org_ids). Erro no handler => ROLLBACK.
 */
@Injectable()
export class TenantTxInterceptor implements NestInterceptor {
  constructor(
    @Inject(ROOT_DB) private readonly db: Db,
    private readonly ctx: RequestContext,
  ) {}

  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const user = this.ctx.maybeUser;
    if (!user) return next.handle();
    const tenant = this.ctx.maybeTenant;

    return from(
      withTenantTx(
        this.db,
        {
          userId: user.id,
          orgIds: tenant?.orgIds ?? [],
          ancestorOrgIds: tenant?.ancestorOrgIds ?? [],
          isSuperAdmin: user.isSuperAdmin,
        },
        async (tx) => {
          this.ctx.set('tx', tx);
          try {
            return await lastValueFrom(next.handle(), { defaultValue: undefined });
          } finally {
            this.ctx.set('tx', undefined);
          }
        },
      ),
    );
  }
}
