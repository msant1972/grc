-- ============================================================================
-- 0001 — Esquema completo (docs/vciso3.md, secção 7), com as adaptações da Fase 1:
--   * organization_id desnormalizado nas tabelas filhas (RLS simples), com FKs compostas
--     (parent_id, organization_id) que garantem que a filha pertence à mesma organização do pai;
--   * colunas de autenticação em users (bloqueio por tentativas, anti-replay TOTP).
-- A RLS, as funções de autorização e os GRANTs estão nas migrations seguintes.
-- ============================================================================
-- Extensões necessárias
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "ltree";

-- ============================================================================
-- 1. HIERARQUIA DE ORGANIZAÇÕES (HOLDING E SUB-EMPRESAS)
-- ============================================================================
CREATE TABLE organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_id UUID REFERENCES organizations(id) ON DELETE RESTRICT,
    path ltree NOT NULL, -- Ex: 'holding_root.sub_pt.sub_pt_logistica'
    name VARCHAR(255) NOT NULL,
    tax_id VARCHAR(50),
    org_type VARCHAR(30) NOT NULL CHECK (org_type IN ('HOLDING', 'SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT')),
    nis2_classification VARCHAR(30) CHECK (nis2_classification IN ('ESSENTIAL', 'IMPORTANT', 'OUT_OF_SCOPE')),
    sector VARCHAR(100),
    risk_appetite_threshold INT NOT NULL DEFAULT 9,
    regulatory_profile VARCHAR(10) NOT NULL DEFAULT 'PT' CHECK (regulatory_profile IN ('EU', 'PT')), -- Prazos de notificação por jurisdição
    cyber_officer_user_id UUID, -- Responsável de cibersegurança (FK adicionada após a tabela users)
    contact_point JSONB,        -- Ponto de contacto permanente 24/7 comunicado ao CNCS
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_organizations_path ON organizations USING GIST (path);

CREATE TABLE nis2_scoping_assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    annex VARCHAR(10) CHECK (annex IN ('ANNEX_I', 'ANNEX_II', 'NONE')),
    sector VARCHAR(100),
    subsector VARCHAR(100),
    entity_type VARCHAR(100),
    employees INT,                       -- Incluindo empresas parceiras/associadas (Rec. 2003/361/CE)
    annual_turnover_eur NUMERIC(15,2),
    balance_sheet_eur NUMERIC(15,2),
    size_independent_basis VARCHAR(100), -- Ex.: 'QTSP', 'TLD', 'DNS', 'SOLE_PROVIDER'
    result VARCHAR(30) NOT NULL CHECK (result IN ('ESSENTIAL', 'IMPORTANT', 'OUT_OF_SCOPE')),
    rationale TEXT NOT NULL,
    authority_qualification VARCHAR(30) CHECK (authority_qualification IN ('ESSENTIAL', 'IMPORTANT', 'OUT_OF_SCOPE')),
    authority_decision_at DATE,
    decided_by UUID,                     -- FK adicionada após a tabela users
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 2. UTILIZADORES E RBAC HIERÁRQUICO
-- ============================================================================
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    mfa_secret_enc BYTEA,              -- Segredo TOTP cifrado na aplicação (AES-256-GCM, chave fora da BD)
    mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE, -- Inscrição MFA obrigatória no primeiro login
    ui_theme VARCHAR(15) NOT NULL DEFAULT 'SYSTEM' CHECK (ui_theme IN ('LIGHT', 'DARK', 'SYSTEM')),
    is_super_admin BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    failed_login_count INT NOT NULL DEFAULT 0,   -- Bloqueio temporário após N tentativas falhadas
    locked_until TIMESTAMPTZ,
    mfa_last_used_step BIGINT,                   -- Último passo TOTP aceite (impede reutilização do código)
    password_changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX uq_users_email_lower ON users (lower(email));

ALTER TABLE organizations
    ADD CONSTRAINT fk_org_cyber_officer FOREIGN KEY (cyber_officer_user_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE nis2_scoping_assessments
    ADD CONSTRAINT fk_scoping_decided_by FOREIGN KEY (decided_by) REFERENCES users(id);

CREATE TABLE user_sessions ( -- Refresh tokens (rotação a cada utilização, revogáveis)
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash CHAR(64) UNIQUE NOT NULL,
    user_agent TEXT,
    ip_address INET,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    replaced_by UUID REFERENCES user_sessions(id) ON DELETE SET NULL, -- Rotação: sessão que substituiu esta
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_user_sessions_user ON user_sessions (user_id) WHERE revoked_at IS NULL;

CREATE TABLE user_organization_roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    role VARCHAR(50) NOT NULL CHECK (role IN (
        'HOLDING_ADMIN', 'HOLDING_CISO', 'HOLDING_BOARD_MEMBER', 'HOLDING_AUDITOR',
        'SUBSIDIARY_ADMIN', 'SUBSIDIARY_CISO', 'ENTITY_BOARD_MEMBER', 'CONTROL_OWNER',
        'INCIDENT_RESPONDER', 'DPO', 'ENTITY_AUDITOR')),
    inherit_to_children BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, organization_id, role)
);
CREATE INDEX idx_uor_org ON user_organization_roles (organization_id);

-- ============================================================================
-- 3. FRAMEWORKS, CONTROLOS E MAPEAMENTO CRUZADO
-- ============================================================================
CREATE TABLE frameworks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(50) UNIQUE NOT NULL, -- Ex: 'ISO27001_2022', 'NIS2', 'SOC2_TSC_2017', 'GDPR'
    name VARCHAR(255) NOT NULL,
    version VARCHAR(50) NOT NULL,
    framework_type VARCHAR(20) NOT NULL CHECK (framework_type IN ('STANDARD', 'REGULATION', 'ATTESTATION')),
    is_pivot BOOLEAN NOT NULL DEFAULT FALSE -- TRUE apenas para ISO27001_2022 (referencial pivô)
);
CREATE UNIQUE INDEX uq_frameworks_single_pivot ON frameworks (is_pivot) WHERE is_pivot;

