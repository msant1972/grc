-- ============================================================================
-- 0002 — Row-Level Security (segunda barreira contra IDOR, secção 3.2)
-- O contexto é definido por transação pela API com set_config(..., true):
--   app.user_id           — utilizador autenticado
--   app.org_ids           — organizações autorizadas (calculadas pelo TenantGuard)
--   app.ancestor_org_ids  — ascendentes da organização ativa (leitura de recursos partilhados pelo grupo)
--   app.is_super_admin    — 'true' apenas para PLATFORM_SUPER_ADMIN (criação de Holdings)
-- Sem contexto, todas as políticas avaliam para falso: zero linhas.
-- ============================================================================

CREATE FUNCTION app_org_ids() RETURNS uuid[]
LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT NULLIF(current_setting('app.org_ids', true), '')::uuid[] $$;

CREATE FUNCTION app_ancestor_org_ids() RETURNS uuid[]
LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT NULLIF(current_setting('app.ancestor_org_ids', true), '')::uuid[] $$;

CREATE FUNCTION app_user_id() RETURNS uuid
LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

CREATE FUNCTION app_is_super_admin() RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT coalesce(current_setting('app.is_super_admin', true), '') = 'true' $$;

-- ----------------------------------------------------------------------------
-- Política genérica para todas as tabelas com organization_id NOT NULL
-- (as exceções têm políticas próprias abaixo).
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    t record;
BEGIN
    FOR t IN
        SELECT c.table_name
        FROM information_schema.columns c
        JOIN information_schema.tables tb
          ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name AND tb.table_type = 'BASE TABLE'
        WHERE c.table_schema = 'public'
          AND c.column_name = 'organization_id'
          AND c.table_name NOT IN ('audit_logs', 'notifications', 'kpi_definitions')
        ORDER BY c.table_name
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.table_name);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t.table_name);
        EXECUTE format(
            'CREATE POLICY tenant_isolation ON %I
                 USING (organization_id = ANY (app_org_ids()))
                 WITH CHECK (organization_id = ANY (app_org_ids()))',
            t.table_name);
    END LOOP;
END
$$;

-- ----------------------------------------------------------------------------
-- organizations: a própria linha é o tenant
-- ----------------------------------------------------------------------------
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;

-- Leitura: organizações autorizadas + ascendentes (nome/tipo para contexto; os dados internos da Holding
-- continuam protegidos pelas políticas das restantes tabelas).
CREATE POLICY org_select ON organizations FOR SELECT
    USING (id = ANY (app_org_ids()) OR id = ANY (app_ancestor_org_ids())
           OR (parent_id IS NULL AND app_is_super_admin()));

-- Criação: filhas de uma organização autorizada; raízes (Holdings) só pelo super-admin.
-- A API acrescenta o id novo a app.org_ids antes do INSERT, para que o RETURNING passe na política de leitura.
CREATE POLICY org_insert ON organizations FOR INSERT
    WITH CHECK ((parent_id IS NOT NULL AND parent_id = ANY (app_org_ids()))
                OR (parent_id IS NULL AND app_is_super_admin()));

CREATE POLICY org_update ON organizations FOR UPDATE
    USING (id = ANY (app_org_ids()))
    WITH CHECK (id = ANY (app_org_ids()));

CREATE POLICY org_delete ON organizations FOR DELETE
    USING (id = ANY (app_org_ids()));

-- ----------------------------------------------------------------------------
-- audit_logs: leitura por tenant; inserção no tenant ativo ou sem organização (ex.: login)
-- ----------------------------------------------------------------------------
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_select ON audit_logs FOR SELECT
    USING (organization_id = ANY (app_org_ids()));
CREATE POLICY audit_insert ON audit_logs FOR INSERT
    WITH CHECK (organization_id IS NULL OR organization_id = ANY (app_org_ids()));

-- ----------------------------------------------------------------------------
-- notifications: pertencem ao utilizador, não ao tenant
-- ----------------------------------------------------------------------------
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY notifications_owner ON notifications
    USING (user_id = app_user_id())
    WITH CHECK (user_id = app_user_id());

-- ----------------------------------------------------------------------------
-- kpi_definitions: catálogo da plataforma (organization_id NULL) legível por todos; personalizados por tenant
-- ----------------------------------------------------------------------------
ALTER TABLE kpi_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE kpi_definitions FORCE ROW LEVEL SECURITY;
CREATE POLICY kpi_def_read ON kpi_definitions FOR SELECT
    USING (organization_id IS NULL OR organization_id = ANY (app_org_ids()));
CREATE POLICY kpi_def_write ON kpi_definitions FOR ALL
    USING (organization_id = ANY (app_org_ids()))
    WITH CHECK (organization_id = ANY (app_org_ids()));

-- ----------------------------------------------------------------------------
-- Recursos partilhados pela Holding (leitura nas descendentes) — políticas permissivas adicionais
-- ----------------------------------------------------------------------------
CREATE POLICY group_shared_read ON policies FOR SELECT
    USING (scope IN ('MANDATORY_GROUP', 'RECOMMENDED_GROUP')
           AND organization_id = ANY (app_ancestor_org_ids()));

-- Só as versões publicadas (ou arquivadas, para histórico) das políticas de grupo são visíveis nas descendentes.
CREATE POLICY group_shared_read ON policy_versions FOR SELECT
    USING (status IN ('PUBLISHED', 'ARCHIVED')
           AND organization_id = ANY (app_ancestor_org_ids())
           AND EXISTS (SELECT 1 FROM policies p
                       WHERE p.id = policy_versions.policy_id
                         AND p.scope IN ('MANDATORY_GROUP', 'RECOMMENDED_GROUP')));

CREATE POLICY group_shared_read ON vendors FOR SELECT
    USING (is_group_shared AND organization_id = ANY (app_ancestor_org_ids()));

-- Avaliações dos fornecedores partilhados (secção 4.6: visíveis "com a respetiva avaliação")
CREATE POLICY group_shared_read ON vendor_assessments FOR SELECT
    USING (organization_id = ANY (app_ancestor_org_ids())
           AND EXISTS (SELECT 1 FROM vendors v
                       WHERE v.id = vendor_assessments.vendor_id AND v.is_group_shared));
