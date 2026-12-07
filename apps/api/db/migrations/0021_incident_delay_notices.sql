-- DORA, Reg. Delegado (UE) 2025/301, art. 5.º, n.º 4: quando não consegue cumprir o prazo da notificação inicial,
-- do relatório intercalar ou do relatório final, a entidade informa a autoridade competente sem demora injustificada
-- e, o mais tardar, até ao termo do prazo, explicando os motivos. O aviso fica registado (só de acrescentar).
CREATE TABLE incident_delay_notices (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_id     UUID NOT NULL REFERENCES security_incidents(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    regime          VARCHAR(10) NOT NULL CHECK (regime IN ('DORA')),
    stage           VARCHAR(30) NOT NULL,
    recipient       VARCHAR(255) NOT NULL,
    due_at          TIMESTAMPTZ NOT NULL,
    informed_at     TIMESTAMPTZ NOT NULL,
    reason          TEXT NOT NULL CHECK (length(btrim(reason)) >= 3),
    external_reference VARCHAR(100),
    expected_submission_at TIMESTAMPTZ,
    created_by      UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_delay_notices_incident ON incident_delay_notices (incident_id);

ALTER TABLE incident_delay_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_delay_notices FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON incident_delay_notices
    USING (organization_id = ANY (app_org_ids()))
    WITH CHECK (organization_id = ANY (app_org_ids()));

CREATE FUNCTION protect_incident_delay_notices() RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Os avisos de atraso são imutáveis';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_protect_incident_delay_notices
BEFORE UPDATE OR DELETE ON incident_delay_notices
FOR EACH ROW EXECUTE FUNCTION protect_incident_delay_notices();
