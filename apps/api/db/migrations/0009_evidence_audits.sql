-- ============================================================================
-- 0009 — Fase 6: cofre de evidências, testes de controlos, auditorias, PBC e pacote de auditoria (4.7 e 4.8)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Evidências
-- ----------------------------------------------------------------------------
ALTER TABLE evidences ADD COLUMN description TEXT;
ALTER TABLE evidences ADD COLUMN original_filename VARCHAR(255);
ALTER TABLE evidences ADD COLUMN collector_id UUID REFERENCES evidence_collectors(id) ON DELETE SET NULL;
ALTER TABLE evidences ADD COLUMN rejection_reason TEXT;
ALTER TABLE evidences ADD COLUMN status_changed_at TIMESTAMPTZ;
CREATE INDEX idx_evidences_org ON evidences (organization_id, status, created_at DESC);
CREATE INDEX idx_evidences_valid_until ON evidences (valid_until) WHERE status IN ('VALID', 'EXPIRING_SOON');
CREATE INDEX idx_control_evidences_evidence ON control_evidences (evidence_id);

ALTER TABLE evidence_collectors ADD COLUMN created_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE evidence_collectors ADD COLUMN token_prefix VARCHAR(12);
ALTER TABLE evidence_collectors ADD COLUMN received_count INT NOT NULL DEFAULT 0;
CREATE INDEX idx_evidence_collectors_org ON evidence_collectors (organization_id);

