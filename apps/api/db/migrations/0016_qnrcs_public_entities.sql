-- ============================================================================
-- 0016 — QNRCS Anexo IV: medidas mínimas das entidades públicas relevantes (Grupos A e B)
--   * organizations.qnrcs_public_group: qualificação da entidade (declarada pela organização; art. 30.º, n.os 1 e 3).
--   * public_entity_measures: catálogo normativo (só leitura para a app). O Grupo A acumula as medidas do Grupo B.
--   * organization_public_measure_checks: verificação por entidade, isolada por RLS.
-- ============================================================================
ALTER TABLE organizations ADD COLUMN qnrcs_public_group VARCHAR(1)
    CHECK (qnrcs_public_group IS NULL OR qnrcs_public_group IN ('A', 'B'));

CREATE TABLE public_entity_measures (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    framework_id UUID NOT NULL REFERENCES frameworks(id) ON DELETE CASCADE,
    grp          VARCHAR(1) NOT NULL CHECK (grp IN ('A', 'B')),
    code         VARCHAR(30) NOT NULL,
    area         TEXT NOT NULL,
    measure      TEXT NOT NULL,
    verification TEXT NOT NULL,
    sort_order   INTEGER NOT NULL DEFAULT 0,
    UNIQUE (framework_id, grp, code)
);

REVOKE INSERT, UPDATE, DELETE ON public_entity_measures FROM vciso_app;
GRANT SELECT ON public_entity_measures TO vciso_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public_entity_measures TO vciso_system;

CREATE TABLE organization_public_measure_checks (
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    measure_id      UUID NOT NULL REFERENCES public_entity_measures(id) ON DELETE CASCADE,
    status          VARCHAR(20) NOT NULL DEFAULT 'NOT_ASSESSED'
                    CHECK (status IN ('NOT_ASSESSED', 'MET', 'PARTIAL', 'NOT_MET')),
    notes           TEXT,
    assessed_by     UUID REFERENCES users(id) ON DELETE SET NULL,
    assessed_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, measure_id)
);

ALTER TABLE organization_public_measure_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_public_measure_checks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON organization_public_measure_checks
    USING (organization_id = ANY (app_org_ids()))
    WITH CHECK (organization_id = ANY (app_org_ids()));
GRANT SELECT, INSERT, UPDATE, DELETE ON organization_public_measure_checks TO vciso_app;
