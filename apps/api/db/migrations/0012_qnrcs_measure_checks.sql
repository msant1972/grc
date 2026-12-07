-- ============================================================================
-- 0012 — QNRCS: verificação das medidas mínimas por entidade (Anexo III)
--   Cada medida do nível aplicável é avaliada pela entidade (MET / PARTIAL / NOT_MET) com nota; a evidência que
--   cumpre o critério de verificação é a já ligada ao controlo da entidade (control_evidences).
-- ============================================================================
CREATE TABLE organization_measure_checks (
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    measure_id      UUID NOT NULL REFERENCES framework_control_measures(id) ON DELETE CASCADE,
    status          VARCHAR(20) NOT NULL DEFAULT 'NOT_ASSESSED'
                    CHECK (status IN ('NOT_ASSESSED', 'MET', 'PARTIAL', 'NOT_MET')),
    notes           TEXT,
    assessed_by     UUID REFERENCES users(id) ON DELETE SET NULL,
    assessed_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, measure_id)
);

ALTER TABLE organization_measure_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_measure_checks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON organization_measure_checks
    USING (organization_id = ANY (app_org_ids()))
    WITH CHECK (organization_id = ANY (app_org_ids()));
