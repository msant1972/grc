import type { ClientBase } from 'pg';

/** Dias de antecedência de cada aviso. */
export const REMINDER_DAYS = { training: 30, assurance: 60, dsr: 5, policyReview: 30 } as const;

/**
 * Lembretes diários da Fase 5, executados pelo worker com o role vciso_system (BYPASSRLS):
 *  - formação a expirar (o formando);
 *  - relatórios de garantia de fornecedores a expirar ou expirados e revisões de fornecedores em atraso (responsável
 *    do fornecedor ou, na falta, o CISO da entidade);
 *  - pedidos de titulares a vencer (responsável atribuído ou DPO);
 *  - revisão periódica de políticas (CISO da entidade).
 * Idempotente: cada aviso é identificado pelo link (que inclui a data relevante) e só é enviado uma vez.
 */
export async function sendReminders(db: ClientBase): Promise<Record<string, number>> {
  const ciso = (orgCol: string) => `
    SELECT r.user_id FROM user_organization_roles r JOIN users u ON u.id = r.user_id AND u.is_active
     WHERE r.organization_id = ${orgCol} AND r.role IN ('SUBSIDIARY_CISO', 'HOLDING_CISO')
       AND (r.expires_at IS NULL OR r.expires_at > now())`;
  const notExists = `NOT EXISTS (SELECT 1 FROM notifications n WHERE n.link = x.link AND n.user_id = x.user_id)`;
  const out: Record<string, number> = {};
  await db.query('BEGIN');
  try {
    const run = async (key: string, sql: string, params: unknown[]) => {
      const r = await db.query(sql, params);
      out[key] = r.rowCount ?? 0;
    };

    await run(
      'training',
      `INSERT INTO notifications (user_id, organization_id, category, title, link)
       SELECT x.user_id, x.organization_id, 'DEADLINE', x.title, x.link FROM (
         SELECT t.user_id, t.organization_id,
                left('Formação a expirar a ' || to_char(t.valid_until, 'DD/MM/YYYY') || ': ' || t.course_name, 255) AS title,
                '/governance?tab=training&record=' || t.id || '&until=' || t.valid_until AS link
           FROM training_records t
          WHERE t.valid_until BETWEEN current_date AND current_date + $1::int) x
       WHERE ${notExists}`,
      [REMINDER_DAYS.training],
    );

    await run(
      'assurance',
      `INSERT INTO notifications (user_id, organization_id, category, title, link)
       SELECT x.user_id, x.organization_id, 'EVIDENCE_EXPIRY', x.title, x.link FROM (
         SELECT rcpt.user_id, v.organization_id,
                left(CASE WHEN a.valid_until < current_date THEN 'Relatório expirado: ' ELSE 'Relatório a expirar: ' END
                     || a.report_type || ' — ' || v.name || ' (' || to_char(a.valid_until, 'DD/MM/YYYY') || ')', 255) AS title,
                '/vendors?id=' || v.id || '&report=' || a.id || '&until=' || a.valid_until AS link
           FROM vendor_assurance_reports a
           JOIN vendors v ON v.id = a.vendor_id AND v.status <> 'OFFBOARDED'
           CROSS JOIN LATERAL (
             SELECT v.owner_user_id AS user_id WHERE v.owner_user_id IS NOT NULL
             UNION SELECT user_id FROM (${ciso('v.organization_id')}) c WHERE v.owner_user_id IS NULL
           ) rcpt
          WHERE a.valid_until <= current_date + $1::int AND a.valid_until >= current_date - 30) x
       WHERE ${notExists}`,
      [REMINDER_DAYS.assurance],
    );

    await run(
      'vendorReview',
      `INSERT INTO notifications (user_id, organization_id, category, title, link)
       SELECT x.user_id, x.organization_id, 'DEADLINE', x.title, x.link FROM (
         SELECT rcpt.user_id, v.organization_id,
                left('Revisão do fornecedor em atraso: ' || v.name, 255) AS title,
                '/vendors?id=' || v.id || '&review=' || v.next_review_date AS link
           FROM vendors v
           CROSS JOIN LATERAL (
             SELECT v.owner_user_id AS user_id WHERE v.owner_user_id IS NOT NULL
             UNION SELECT user_id FROM (${ciso('v.organization_id')}) c WHERE v.owner_user_id IS NULL
           ) rcpt
          WHERE v.next_review_date < current_date AND v.status <> 'OFFBOARDED') x
       WHERE ${notExists}`,
      [],
    );

    await run(
      'dsr',
      `INSERT INTO notifications (user_id, organization_id, category, title, link)
       SELECT x.user_id, x.organization_id, 'DEADLINE', x.title, x.link FROM (
         SELECT rcpt.user_id, d.organization_id,
                left('Pedido de titular vence a ' || to_char(coalesce(d.extended_due_at, d.due_at) AT TIME ZONE 'Europe/Lisbon', 'DD/MM/YYYY')
                     || ': ' || d.request_type || ' — ' || d.requester_reference, 255) AS title,
                '/privacy?tab=dsr&id=' || d.id || '&due=' || (coalesce(d.extended_due_at, d.due_at))::date AS link
           FROM data_subject_requests d
           CROSS JOIN LATERAL (
             SELECT d.assignee_id AS user_id WHERE d.assignee_id IS NOT NULL
             UNION
             SELECT r.user_id FROM user_organization_roles r
              WHERE d.assignee_id IS NULL AND r.organization_id = d.organization_id AND r.role = 'DPO'
                AND (r.expires_at IS NULL OR r.expires_at > now())
           ) rcpt
          WHERE d.closed_at IS NULL AND coalesce(d.extended_due_at, d.due_at) <= now() + make_interval(days => $1::int)) x
       WHERE ${notExists}`,
      [REMINDER_DAYS.dsr],
    );

    await run(
      'policyReview',
      `INSERT INTO notifications (user_id, organization_id, category, title, link)
       SELECT x.user_id, x.organization_id, 'DEADLINE', x.title, x.link FROM (
         SELECT c.user_id, p.organization_id,
                left('Revisão da política ' || p.code || ' até ' || to_char(p.next_review_date, 'DD/MM/YYYY'), 255) AS title,
                '/policies?id=' || p.id || '&review=' || p.next_review_date AS link
           FROM policies p
           CROSS JOIN LATERAL (${ciso('p.organization_id')}) c
          WHERE p.next_review_date <= current_date + $1::int) x
       WHERE ${notExists}`,
      [REMINDER_DAYS.policyReview],
    );

    await db.query('COMMIT');
    return out;
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  }
}