-- Frequência de execução do controlo (base das janelas SOC 2 Type II e da dimensão das amostras).
ALTER TABLE organization_controls ADD COLUMN control_frequency VARCHAR(20)
    CHECK (control_frequency IN ('CONTINUOUS', 'DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'ANNUAL', 'AD_HOC'));

-- ----------------------------------------------------------------------------
-- Auditorias, PBC, constatações e testes
-- ----------------------------------------------------------------------------
ALTER TABLE audits ADD COLUMN scope TEXT;
ALTER TABLE audits ADD COLUMN created_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE audits ADD COLUMN completed_at TIMESTAMPTZ;
ALTER TABLE audits ADD COLUMN conclusion TEXT;
CREATE INDEX idx_audits_org ON audits (organization_id, scheduled_date DESC);

ALTER TABLE audit_requests ADD COLUMN submitted_at TIMESTAMPTZ;
ALTER TABLE audit_requests ADD COLUMN submitted_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE audit_requests ADD COLUMN submission_note TEXT;
ALTER TABLE audit_requests ADD COLUMN reviewed_at TIMESTAMPTZ;
ALTER TABLE audit_requests ADD COLUMN reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE audit_requests ADD COLUMN review_comment TEXT;
CREATE INDEX idx_audit_requests_audit ON audit_requests (audit_id, status);
CREATE INDEX idx_audit_requests_assignee ON audit_requests (assignee_id) WHERE status IN ('OPEN', 'RETURNED');

ALTER TABLE audit_findings ADD COLUMN organization_control_id UUID REFERENCES organization_controls(id) ON DELETE SET NULL;
ALTER TABLE audit_findings ADD COLUMN capa_submitted_at TIMESTAMPTZ;
ALTER TABLE audit_findings ADD COLUMN verified_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE audit_findings ADD COLUMN verified_at TIMESTAMPTZ;
ALTER TABLE audit_findings ADD COLUMN verification_notes TEXT;
ALTER TABLE audit_findings ADD COLUMN created_by UUID REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX idx_audit_findings_audit ON audit_findings (audit_id, status);

-- Correção do esquema original: 'OPERATING_EFFECTIVENESS' (23 caracteres) não cabia em VARCHAR(20).
ALTER TABLE control_tests ALTER COLUMN test_type TYPE VARCHAR(30);
ALTER TABLE control_tests ADD COLUMN sample_evidence_ids UUID[] NOT NULL DEFAULT '{}';
ALTER TABLE control_tests ADD COLUMN exceptions_description TEXT;
ALTER TABLE control_tests ADD COLUMN conclusion TEXT;
ALTER TABLE control_tests ADD COLUMN created_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE control_tests ADD CONSTRAINT chk_control_tests_sample
    CHECK (sample_size IS NULL OR population_size IS NULL OR sample_size <= population_size);
ALTER TABLE control_tests ADD CONSTRAINT chk_control_tests_exceptions
    CHECK (exceptions_found >= 0 AND (sample_size IS NULL OR exceptions_found <= sample_size));
ALTER TABLE control_tests ADD CONSTRAINT chk_control_tests_period
    CHECK (period_end IS NULL OR period_start IS NULL OR period_end >= period_start);
CREATE INDEX idx_control_tests_org ON control_tests (organization_id, organization_control_id, tested_at DESC);

-- ----------------------------------------------------------------------------
-- Execuções de relatórios (pacote de auditoria gerado pelo worker)
-- ----------------------------------------------------------------------------
ALTER TABLE report_runs ADD COLUMN report_type VARCHAR(30) NOT NULL DEFAULT 'REPORT'
    CHECK (report_type IN ('REPORT', 'AUDIT_PACK'));
ALTER TABLE report_runs ADD COLUMN parameters JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE report_runs ADD COLUMN file_size_bytes BIGINT;
ALTER TABLE report_runs ADD COLUMN started_at TIMESTAMPTZ;
ALTER TABLE report_runs ADD COLUMN error TEXT;
CREATE INDEX idx_report_runs_org ON report_runs (organization_id, created_at DESC);
CREATE INDEX idx_report_runs_queued ON report_runs (created_at) WHERE status = 'QUEUED';

-- ----------------------------------------------------------------------------
-- Webhook de recolha automática: a rota é pública (autenticada pelo token do coletor), logo sem contexto RLS.
-- Duas funções SECURITY DEFINER estreitas: resolver o token (só coletores ativos e não expirados, cujo controlo
-- de destino está no âmbito da organização) e registar a evidência recebida.
-- ----------------------------------------------------------------------------
CREATE FUNCTION app_collector_resolve(p_token_hash text)
RETURNS TABLE (collector_id uuid, organization_id uuid, organization_control_id uuid, validity_days int, name text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT c.id, c.organization_id, oc.id, c.validity_days, c.name::text
      FROM evidence_collectors c
      JOIN organization_controls oc ON oc.organization_id = c.organization_id AND oc.control_id = c.target_control_id
     WHERE c.token_hash = p_token_hash
       AND c.is_active
       AND c.expires_at > now();
$$;

CREATE FUNCTION app_collector_ingest(p_collector_id uuid, p_title text, p_file_path text, p_mime text,
                                     p_size bigint, p_sha256 text, p_original_filename text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_org uuid;
    v_oc uuid;
    v_days int;
    v_id uuid;
BEGIN
    SELECT c.organization_id, oc.id, c.validity_days INTO v_org, v_oc, v_days
      FROM evidence_collectors c
      JOIN organization_controls oc ON oc.organization_id = c.organization_id AND oc.control_id = c.target_control_id
     WHERE c.id = p_collector_id AND c.is_active AND c.expires_at > now();
    IF v_org IS NULL THEN
        RAISE EXCEPTION 'Coletor inválido ou inativo' USING ERRCODE = '42501';
    END IF;
    -- O ficheiro tem de estar na pasta da organização do coletor.
    IF position('/' || v_org::text || '/' IN p_file_path) = 0 THEN
        RAISE EXCEPTION 'Caminho fora da pasta da organização' USING ERRCODE = '42501';
    END IF;
    INSERT INTO evidences (organization_id, title, source_type, file_path, mime_type, file_size_bytes, sha256_hash,
                           valid_from, valid_until, collector_id, original_filename)
    VALUES (v_org, left(p_title, 255), 'API_WEBHOOK', p_file_path, p_mime, p_size, p_sha256,
            current_date, current_date + v_days, p_collector_id, left(p_original_filename, 255))
    RETURNING id INTO v_id;
    INSERT INTO control_evidences (organization_id, organization_control_id, evidence_id) VALUES (v_org, v_oc, v_id);
    UPDATE evidence_collectors SET last_received_at = now(), received_count = received_count + 1
     WHERE id = p_collector_id;
    INSERT INTO audit_logs (organization_id, user_id, action, entity_type, entity_id, payload_diff)
    VALUES (v_org, NULL, 'EVIDENCE_WEBHOOK', 'evidences', v_id::text,
            jsonb_build_object('after', jsonb_build_object('collectorId', p_collector_id, 'sha256', p_sha256,
                                                           'size', p_size, 'title', left(p_title, 255))));
    RETURN v_id;
END;
$$;

GRANT SELECT, UPDATE ON evidence_collectors TO vciso_system;
GRANT SELECT ON organization_controls TO vciso_system;
GRANT INSERT ON evidences, control_evidences, audit_logs TO vciso_system;
ALTER FUNCTION app_collector_resolve(text) OWNER TO vciso_system;
ALTER FUNCTION app_collector_ingest(uuid, text, text, text, bigint, text, text) OWNER TO vciso_system;

-- Notificação a utilizadores concretos (responsável de um pedido PBC, dono de uma constatação, requerente de um
-- pacote). Só para utilizadores com papel ativo na organização ou num ascendente, e só em organizações do contexto.
CREATE FUNCTION app_notify_users(p_org_id uuid, p_users uuid[], p_category text, p_title text, p_link text)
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
    SELECT u.id, p_org_id, p_category, left(p_title, 255), p_link
      FROM users u
     WHERE u.id = ANY (p_users)
       AND u.is_active
       AND u.id IS DISTINCT FROM app_user_id()
       AND EXISTS (SELECT 1
                     FROM user_organization_roles r
                     JOIN organizations ro ON ro.id = r.organization_id
                     JOIN organizations t ON t.id = p_org_id
                    WHERE r.user_id = u.id
                      AND (r.expires_at IS NULL OR r.expires_at > now())
                      AND ro.path @> t.path);
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END;
$$;
ALTER FUNCTION app_notify_users(uuid, uuid[], text, text, text) OWNER TO vciso_system;

-- ----------------------------------------------------------------------------
-- Correção: nas migrations anteriores o REVOKE/GRANT das funções SECURITY DEFINER corria depois de a função passar
-- para o dono vciso_system, pelo que não tinha efeito e as funções ficavam executáveis por PUBLIC. Só o dono pode
-- alterar o ACL, por isso o bloco corre com SET ROLE.
-- ----------------------------------------------------------------------------
SET ROLE vciso_system;
REVOKE ALL ON FUNCTION auth_org_context(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_accessible_orgs(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_notify_roles(uuid, text[], boolean, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION nis2_group_figures(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_collector_resolve(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_collector_ingest(uuid, text, text, text, bigint, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_notify_users(uuid, uuid[], text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_org_context(uuid, uuid) TO vciso_app;
GRANT EXECUTE ON FUNCTION auth_accessible_orgs(uuid) TO vciso_app;
GRANT EXECUTE ON FUNCTION app_notify_roles(uuid, text[], boolean, text, text, text) TO vciso_app;
GRANT EXECUTE ON FUNCTION nis2_group_figures(uuid) TO vciso_app;
GRANT EXECUTE ON FUNCTION app_collector_resolve(text) TO vciso_app;
GRANT EXECUTE ON FUNCTION app_collector_ingest(uuid, text, text, text, bigint, text, text) TO vciso_app;
GRANT EXECUTE ON FUNCTION app_notify_users(uuid, uuid[], text, text, text) TO vciso_app;
RESET ROLE;
