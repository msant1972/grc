-- ============================================================================
-- 0013 — DORA (Reg. (UE) 2022/2554, arts. 17.º a 20.º): incidentes de caráter severo relacionados com as TIC
--   * security_incidents: classificação como incidente severo DORA (data da classificação e critérios);
--   * incident_submissions: regime DORA e etapas notificação inicial / relatório intercalar / relatório final.
--   Os prazos concretos resultam das normas técnicas do art. 20.º (a confirmar antes de produção).
-- ============================================================================
ALTER TABLE security_incidents ADD COLUMN is_dora_major BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE security_incidents ADD COLUMN dora_classified_at TIMESTAMPTZ;
ALTER TABLE security_incidents ADD COLUMN dora_criteria JSONB NOT NULL DEFAULT '{}';
ALTER TABLE security_incidents ADD CONSTRAINT security_incidents_dora_classified_check
    CHECK (is_dora_major = (dora_classified_at IS NOT NULL));

ALTER TABLE incident_submissions DROP CONSTRAINT incident_submissions_regime_check;
ALTER TABLE incident_submissions ADD CONSTRAINT incident_submissions_regime_check
    CHECK (regime IN ('NIS2', 'GDPR', 'DORA'));
ALTER TABLE incident_submissions DROP CONSTRAINT incident_submissions_stage_check;
ALTER TABLE incident_submissions ADD CONSTRAINT incident_submissions_stage_check CHECK (stage IN (
    'EARLY_WARNING', 'NOTIFICATION', 'INTERMEDIATE_REPORT', 'PROGRESS_REPORT', 'END_OF_IMPACT', 'FINAL_REPORT',
    'SA_NOTIFICATION', 'SA_SUPPLEMENT', 'DATA_SUBJECT_COMMUNICATION',
    'DORA_INITIAL', 'DORA_INTERMEDIATE', 'DORA_FINAL'));
