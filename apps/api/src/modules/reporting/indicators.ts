/**
 * Indicadores derivados (secções 4.10, 4.11 e 6.4) — funções puras.
 */
import { MAPPING_WEIGHT, type CatalogFramework, type MappingStrength } from '../frameworks/scoring';

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Cumprimento global: média dos referenciais em âmbito ponderada pelo n.º de controlos aplicáveis. */
export function weightedCompliance(
  items: readonly { score: number | null; weight: number }[],
): number | null {
  const scored = items.filter((i) => i.score !== null && i.weight > 0);
  const w = scored.reduce((a, i) => a + i.weight, 0);
  return w > 0 ? r2(scored.reduce((a, i) => a + i.score! * i.weight, 0) / w) : null;
}

/**
 * Pontuação de postura 0–10 (C10):
 *   (0.5 × Cumprimento% + 0.3 × Rating/8.5 + 0.2 × (100 − Exposição%)) / 10,
 * com os pesos renormalizados quando falta o rating externo (ou o cumprimento).
 */
export function postureScore(
  compliancePct: number | null,
  rating: number | null,
  exposurePct: number | null,
): number | null {
  const parts: [number, number][] = [];
  if (compliancePct !== null) parts.push([0.5, compliancePct]);
  if (rating !== null) parts.push([0.3, rating / 8.5]);
  if (exposurePct !== null) parts.push([0.2, 100 - exposurePct]);
  if (!parts.length || compliancePct === null) return null;
  const w = parts.reduce((a, [k]) => a + k, 0);
  return Math.round((parts.reduce((a, [k, v]) => a + k * v, 0) / w / 10) * 10) / 10;
}

export type KpiStatus = 'GREEN' | 'AMBER' | 'RED' | 'NONE';

/** Semáforo de um KPI/KRI com limiares verde/vermelho e sentido. */
export function kpiStatus(
  value: number | null,
  green: number | null,
  red: number | null,
  higherIsBetter: boolean,
): KpiStatus {
  if (value === null || green === null || red === null) return 'NONE';
  if (higherIsBetter) {
    if (value >= green) return 'GREEN';
    if (value <= red) return 'RED';
  } else {
    if (value <= green) return 'GREEN';
    if (value >= red) return 'RED';
  }
  return 'AMBER';
}

/** Variação face a um valor anterior (pontos ou %), arredondada a 1 casa. */
export function delta(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null) return null;
  return Math.round((current - previous) * 10) / 10;
}

/**
 * Cobertura(F1 → F2) (secção 4.1): % dos requisitos de F2 com pelo menos um mapeamento FULL ou PARTIAL para
 * controlos IMPLEMENTED no âmbito de F1. Os requisitos próprios de F2 (sem equivalente ISO) só contam quando
 * F1 = F2. No pivô ISO, o "mapeamento" é o próprio controlo.
 *
 * @param f1Controls ids dos controlos instanciados para F1 (próprios + alvos ISO)
 * @param implemented ids de controlos efetivamente implementados (com evidência válida) na entidade
 */
export function crossCoverage(
  f1: CatalogFramework,
  f2: CatalogFramework,
  f2Requirements: readonly { id: string; own: boolean }[],
  f1Controls: ReadonlySet<string>,
  implemented: ReadonlySet<string>,
): number | null {
  if (!f2Requirements.length) return null;
  const usable = (id: string) => f1Controls.has(id) && implemented.has(id);
  let covered = 0;
  for (const req of f2Requirements) {
    let ok = false;
    if (f2.isPivot) ok = usable(req.id);
    else {
      for (const m of f2.mappings.get(req.id) ?? [])
        if ((m.strength === 'FULL' || m.strength === 'PARTIAL') && usable(m.targetId)) ok = true;
      if (!ok && req.own && f1.id === f2.id) ok = implemented.has(req.id);
    }
    if (ok) covered++;
  }
  return r2((covered / f2Requirements.length) * 100);
}

export { MAPPING_WEIGHT, type MappingStrength };

/** Saudação conforme a hora local (C3). */
export function greetingFor(hour: number): string {
  if (hour < 12) return 'Bom dia';
  if (hour < 20) return 'Boa tarde';
  return 'Boa noite';
}

/** Próxima execução de um relatório agendado (periodicidades predefinidas), às 06:00 UTC. */
export function nextRunAt(schedule: 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'ANNUAL', from: Date): Date {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), 6, 0, 0));
  switch (schedule) {
    case 'WEEKLY': {
      // Próxima segunda-feira.
      const dow = d.getUTCDay();
      d.setUTCDate(d.getUTCDate() + ((8 - dow) % 7 || 7));
      return d;
    }
    case 'MONTHLY':
      return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 6));
    case 'QUARTERLY':
      return new Date(Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3 + 3, 1, 6));
    case 'ANNUAL':
      return new Date(Date.UTC(d.getUTCFullYear() + 1, 0, 1, 6));
  }
}