CREATE TABLE framework_controls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    framework_id UUID NOT NULL REFERENCES frameworks(id) ON DELETE CASCADE,
    parent_control_id UUID REFERENCES framework_controls(id) ON DELETE CASCADE, -- Ex.: CC6 -> CC6.1
    control_code VARCHAR(50) NOT NULL, -- Ex: 'A.5.1', 'ART21.2.A', 'CC6.1', 'GDPR.ART33'
    domain VARCHAR(255) NOT NULL,      -- Ex: 'A.8', 'ART21', 'CC6', 'CAP_IV'
    title VARCHAR(500) NOT NULL,
    description TEXT NOT NULL,
    tsc_category VARCHAR(30) CHECK (tsc_category IN ('SECURITY', 'AVAILABILITY', 'PROCESSING_INTEGRITY', 'CONFIDENTIALITY', 'PRIVACY')), -- Só SOC 2
    regulatory_weight INT NOT NULL DEFAULT 50 CHECK (regulatory_weight BETWEEN 1 AND 100),
    sort_order INT NOT NULL DEFAULT 0,
    UNIQUE (framework_id, control_code)
);

CREATE TABLE control_mappings (
    source_control_id UUID NOT NULL REFERENCES framework_controls(id) ON DELETE CASCADE, -- Requisito (NIS2/SOC 2/RGPD)
    target_control_id UUID NOT NULL REFERENCES framework_controls(id) ON DELETE CASCADE, -- Controlo pivô (ISO 27001)
    mapping_version VARCHAR(20) NOT NULL DEFAULT '1.0',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    mapping_strength VARCHAR(20) NOT NULL CHECK (mapping_strength IN ('FULL', 'PARTIAL', 'RELATED')),
    rationale TEXT,
    PRIMARY KEY (source_control_id, target_control_id, mapping_version)
);

-- Referenciais aplicáveis a cada entidade (âmbito, objetivo e estado de certificação/atestação)
CREATE TABLE organization_frameworks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    framework_id UUID NOT NULL REFERENCES frameworks(id) ON DELETE RESTRICT,
    scope_statement TEXT,
    soc2_categories VARCHAR(30)[],     -- Categorias TSC em âmbito (SECURITY é sempre incluída)
    target_score NUMERIC(5,2) NOT NULL DEFAULT 85,
    target_date DATE,
    certification_status VARCHAR(30) NOT NULL DEFAULT 'NOT_STARTED'
        CHECK (certification_status IN ('NOT_STARTED', 'READINESS', 'AUDIT_SCHEDULED', 'CERTIFIED', 'ATTESTED', 'EXPIRED', 'NOT_APPLICABLE')),
    certified_until DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, framework_id)
);

CREATE TABLE organization_controls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    control_id UUID NOT NULL REFERENCES framework_controls(id) ON DELETE CASCADE,
    scope_origin VARCHAR(30) NOT NULL DEFAULT 'LOCAL' CHECK (scope_origin IN ('MANDATORY_GROUP', 'RECOMMENDED_GROUP', 'LOCAL')),
    is_applicable BOOLEAN NOT NULL DEFAULT TRUE,
    justification TEXT,
    implementation_status VARCHAR(30) NOT NULL DEFAULT 'NOT_STARTED'
        CHECK (implementation_status IN ('NOT_STARTED', 'IN_PROGRESS', 'IMPLEMENTED', 'NEEDS_REVIEW')),
    owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    due_date DATE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, control_id),
    UNIQUE (id, organization_id)
);

-- ============================================================================
-- 4. GAP ANALYSIS, MATURIDADE VCISO E BIA
-- ============================================================================
CREATE TABLE maturity_assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    framework_id UUID NOT NULL REFERENCES frameworks(id),
    title VARCHAR(255) NOT NULL,
    target_maturity INT NOT NULL DEFAULT 3 CHECK (target_maturity BETWEEN 1 AND 5),
    status VARCHAR(30) NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'ARCHIVED')),
    created_by UUID REFERENCES users(id),
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, organization_id)
);

CREATE TABLE assessment_responses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, -- Desnormalizado para RLS
    assessment_id UUID NOT NULL,
    control_id UUID NOT NULL REFERENCES framework_controls(id) ON DELETE CASCADE,
    current_maturity INT NOT NULL CHECK (current_maturity BETWEEN 0 AND 5),
    notes TEXT,
    UNIQUE (assessment_id, control_id),
    FOREIGN KEY (assessment_id, organization_id) REFERENCES maturity_assessments(id, organization_id) ON DELETE CASCADE
);

