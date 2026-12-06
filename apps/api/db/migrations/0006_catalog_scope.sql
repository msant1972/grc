-- ============================================================================
-- 0006 — Fase 3: catálogo multi-referencial e âmbito por entidade (secção 4.1)
--   * frameworks.short_name / description: apresentação no frontend;
--   * framework_controls.own_control: requisito instanciado diretamente em organization_controls
--     (o pivô ISO, os requisitos sem equivalente no Anexo A e os que têm obrigações próprias, ex.: prazos NIS2);
--   * organization_frameworks.scope_origin: referencial imposto (MANDATORY_GROUP) ou recomendado pela Holding;
--   * índices para o motor de cross-mapping.
-- ============================================================================

ALTER TABLE frameworks ADD COLUMN short_name VARCHAR(50);
ALTER TABLE frameworks ADD COLUMN description TEXT;

ALTER TABLE framework_controls ADD COLUMN own_control BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX idx_framework_controls_parent ON framework_controls (parent_control_id);

CREATE INDEX idx_control_mappings_target ON control_mappings (target_control_id) WHERE is_active;
CREATE INDEX idx_control_mappings_source_active ON control_mappings (source_control_id) WHERE is_active;

ALTER TABLE organization_frameworks
    ADD COLUMN scope_origin VARCHAR(30) NOT NULL DEFAULT 'LOCAL'
        CHECK (scope_origin IN ('MANDATORY_GROUP', 'RECOMMENDED_GROUP', 'LOCAL'));

CREATE INDEX idx_organization_controls_control ON organization_controls (control_id);
