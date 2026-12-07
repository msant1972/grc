-- DORA, Reg. Delegado (UE) 2025/301, art. 5.º, n.º 5: instituições de crédito significativas, contrapartes centrais e
-- operadores de plataformas de negociação não beneficiam da derrogação de fins de semana e feriados.
ALTER TABLE organizations ADD COLUMN dora_no_weekend_derogation BOOLEAN NOT NULL DEFAULT false;