CREATE TABLE business_processes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    department VARCHAR(100),
    owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    mtpd_hours INT NOT NULL,
    rto_hours INT NOT NULL,
    rpo_hours INT NOT NULL,
    criticality VARCHAR(20) NOT NULL CHECK (criticality IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    impact_matrix JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 5. ATIVOS, RISCOS, REMEDIAÇÃO E DECLARAÇÃO DE APLICABILIDADE (SOA)
-- ============================================================================
CREATE TABLE assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    business_process_id UUID REFERENCES business_processes(id) ON DELETE SET NULL,
    name VARCHAR(255) NOT NULL,
    asset_type VARCHAR(50) NOT NULL,
    confidentiality INT NOT NULL DEFAULT 3 CHECK (confidentiality BETWEEN 1 AND 5),
    integrity INT NOT NULL DEFAULT 3 CHECK (integrity BETWEEN 1 AND 5),
    availability INT NOT NULL DEFAULT 3 CHECK (availability BETWEEN 1 AND 5),
    owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE risks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    asset_id UUID REFERENCES assets(id) ON DELETE SET NULL,
    title VARCHAR(255) NOT NULL,
    threat_description TEXT,
    inherent_likelihood INT NOT NULL CHECK (inherent_likelihood BETWEEN 1 AND 5),
    inherent_impact INT NOT NULL CHECK (inherent_impact BETWEEN 1 AND 5),
    residual_likelihood INT CHECK (residual_likelihood BETWEEN 1 AND 5),
    residual_impact INT CHECK (residual_impact BETWEEN 1 AND 5),
    treatment_strategy VARCHAR(30) CHECK (treatment_strategy IN ('MITIGATE', 'ACCEPT', 'TRANSFER', 'AVOID')),
    accepted_by UUID REFERENCES users(id),
    accepted_at TIMESTAMPTZ,
    holding_approved_by UUID REFERENCES users(id), -- Aceitação excecional acima do apetite do grupo
    status VARCHAR(30) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_TREATMENT', 'ACCEPTED', 'CLOSED')),
    owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, organization_id)
);

CREATE TABLE risk_control_links (
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, -- Desnormalizado para RLS
    risk_id UUID NOT NULL,
    organization_control_id UUID NOT NULL,
    PRIMARY KEY (risk_id, organization_control_id),
    FOREIGN KEY (risk_id, organization_id) REFERENCES risks(id, organization_id) ON DELETE CASCADE,
    FOREIGN KEY (organization_control_id, organization_id) REFERENCES organization_controls(id, organization_id) ON DELETE CASCADE
);

-- Exceções temporárias a controlos ou políticas (com risco associado e prazo)
CREATE TABLE control_exceptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    organization_control_id UUID REFERENCES organization_controls(id) ON DELETE CASCADE,
    policy_id UUID, -- FK adicionada após a tabela policies
    risk_id UUID REFERENCES risks(id) ON DELETE SET NULL,
    justification TEXT NOT NULL,
    compensating_controls TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'APPROVED', 'REJECTED', 'EXPIRED', 'REVOKED')),
    requested_by UUID REFERENCES users(id),
    approved_by UUID REFERENCES users(id),
    approved_at TIMESTAMPTZ,
    expires_at DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (organization_control_id IS NOT NULL OR policy_id IS NOT NULL)
);

-- Testes de controlos: desenho (ToD) e eficácia operacional (ToE), incluindo janelas SOC 2 Type II
CREATE TABLE control_tests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    organization_control_id UUID NOT NULL REFERENCES organization_controls(id) ON DELETE CASCADE,
    audit_id UUID, -- FK adicionada após a tabela audits (opcional: teste no âmbito de uma auditoria)
    test_type VARCHAR(20) NOT NULL CHECK (test_type IN ('DESIGN', 'OPERATING_EFFECTIVENESS')),
    test_procedure TEXT NOT NULL,
    control_frequency VARCHAR(20) CHECK (control_frequency IN ('CONTINUOUS', 'DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'ANNUAL', 'AD_HOC')),
    period_start DATE,
    period_end DATE,
    population_size INT,
    sample_size INT,
    exceptions_found INT NOT NULL DEFAULT 0,
    result VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (result IN ('PENDING', 'PASSED', 'PASSED_WITH_EXCEPTIONS', 'FAILED')),
    tested_by UUID REFERENCES users(id),
    tested_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE remediation_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    control_id UUID REFERENCES framework_controls(id) ON DELETE SET NULL,
    risk_id UUID REFERENCES risks(id) ON DELETE SET NULL,
    title VARCHAR(255) NOT NULL,
    action_plan TEXT NOT NULL,
    priority_score NUMERIC(5,2) NOT NULL,
    wave VARCHAR(20) NOT NULL CHECK (wave IN ('WAVE_1_30D', 'WAVE_2_90D', 'WAVE_3_180D')),
    severity VARCHAR(10) NOT NULL DEFAULT 'MEDIUM' CHECK (severity IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW')), -- Derivada do priority_score (>=75 / >=50 / >=25 / <25)
    recurrence VARCHAR(20) CHECK (recurrence IN ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL')),  -- NULL = tarefa única
    security_finding_id UUID, -- FK adicionada após a tabela security_findings
    status VARCHAR(30) NOT NULL DEFAULT 'TODO' CHECK (status IN ('TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE')),
    assignee_id UUID REFERENCES users(id) ON DELETE SET NULL,
    due_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE soa_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    version_label VARCHAR(20) NOT NULL,
    snapshot_data JSONB NOT NULL,
    approved_by UUID REFERENCES users(id),
    approved_at TIMESTAMPTZ,
    sha256_hash CHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 6. GOVERNAÇÃO E POLÍTICAS (SUPERVISÃO DA ADMINISTRAÇÃO NIS2 ART. 20)
-- ============================================================================
CREATE TABLE policies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    title VARCHAR(255) NOT NULL,
    scope VARCHAR(30) NOT NULL DEFAULT 'LOCAL' CHECK (scope IN ('MANDATORY_GROUP', 'RECOMMENDED_GROUP', 'LOCAL')),
    review_cycle_months INT NOT NULL DEFAULT 12,
    next_review_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, organization_id)
);

CREATE TABLE policy_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, -- Desnormalizado para RLS
    policy_id UUID NOT NULL,
    version_number VARCHAR(20) NOT NULL,
    content_markdown TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
        CHECK (status IN ('DRAFT', 'IN_REVIEW', 'APPROVED', 'PUBLISHED', 'ARCHIVED')),
    sha256_hash CHAR(64),
    approved_by UUID REFERENCES users(id),
    approved_at TIMESTAMPTZ,
    approval_ip INET,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (policy_id, version_number),
    UNIQUE (id, organization_id),
    FOREIGN KEY (policy_id, organization_id) REFERENCES policies(id, organization_id) ON DELETE CASCADE
);

CREATE TABLE policy_acknowledgments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    policy_version_id UUID NOT NULL REFERENCES policy_versions(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    is_board_member BOOLEAN NOT NULL DEFAULT FALSE,
    acknowledged_at TIMESTAMPTZ,
    UNIQUE (policy_version_id, organization_id, user_id)
);

CREATE TABLE policy_local_addenda (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    policy_version_id UUID NOT NULL REFERENCES policy_versions(id) ON DELETE CASCADE, -- Versão da política de grupo
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,     -- Subsidiária que acrescenta a adenda
    content_markdown TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'IN_REVIEW', 'APPROVED', 'PUBLISHED', 'ARCHIVED')),
    sha256_hash CHAR(64),
    approved_by UUID REFERENCES users(id),
    approved_at TIMESTAMPTZ,
    approval_ip INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (policy_version_id, organization_id)
);

