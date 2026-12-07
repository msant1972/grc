-- ============================================================================
-- 0015 — DORA, capítulo IV: programa de testes de resiliência operacional digital (arts. 24.º a 27.º)
-- ============================================================================
CREATE TABLE resilience_tests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    test_type VARCHAR(40) NOT NULL CHECK (test_type IN (
        'VULNERABILITY_ASSESSMENT', 'NETWORK_SECURITY', 'GAP_ANALYSIS', 'SOURCE_CODE_REVIEW',
        'SCENARIO_BASED', 'PERFORMANCE', 'PENETRATION', 'TLPT', 'OTHER')),
    scope TEXT,
    covers_critical_function BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(20) NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
    scheduled_date DATE NOT NULL,
    executed_date DATE,
    tester_kind VARCHAR(10) NOT NULL CHECK (tester_kind IN ('INTERNAL', 'EXTERNAL')),
    tester_name VARCHAR(255),
    independent BOOLEAN NOT NULL DEFAULT TRUE,
    findings_total INT NOT NULL DEFAULT 0 CHECK (findings_total >= 0),
    findings_open INT NOT NULL DEFAULT 0 CHECK (findings_open >= 0),
    summary TEXT,
    remediation_plan TEXT,
    evidence_id UUID,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (findings_open <= findings_total),
    CHECK (status <> 'COMPLETED' OR executed_date IS NOT NULL),
    FOREIGN KEY (evidence_id, organization_id) REFERENCES evidences(id, organization_id) ON DELETE SET NULL (evidence_id)
);
CREATE INDEX idx_resilience_tests_org ON resilience_tests (organization_id, scheduled_date);

ALTER TABLE resilience_tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE resilience_tests FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON resilience_tests
    USING (organization_id = ANY (app_org_ids()))
    WITH CHECK (organization_id = ANY (app_org_ids()));
