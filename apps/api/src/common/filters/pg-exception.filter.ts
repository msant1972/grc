import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';

interface PgLikeError {
  code?: string;
  constraint?: string;
  message: string;
  cause?: unknown;
}

function pgError(err: unknown): PgLikeError | undefined {
  let e: unknown = err;
  // O Drizzle embrulha o erro do driver em .cause
  for (let i = 0; i < 3 && e; i++) {
    if (typeof e === 'object' && e && 'code' in e && typeof (e as PgLikeError).code === 'string' && /^[0-9A-Z]{5}$/.test((e as PgLikeError).code!)) {
      return e as PgLikeError;
    }
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

/** Converte erros do PostgreSQL em respostas HTTP sem expor detalhes internos. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      res.status(exception.getStatus()).json(typeof body === 'string' ? { statusCode: exception.getStatus(), message: body } : body);
      return;
    }
    const pg = pgError(exception);
    if (pg) {
      switch (pg.code) {
        case '23505':
          res.status(409).json({ statusCode: 409, message: 'Registo duplicado', constraint: pg.constraint });
          return;
        case '23503':
          res.status(409).json({ statusCode: 409, message: 'Referência inválida ou registo em uso', constraint: pg.constraint });
          return;
        case '23514':
        case '22P02':
        case '22001':
          res.status(400).json({ statusCode: 400, message: 'Dados inválidos', constraint: pg.constraint });
          return;
        case '42501': // RLS: violação de política em INSERT/UPDATE
          res.status(404).json({ statusCode: 404, message: 'Recurso não encontrado' });
          return;
        case 'P0001': // RAISE EXCEPTION (ex.: imutabilidade)
          res.status(409).json({ statusCode: 409, message: pg.message });
          return;
      }
    }
    this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    res.status(500).json({ statusCode: 500, message: 'Erro interno' });
  }
}
