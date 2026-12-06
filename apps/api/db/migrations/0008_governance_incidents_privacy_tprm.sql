-- ============================================================================
-- 0008 — Fase 5: governação, incidentes, privacidade e TPRM (secções 4.4, 4.5, 4.6 e 4.9)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Governação
-- ----------------------------------------------------------------------------
-- Prazo contratual de notificação de incidentes exigido aos fornecedores (horas; NIS2 Art. 21.º, n.º 2, al. d)).
ALTER TABLE organizations ADD COLUMN vendor_notification_hours INT NOT NULL DEFAULT 12 CHECK (vendor_notification_hours BETWEEN 1 AND 72);

ALTER TABLE policy_versions ADD COLUMN change_summary TEXT;
ALTER TABLE policy_versions ADD COLUMN published_at TIMESTAMPTZ;
ALTER TABLE policy_local_addenda ADD COLUMN created_by UUID REFERENCES users(id);
ALTER TABLE policy_local_addenda ADD COLUMN published_at TIMESTAMPTZ;
ALTER TABLE policy_acknowledgments ADD COLUMN requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE INDEX idx_policy_ack_user ON policy_acknowledgments (user_id) WHERE acknowledged_at IS NULL;

ALTER TABLE management_reviews ADD COLUMN title VARCHAR(255);
ALTER TABLE management_reviews ADD COLUMN approved_at TIMESTAMPTZ;
ALTER TABLE management_reviews ADD COLUMN created_by UUID REFERENCES users(id);

ALTER TABLE training_records ADD COLUMN created_by UUID REFERENCES users(id);
CREATE INDEX idx_training_records_org ON training_records (organization_id, audience);

-- ----------------------------------------------------------------------------
-- Incidentes
-- ----------------------------------------------------------------------------
ALTER TABLE security_incidents ADD COLUMN gdpr_role VARCHAR(20) NOT NULL DEFAULT 'CONTROLLER'
    CHECK (gdpr_role IN ('CONTROLLER', 'PROCESSOR'));
ALTER TABLE security_incidents ADD COLUMN malicious_suspected BOOLEAN;
ALTER TABLE security_incidents ADD COLUMN cross_border_impact BOOLEAN;
ALTER TABLE security_incidents ADD COLUMN resolved_at TIMESTAMPTZ;
ALTER TABLE security_incidents ADD COLUMN triaged_at TIMESTAMPTZ;
CREATE INDEX idx_security_incidents_org ON security_incidents (organization_id, status);

-- Comunicações regulatórias submetidas são imutáveis e nunca removidas.
CREATE FUNCTION protect_incident_submissions() RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.submitted_at IS NOT NULL THEN
            RAISE EXCEPTION 'Comunicações regulatórias submetidas não podem ser removidas';
        END IF;
        RETURN OLD;
    END IF;
    IF OLD.submitted_at IS NOT NULL THEN
        RAISE EXCEPTION 'Comunicações regulatórias submetidas são imutáveis';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_protect_incident_submissions
BEFORE UPDATE OR DELETE ON incident_submissions
FOR EACH ROW EXECUTE FUNCTION protect_incident_submissions();

-- Notificações para os titulares de papéis na organização (e, opcionalmente, nos ascendentes): escalonamento de
-- incidentes à Holding e aviso ao DPO. A RLS de notifications só deixa inserir para o próprio utilizador, por isso
-- a função é SECURITY DEFINER e só aceita organizações do contexto do pedido.
CREATE FUNCTION app_notify_roles(p_org_id uuid, p_roles text[], p_include_ancestors boolean,
                                 p_category text, p_title text, p_link text)
