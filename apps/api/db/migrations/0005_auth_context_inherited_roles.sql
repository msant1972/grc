-- ============================================================================
-- 0005 — auth_org_context passa a devolver também os papéis herdados de ascendentes (inherited_roles),
-- necessários para regras como "Apenas filhas" (SUBSIDIARY_ADMIN edita as filhas, não a própria entidade).
-- ============================================================================
DROP FUNCTION auth_org_context(uuid, uuid);

CREATE FUNCTION auth_org_context(p_user_id uuid, p_org_id uuid)
RETURNS TABLE (org_ids uuid[], ancestor_org_ids uuid[], roles text[], subtree_roles text[], inherited_roles text[])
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
        SELECT r.role, r.inherit_to_children, (ro.id <> t.id) AS via_ancestor
        FROM user_organization_roles r
        JOIN organizations ro ON ro.id = r.organization_id
        JOIN target t ON (ro.id = t.id OR (r.inherit_to_children AND ro.path @> t.path))
        JOIN active_user au ON au.id = r.user_id
        WHERE r.expires_at IS NULL OR r.expires_at > now()
    )
    SELECT
        CASE
            WHEN NOT EXISTS (SELECT 1 FROM eff) THEN NULL::uuid[]
            WHEN EXISTS (SELECT 1 FROM eff WHERE inherit_to_children) THEN
                (SELECT array_agg(d.id ORDER BY d.path) FROM organizations d, target t WHERE d.path <@ t.path)
            ELSE ARRAY[p_org_id]
        END,
        coalesce((SELECT array_agg(a.id ORDER BY a.path) FROM organizations a, target t
                  WHERE a.path @> t.path AND a.id <> t.id), '{}'::uuid[]),
        coalesce((SELECT array_agg(DISTINCT role ORDER BY role) FROM eff), '{}'::text[]),
        coalesce((SELECT array_agg(DISTINCT role ORDER BY role) FROM eff WHERE inherit_to_children), '{}'::text[]),
        coalesce((SELECT array_agg(DISTINCT role ORDER BY role) FROM eff WHERE via_ancestor), '{}'::text[])
$$;

ALTER FUNCTION auth_org_context(uuid, uuid) OWNER TO vciso_system;
REVOKE ALL ON FUNCTION auth_org_context(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_org_context(uuid, uuid) TO vciso_app;
