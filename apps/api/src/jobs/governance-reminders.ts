import type { ClientBase } from 'pg';

/** Dias de antecedência de cada aviso. */
export const REMINDER_DAYS = {
  training: 30,
  assurance: 60,
  dsr: 5,
  policyReview: 30,
  resilienceTest: 30,
  tlpt: 180,
} as const;

/**
 * Lembretes diários da Fase 5, executados pelo worker com o role vciso_system (BYPASSRLS):
 *  - formação a expirar (o formando);
 *  - relatórios de garantia de fornecedores a expirar ou expirados e revisões de fornecedores em atraso (responsável
 *    do fornecedor ou, na falta, o CISO da entidade);
 *  - pedidos de titulares a vencer (responsável atribuído ou DPO);
 *  - revisão periódica de políticas (CISO da entidade);
 *  - DORA: testes de resiliência por realizar, TLPT a vencer (de três em três anos) e revisão anual das medidas QNRCS
 *    (um ano depois da última verificação ou da notificação do nível; CISO da entidade).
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

    await run(
      'resilienceTest',
      `INSERT INTO notifications (user_id, organization_id, category, title, link)
       SELECT x.user_id, x.organization_id, 'DEADLINE', x.title, x.link FROM (
         SELECT c.user_id, t.organization_id,
                left(CASE WHEN t.scheduled_date < current_date THEN 'Teste de resiliência em atraso: ' ELSE 'Teste de resiliência agendado: ' END
                     || t.title || ' (' || to_char(t.scheduled_date, 'DD/MM/YYYY') || ')', 255) AS title,
                '/resilience?id=' || t.id || '&due=' || t.scheduled_date AS link
           FROM resilience_tests t
           CROSS JOIN LATERAL (${ciso('t.organization_id')}) c
          WHERE t.status IN ('PLANNED', 'IN_PROGRESS') AND t.scheduled_date <= current_date + $1::int) x
       WHERE ${notExists}`,
      [REMINDER_DAYS.resilienceTest],
    );

    await run(
      'tlpt',
      `INSERT INTO notifications (user_id, organization_id, category, title, link)
       SELECT x.user_id, x.organization_id, 'DEADLINE', x.title, x.link FROM (
         SELECT c.user_id, l.organization_id,
                left('TLPT a vencer a ' || to_char(l.due, 'DD/MM/YYYY') || ' (art. 26.º do DORA: de três em três anos)', 255) AS title,
                '/resilience?tlpt=' || l.due AS link
           FROM (SELECT t.organization_id, (max(t.executed_date) + interval '3 years')::date AS due
                   FROM resilience_tests t JOIN organizations o ON o.id = t.organization_id AND o.dora_entity_type = 'FINANCIAL_ENTITY'
                  WHERE t.test_type = 'TLPT' AND t.status = 'COMPLETED'
                  GROUP BY t.organization_id) l
           CROSS JOIN LATERAL (${ciso('l.organization_id')}) c
          WHERE l.due <= current_date + $1::int) x
       WHERE ${notExists}`,
      [REMINDER_DAYS.tlpt],
    );

    await run(
      'qnrcsReview',
      `INSERT INTO notifications (user_id, organization_id, category, title, link)
       SELECT x.user_id, x.organization_id, 'DEADLINE', x.title, x.link FROM (
         SELECT c.user_id, b.organization_id,
                left('Revisão anual das medidas QNRCS (' || to_char(b.due, 'DD/MM/YYYY') || ')', 255) AS title,
                '/qnrcs?review=' || b.due AS link
           FROM (SELECT o.id AS organization_id,
                        (greatest(coalesce((SELECT max(m.assessed_at)::date FROM organization_measure_checks m WHERE m.organization_id = o.id), o.qnrcs_level_notified_at),
                                  coalesce(o.qnrcs_level_notified_at, '1900-01-01'::date)) + interval '1 year')::date AS due
                   FROM organizations o
                  WHERE o.qnrcs_level IS NOT NULL
                    AND (o.qnrcs_level_notified_at IS NOT NULL OR EXISTS (SELECT 1 FROM organization_measure_checks m WHERE m.organization_id = o.id))) b
           CROSS JOIN LATERAL (${ciso('b.organization_id')}) c
          WHERE b.due <= current_date) x
       WHERE ${notExists}`,
      [],
    );

    // RJC (DL 125/2025): avisos mensais enquanto o responsável (art. 31.º) ou o ponto de contacto (art. 32.º) não
    // estiverem designados e comunicados à autoridade; acordos de partilha (art. 24.º, n.º 6) por notificar.
    await run(
      'rjcContacts',
      `INSERT INTO notifications (user_id, organization_id, category, title, link)
       SELECT x.user_id, x.organization_id, 'DEADLINE', x.title, x.link FROM (
         SELECT c.user_id, o.id AS organization_id,
                CASE WHEN o.cyber_officer_user_id IS NULL THEN 'RJC: designar o responsável de cibersegurança (art. 31.º)'
                     WHEN o.cyber_officer_notified_at IS NULL THEN 'RJC: comunicar o responsável de cibersegurança à autoridade (art. 31.º)'
                     WHEN o.contact_point IS NULL THEN 'RJC: designar o ponto de contacto permanente (art. 32.º)'
                     ELSE 'RJC: comunicar o ponto de contacto permanente à autoridade (art. 32.º)' END AS title,
                '/rjc?contacts=' || to_char(current_date, 'YYYY-MM') AS link
           FROM organizations o
           CROSS JOIN LATERAL (${ciso('o.id')}) c
          WHERE o.nis2_classification IN ('ESSENTIAL', 'IMPORTANT')
            AND (o.cyber_officer_user_id IS NULL OR o.cyber_officer_notified_at IS NULL
                 OR o.contact_point IS NULL OR o.contact_point_notified_at IS NULL)) x
       WHERE ${notExists}`,
      [],
    );

    await run(
      'rjcAgreements',
      `INSERT INTO notifications (user_id, organization_id, category, title, link)
       SELECT x.user_id, x.organization_id, 'DEADLINE', x.title, x.link FROM (
         SELECT c.user_id, a.organization_id,
                left('RJC: notificar a autoridade do acordo de partilha de informações "' || a.name || '" (art. 24.º, n.º 6)', 255) AS title,
                '/rjc?agreement=' || a.id || '&m=' || to_char(current_date, 'YYYY-MM') AS link
           FROM info_sharing_agreements a
           CROSS JOIN LATERAL (${ciso('a.organization_id')}) c
          WHERE a.notified_at IS NULL OR (a.withdrawn_at IS NOT NULL AND a.withdrawal_notified_at IS NULL)) x
       WHERE ${notExists}`,
      [],
    );

    // Relatório anual (art. 30.º): entidades essenciais, em janeiro, até ao último dia útil do mês.
    await run(
      'rjcAnnualReport',
      `INSERT INTO notifications (user_id, organization_id, category, title, link)
       SELECT x.user_id, x.organization_id, 'DEADLINE', x.title, x.link FROM (
         SELECT c.user_id, o.id AS organization_id,
                'RJC: relatório anual de ' || (extract(year FROM current_date)::int - 1) || ' por assinar e submeter até ao último dia útil de janeiro' AS title,
                '/rjc?report=' || (extract(year FROM current_date)::int - 1) AS link
           FROM organizations o
           CROSS JOIN LATERAL (${ciso('o.id')}) c
          WHERE o.nis2_classification = 'ESSENTIAL' AND extract(month FROM current_date) = 1
            AND NOT EXISTS (SELECT 1 FROM rjc_annual_reports r WHERE r.organization_id = o.id
                              AND r.year = extract(year FROM current_date)::int - 1 AND r.status = 'SUBMITTED')) x
       WHERE ${notExists}`,
      [],
    );

    await db.query('COMMIT');
    return out;
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  }
}
