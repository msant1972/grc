-- ============================================================================
-- 0007 — Fase 4: enquadramento NIS2, diagnóstico vCISO, BIA, riscos, exceções e SoA (secções 4.2 e 4.3)
-- ============================================================================

-- Dados próprios da entidade (não consolidados) para a dimensão da Recomendação 2003/361/CE.
ALTER TABLE organizations ADD COLUMN employees INT CHECK (employees >= 0);
ALTER TABLE organizations ADD COLUMN annual_turnover_eur NUMERIC(15,2) CHECK (annual_turnover_eur >= 0);
ALTER TABLE organizations ADD COLUMN balance_sheet_eur NUMERIC(15,2) CHECK (balance_sheet_eur >= 0);

-- Enquadramento NIS2: versões imutáveis com os dados de entrada e o efeito de grupo.
ALTER TABLE nis2_scoping_assessments ADD COLUMN size_category VARCHAR(10) CHECK (size_category IN ('SMALL', 'MEDIUM', 'LARGE'));
ALTER TABLE nis2_scoping_assessments ADD COLUMN group_effect BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE nis2_scoping_assessments ADD COLUMN independence_justification TEXT;
ALTER TABLE nis2_scoping_assessments ADD COLUMN inputs JSONB NOT NULL DEFAULT '{}'::jsonb;
CREATE INDEX idx_nis2_scoping_org ON nis2_scoping_assessments (organization_id, created_at DESC);

-- Só é permitido registar uma vez a qualificação da autoridade (CNCS); tudo o resto é imutável.
CREATE FUNCTION protect_nis2_scoping() RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'nis2_scoping_assessments é imutável (versões de enquadramento)';
    END IF;
    IF OLD.authority_qualification IS NOT NULL
       OR (to_jsonb(NEW) - 'authority_qualification' - 'authority_decision_at')
          IS DISTINCT FROM (to_jsonb(OLD) - 'authority_qualification' - 'authority_decision_at') THEN
        RAISE EXCEPTION 'nis2_scoping_assessments é imutável: só a qualificação da autoridade pode ser registada, uma vez';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_protect_nis2_scoping
BEFORE UPDATE OR DELETE ON nis2_scoping_assessments
FOR EACH ROW EXECUTE FUNCTION protect_nis2_scoping();

-- Efeito de grupo: totais da árvore inteira (desde a raiz), sem expor os dados de cada entidade.
-- SECURITY DEFINER porque um CISO local não vê as entidades irmãs; só é executável para uma organização do contexto.
CREATE FUNCTION nis2_group_figures(p_org_id uuid)
RETURNS TABLE (entities int, entities_with_data int, employees bigint, annual_turnover_eur numeric, balance_sheet_eur numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_root ltree;
BEGIN
    IF NOT (p_org_id = ANY (app_org_ids())) THEN
        RAISE EXCEPTION 'Organização fora do contexto' USING ERRCODE = '42501';
    END IF;
    SELECT subpath(o.path, 0, 1) INTO v_root FROM organizations o WHERE o.id = p_org_id;
    RETURN QUERY
        SELECT count(*)::int,
               count(*) FILTER (WHERE o.employees IS NOT NULL)::int,
               coalesce(sum(o.employees), 0)::bigint,
               coalesce(sum(o.annual_turnover_eur), 0),
               coalesce(sum(o.balance_sheet_eur), 0)
          FROM organizations o
         WHERE o.path <@ v_root;
END;
$$;
ALTER FUNCTION nis2_group_figures(uuid) OWNER TO vciso_system;
REVOKE ALL ON FUNCTION nis2_group_figures(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nis2_group_figures(uuid) TO vciso_app;

-- Diagnóstico: respostas ao questionário guiado.
ALTER TABLE maturity_assessments ADD COLUMN questionnaire_answers JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Plano de remediação: tarefa gerada a partir de um diagnóstico.
ALTER TABLE remediation_tasks ADD COLUMN assessment_id UUID;
ALTER TABLE remediation_tasks ADD CONSTRAINT remediation_tasks_assessment_fk
    FOREIGN KEY (assessment_id, organization_id) REFERENCES maturity_assessments (id, organization_id) ON DELETE SET NULL (assessment_id);
ALTER TABLE remediation_tasks ADD COLUMN current_maturity INT CHECK (current_maturity BETWEEN 0 AND 5);
ALTER TABLE remediation_tasks ADD COLUMN target_maturity INT CHECK (target_maturity BETWEEN 0 AND 5);
CREATE INDEX idx_remediation_tasks_org ON remediation_tasks (organization_id, wave, status);

-- Riscos: plano de tratamento e fundamentação da aceitação (ISO/IEC 27001:2022, 6.1.3).
ALTER TABLE risks ADD COLUMN treatment_plan TEXT;
ALTER TABLE risks ADD COLUMN acceptance_justification TEXT;
CREATE INDEX idx_risks_org ON risks (organization_id, status);

-- Exceções: fundamentação da recusa.
ALTER TABLE control_exceptions ADD COLUMN decision_notes TEXT;

-- SoA: uma etiqueta de versão por entidade.
ALTER TABLE soa_snapshots ADD CONSTRAINT soa_snapshots_version_unique UNIQUE (organization_id, version_label);
