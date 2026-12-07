-- ============================================================================
-- 0011 — QNRCS (Reg. 756/2026) e DORA: nível de conformidade da entidade e medidas mínimas por nível
--   * organizations.qnrcs_level: nível comunicado pelo CNCS (art. 9.º, n.º 5). Não é calculável pela plataforma
--     (as matrizes setoriais do Anexo II são publicadas à parte): regista-se o nível e a notificação;
--   * organizations.dora_in_scope: DORA ativado manualmente (entidade financeira ou prestador TIC do setor);
--   * framework_controls → framework_control_measures: medidas mínimas cumulativas do Anexo III por nível,
--     com o critério de verificação (catálogo global, sem RLS, só escrito por vciso_system).
-- ============================================================================

ALTER TABLE organizations ADD COLUMN qnrcs_level VARCHAR(20)
    CHECK (qnrcs_level IS NULL OR qnrcs_level IN ('BASICO', 'SUBSTANCIAL', 'ELEVADO'));
ALTER TABLE organizations ADD COLUMN qnrcs_level_notified_at DATE;
ALTER TABLE organizations ADD COLUMN qnrcs_level_reference VARCHAR(255);
ALTER TABLE organizations ADD COLUMN qnrcs_risk_score INTEGER CHECK (qnrcs_risk_score IS NULL OR qnrcs_risk_score BETWEEN 0 AND 1200);
ALTER TABLE organizations ADD CONSTRAINT organizations_qnrcs_level_notice_check
    CHECK (qnrcs_level IS NOT NULL OR (qnrcs_level_notified_at IS NULL AND qnrcs_level_reference IS NULL AND qnrcs_risk_score IS NULL));

ALTER TABLE organizations ADD COLUMN dora_entity_type VARCHAR(30)
    CHECK (dora_entity_type IS NULL OR dora_entity_type IN ('FINANCIAL_ENTITY', 'ICT_THIRD_PARTY_PROVIDER'));
ALTER TABLE organizations ADD COLUMN dora_simplified_framework BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE framework_control_measures (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    control_id   UUID NOT NULL REFERENCES framework_controls(id) ON DELETE CASCADE,
    level        VARCHAR(20) NOT NULL CHECK (level IN ('BASICO', 'SUBSTANCIAL', 'ELEVADO')),
    measure      TEXT NOT NULL,
    verification TEXT NOT NULL,
    sort_order   INTEGER NOT NULL DEFAULT 0,
    UNIQUE (control_id, level)
);
CREATE INDEX idx_framework_control_measures_level ON framework_control_measures (level);

REVOKE INSERT, UPDATE, DELETE ON framework_control_measures FROM vciso_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON framework_control_measures TO vciso_system;
