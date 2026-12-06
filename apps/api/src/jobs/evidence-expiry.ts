import type { ClientBase } from 'pg';
import { EXPIRING_DAYS } from '../modules/evidence/evidence-rules';

/**
 * Manutenção diária do cofre de evidências e da auditoria (secção 4.7), com o role vciso_system (BYPASSRLS):
 *  1. VALID com validade a <= 15 dias -> EXPIRING_SOON, com aviso ao autor e aos responsáveis dos controlos;
 *  2. validade ultrapassada -> EXPIRED; os controlos IMPLEMENTED que ficam sem outra evidência válida passam a
 *     NEEDS_REVIEW (registado no trilho de auditoria);
 *  3. pedidos PBC e constatações que passaram o prazo ontem: aviso ao responsável;
 *  4. tokens de coletores que expiram dentro de 14 dias: aviso a quem os criou.
 * Idempotente (cada transição acontece uma vez).
 */
export async function maintainEvidence(db: ClientBase) {
  await db.query('BEGIN');
  try {
    const expiring = await db.query(
      `WITH ev AS (
         UPDATE evidences SET status = 'EXPIRING_SOON', status_changed_at = now()
          WHERE status = 'VALID' AND valid_until BETWEEN current_date AND current_date + $1::int
          RETURNING id, organization_id, title, uploaded_by, valid_until
       ), recipients AS (
         SELECT ev.id, ev.organization_id, ev.title, ev.valid_until, ev.uploaded_by AS user_id FROM ev WHERE ev.uploaded_by IS NOT NULL
         UNION
         SELECT ev.id, ev.organization_id, ev.title, ev.valid_until, oc.owner_user_id
           FROM ev JOIN control_evidences ce ON ce.evidence_id = ev.id
           JOIN organization_controls oc ON oc.id = ce.organization_control_id
          WHERE oc.owner_user_id IS NOT NULL
       ), notif AS (
         INSERT INTO notifications (user_id, organization_id, category, title, link)
         SELECT user_id, organization_id, 'EVIDENCE_EXPIRY',
                left('Evidência expira a ' || to_char(valid_until, 'DD/MM/YYYY') || ': ' || title, 255),
                '/evidence?id=' || id
           FROM recipients
       )
       SELECT id FROM ev`,
      [EXPIRING_DAYS],
    );

    const expired = await db.query<{ id: string }>(
      `WITH ev AS (
         UPDATE evidences SET status = 'EXPIRED', status_changed_at = now()
          WHERE status IN ('VALID', 'EXPIRING_SOON') AND valid_until < current_date
          RETURNING id, organization_id, title, uploaded_by
       ), recipients AS (
         SELECT ev.id, ev.organization_id, ev.title, ev.uploaded_by AS user_id FROM ev WHERE ev.uploaded_by IS NOT NULL
         UNION
         SELECT ev.id, ev.organization_id, ev.title, oc.owner_user_id
           FROM ev JOIN control_evidences ce ON ce.evidence_id = ev.id
           JOIN organization_controls oc ON oc.id = ce.organization_control_id
          WHERE oc.owner_user_id IS NOT NULL
       ), notif AS (
         INSERT INTO notifications (user_id, organization_id, category, title, link)
         SELECT user_id, organization_id, 'EVIDENCE_EXPIRY', left('Evidência expirada: ' || title, 255), '/evidence?id=' || id
           FROM recipients
       )
       SELECT id FROM ev`,
    );

    // Controlos implementados que ficaram sem evidência válida.
    const degraded = await db.query<{ id: string }>(
      `WITH target AS (
         SELECT oc.id, oc.organization_id, oc.owner_user_id, fc.control_code, fc.title
           FROM organization_controls oc
           JOIN framework_controls fc ON fc.id = oc.control_id
          WHERE oc.implementation_status = 'IMPLEMENTED'
            AND EXISTS (SELECT 1 FROM control_evidences ce JOIN evidences e ON e.id = ce.evidence_id
                         WHERE ce.organization_control_id = oc.id AND e.status = 'EXPIRED')
            AND NOT EXISTS (SELECT 1 FROM control_evidences ce JOIN evidences e ON e.id = ce.evidence_id
                             WHERE ce.organization_control_id = oc.id
                               AND e.status IN ('VALID', 'EXPIRING_SOON')
                               AND (e.valid_until IS NULL OR e.valid_until >= current_date))
       ), upd AS (
         UPDATE organization_controls oc SET implementation_status = 'NEEDS_REVIEW', updated_at = now()
           FROM target t WHERE oc.id = t.id
         RETURNING oc.id
       ), log AS (
         INSERT INTO audit_logs (organization_id, user_id, action, entity_type, entity_id, payload_diff)
         SELECT t.organization_id, NULL, 'CONTROL_STATUS_UPDATED', 'organization_control', t.id::text,
                jsonb_build_object('before', jsonb_build_object('implementationStatus', 'IMPLEMENTED'),
                                   'after', jsonb_build_object('implementationStatus', 'NEEDS_REVIEW',
                                                               'reason', 'Evidência expirada (tarefa automática)'))
           FROM target t
       ), notif AS (
         INSERT INTO notifications (user_id, organization_id, category, title, link)
         SELECT owner_user_id, organization_id, 'EVIDENCE_EXPIRY',
                left('Controlo em revisão por falta de evidência válida: ' || control_code || ' — ' || title, 255),
                '/evidence?control=' || id
           FROM target WHERE owner_user_id IS NOT NULL
       )
       SELECT id FROM upd`,
    );

    const pbc = await db.query(
      `INSERT INTO notifications (user_id, organization_id, category, title, link)
       SELECT r.assignee_id, r.organization_id, 'DEADLINE',
              left('Pedido de auditoria em atraso: ' || r.description, 255), '/audits?id=' || r.audit_id || '&tab=pbc'
         FROM audit_requests r
        WHERE r.status IN ('OPEN', 'RETURNED') AND r.due_date = current_date - 1 AND r.assignee_id IS NOT NULL
       RETURNING id`,
    );
    const capa = await db.query(
      `INSERT INTO notifications (user_id, organization_id, category, title, link)
       SELECT f.owner_user_id, f.organization_id, 'DEADLINE',
              left('Ação corretiva em atraso: ' || f.description, 255), '/audits?id=' || f.audit_id || '&tab=findings'
         FROM audit_findings f
        WHERE f.status = 'OPEN' AND f.due_date = current_date - 1 AND f.owner_user_id IS NOT NULL
       RETURNING id`,
    );
    const collectors = await db.query(
      `INSERT INTO notifications (user_id, organization_id, category, title, link)
       SELECT c.created_by, c.organization_id, 'DEADLINE',
              left('Token do coletor "' || c.name || '" expira a ' || to_char(c.expires_at, 'DD/MM/YYYY') || ': rode-o', 255),
              '/evidence?tab=collectors'
         FROM evidence_collectors c
        WHERE c.is_active AND c.created_by IS NOT NULL AND c.expires_at::date = current_date + 14
       RETURNING id`,
    );
    await db.query('COMMIT');
    return {
      expiringSoon: expiring.rowCount ?? 0,
      expired: expired.rowCount ?? 0,
      controlsDegraded: degraded.rowCount ?? 0,
      pbcOverdue: pbc.rowCount ?? 0,
      capaOverdue: capa.rowCount ?? 0,
      collectorsExpiring: collectors.rowCount ?? 0,
    };
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  }
}
