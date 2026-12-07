-- DL 125/2025, art. 44.º: elementos dos relatórios final e intercalar e pedido de relatórios semanais.
ALTER TABLE security_incidents
    ADD COLUMN affected_users INTEGER CHECK (affected_users IS NULL OR affected_users >= 0),
    ADD COLUMN geographic_scope TEXT,
    ADD COLUMN recovery_estimate TEXT,
    ADD COLUMN weekly_reports_requested_at TIMESTAMPTZ;
