import { drizzle } from 'drizzle-orm/node-postgres';
import type { Client, ClientBase } from 'pg';
import * as schema from '../db/generated/schema';
import { computeRating, factorsForAsset, type Factor, type OpenFinding } from '../modules/exposure/rating';
import { CatalogService } from '../modules/frameworks/catalog.service';
import { QUERY_KEYS, snapshotOrg, type QueryKey } from '../modules/reporting/engine';

/**
 * Fotografia diária (secção 4.10), com o role vciso_system: para cada organização grava
 *  - compliance_snapshots (global e por domínio de cada referencial em âmbito, com a versão do mapeamento);
 *  - kpi_measurements (todas as definições ativas: catálogo da plataforma e personalizadas da organização);
 *  - security_ratings (global e por fator da organização e de cada fornecedor com ativos verificados).
 * Idempotente no dia (upsert).
 */
export async function dailySnapshots(db: ClientBase, onlyOrgId?: string) {
  const ddb = drizzle(db as unknown as Client, { schema });
  const catalog = new CatalogService(ddb as never);
  const orgs = await db.query<{ id: string }>(
    onlyOrgId ? 'SELECT id FROM organizations WHERE id = $1' : 'SELECT id FROM organizations ORDER BY path',
    onlyOrgId ? [onlyOrgId] : [],
  );
  const defs = await db.query<{ id: string; organization_id: string | null; query_key: string }>(
    'SELECT id, organization_id, query_key FROM kpi_definitions WHERE is_active',
  );
  let snapshots = 0;
  let measurements = 0;
  let ratings = 0;
  for (const { id: orgId } of orgs.rows) {
    const snap = await snapshotOrg(ddb, catalog, orgId);
    for (const f of snap.compliance.frameworks) {
      const rows = [
        { domain: null as string | null, score: f.score, c: f.counts },
        ...f.domains.map((d) => ({ domain: d.code, score: d.score, c: d.counts })),
      ];
      for (const r of rows) {
        if (r.score === null) continue;
        await db.query(
          `INSERT INTO compliance_snapshots (organization_id, framework_id, domain, snapshot_date, score, controls_total,
                     controls_implemented, controls_in_progress, controls_needs_review, controls_not_started,
                     controls_not_applicable, mapping_version)
           VALUES ($1, $2, $3, current_date, $4, $5, $6, $7, $8, $9, $10, $11)
           ON CONFLICT (organization_id, framework_id, COALESCE(domain, ''), snapshot_date)
           DO UPDATE SET score = EXCLUDED.score, controls_total = EXCLUDED.controls_total,
                         controls_implemented = EXCLUDED.controls_implemented, controls_in_progress = EXCLUDED.controls_in_progress,
                         controls_needs_review = EXCLUDED.controls_needs_review, controls_not_started = EXCLUDED.controls_not_started,
                         controls_not_applicable = EXCLUDED.controls_not_applicable, mapping_version = EXCLUDED.mapping_version`,
          [
            orgId,
            f.frameworkId,
            r.domain,
            r.score,
            r.c.total,
            r.c.IMPLEMENTED,
            r.c.IN_PROGRESS,
            r.c.NEEDS_REVIEW,
            r.c.NOT_STARTED,
            r.c.NOT_APPLICABLE,
            f.mappingVersion,
          ],
        );
        snapshots++;
      }
    }
    for (const d of defs.rows) {
      if (d.organization_id && d.organization_id !== orgId) continue;
      if (!(QUERY_KEYS as readonly string[]).includes(d.query_key)) continue;
      const v = snap.metrics[d.query_key as QueryKey];
      if (v === null || v === undefined) continue;
      await db.query(
        `INSERT INTO kpi_measurements (kpi_id, organization_id, measured_on, value) VALUES ($1, $2, current_date, $3)
         ON CONFLICT (kpi_id, organization_id, measured_on) DO UPDATE SET value = EXCLUDED.value`,
        [d.id, orgId, v],
      );
      measurements++;
    }
    if (snap.rating.score !== null) {
      ratings += await upsertRating(db, orgId, null, snap.rating);
    }
    // Fornecedores com ativos verificados passivamente.
    const vendorAssets = await db.query<{ vendor_id: string; asset_type: string }>(
      `SELECT vendor_id, asset_type FROM external_assets
        WHERE organization_id = $1 AND vendor_id IS NOT NULL AND is_active AND last_scan_at IS NOT NULL`,
      [orgId],
    );
    const byVendor = new Map<string, Set<Factor>>();
    for (const a of vendorAssets.rows) {
      const s = byVendor.get(a.vendor_id) ?? new Set<Factor>();
      for (const f of factorsForAsset(a.asset_type)) s.add(f);
      byVendor.set(a.vendor_id, s);
    }
    for (const [vendorId, covered] of byVendor) {
      const f = await db.query<OpenFinding>(
        `SELECT id, factor, severity, title FROM security_findings WHERE organization_id = $1 AND vendor_id = $2 AND status = 'OPEN'`,
        [orgId, vendorId],
      );
      const r = computeRating(f.rows, covered);
      if (r.score !== null) ratings += await upsertRating(db, orgId, vendorId, r);
    }
  }
  return { organizations: orgs.rowCount, snapshots, measurements, ratings };
}

async function upsertRating(
  db: ClientBase,
  orgId: string,
  vendorId: string | null,
  r: Pick<ReturnType<typeof computeRating>, 'score' | 'grade' | 'factors'>,
) {
  let n = 0;
  const rows: [string, number, string, number][] = [
    ['OVERALL', r.score!, r.grade!, r.factors.reduce((a, f) => a + f.openFindings, 0)],
    ...r.factors
      .filter((f) => f.score !== null)
      .map((f) => [f.factor, f.score!, f.grade!, f.openFindings] as [string, number, string, number]),
  ];
  for (const [factor, score, grade, open] of rows) {
    await db.query(
      `INSERT INTO security_ratings (organization_id, vendor_id, factor, rating_date, score, grade, open_findings)
       VALUES ($1, $2, $3, current_date, $4, $5, $6)
       ON CONFLICT (organization_id, COALESCE(vendor_id, '00000000-0000-0000-0000-000000000000'::uuid), factor, rating_date)
       DO UPDATE SET score = EXCLUDED.score, grade = EXCLUDED.grade, open_findings = EXCLUDED.open_findings`,
      [orgId, vendorId, factor, score, grade, open],
    );
    n++;
  }
  return n;
}