ALTER TABLE control_exceptions
    ADD CONSTRAINT fk_exception_policy FOREIGN KEY (policy_id) REFERENCES policies(id) ON DELETE CASCADE;

-- Imutabilidade das versões aprovadas: só é permitido avançar o estado (APPROVED -> PUBLISHED -> ARCHIVED)
CREATE OR REPLACE FUNCTION protect_approved_versions()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status IN ('APPROVED', 'PUBLISHED', 'ARCHIVED') THEN
        IF TG_OP = 'DELETE' THEN
            RAISE EXCEPTION 'Versões aprovadas não podem ser removidas';
        END IF;
        IF NEW.content_markdown IS DISTINCT FROM OLD.content_markdown
           OR NEW.sha256_hash IS DISTINCT FROM OLD.sha256_hash
           OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
           OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
           OR NOT ((OLD.status = 'APPROVED' AND NEW.status IN ('APPROVED', 'PUBLISHED', 'ARCHIVED'))
                OR (OLD.status = 'PUBLISHED' AND NEW.status IN ('PUBLISHED', 'ARCHIVED'))
                OR (OLD.status = 'ARCHIVED' AND NEW.status = 'ARCHIVED')) THEN
            RAISE EXCEPTION 'Versões aprovadas são imutáveis';
        END IF;
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_protect_policy_versions
BEFORE UPDATE OR DELETE ON policy_versions
FOR EACH ROW EXECUTE FUNCTION protect_approved_versions();

CREATE TRIGGER trg_protect_policy_addenda
BEFORE UPDATE OR DELETE ON policy_local_addenda
FOR EACH ROW EXECUTE FUNCTION protect_approved_versions();

