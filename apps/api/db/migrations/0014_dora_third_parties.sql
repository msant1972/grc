-- ============================================================================
-- 0014 — DORA, capítulo V: risco associado a terceiros prestadores de serviços de TIC
--   * vendors: dados do registo de informação (art. 28.º, n.º 3): função suportada, criticidade, LEI, país,
--     localização dos dados, contrato, substituibilidade e teste da estratégia de saída;
--   * vendor_subcontractors: cadeia de subcontratação das funções críticas ou importantes (art. 30.º, n.º 2, al. a));
--   As cláusulas do art. 30.º ficam em vendors.contract_clauses_status (chaves DORA_*), como as restantes.
-- ============================================================================
ALTER TABLE vendors ADD COLUMN dora_ict_provider BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE vendors ADD COLUMN dora_service_type VARCHAR(40) CHECK (dora_service_type IS NULL OR dora_service_type IN (
    'CLOUD_IAAS', 'CLOUD_PAAS', 'CLOUD_SAAS', 'DATA_CENTRE_HOSTING', 'SOFTWARE_LICENCE', 'NETWORK_TELECOM',
    'SECURITY_SERVICES', 'PAYMENT_PROCESSING', 'DATA_ANALYTICS', 'MANAGED_SERVICES', 'OTHER'));
ALTER TABLE vendors ADD COLUMN dora_supports_critical_function BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE vendors ADD COLUMN dora_supported_function VARCHAR(255);
ALTER TABLE vendors ADD COLUMN dora_provider_lei VARCHAR(20) CHECK (dora_provider_lei IS NULL OR dora_provider_lei ~ '^[A-Z0-9]{18}[0-9]{2}$');
ALTER TABLE vendors ADD COLUMN dora_provider_country CHAR(2) CHECK (dora_provider_country IS NULL OR dora_provider_country ~ '^[A-Z]{2}$');
ALTER TABLE vendors ADD COLUMN dora_data_location VARCHAR(255);
ALTER TABLE vendors ADD COLUMN dora_contract_reference VARCHAR(100);
ALTER TABLE vendors ADD COLUMN dora_contract_start DATE;
ALTER TABLE vendors ADD COLUMN dora_contract_end DATE;
ALTER TABLE vendors ADD COLUMN dora_intragroup BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE vendors ADD COLUMN dora_substitutability VARCHAR(20) CHECK (dora_substitutability IS NULL OR dora_substitutability IN ('EASY', 'DIFFICULT', 'IMPOSSIBLE'));
ALTER TABLE vendors ADD COLUMN dora_exit_plan_tested_at DATE;
ALTER TABLE vendors ADD CONSTRAINT vendors_dora_contract_dates_check
    CHECK (dora_contract_end IS NULL OR dora_contract_start IS NULL OR dora_contract_end >= dora_contract_start);
CREATE INDEX idx_vendors_dora ON vendors (organization_id) WHERE dora_ict_provider;

CREATE TABLE vendor_subcontractors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    vendor_id UUID NOT NULL,
    name VARCHAR(255) NOT NULL,
    service_description VARCHAR(500) NOT NULL,
    country CHAR(2) CHECK (country IS NULL OR country ~ '^[A-Z]{2}$'),
    lei VARCHAR(20) CHECK (lei IS NULL OR lei ~ '^[A-Z0-9]{18}[0-9]{2}$'),
    supports_critical_function BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (vendor_id, organization_id) REFERENCES vendors(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX idx_vendor_subcontractors_vendor ON vendor_subcontractors (vendor_id);

ALTER TABLE vendor_subcontractors ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendor_subcontractors FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON vendor_subcontractors
    USING (organization_id = ANY (app_org_ids()))
    WITH CHECK (organization_id = ANY (app_org_ids()));
