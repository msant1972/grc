-- Templates de políticas (catálogo global gerido na Administração da Plataforma), ligação das políticas aos
-- requisitos dos referenciais e perfil descritivo da entidade (usado nos prompts de geração por IA).
CREATE TABLE policy_templates (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code                  VARCHAR(30) UNIQUE NOT NULL,
    domain                VARCHAR(200) NOT NULL,
    domain_order          INT NOT NULL DEFAULT 0,
    sort_order            INT NOT NULL DEFAULT 0,
    name                  VARCHAR(255) NOT NULL,
    scope_description     TEXT NOT NULL,
    covered_controls      TEXT[] NOT NULL DEFAULT '{}',
    generation_prompt     TEXT NOT NULL,
    review_cycle_months   INT NOT NULL DEFAULT 12 CHECK (review_cycle_months BETWEEN 1 AND 60),
    suggested_scope       VARCHAR(30) NOT NULL DEFAULT 'LOCAL'
        CHECK (suggested_scope IN ('MANDATORY_GROUP', 'RECOMMENDED_GROUP', 'LOCAL')),
    is_active             BOOLEAN NOT NULL DEFAULT true,
    updated_by            UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE policy_template_controls (
    template_id UUID NOT NULL REFERENCES policy_templates(id) ON DELETE CASCADE,
    control_id  UUID NOT NULL REFERENCES framework_controls(id) ON DELETE CASCADE,
    PRIMARY KEY (template_id, control_id)
);
CREATE INDEX idx_policy_template_controls_control ON policy_template_controls (control_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON policy_templates, policy_template_controls TO vciso_app, vciso_system;

ALTER TABLE policies
    ADD COLUMN template_id UUID REFERENCES policy_templates(id) ON DELETE SET NULL,
    ADD COLUMN source VARCHAR(10) NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL', 'TEMPLATE', 'UPLOAD'));

CREATE TABLE policy_controls (
    policy_id       UUID NOT NULL,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    control_id      UUID NOT NULL REFERENCES framework_controls(id) ON DELETE CASCADE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (policy_id, control_id),
    FOREIGN KEY (policy_id, organization_id) REFERENCES policies(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX idx_policy_controls_control ON policy_controls (control_id);
CREATE INDEX idx_policy_controls_org ON policy_controls (organization_id);
ALTER TABLE policy_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE policy_controls FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON policy_controls
    USING (organization_id = ANY (app_org_ids()))
    WITH CHECK (organization_id = ANY (app_org_ids()));
-- As ligações das políticas de grupo são visíveis nas descendentes (como a própria política).
CREATE POLICY group_shared_read ON policy_controls FOR SELECT
    USING (organization_id = ANY (app_ancestor_org_ids())
           AND EXISTS (SELECT 1 FROM policies p
                       WHERE p.id = policy_controls.policy_id
                         AND p.scope IN ('MANDATORY_GROUP', 'RECOMMENDED_GROUP')));
GRANT SELECT, INSERT, UPDATE, DELETE ON policy_controls TO vciso_app;

-- Perfil descritivo da entidade (tamanho, faturação, colaboradores, sistemas, cloud, cópias de segurança).
ALTER TABLE organizations ADD COLUMN profile_description TEXT CHECK (length(profile_description) <= 4000);

-- Pedidos de IA gerados a partir de um template; auto_apply cria logo a versão 1.0 em rascunho.
ALTER TABLE ai_requests
    ADD COLUMN template_id UUID REFERENCES policy_templates(id) ON DELETE SET NULL,
    ADD COLUMN auto_apply BOOLEAN NOT NULL DEFAULT false;