-- Formação e sensibilização (órgãos de direção: NIS2 Art. 20.º, n.º 2; colaboradores: ISO A.6.3, NIS2 Art. 21.º, n.º 2, al. g))
CREATE TABLE training_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_name VARCHAR(255) NOT NULL,
    audience VARCHAR(20) NOT NULL CHECK (audience IN ('BOARD', 'STAFF', 'PRIVILEGED_IT', 'DEVELOPERS')),
    completed_at TIMESTAMPTZ,
    valid_until DATE,
    certificate_evidence_id UUID, -- FK adicionada após a tabela evidences
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Revisão pela direção (ISO/IEC 27001:2022, 9.3) e objetivos de segurança (6.2)
CREATE TABLE management_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    review_date DATE NOT NULL,
    inputs JSONB NOT NULL,      -- Entradas 9.3.2 (estado de ações, alterações, desempenho, auditorias, riscos, oportunidades)
    decisions TEXT NOT NULL,    -- Saídas 9.3.3 (melhorias e alterações ao SGSI)
    attendees UUID[] NOT NULL,
    minutes_evidence_id UUID,   -- FK adicionada após a tabela evidences
    approved_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE security_objectives (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    kpi_code VARCHAR(50), -- Ligação à biblioteca de KPIs/KRIs do módulo reporting
    target_value NUMERIC(10,2),
    current_value NUMERIC(10,2),
    owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    due_date DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'ON_TRACK' CHECK (status IN ('ON_TRACK', 'AT_RISK', 'OFF_TRACK', 'ACHIEVED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 7. INCIDENTES NIS2 E VIOLAÇÕES DE DADOS RGPD (PRAZOS 24H / 72H / 1 MÊS)
-- ============================================================================
CREATE TABLE security_incidents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    severity VARCHAR(20) NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    significance_criteria JSONB NOT NULL DEFAULT '{}',
    is_nis2_significant BOOLEAN NOT NULL DEFAULT FALSE,
    is_personal_data_breach BOOLEAN NOT NULL DEFAULT FALSE, -- Ativa os prazos RGPD (Art. 33.º / 34.º)
    gdpr_risk_level VARCHAR(20) CHECK (gdpr_risk_level IN ('UNLIKELY', 'RISK', 'HIGH_RISK')),
    detected_at TIMESTAMPTZ NOT NULL,
    aware_at TIMESTAMPTZ,      -- Tomada de conhecimento; início da contagem dos prazos legais
    impact_ended_at TIMESTAMPTZ, -- Fim do impacto significativo (perfil PT)
    early_warning_due_at TIMESTAMPTZ,
    early_warning_submitted_at TIMESTAMPTZ,
    notification_due_at TIMESTAMPTZ,
    notification_submitted_at TIMESTAMPTZ,
    final_report_due_at TIMESTAMPTZ,
    final_report_submitted_at TIMESTAMPTZ,
    status VARCHAR(30) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CONTAINED', 'RESOLVED', 'CLOSED')),
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, organization_id)
);
-- Os campos *_due_at / *_submitted_at são cache da submissão mais recente de cada etapa NIS2;
-- a fonte de verdade de todas as comunicações regulatórias é incident_submissions.

CREATE TABLE incident_submissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_id UUID NOT NULL, -- Registos regulatórios não são apagados em cascata (FK RESTRICT abaixo)
    organization_id UUID NOT NULL REFERENCES organizations(id),
    regime VARCHAR(10) NOT NULL CHECK (regime IN ('NIS2', 'GDPR')),
    stage VARCHAR(30) NOT NULL CHECK (stage IN (
        'EARLY_WARNING', 'NOTIFICATION', 'INTERMEDIATE_REPORT', 'PROGRESS_REPORT', 'END_OF_IMPACT', 'FINAL_REPORT', -- NIS2
        'SA_NOTIFICATION', 'SA_SUPPLEMENT', 'DATA_SUBJECT_COMMUNICATION')),                                      -- RGPD
    recipient VARCHAR(100) NOT NULL, -- Ex.: 'CNCS', 'CNPD', 'TITULARES'
    due_at TIMESTAMPTZ,
    submitted_at TIMESTAMPTZ,
    submitted_by UUID REFERENCES users(id),
    payload JSONB NOT NULL,
    sha256_hash CHAR(64),
    external_reference VARCHAR(100), -- N.º atribuído pela plataforma do CNCS / CNPD
    delay_justification TEXT,        -- Obrigatória se submitted_at > due_at (RGPD Art. 33.º, n.º 1)
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (incident_id, organization_id) REFERENCES security_incidents(id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX idx_incident_submissions_due ON incident_submissions (due_at) WHERE submitted_at IS NULL;

CREATE TABLE incident_timeline_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, -- Desnormalizado para RLS
    incident_id UUID NOT NULL,
    entry_type VARCHAR(30) NOT NULL CHECK (entry_type IN ('NOTE', 'CONTAINMENT', 'IOC', 'REGULATORY_SUBMISSION', 'STATUS_CHANGE')),
    content TEXT NOT NULL,
    metadata JSONB,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (incident_id, organization_id) REFERENCES security_incidents(id, organization_id) ON DELETE CASCADE
);

-- ============================================================================
-- 8. CADEIA DE ABASTECIMENTO E FORNECEDORES (TPRM)
-- ============================================================================
CREATE TABLE vendors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    service_category VARCHAR(100) NOT NULL,
    is_group_shared BOOLEAN NOT NULL DEFAULT FALSE,
    tier VARCHAR(30) NOT NULL CHECK (tier IN ('TIER_1_CRITICAL', 'TIER_2_HIGH', 'TIER_3_STANDARD')),
    inherent_risk_score INT NOT NULL CHECK (inherent_risk_score BETWEEN 1 AND 25),
    residual_risk_score INT CHECK (residual_risk_score BETWEEN 1 AND 25),
    has_iso27001 BOOLEAN NOT NULL DEFAULT FALSE,
    has_soc2 BOOLEAN NOT NULL DEFAULT FALSE,
    contract_clauses_status JSONB NOT NULL DEFAULT '{}',
    next_review_date DATE,
    status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ONBOARDING', 'ACTIVE', 'UNDER_REVIEW', 'OFFBOARDED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, organization_id)
);

CREATE TABLE vendor_assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, -- Desnormalizado para RLS
    vendor_id UUID NOT NULL,
    questionnaire_name VARCHAR(255) NOT NULL,
    responses JSONB NOT NULL,
    calculated_score NUMERIC(5,2),
    reviewed_by UUID REFERENCES users(id),
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (vendor_id, organization_id) REFERENCES vendors(id, organization_id) ON DELETE CASCADE
);

-- ============================================================================
-- 9. COFRE DE EVIDÊNCIAS E CONECTORES AUTOMATIZADOS
-- ============================================================================
CREATE TABLE evidences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    source_type VARCHAR(20) NOT NULL DEFAULT 'MANUAL_UPLOAD' CHECK (source_type IN ('MANUAL_UPLOAD', 'API_WEBHOOK', 'SYSTEM_GENERATED')),
    file_path TEXT NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    file_size_bytes BIGINT NOT NULL,
    sha256_hash CHAR(64) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'VALID' CHECK (status IN ('VALID', 'EXPIRING_SOON', 'EXPIRED', 'REJECTED')),
    valid_from DATE NOT NULL DEFAULT CURRENT_DATE,
    valid_until DATE,
    uploaded_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, organization_id)
);

CREATE TABLE control_evidences (
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, -- Desnormalizado para RLS
    organization_control_id UUID NOT NULL,
    evidence_id UUID NOT NULL,
    PRIMARY KEY (organization_control_id, evidence_id),
    FOREIGN KEY (organization_control_id, organization_id) REFERENCES organization_controls(id, organization_id) ON DELETE CASCADE,
    FOREIGN KEY (evidence_id, organization_id) REFERENCES evidences(id, organization_id) ON DELETE CASCADE
);

