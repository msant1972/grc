import type { ClientBase } from 'pg';

/** Dias de antecedência do aviso de expiração. */
export const EXPIRY_WARNING_DAYS = 14;

/**
 * Expiração das exceções (secção 4.3), executada pelo worker com o role vciso_system (BYPASSRLS):
 *  1. APPROVED com expires_at no passado -> EXPIRED, notificando o requerente e o aprovador;
 *  2. aviso (uma vez) às exceções aprovadas que expiram dentro de EXPIRY_WARNING_DAYS dias.
 * O cliente recebido tem de estar já com SET ROLE vciso_system. Idempotente.
 */
export async function expireExceptions(db: ClientBase): Promise<{ expired: number; warned: number }> {
  await db.query('BEGIN');
  try {
    const expired = await db.query<{ id: string }>(
      `WITH exp AS (
         UPDATE control_exceptions SET status = 'EXPIRED'
          WHERE status = 'APPROVED' AND expires_at < current_date
          RETURNING id, organization_id, requested_by, approved_by, organization_control_id
       ), recipients AS (
         SELECT id, organization_id, requested_by AS user_id, organization_control_id FROM exp WHERE requested_by IS NOT NULL
         UNION
         SELECT id, organization_id, approved_by, organization_control_id FROM exp WHERE approved_by IS NOT NULL
       ), notif AS (
         INSERT INTO notifications (user_id, organization_id, category, title, link)
         SELECT r.user_id, r.organization_id, 'DEADLINE',
                left('Exceção expirada: ' || coalesce(fc.control_code || ' — ' || fc.title, 'controlo'), 255),
                '/risk-quantification?exception=' || r.id
           FROM recipients r
           LEFT JOIN organization_controls oc ON oc.id = r.organization_control_id
           LEFT JOIN framework_controls fc ON fc.id = oc.control_id
       )
       SELECT id FROM exp`,
    );
    const warned = await db.query<{ id: string }>(
      `WITH due AS (
         SELECT e.id, e.organization_id, e.requested_by, e.approved_by, e.expires_at, fc.control_code, fc.title
           FROM control_exceptions e
           LEFT JOIN organization_controls oc ON oc.id = e.organization_control_id
           LEFT JOIN framework_controls fc ON fc.id = oc.control_id
          WHERE e.status = 'APPROVED'
            AND e.expires_at BETWEEN current_date AND current_date + $1::int
            AND NOT EXISTS (SELECT 1 FROM notifications n
                             WHERE n.link = '/risk-quantification?exception=' || e.id AND n.category = 'DEADLINE')
       ), recipients AS (
         SELECT id, organization_id, requested_by AS user_id, expires_at, control_code, title FROM due WHERE requested_by IS NOT NULL
         UNION
         SELECT id, organization_id, approved_by, expires_at, control_code, title FROM due WHERE approved_by IS NOT NULL
       ), notif AS (
         INSERT INTO notifications (user_id, organization_id, category, title, link)
         SELECT user_id, organization_id, 'DEADLINE',
                left('Exceção expira a ' || to_char(expires_at, 'DD/MM/YYYY') || ': ' || coalesce(control_code || ' — ' || title, 'controlo'), 255),
                '/risk-quantification?exception=' || id
           FROM recipients
       )
       SELECT id FROM due`,
      [EXPIRY_WARNING_DAYS],
    );
    await db.query('COMMIT');
    return { expired: expired.rowCount ?? 0, warned: warned.rowCount ?? 0 };
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  }
}
