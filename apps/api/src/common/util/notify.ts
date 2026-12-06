import { sql } from 'drizzle-orm';
import type { Tx } from '../../db/types';

export type NotificationCategory =
  'DEADLINE' | 'INCIDENT' | 'APPROVAL' | 'EVIDENCE_EXPIRY' | 'REPORT_READY' | 'ASSIGNMENT';

const uuidArray = (ids: readonly string[]) => `{${ids.join(',')}}`;

/** Notifica os titulares de papéis na organização (e, opcionalmente, nos ascendentes). */
export async function notifyRoles(
  db: Tx,
  orgId: string,
  roles: readonly string[],
  ancestors: boolean,
  category: NotificationCategory,
  title: string,
  link: string,
): Promise<number> {
  const r = await db.execute(
    sql`SELECT app_notify_roles(${orgId}::uuid, ${uuidArray(roles)}::text[], ${ancestors}, ${category}, ${title}, ${link}) AS n`,
  );
  return Number((r.rows[0] as { n: number } | undefined)?.n ?? 0);
}

/** Notifica utilizadores concretos com papel ativo na organização ou num ascendente. */
export async function notifyUsers(
  db: Tx,
  orgId: string,
  userIds: readonly (string | null | undefined)[],
  category: NotificationCategory,
  title: string,
  link: string,
): Promise<number> {
  const ids = [...new Set(userIds.filter((u): u is string => !!u))];
  if (!ids.length) return 0;
  const r = await db.execute(
    sql`SELECT app_notify_users(${orgId}::uuid, ${uuidArray(ids)}::uuid[], ${category}, ${title}, ${link}) AS n`,
  );
  return Number((r.rows[0] as { n: number } | undefined)?.n ?? 0);
}
