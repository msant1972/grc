-- ============================================================================
-- 0004 — Privilégios dos roles
-- vciso_app: DML nas tabelas de tenant (filtrado pela RLS); só leitura no catálogo normativo;
--            só INSERT/SELECT nos registos imutáveis (audit_logs, soa_snapshots).
-- vciso_system: DML total (seed/manutenção via SET ROLE; BYPASSRLS).
-- ============================================================================

GRANT USAGE ON SCHEMA public TO vciso_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO vciso_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO vciso_app;

-- Catálogo normativo global (fora da RLS): só leitura para a aplicação
REVOKE INSERT, UPDATE, DELETE ON frameworks, framework_controls, control_mappings, industry_benchmarks FROM vciso_app;

-- Registos imutáveis
REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM vciso_app;
REVOKE UPDATE, DELETE, TRUNCATE ON soa_snapshots FROM vciso_app;

GRANT EXECUTE ON FUNCTION auth_org_context(uuid, uuid) TO vciso_app;
GRANT EXECUTE ON FUNCTION auth_accessible_orgs(uuid) TO vciso_app;
GRANT EXECUTE ON FUNCTION app_org_ids(), app_ancestor_org_ids(), app_user_id(), app_is_super_admin() TO vciso_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO vciso_system;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO vciso_system;

-- Tabelas futuras: mesmos privilégios por omissão (o teste de cobertura RLS garante que ganham políticas).
ALTER DEFAULT PRIVILEGES FOR ROLE vciso_owner IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vciso_app, vciso_system;
ALTER DEFAULT PRIVILEGES FOR ROLE vciso_owner IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO vciso_app, vciso_system;
