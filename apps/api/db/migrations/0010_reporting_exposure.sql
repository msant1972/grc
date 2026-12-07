-- ============================================================================
-- Fase 7 — Reporting, KPIs/KRIs, histórico de cumprimento, superfície de ataque, rating e quantificação do risco
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Organização: limite de tolerância a perdas (C8) e meta de cumprimento do grupo (gráfico comparativo, 6.1.2)
-- ----------------------------------------------------------------------------
ALTER TABLE organizations ADD COLUMN loss_tolerance_eur NUMERIC(15,2) CHECK (loss_tolerance_eur IS NULL OR loss_tolerance_eur >= 0);
ALTER TABLE organizations ADD COLUMN compliance_target NUMERIC(5,2) NOT NULL DEFAULT 85
    CHECK (compliance_target BETWEEN 0 AND 100);

-- ----------------------------------------------------------------------------
-- Tarefas: data de conclusão (burn-up semanal do plano de remediação, 6.2.4)
-- ----------------------------------------------------------------------------
ALTER TABLE remediation_tasks ADD COLUMN completed_at TIMESTAMPTZ;
UPDATE remediation_tasks SET completed_at = created_at WHERE status = 'DONE';

CREATE FUNCTION remediation_task_completed() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NEW.status = 'DONE' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'DONE') THEN
        NEW.completed_at := COALESCE(NEW.completed_at, now());
    ELSIF NEW.status <> 'DONE' THEN
        NEW.completed_at := NULL;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER trg_remediation_task_completed
BEFORE INSERT OR UPDATE OF status ON remediation_tasks
FOR EACH ROW EXECUTE FUNCTION remediation_task_completed();

-- ----------------------------------------------------------------------------
-- Notificações: categoria de segurança externa
-- ----------------------------------------------------------------------------
ALTER TABLE notifications DROP CONSTRAINT notifications_category_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_category_check
    CHECK (category IN ('DEADLINE', 'INCIDENT', 'APPROVAL', 'EVIDENCE_EXPIRY', 'REPORT_READY', 'ASSIGNMENT', 'SECURITY'));
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- Superfície de ataque externa (secção 4.12)
-- ----------------------------------------------------------------------------
ALTER TABLE external_assets ADD COLUMN verification_token VARCHAR(64);
ALTER TABLE external_assets ADD COLUMN last_scan_at TIMESTAMPTZ;
ALTER TABLE external_assets ADD COLUMN last_scan_error TEXT;
ALTER TABLE external_assets ADD COLUMN notes TEXT;
ALTER TABLE external_assets ADD COLUMN created_by UUID REFERENCES users(id) ON DELETE SET NULL;
-- O UNIQUE (organization_id, vendor_id, value) não impede duplicados com vendor_id NULL.
CREATE UNIQUE INDEX uq_external_assets_value
    ON external_assets (organization_id, COALESCE(vendor_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(value));
CREATE INDEX idx_external_assets_scan ON external_assets (last_scan_at NULLS FIRST) WHERE is_active;

ALTER TABLE security_findings ADD COLUMN vendor_id UUID REFERENCES vendors(id) ON DELETE CASCADE;
-- Distingue ocorrências do mesmo controlo técnico no mesmo ativo (ex.: nome do cookie).
ALTER TABLE security_findings ADD COLUMN fingerprint VARCHAR(200) NOT NULL DEFAULT '';
ALTER TABLE security_findings ADD COLUMN status_reason TEXT;
ALTER TABLE security_findings ADD COLUMN status_changed_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE security_findings ADD COLUMN status_changed_at TIMESTAMPTZ;
ALTER TABLE security_findings ADD COLUMN connector_id UUID;
CREATE UNIQUE INDEX uq_security_findings_identity ON security_findings (
    organization_id,
    COALESCE(external_asset_id, '00000000-0000-0000-0000-000000000000'::uuid),
    source, check_code, fingerprint);
CREATE INDEX idx_security_findings_org ON security_findings (organization_id, status, severity);

-- Conectores externos de problemas (scanners, monitorização da dark web), autenticados por token Bearer.
CREATE TABLE finding_connectors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    source_code VARCHAR(50) NOT NULL CHECK (source_code ~ '^[A-Z0-9_]{2,50}$' AND source_code <> 'INTERNAL_PASSIVE'),
    default_factor VARCHAR(20) CHECK (default_factor IN ('DARK_WEB', 'DNS', 'SSL_TLS', 'NETWORK', 'WEB_APP')),
    token_hash CHAR(64) UNIQUE NOT NULL,
    token_prefix VARCHAR(16) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '365 days',
    last_received_at TIMESTAMPTZ,
    received_count INT NOT NULL DEFAULT 0,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, source_code)
);
ALTER TABLE finding_connectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE finding_connectors FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON finding_connectors
    USING (organization_id = ANY (app_org_ids()))
    WITH CHECK (organization_id = ANY (app_org_ids()));
