import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type * as schema from './generated/schema';

export type Schema = typeof schema;
export type Db = NodePgDatabase<Schema>;
/** Transação Drizzle (mesma API de consulta que Db). */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
