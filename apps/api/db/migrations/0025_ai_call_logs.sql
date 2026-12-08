-- Registo de todas as chamadas ao LLM (OpenRouter): prompt, resposta, raciocínio, provider, latência e custo.
-- Leitura só pelo super-admin da plataforma (exceção deliberada: o conteúdo inclui texto de políticas). Os nomes
-- da empresa e da Holding são gravados no momento da chamada, para não alargar a RLS de organizations.
-- Sem chaves estrangeiras: é um registo histórico que sobrevive à remoção da empresa, do pedido ou do utilizador.
CREATE TABLE ai_call_logs (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    ai_request_id       UUID,
    kind                VARCHAR(20) NOT NULL CHECK (kind IN ('POLICY_ANALYSIS', 'POLICY_DRAFT', 'TEST')),
    organization_id     UUID,
    organization_name   VARCHAR(255),
    holding_id          UUID,
    holding_name        VARCHAR(255),
    policy_code         VARCHAR(50),
    template_code       VARCHAR(50),
    requested_by        UUID,
    requested_by_email  VARCHAR(255),
    provider            VARCHAR(200),
    model_requested     VARCHAR(200),
    model_used          VARCHAR(200),
    reasoning_enabled   BOOLEAN NOT NULL DEFAULT false,
    reasoning_effort    VARCHAR(10),
    prompt_tokens       INT,
    completion_tokens   INT,
    reasoning_tokens    INT,
    cost_usd            NUMERIC(12,6),
    latency_ms          INT,
    status              VARCHAR(5) NOT NULL CHECK (status IN ('OK', 'ERROR')),
    http_status         INT,
    error               TEXT,
    finish_reason       VARCHAR(40),
    request_messages    JSONB,
    response_text       TEXT,
    reasoning_text      TEXT
);
CREATE INDEX idx_ai_call_logs_created ON ai_call_logs (created_at DESC);
CREATE INDEX idx_ai_call_logs_org ON ai_call_logs (organization_id, created_at);

ALTER TABLE ai_call_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_call_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY super_admin_read ON ai_call_logs FOR SELECT USING (app_is_super_admin());
CREATE POLICY super_admin_insert ON ai_call_logs FOR INSERT WITH CHECK (app_is_super_admin());
GRANT SELECT, INSERT ON ai_call_logs TO vciso_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_call_logs TO vciso_system;

-- Histórico: os pedidos já concluídos entram nos custos (sem prompt, provider nem raciocínio, que não eram guardados).
-- As tabelas têm FORCE RLS: lê-se como vciso_system (BYPASSRLS), como na 0010.
SET ROLE vciso_system;
INSERT INTO ai_call_logs (created_at, ai_request_id, kind, organization_id, organization_name, holding_id, holding_name,
                          policy_code, requested_by, requested_by_email, model_requested, model_used,
                          reasoning_enabled, reasoning_effort, prompt_tokens, completion_tokens, cost_usd, latency_ms,
                          status, error, response_text)
SELECT COALESCE(r.finished_at, r.created_at), r.id, r.kind, r.organization_id, o.name,
       h.id, h.name, p.code, r.requested_by, u.email, r.model, r.model,
       r.reasoning_effort IS NOT NULL, r.reasoning_effort, r.prompt_tokens, r.completion_tokens, r.cost_usd,
       CASE WHEN r.started_at IS NOT NULL AND r.finished_at IS NOT NULL
            THEN (EXTRACT(EPOCH FROM (r.finished_at - r.started_at)) * 1000)::int END,
       CASE WHEN r.status = 'DONE' THEN 'OK' ELSE 'ERROR' END, r.error, r.result_markdown
  FROM ai_requests r
  JOIN organizations o ON o.id = r.organization_id
  LEFT JOIN organizations h ON h.parent_id IS NULL AND o.path <@ h.path
  LEFT JOIN policies p ON p.id = r.policy_id
  LEFT JOIN users u ON u.id = r.requested_by
 WHERE r.status IN ('DONE', 'FAILED');
RESET ROLE;
