-- ============================================================================
-- 0018 — Regime Jurídico da Cibersegurança (DL n.º 125/2025)
--   * organizations: datas de comunicação à autoridade do responsável de cibersegurança (art. 31.º, n.º 3) e do ponto
--     de contacto permanente (art. 32.º, n.º 3).
--   * rjc_annual_reports: relatório anual (art. 30.º) — estatísticas geradas dos incidentes + texto da entidade,
--     assinado pelo responsável de cibersegurança e submetido à autoridade.
--   * info_sharing_agreements: acordos de partilha de informações sobre cibersegurança (art. 24.º, n.os 4 a 7;
--     DORA, art. 45.º) e notificação da adesão/retirada à autoridade.
-- ============================================================================
ALTER TABLE organizations ADD COLUMN cyber_officer_notified_at DATE;
ALTER TABLE organizations ADD COLUMN contact_point_notified_at DATE;

CREATE TABLE rjc_annual_reports (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id   UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    year              INTEGER NOT NULL CHECK (year BETWEEN 2024 AND 2100),
    status            VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SIGNED', 'SUBMITTED')),
    activities_summary TEXT,
    recommendations   TEXT,
    problems_measures TEXT,
    other_info        TEXT,
    snapshot          JSONB NOT NULL DEFAULT '{}'::jsonb,
    snapshot_at       TIMESTAMPTZ,
    signed_by         UUID REFERENCES users(id) ON DELETE SET NULL,
    signed_at         TIMESTAMPTZ,
    submitted_at      TIMESTAMPTZ,
    created_by        UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, year),
    CHECK (status = 'DRAFT' OR signed_at IS NOT NULL),
    CHECK (status <> 'SUBMITTED' OR submitted_at IS NOT NULL)
);

CREATE TABLE info_sharing_agreements (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id       UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name                  VARCHAR(255) NOT NULL,
    counterparties        TEXT,
    purpose               TEXT,
    tlp                   VARCHAR(10) NOT NULL DEFAULT 'AMBER' CHECK (tlp IN ('CLEAR', 'GREEN', 'AMBER', 'AMBER_STRICT', 'RED')),
    joined_at             DATE NOT NULL,
    withdrawn_at          DATE,
    notified_at           DATE,
    withdrawal_notified_at DATE,
    notes                 TEXT,
    created_by            UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (withdrawn_at IS NULL OR withdrawn_at >= joined_at),
    CHECK (withdrawal_notified_at IS NULL OR withdrawn_at IS NOT NULL)
);
CREATE INDEX idx_info_sharing_org ON info_sharing_agreements (organization_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['rjc_annual_reports', 'info_sharing_agreements'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (organization_id = ANY (app_org_ids())) WITH CHECK (organization_id = ANY (app_org_ids()))', t);
  END LOOP;
END $$;
