-- Módulo AI: ligação a um LLM via OpenRouter (configuração global da plataforma) e pedidos de análise/geração
-- de políticas. A chave é guardada cifrada (AES-256-GCM, mesma chave do MFA); nunca é devolvida pela API.
CREATE TABLE platform_ai_settings (
    id                SMALLINT PRIMARY KEY CHECK (id = 1),
    enabled           BOOLEAN NOT NULL DEFAULT false,
    api_key_enc       BYTEA,
    api_key_last4     VARCHAR(4),
    model             VARCHAR(200),
    reasoning_enabled BOOLEAN NOT NULL DEFAULT false,
    reasoning_effort  VARCHAR(10) NOT NULL DEFAULT 'medium' CHECK (reasoning_effort IN ('minimal', 'low', 'medium', 'high')),
    max_output_tokens INT NOT NULL DEFAULT 8000 CHECK (max_output_tokens BETWEEN 256 AND 128000),
    temperature       NUMERIC(3,2) CHECK (temperature BETWEEN 0 AND 2),
    updated_by        UUID REFERENCES users(id),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO platform_ai_settings (id) VALUES (1);
GRANT SELECT, UPDATE ON platform_ai_settings TO vciso_app;

CREATE TABLE ai_requests (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id   UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    kind              VARCHAR(20) NOT NULL CHECK (kind IN ('POLICY_ANALYSIS', 'POLICY_DRAFT')),
    policy_id         UUID NOT NULL,
    policy_version_id UUID REFERENCES policy_versions(id) ON DELETE SET NULL,
    input             JSONB NOT NULL DEFAULT '{}'::jsonb,
    status            VARCHAR(10) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'RUNNING', 'DONE', 'FAILED')),
    result_markdown   TEXT,
    result_json       JSONB,
    model             VARCHAR(200),
    reasoning_effort  VARCHAR(10),
    prompt_tokens     INT,
    completion_tokens INT,
    cost_usd          NUMERIC(12,6),
    error             TEXT,
    applied_version_id UUID REFERENCES policy_versions(id) ON DELETE SET NULL,
    requested_by      UUID REFERENCES users(id),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at        TIMESTAMPTZ,
    finished_at       TIMESTAMPTZ,
    FOREIGN KEY (policy_id, organization_id) REFERENCES policies(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX idx_ai_requests_policy ON ai_requests (policy_id, created_at DESC);
CREATE INDEX idx_ai_requests_queue ON ai_requests (created_at) WHERE status = 'QUEUED';

ALTER TABLE ai_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ai_requests
    USING (organization_id = ANY (app_org_ids()))
    WITH CHECK (organization_id = ANY (app_org_ids()));
GRANT SELECT, INSERT, UPDATE ON ai_requests TO vciso_app;