ALTER TABLE security_findings ADD CONSTRAINT fk_security_findings_connector
    FOREIGN KEY (connector_id) REFERENCES finding_connectors(id) ON DELETE SET NULL;

-- ----------------------------------------------------------------------------
-- Quantificação financeira do risco (secção 4.3)
-- ----------------------------------------------------------------------------
ALTER TABLE risk_quantifications ADD COLUMN title VARCHAR(255);
UPDATE risk_quantifications SET title = scenario WHERE title IS NULL;
ALTER TABLE risk_quantifications ALTER COLUMN title SET NOT NULL;
ALTER TABLE risk_quantifications ADD COLUMN simulation JSONB; -- iterações, semente, histograma, decomposição
ALTER TABLE risk_quantifications ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE risk_quantifications ADD CONSTRAINT chk_risk_quant_scenario
    CHECK (scenario IN ('RANSOMWARE', 'PROCESS_OUTAGE', 'DATA_BREACH', 'OTHER'));
ALTER TABLE risk_quantifications ADD CONSTRAINT chk_risk_quant_order
    CHECK (loss_min_eur IS NULL OR (loss_min_eur <= loss_likely_eur AND loss_likely_eur <= loss_max_eur));
CREATE INDEX idx_risk_quant_org ON risk_quantifications (organization_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- Histórico de cumprimento: o UNIQUE com domain NULL não deduplica a linha global do referencial.
-- ----------------------------------------------------------------------------
CREATE UNIQUE INDEX uq_compliance_snapshots_day
    ON compliance_snapshots (organization_id, framework_id, COALESCE(domain, ''), snapshot_date);

-- ----------------------------------------------------------------------------
-- KPIs/KRIs: descrição e estado; catálogo da plataforma (organization_id NULL)
-- ----------------------------------------------------------------------------
ALTER TABLE kpi_definitions ADD COLUMN description TEXT;
ALTER TABLE kpi_definitions ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE kpi_definitions ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE UNIQUE INDEX uq_kpi_definitions_platform ON kpi_definitions (code) WHERE organization_id IS NULL;
CREATE INDEX idx_kpi_measurements_org ON kpi_measurements (organization_id, kpi_id, measured_on DESC);

-- A tabela tem FORCE RLS: o catálogo é inserido como vciso_system (BYPASSRLS).
SET ROLE vciso_system;
INSERT INTO kpi_definitions (organization_id, code, name, kind, query_key, unit, green_threshold, red_threshold, higher_is_better, description) VALUES
 (NULL, 'POSTURE_SCORE', 'Pontuação de postura', 'KPI', 'POSTURE_SCORE', 'score10', 7, 4, TRUE,
  'Combinação do cumprimento (50%), do rating externo (30%) e da exposição a riscos acima do apetite (20%).'),
 (NULL, 'COMPLIANCE_OVERALL', 'Cumprimento global', 'KPI', 'COMPLIANCE_OVERALL', 'percent', 80, 40, TRUE,
  'Média ponderada (pelo n.º de controlos) da pontuação dos referenciais em âmbito.'),
 (NULL, 'CONTROLS_IMPLEMENTED_PCT', '% de controlos implementados', 'KPI', 'CONTROLS_IMPLEMENTED_PCT', 'percent', 80, 40, TRUE,
  'Controlos aplicáveis no estado IMPLEMENTED com evidência válida.'),
 (NULL, 'EVIDENCE_VALID_PCT', '% de evidências válidas', 'KPI', 'EVIDENCE_VALID_PCT', 'percent', 90, 70, TRUE,
  'Evidências válidas ou a expirar face ao total não rejeitado.'),
 (NULL, 'EXTERNAL_RATING', 'Rating de segurança externa', 'KPI', 'EXTERNAL_RATING', 'rating', 700, 400, TRUE,
  'Rating 0–850 calculado a partir dos problemas externos em aberto.'),
 (NULL, 'INCIDENT_MTTR_HOURS', 'Tempo médio de resolução de incidentes', 'KPI', 'INCIDENT_MTTR_HOURS', 'hours', 24, 72, FALSE,
  'Média das horas entre a tomada de conhecimento e a resolução (últimos 12 meses).'),
 (NULL, 'REGULATORY_DEADLINES_MET_PCT', 'Prazos NIS2/RGPD cumpridos', 'KPI', 'REGULATORY_DEADLINES_MET_PCT', 'percent', 100, 90, TRUE,
  'Comunicações submetidas dentro do prazo (últimos 12 meses).'),
 (NULL, 'RISKS_ABOVE_APPETITE', 'Riscos acima do apetite', 'KRI', 'RISKS_ABOVE_APPETITE', 'count', 0, 5, FALSE,
  'Riscos em aberto cujo nível atual excede o limite de apetite.'),
 (NULL, 'CRITICAL_VENDORS_ASSESSED_PCT', '% de fornecedores críticos avaliados', 'KPI', 'CRITICAL_VENDORS_ASSESSED_PCT', 'percent', 100, 70, TRUE,
  'Fornecedores TIER_1 ativos com avaliação concluída nos últimos 12 meses.'),
 (NULL, 'TRAINING_COMPLETION_PCT', 'Conclusão da formação', 'KPI', 'TRAINING_COMPLETION_PCT', 'percent', 90, 60, TRUE,
  'Membros ativos da entidade com formação de cibersegurança válida.'),
 (NULL, 'DSR_OVERDUE', 'Pedidos de titulares fora de prazo', 'KRI', 'DSR_OVERDUE', 'count', 0, 1, FALSE,
  'Pedidos de titulares em curso com o prazo (ou prorrogação) ultrapassado.'),
 (NULL, 'ACTIVE_EXCEPTIONS', 'Exceções ativas', 'KRI', 'ACTIVE_EXCEPTIONS', 'count', 3, 10, FALSE,
  'Exceções a controlos aprovadas e ainda não expiradas.'),
 (NULL, 'OVERDUE_NONCONFORMITIES', 'Não conformidades em atraso', 'KRI', 'OVERDUE_NONCONFORMITIES', 'count', 0, 2, FALSE,
  'Não conformidades em aberto com o prazo de correção ultrapassado.'),
 (NULL, 'OPEN_CRITICAL_FINDINGS', 'Constatações críticas em aberto', 'KRI', 'OPEN_CRITICAL_FINDINGS', 'count', 0, 3, FALSE,
  'NC maiores de auditoria em aberto e problemas externos críticos em aberto.'),
 (NULL, 'RANSOMWARE_SUSCEPTIBILITY', 'Suscetibilidade a ransomware', 'KRI', 'RANSOMWARE_SUSCEPTIBILITY', 'percent', 30, 60, FALSE,
  'Índice 0–100 a partir dos controlos mais relevantes e dos problemas externos críticos.');
RESET ROLE;

-- ----------------------------------------------------------------------------
-- Modelos e execuções de relatórios (secção 4.10)
-- ----------------------------------------------------------------------------
ALTER TABLE report_definitions ADD CONSTRAINT chk_report_definitions_template CHECK (template_code IN (
    'BOARD_QUARTERLY', 'FRAMEWORK_STATUS', 'GROUP_CONSOLIDATED', 'NIS2_ANNUAL', 'SOC2_READINESS', 'ROPA_EXPORT',
    'PRIVACY_STATUS', 'MANAGEMENT_REVIEW', 'VENDOR_RISK', 'EXTERNAL_RATING', 'RANSOMWARE_SUSCEPTIBILITY',
    'DASHBOARD_SNAPSHOT'));
-- Agendamento por periodicidade predefinida (em vez de cron livre).
ALTER TABLE report_definitions ADD CONSTRAINT chk_report_definitions_schedule
    CHECK (schedule_cron IS NULL OR schedule_cron IN ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'ANNUAL'));
