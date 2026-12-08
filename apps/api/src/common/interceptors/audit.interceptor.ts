import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { mergeMap, type Observable } from 'rxjs';
import { AuditService } from '../audit/audit.service';
import { RequestContext } from '../context/request-context';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Interceptor global 2/2 (corre dentro da transação de tenant): regista todas as mutações autenticadas.
 * Se o serviço já gravou uma entrada detalhada (before/after) via AuditService, não duplica.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly audit: AuditService,
    private readonly ctx: RequestContext,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    if (!MUTATING.has(req.method) || !this.ctx.maybeUser) return next.handle();
    this.ctx.set('auditRecorded', false);

    return next.handle().pipe(
      mergeMap(async (result: unknown) => {
        if (!this.ctx.raw.get('auditRecorded')) {
          const routePath = (req.route as { path?: string } | undefined)?.path ?? req.path;
          const id =
            (result &&
              typeof result === 'object' &&
              'id' in result &&
              typeof result.id === 'string' &&
              result.id) ||
            Object.values(req.params ?? {}).at(-1) ||
            '-';
          await this.audit.record({
            action: `${req.method} ${routePath}`.slice(0, 50), // audit_logs.action é VARCHAR(50)
            entityType: context.getClass().name.replace(/Controller$/, ''),
            entityId: String(id),
            after: req.body && Object.keys(req.body as object).length ? req.body : undefined,
          });
        }
        return result;
      }),
    );
  }
}
