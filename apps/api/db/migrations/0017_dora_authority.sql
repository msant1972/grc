-- 0017 — DORA: autoridade de supervisão declarada pela entidade financeira (destinatária das notificações de incidentes).
ALTER TABLE organizations ADD COLUMN dora_authority VARCHAR(10)
    CHECK (dora_authority IS NULL OR dora_authority IN ('BDP', 'ASF', 'CMVM'));
