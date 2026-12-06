import { sql } from 'drizzle-orm';
import type { Db, Tx } from './types';

/** Contexto de segurança aplicado à transação (variáveis lidas pelas políticas RLS). */
export interface DbSecurityContext {
  userId: string | null;
  orgIds: readonly string[];
  ancestorOrgIds: readonly string[];
  isSuperAdmin?: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function toPgUuidArray(ids: readonly string[]): string {
  for (const id of ids) {
    if (!UUID_RE.test(id)) throw new Error(`Identificador inválido no contexto RLS: ${id}`);
  }
  return `{${ids.join(',')}}`;
}

/** Define (ou redefine) o contexto RLS na transação corrente. Valores locais à transação (is_local = true). */
export async function applySecurityContext(tx: Tx, ctx: DbSecurityContext): Promise<void> {
  await tx.execute(sql`
    SELECT set_config('app.user_id', ${ctx.userId ?? ''}, true),
           set_config('app.org_ids', ${toPgUuidArray(ctx.orgIds)}, true),
           set_config('app.ancestor_org_ids', ${toPgUuidArray(ctx.ancestorOrgIds)}, true),
           set_config('app.is_super_admin', ${ctx.isSuperAdmin ? 'true' : 'false'}, true)`);
}

/** Executa fn numa transação com o contexto RLS indicado. */
export function withTenantTx<T>(db: Db, ctx: DbSecurityContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await applySecurityContext(tx, ctx);
    return fn(tx);
  });
}