CREATE TABLE evidence_collectors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    target_control_id UUID NOT NULL REFERENCES framework_controls(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    token_hash CHAR(64) UNIQUE NOT NULL,
    validity_days INT NOT NULL DEFAULT 30,
    last_received_at TIMESTAMPTZ,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '365 days', -- Rotação obrigatória do token
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE training_records
    ADD CONSTRAINT fk_training_certificate FOREIGN KEY (certificate_evidence_id) REFERENCES evidences(id) ON DELETE SET NULL;
ALTER TABLE management_reviews
    ADD CONSTRAINT fk_review_minutes FOREIGN KEY (minutes_evidence_id) REFERENCES evidences(id) ON DELETE SET NULL;

-- ============================================================================
-- 10. PRIVACIDADE E PROTEÇÃO DE DADOS (RGPD / LEI N.º 58/2019)
-- ============================================================================
CREATE TABLE processing_activities ( -- Registo das Atividades de Tratamento (RoPA, Art. 30.º)
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('CONTROLLER', 'JOINT_CONTROLLER', 'PROCESSOR')),
    purposes TEXT NOT NULL,
    lawful_basis VARCHAR(30) NOT NULL CHECK (lawful_basis IN ('CONSENT', 'CONTRACT', 'LEGAL_OBLIGATION', 'VITAL_INTERESTS', 'PUBLIC_TASK', 'LEGITIMATE_INTERESTS')),
    data_subject_categories TEXT[] NOT NULL,
    personal_data_categories TEXT[] NOT NULL,
    special_categories BOOLEAN NOT NULL DEFAULT FALSE, -- Art. 9.º / 10.º
    recipients TEXT[],
    international_transfers JSONB,  -- País, mecanismo (decisão de adequação, SCC, BCR) e TIA
    retention_period TEXT NOT NULL,
    security_measures_summary TEXT, -- Ligação aos controlos ISO via processing_activity_controls
    business_process_id UUID REFERENCES business_processes(id) ON DELETE SET NULL,
    owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    dpia_required BOOLEAN,          -- Resultado da triagem DPIA (Art. 35.º, n.º 3 e lista da CNPD)
    next_review_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, organization_id)
);

CREATE TABLE processing_activity_vendors ( -- Subcontratantes (Art. 28.º)
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, -- Desnormalizado para RLS
    processing_activity_id UUID NOT NULL,
    vendor_id UUID NOT NULL REFERENCES vendors(id) ON DELETE CASCADE, -- Pode ser um fornecedor partilhado pela Holding
    dpa_signed BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (processing_activity_id, vendor_id),
    FOREIGN KEY (processing_activity_id, organization_id) REFERENCES processing_activities(id, organization_id) ON DELETE CASCADE
);

CREATE TABLE processing_activity_controls (
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, -- Desnormalizado para RLS
    processing_activity_id UUID NOT NULL,
    organization_control_id UUID NOT NULL,
    PRIMARY KEY (processing_activity_id, organization_control_id),
    FOREIGN KEY (processing_activity_id, organization_id) REFERENCES processing_activities(id, organization_id) ON DELETE CASCADE,
    FOREIGN KEY (organization_control_id, organization_id) REFERENCES organization_controls(id, organization_id) ON DELETE CASCADE
);

CREATE TABLE dpias ( -- Avaliações de Impacto sobre a Proteção de Dados (Art. 35.º)
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    processing_activity_id UUID NOT NULL REFERENCES processing_activities(id) ON DELETE CASCADE,
    necessity_assessment TEXT NOT NULL,
    risks_to_rights JSONB NOT NULL,     -- Riscos para os direitos e liberdades (probabilidade x gravidade)
    mitigation_measures TEXT NOT NULL,
    residual_risk VARCHAR(20) NOT NULL CHECK (residual_risk IN ('LOW', 'MEDIUM', 'HIGH')),
    dpo_opinion TEXT,                   -- Parecer do EPD (Art. 35.º, n.º 2)
    prior_consultation_required BOOLEAN NOT NULL DEFAULT FALSE, -- Art. 36.º: risco residual elevado
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'IN_REVIEW', 'APPROVED', 'REQUIRES_REVIEW')),
    approved_by UUID REFERENCES users(id),
    approved_at TIMESTAMPTZ,
    next_review_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE data_subject_requests ( -- Pedidos de titulares (Art. 15.º a 22.º; prazo Art. 12.º, n.º 3)
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    request_type VARCHAR(30) NOT NULL CHECK (request_type IN ('ACCESS', 'RECTIFICATION', 'ERASURE', 'RESTRICTION', 'PORTABILITY', 'OBJECTION', 'AUTOMATED_DECISION')),
    requester_reference VARCHAR(255) NOT NULL, -- Referência pseudonimizada; dados de identificação ficam cifrados
    requester_details_enc BYTEA,
    received_at TIMESTAMPTZ NOT NULL,
    identity_verified_at TIMESTAMPTZ,
    due_at TIMESTAMPTZ NOT NULL,       -- received_at + 1 mês
    extended_due_at TIMESTAMPTZ,       -- Prorrogação até mais 2 meses, com fundamentação comunicada ao titular
    extension_reason TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('RECEIVED', 'VERIFYING', 'IN_PROGRESS', 'COMPLETED', 'REJECTED')),
    response_summary TEXT,
    assignee_id UUID REFERENCES users(id) ON DELETE SET NULL,
    closed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 11. AUDITORIAS, ATESTAÇÕES, NÃO CONFORMIDADES E TRILHO IMUTÁVEL
-- ============================================================================
CREATE TABLE audits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    audit_type VARCHAR(30) NOT NULL CHECK (audit_type IN ('INTERNAL_GROUP', 'INTERNAL_LOCAL', 'EXTERNAL_CERTIFICATION', 'SOC2_TYPE_I', 'SOC2_TYPE_II', 'REGULATORY_INSPECTION')),
    framework_id UUID NOT NULL REFERENCES frameworks(id),
    lead_auditor_id UUID REFERENCES users(id),
    audit_firm VARCHAR(255),
    scheduled_date DATE NOT NULL,
    period_start DATE, -- SOC 2 Type II: início da janela de observação (Type I: data de referência)
    period_end DATE,
    opinion VARCHAR(20) CHECK (opinion IN ('UNQUALIFIED', 'QUALIFIED', 'ADVERSE', 'DISCLAIMER')), -- Opinião SOC 2
    status VARCHAR(20) NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED', 'IN_PROGRESS', 'COMPLETED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (audit_type <> 'SOC2_TYPE_II' OR (period_start IS NOT NULL AND period_end > period_start)),
    UNIQUE (id, organization_id)
);