ALTER TABLE report_definitions ADD COLUMN next_run_at TIMESTAMPTZ;
ALTER TABLE report_definitions ADD COLUMN last_run_at TIMESTAMPTZ;
ALTER TABLE report_definitions ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE report_definitions ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE INDEX idx_report_definitions_due ON report_definitions (next_run_at) WHERE is_active AND schedule_cron IS NOT NULL;

ALTER TABLE report_runs ADD COLUMN template_code VARCHAR(50);
ALTER TABLE report_runs ADD COLUMN output_format VARCHAR(10);
ALTER TABLE report_runs ADD COLUMN title VARCHAR(255);
ALTER TABLE report_runs ADD COLUMN recipients UUID[] NOT NULL DEFAULT '{}';

-- ----------------------------------------------------------------------------
-- Webhook de problemas externos: rota pública autenticada pelo token do conector (sem contexto RLS).
-- ----------------------------------------------------------------------------
CREATE FUNCTION app_finding_connector_resolve(p_token_hash text)
RETURNS TABLE (connector_id uuid, organization_id uuid, source_code text, default_factor text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT c.id, c.organization_id, c.source_code::text, c.default_factor::text
      FROM finding_connectors c
     WHERE c.token_hash = p_token_hash AND c.is_active AND c.expires_at > now();
$$;

-- Regista (ou atualiza) os problemas recebidos. Cada elemento: factor, severity, checkCode, title, fingerprint,
-- asset (valor de um ativo da organização), details, recommendation, controlCode (controlo ISO), resolved.
CREATE FUNCTION app_finding_connector_ingest(p_connector_id uuid, p_findings jsonb)
RETURNS TABLE (created int, updated int, resolved int)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_org uuid;
    v_source text;
    v_default text;
    f jsonb;
    v_asset uuid;
    v_control uuid;
    v_factor text;
    v_id uuid;
    v_inserted boolean;
    n_created int := 0;
    n_updated int := 0;
    n_resolved int := 0;
BEGIN
    SELECT c.organization_id, c.source_code, c.default_factor INTO v_org, v_source, v_default
      FROM finding_connectors c
     WHERE c.id = p_connector_id AND c.is_active AND c.expires_at > now();
    IF v_org IS NULL THEN
        RAISE EXCEPTION 'Conector inválido ou inativo' USING ERRCODE = '42501';
    END IF;
    IF jsonb_typeof(p_findings) <> 'array' OR jsonb_array_length(p_findings) > 500 THEN
        RAISE EXCEPTION 'Lote inválido' USING ERRCODE = '22023';
    END IF;

    FOR f IN SELECT * FROM jsonb_array_elements(p_findings) LOOP
        v_asset := NULL;
        IF f ? 'asset' THEN
            SELECT a.id INTO v_asset FROM external_assets a
             WHERE a.organization_id = v_org AND a.vendor_id IS NULL AND lower(a.value) = lower(f->>'asset');
        END IF;
        v_control := NULL;
        IF f ? 'controlCode' THEN
            SELECT fc.id INTO v_control FROM framework_controls fc JOIN frameworks fw ON fw.id = fc.framework_id
             WHERE fw.is_pivot AND fc.control_code = f->>'controlCode';
        END IF;
        v_factor := COALESCE(f->>'factor', v_default);

        IF COALESCE((f->>'resolved')::boolean, false) THEN
            UPDATE security_findings s SET status = 'RESOLVED', resolved_at = now(), last_seen_at = now(),
                   status_changed_at = now(), status_reason = 'Resolvido pelo conector'
             WHERE s.organization_id = v_org
               AND COALESCE(s.external_asset_id, '00000000-0000-0000-0000-000000000000'::uuid)
                   = COALESCE(v_asset, '00000000-0000-0000-0000-000000000000'::uuid)
               AND s.source = v_source AND s.check_code = f->>'checkCode'
               AND s.fingerprint = COALESCE(f->>'fingerprint', '') AND s.status = 'OPEN';
            IF FOUND THEN n_resolved := n_resolved + 1; END IF;
            CONTINUE;
        END IF;

        INSERT INTO security_findings (organization_id, external_asset_id, factor, severity, source, check_code,
                                       fingerprint, title, details, recommendation, control_id, connector_id)
        VALUES (v_org, v_asset, v_factor, f->>'severity', v_source, f->>'checkCode',
                COALESCE(f->>'fingerprint', ''), left(f->>'title', 255), f->'details', f->>'recommendation',
                v_control, p_connector_id)
        ON CONFLICT (organization_id, COALESCE(external_asset_id, '00000000-0000-0000-0000-000000000000'::uuid),
                     source, check_code, fingerprint)
        DO UPDATE SET severity = EXCLUDED.severity, factor = EXCLUDED.factor, title = EXCLUDED.title,
                      details = EXCLUDED.details, recommendation = EXCLUDED.recommendation,
                      control_id = COALESCE(EXCLUDED.control_id, security_findings.control_id),
                      last_seen_at = now(),
                      -- Um problema resolvido que volta a aparecer reabre; aceites e falsos positivos mantêm-se.
                      status = CASE WHEN security_findings.status = 'RESOLVED' THEN 'OPEN' ELSE security_findings.status END,
                      resolved_at = CASE WHEN security_findings.status = 'RESOLVED' THEN NULL ELSE security_findings.resolved_at END
        RETURNING id, (xmax = 0) INTO v_id, v_inserted;
        IF v_inserted THEN n_created := n_created + 1; ELSE n_updated := n_updated + 1; END IF;
    END LOOP;

    UPDATE finding_connectors SET last_received_at = now(), received_count = received_count + 1
     WHERE id = p_connector_id;
    INSERT INTO audit_logs (organization_id, user_id, action, entity_type, entity_id, payload_diff)
    VALUES (v_org, NULL, 'FINDINGS_WEBHOOK', 'finding_connectors', p_connector_id::text,
            jsonb_build_object('after', jsonb_build_object('created', n_created, 'updated', n_updated,
                                                           'resolved', n_resolved)));
    RETURN QUERY SELECT n_created, n_updated, n_resolved;
END;
$$;

GRANT SELECT, UPDATE ON finding_connectors TO vciso_system;
GRANT SELECT, INSERT, UPDATE ON security_findings TO vciso_system;
GRANT SELECT ON external_assets, framework_controls, frameworks TO vciso_system;
ALTER FUNCTION app_finding_connector_resolve(text) OWNER TO vciso_system;
ALTER FUNCTION app_finding_connector_ingest(uuid, jsonb) OWNER TO vciso_system;

SET ROLE vciso_system;
REVOKE ALL ON FUNCTION app_finding_connector_resolve(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_finding_connector_ingest(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_finding_connector_resolve(text) TO vciso_app;
GRANT EXECUTE ON FUNCTION app_finding_connector_ingest(uuid, jsonb) TO vciso_app;
RESET ROLE;
