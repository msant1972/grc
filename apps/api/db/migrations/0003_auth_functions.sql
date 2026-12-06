-- ============================================================================
-- 0003 — Funções de autorização (SECURITY DEFINER, dono vciso_system com BYPASSRLS)
-- O TenantGuard precisa de ler papéis e a árvore ANTES de existir contexto RLS.
-- As funções só devolvem dados do próprio utilizador indicado; a API passa sempre o id do JWT validado.
-- ============================================================================

GRANT USAGE, CREATE ON SCHEMA public TO vciso_system;
GRANT SELECT ON organizations, user_organization_roles, users TO vciso_system;

-- Papéis efetivos de um utilizador numa organização (diretos ou herdados de ascendentes com inherit_to_children)
-- e o alcance resultante (org_ids) para a RLS.
CREATE FUNCTION auth_org_context(p_user_id uuid, p_org_id uuid)
RETURNS TABLE (org_ids uuid[], ancestor_org_ids uuid[], roles text[], subtree_roles text[])
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    WITH target AS (
        SELECT o.id, o.path FROM organizations o WHERE o.id = p_org_id
    ),
    active_user AS (
        SELECT u.id FROM users u WHERE u.id = p_user_id AND u.is_active
    ),
    eff AS (
        SELECT r.role, r.inherit_to_children
        FROM user_organization_roles r
        JOIN organizations ro ON ro.id = r.organization_id
        JOIN target t ON (ro.id = t.id OR (r.inherit_to_children AND ro.path @> t.path))
        JOIN active_user au ON au.id = r.user_id
        WHERE r.expires_at IS NULL OR r.expires_at > now()
    )
    SELECT
        CASE
            WHEN NOT EXISTS (SELECT 1 FROM eff) THEN NULL::uuid[]
            -- Papel com propagação descendente: sub-árvore da organização ativa (consolidação)
            WHEN EXISTS (SELECT 1 FROM eff WHERE inherit_to_children) THEN
                (SELECT array_agg(d.id ORDER BY d.path) FROM organizations d, target t WHERE d.path <@ t.path)
            ELSE ARRAY[p_org_id]
        END,
        coalesce((SELECT array_agg(a.id ORDER BY a.path) FROM organizations a, target t
                  WHERE a.path @> t.path AND a.id <> t.id), '{}'::uuid[]),
        coalesce((SELECT array_agg(DISTINCT role ORDER BY role) FROM eff), '{}'::text[]),
        coalesce((SELECT array_agg(DISTINCT role ORDER BY role) FROM eff WHERE inherit_to_children), '{}'::text[])
$$;

-- Organizações em que o utilizador pode atuar (para o seletor de entidade): atribuições diretas
-- e todas as descendentes das atribuições com inherit_to_children.
CREATE FUNCTION auth_accessible_orgs(p_user_id uuid)
RETURNS TABLE (id uuid, parent_id uuid, name varchar, org_type varchar, nis2_classification varchar, path ltree)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT DISTINCT o.id, o.parent_id, o.name, o.org_type, o.nis2_classification, o.path
    FROM user_organization_roles r
    JOIN users u ON u.id = r.user_id AND u.is_active
    JOIN organizations ro ON ro.id = r.organization_id
    JOIN organizations o ON (o.id = ro.id OR (r.inherit_to_children AND o.path <@ ro.path))
    WHERE r.user_id = p_user_id
      AND (r.expires_at IS NULL OR r.expires_at > now())
    ORDER BY o.path
$$;

ALTER FUNCTION auth_org_context(uuid, uuid) OWNER TO vciso_system;
ALTER FUNCTION auth_accessible_orgs(uuid) OWNER TO vciso_system;
REVOKE ALL ON FUNCTION auth_org_context(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_accessible_orgs(uuid) FROM PUBLIC;