RETURNS int
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_n int;
BEGIN
    IF NOT (p_org_id = ANY (app_org_ids())) THEN
        RAISE EXCEPTION 'Organização fora do contexto' USING ERRCODE = '42501';
    END IF;
    INSERT INTO notifications (user_id, organization_id, category, title, link)
    SELECT DISTINCT r.user_id, p_org_id, p_category, left(p_title, 255), p_link
      FROM user_organization_roles r
      JOIN users u ON u.id = r.user_id AND u.is_active
      JOIN organizations ro ON ro.id = r.organization_id
      JOIN organizations t ON t.id = p_org_id
     WHERE r.role = ANY (p_roles)
       AND (r.expires_at IS NULL OR r.expires_at > now())
       AND (ro.id = t.id OR (p_include_ancestors AND ro.path @> t.path) OR (r.inherit_to_children AND ro.path @> t.path))
       AND r.user_id IS DISTINCT FROM app_user_id();
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END;
$$;
GRANT SELECT ON user_organization_roles, users, organizations TO vciso_system;
GRANT INSERT ON notifications TO vciso_system;
ALTER FUNCTION app_notify_roles(uuid, text[], boolean, text, text, text) OWNER TO vciso_system;
REVOKE ALL ON FUNCTION app_notify_roles(uuid, text[], boolean, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_notify_roles(uuid, text[], boolean, text, text, text) TO vciso_app;

-- ----------------------------------------------------------------------------
-- Privacidade
-- ----------------------------------------------------------------------------
-- Respostas à triagem de AIPD (critérios do Art. 35.º, n.º 3, das diretrizes WP248 e da lista da CNPD).
ALTER TABLE processing_activities ADD COLUMN dpia_screening JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE processing_activities ADD COLUMN data_source TEXT;
CREATE INDEX idx_processing_activities_org ON processing_activities (organization_id);
ALTER TABLE dpias ADD COLUMN title VARCHAR(255);
ALTER TABLE dpias ADD COLUMN dpo_opinion_at TIMESTAMPTZ;
ALTER TABLE dpias ADD COLUMN created_by UUID REFERENCES users(id);
CREATE INDEX idx_dsr_org ON data_subject_requests (organization_id, status);

-- ----------------------------------------------------------------------------
-- Fornecedores (TPRM)
-- ----------------------------------------------------------------------------
ALTER TABLE vendors ADD COLUMN data_access_level INT NOT NULL DEFAULT 1 CHECK (data_access_level BETWEEN 1 AND 5);
ALTER TABLE vendors ADD COLUMN operational_dependency INT NOT NULL DEFAULT 1 CHECK (operational_dependency BETWEEN 1 AND 5);
ALTER TABLE vendors ADD COLUMN network_access INT NOT NULL DEFAULT 1 CHECK (network_access BETWEEN 1 AND 5);
ALTER TABLE vendors ADD COLUMN business_process_id UUID REFERENCES business_processes(id) ON DELETE SET NULL;
ALTER TABLE vendors ADD COLUMN processes_personal_data BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE vendors ADD COLUMN contact_email VARCHAR(255);
ALTER TABLE vendors ADD COLUMN owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX idx_vendors_org ON vendors (organization_id, tier);

-- Relatórios de garantia dos fornecedores (SOC 2 / certificados ISO 27001) com CUEC ligados a controlos.
CREATE TABLE vendor_assurance_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, -- Desnormalizado para RLS
    vendor_id UUID NOT NULL,
    report_type VARCHAR(30) NOT NULL CHECK (report_type IN ('SOC2_TYPE_I', 'SOC2_TYPE_II', 'ISO27001_CERTIFICATE', 'ISO27701_CERTIFICATE', 'PENTEST', 'OTHER')),
    issuer VARCHAR(255),
    period_start DATE,
    period_end DATE,
    valid_until DATE,
    opinion VARCHAR(20) CHECK (opinion IN ('UNQUALIFIED', 'QUALIFIED', 'ADVERSE', 'DISCLAIMER', 'NOT_APPLICABLE')),
    exceptions_noted TEXT,
    cuecs JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{ "description": ..., "organizationControlId": ... }]
    reviewed_by UUID REFERENCES users(id),
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (vendor_id, organization_id) REFERENCES vendors(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX idx_vendor_assurance_vendor ON vendor_assurance_reports (vendor_id);
ALTER TABLE vendor_assurance_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendor_assurance_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON vendor_assurance_reports
    USING (organization_id = ANY (app_org_ids()))
    WITH CHECK (organization_id = ANY (app_org_ids()));
CREATE POLICY group_shared_read ON vendor_assurance_reports FOR SELECT
    USING (organization_id = ANY (app_ancestor_org_ids())
           AND EXISTS (SELECT 1 FROM vendors v WHERE v.id = vendor_assurance_reports.vendor_id AND v.is_group_shared));
