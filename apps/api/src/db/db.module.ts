import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { loadConfig } from '../config';
import * as schema from './generated/schema';
import type { Db } from './types';

export const PG_POOL = Symbol('PG_POOL');
/**
 * Ligação base (role vciso_app). Fora de uma transação de tenant a RLS devolve zero linhas nas tabelas de tenant,
 * por isso só deve ser usada para as tabelas globais (users, user_sessions) e para as funções auth_*.
 * Os serviços de domínio usam RequestContext.db.
 */
export const ROOT_DB = Symbol('ROOT_DB');

@Injectable()
class PoolShutdown implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}
  async onApplicationShutdown() {
    await this.pool.end();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      useFactory: () => {
        const config = loadConfig();
        return new Pool({ connectionString: config.DATABASE_URL, max: config.DB_POOL_MAX, application_name: 'vciso-api' });
      },
    },
    { provide: ROOT_DB, inject: [PG_POOL], useFactory: (pool: Pool): Db => drizzle(pool, { schema }) },
    PoolShutdown,
  ],
  exports: [PG_POOL, ROOT_DB],
})
export class DbModule {}