ALTER TABLE control_tests
    ADD CONSTRAINT fk_control_test_audit FOREIGN KEY (audit_id) REFERENCES audits(id) ON DELETE SET NULL;

CREATE TABLE audit_requests ( -- Lista de pedidos do auditor (PBC) com ligação às evidências
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, -- Desnormalizado para RLS
    audit_id UUID NOT NULL,
    organization_control_id UUID REFERENCES organization_controls(id) ON DELETE SET NULL,
    description TEXT NOT NULL,
    assignee_id UUID REFERENCES users(id) ON DELETE SET NULL,
    due_date DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SUBMITTED', 'ACCEPTED', 'RETURNED')),
    evidence_ids UUID[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (audit_id, organization_id) REFERENCES audits(id, organization_id) ON DELETE CASCADE
);

CREATE TABLE audit_findings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, -- Desnormalizado para RLS
    audit_id UUID NOT NULL,
    control_id UUID REFERENCES framework_controls(id) ON DELETE SET NULL,
    finding_type VARCHAR(30) NOT NULL CHECK (finding_type IN ('MAJOR_NC', 'MINOR_NC', 'OBSERVATION', 'OFI')),
    description TEXT NOT NULL,
    root_cause TEXT,
    corrective_action TEXT,
    owner_user_id UUID REFERENCES users(id),
    due_date DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CAPA_SUBMITTED', 'VERIFIED_CLOSED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (audit_id, organization_id) REFERENCES audits(id, organization_id) ON DELETE CASCADE
);

CREATE TABLE audit_logs (
    id BIGSERIAL PRIMARY KEY,
    organization_id UUID, -- Sem FK: um ON DELETE SET NULL geraria um UPDATE bloqueado pelo trigger de imutabilidade
    user_id UUID,         -- Sem FK, pelo mesmo motivo; o id mantém-se após a remoção do utilizador
    action VARCHAR(50) NOT NULL,
    entity_type VARCHAR(100) NOT NULL,
    entity_id VARCHAR(100) NOT NULL,
    payload_diff JSONB,
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_audit_logs_org_date ON audit_logs (organization_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_modification()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION '% is strictly append-only; UPDATE, DELETE and TRUNCATE are forbidden', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_immutable_audit_logs
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER trg_immutable_audit_logs_truncate -- Os triggers por linha não cobrem TRUNCATE
BEFORE TRUNCATE ON audit_logs
FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER trg_immutable_soa_snapshots -- Snapshots da SoA são congelados após emissão
BEFORE UPDATE OR DELETE ON soa_snapshots
FOR EACH ROW EXECUTE FUNCTION prevent_modification();

-- ============================================================================
-- 12. SUPERFÍCIE DE ATAQUE EXTERNA, RATING E QUANTIFICAÇÃO FINANCEIRA
-- ============================================================================
CREATE TABLE external_assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    vendor_id UUID REFERENCES vendors(id) ON DELETE CASCADE, -- Preenchido quando o ativo é de um fornecedor
    asset_type VARCHAR(20) NOT NULL CHECK (asset_type IN ('DOMAIN', 'SUBDOMAIN', 'IP', 'WEB_APP')),
    value VARCHAR(255) NOT NULL,
    ownership_verified_at TIMESTAMPTZ,     -- Prova por registo DNS TXT
    active_scan_authorized BOOLEAN NOT NULL DEFAULT FALSE,
    authorization_evidence_id UUID REFERENCES evidences(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, vendor_id, value)
);

CREATE TABLE security_findings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    external_asset_id UUID REFERENCES external_assets(id) ON DELETE CASCADE,
    factor VARCHAR(20) NOT NULL CHECK (factor IN ('DARK_WEB', 'DNS', 'SSL_TLS', 'NETWORK', 'WEB_APP')),
    severity VARCHAR(15) NOT NULL CHECK (severity IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL')),
    source VARCHAR(50) NOT NULL,           -- 'INTERNAL_PASSIVE' ou nome do conector
    check_code VARCHAR(100) NOT NULL,      -- Ex.: 'DMARC_MISSING', 'TLS_CERT_EXPIRED'
    title VARCHAR(255) NOT NULL,
    details JSONB,
    recommendation TEXT,
    control_id UUID REFERENCES framework_controls(id) ON DELETE SET NULL, -- Controlo ISO associado
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ACCEPTED', 'RESOLVED', 'FALSE_POSITIVE')),
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);
CREATE INDEX idx_security_findings_open ON security_findings (organization_id, factor, severity) WHERE status = 'OPEN';

ALTER TABLE remediation_tasks
    ADD CONSTRAINT fk_task_finding FOREIGN KEY (security_finding_id) REFERENCES security_findings(id) ON DELETE SET NULL;

CREATE TABLE security_ratings ( -- Histórico diário por fator (factor = 'OVERALL' para o global)
    id BIGSERIAL PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    vendor_id UUID REFERENCES vendors(id) ON DELETE CASCADE,
    factor VARCHAR(20) NOT NULL CHECK (factor IN ('OVERALL', 'DARK_WEB', 'DNS', 'SSL_TLS', 'NETWORK', 'WEB_APP')),
    rating_date DATE NOT NULL,
    score INT NOT NULL CHECK (score BETWEEN 0 AND 850),
    grade CHAR(1) NOT NULL CHECK (grade IN ('A', 'B', 'C', 'D', 'E')),
    open_findings INT NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uq_security_ratings ON security_ratings (organization_id, COALESCE(vendor_id, '00000000-0000-0000-0000-000000000000'::uuid), factor, rating_date);

CREATE TABLE risk_quantifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    risk_id UUID REFERENCES risks(id) ON DELETE CASCADE,
    scenario VARCHAR(50) NOT NULL,         -- Ex.: 'RANSOMWARE', 'PROCESS_OUTAGE', 'DATA_BREACH'
    business_process_id UUID REFERENCES business_processes(id) ON DELETE SET NULL,
    assumptions JSONB NOT NULL,            -- Volume de negócios, % receita dependente, custos mín./prov./máx.
    loss_min_eur NUMERIC(15,2),
    loss_likely_eur NUMERIC(15,2),
    loss_max_eur NUMERIC(15,2),
    loss_p10_eur NUMERIC(15,2),
    loss_p50_eur NUMERIC(15,2),
    loss_p90_eur NUMERIC(15,2),
    daily_revenue_loss_eur NUMERIC(15,2),
    reputational_loss_eur NUMERIC(15,2),
    regulatory_fine_cap_eur NUMERIC(15,2), -- Teto informativo, não somado
    ransomware_susceptibility NUMERIC(5,2) CHECK (ransomware_susceptibility BETWEEN 0 AND 100),
    calculated_at TIMESTAMPTZ,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE industry_benchmarks ( -- Catálogo global, apenas fontes publicadas e identificadas
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sector VARCHAR(100) NOT NULL,
    metric VARCHAR(50) NOT NULL CHECK (metric IN ('RANSOMWARE_SUSCEPTIBILITY', 'SECURITY_RATING', 'COMPLIANCE_SCORE')),
    value NUMERIC(10,2) NOT NULL,
    source_name VARCHAR(255) NOT NULL,
    source_year INT NOT NULL,
    UNIQUE (sector, metric, source_year)
);

-- ============================================================================
-- 13. REPORTING, HISTÓRICO DE CUMPRIMENTO E NOTIFICAÇÕES
-- ============================================================================
CREATE TABLE compliance_snapshots ( -- Fotografia diária (worker) que alimenta tendências e heatmaps
    id BIGSERIAL PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    framework_id UUID NOT NULL REFERENCES frameworks(id) ON DELETE CASCADE,
    domain VARCHAR(255),            -- NULL = pontuação global do referencial
    snapshot_date DATE NOT NULL,
    score NUMERIC(5,2) NOT NULL,
    controls_total INT NOT NULL,
    controls_implemented INT NOT NULL,
    controls_in_progress INT NOT NULL,
    controls_needs_review INT NOT NULL,
    controls_not_started INT NOT NULL,
    controls_not_applicable INT NOT NULL,
    mapping_version VARCHAR(20),
    UNIQUE (organization_id, framework_id, domain, snapshot_date)
);
CREATE INDEX idx_compliance_snapshots_lookup ON compliance_snapshots (framework_id, snapshot_date, organization_id);

CREATE TABLE kpi_definitions ( -- Biblioteca de KPIs/KRIs (catálogo global + personalizados por organização)
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE, -- NULL = catálogo da plataforma
    code VARCHAR(50) NOT NULL,
    name VARCHAR(255) NOT NULL,
    kind VARCHAR(5) NOT NULL CHECK (kind IN ('KPI', 'KRI')),
    query_key VARCHAR(100) NOT NULL, -- Métrica calculada no backend (sem SQL livre)
    unit VARCHAR(20) NOT NULL,
    green_threshold NUMERIC(10,2),
    red_threshold NUMERIC(10,2),
    higher_is_better BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (organization_id, code)
);

CREATE TABLE kpi_measurements (
    id BIGSERIAL PRIMARY KEY,
    kpi_id UUID NOT NULL REFERENCES kpi_definitions(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    measured_on DATE NOT NULL,
    value NUMERIC(12,2) NOT NULL,
    UNIQUE (kpi_id, organization_id, measured_on)
);

CREATE TABLE report_definitions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    template_code VARCHAR(50) NOT NULL, -- Ex.: 'BOARD_QUARTERLY', 'FRAMEWORK_STATUS', 'NIS2_ANNUAL', 'ROPA_EXPORT', 'DASHBOARD_SNAPSHOT'
    name VARCHAR(255) NOT NULL,
    parameters JSONB NOT NULL DEFAULT '{}', -- Referenciais, entidades, período, secções
    output_format VARCHAR(10) NOT NULL DEFAULT 'PDF' CHECK (output_format IN ('PDF', 'XLSX', 'CSV', 'PPTX', 'JSON')),
    schedule_cron VARCHAR(50),               -- Agendamento pg-boss (NULL = apenas a pedido)
    recipients UUID[] NOT NULL DEFAULT '{}', -- Utilizadores da plataforma (o envio respeita o RBAC de cada um)
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE report_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_definition_id UUID REFERENCES report_definitions(id) ON DELETE SET NULL,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED')),
    file_path TEXT,
    sha256_hash CHAR(64),
    data_as_of TIMESTAMPTZ,
    requested_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

CREATE TABLE notifications (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
    category VARCHAR(30) NOT NULL CHECK (category IN ('DEADLINE', 'INCIDENT', 'APPROVAL', 'EVIDENCE_EXPIRY', 'REPORT_READY', 'ASSIGNMENT')),
    title VARCHAR(255) NOT NULL,
    link VARCHAR(500),
    channel VARCHAR(10) NOT NULL DEFAULT 'IN_APP' CHECK (channel IN ('IN_APP', 'EMAIL')),
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

