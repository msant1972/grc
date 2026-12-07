import type { ClientBase } from 'pg';
import { realDeps, scanAsset, type NetDeps } from '../modules/exposure/passive-checks';

const SOURCE = 'INTERNAL_PASSIVE';

interface Asset {
  id: string;
  organization_id: string;
  vendor_id: string | null;
  asset_type: string;
  value: string;
}

/**
 * Verificações passivas (secção 4.12): ativos próprios com controlo do domínio provado e ativos de fornecedores
 * (só domínios públicos). Cada execução:
 *  - regista/atualiza os problemas encontrados (reabre os resolvidos que reaparecem; aceites e falsos positivos
 *    mantêm o estado);
 *  - resolve automaticamente os problemas passivos em aberto desse ativo que deixaram de ser detetados;
 *  - avisa os CISOs (entidade e Holding) de problemas críticos ou altos novos.
 * @param assetId verifica só este ativo (pedido manual); senão, os ativos sem verificação há mais de 20 horas.
 */
export async function scanExposure(db: ClientBase, assetId?: string, deps: NetDeps = realDeps) {
  const { rows: assets } = await db.query<Asset>(
    `SELECT id, organization_id, vendor_id, asset_type, value FROM external_assets
      WHERE is_active AND asset_type <> 'IP'
        AND (vendor_id IS NOT NULL OR ownership_verified_at IS NOT NULL)
        AND ${assetId ? 'id = $1' : `(last_scan_at IS NULL OR last_scan_at < now() - interval '20 hours')`}
      ORDER BY last_scan_at NULLS FIRST LIMIT 200`,
    assetId ? [assetId] : [],
  );
  let created = 0;
  let resolved = 0;
  let errors = 0;
  for (const a of assets) {
    let found;
    try {
      found = await scanAsset({ assetType: a.asset_type, value: a.value }, deps);
    } catch (err) {
      errors++;
      await db.query('UPDATE external_assets SET last_scan_at = now(), last_scan_error = $2 WHERE id = $1', [
        a.id,
        (err as Error).message.slice(0, 500),
      ]);
      continue;
    }
    await db.query('BEGIN');
    try {
      const seen: string[] = [];
      for (const f of found) {
        const r = await db.query<{ id: string; inserted: boolean }>(
          `INSERT INTO security_findings (organization_id, vendor_id, external_asset_id, factor, severity, source, check_code,
                                          fingerprint, title, details, recommendation, control_id)
           VALUES ($1, $2, $3, $4, $5, '${SOURCE}', $6, $7, $8, $9, $10,
                   (SELECT fc.id FROM framework_controls fc JOIN frameworks fw ON fw.id = fc.framework_id
                     WHERE fw.is_pivot AND fc.control_code = $11))
           ON CONFLICT (organization_id, COALESCE(external_asset_id, '00000000-0000-0000-0000-000000000000'::uuid),
                        source, check_code, fingerprint)
           DO UPDATE SET severity = EXCLUDED.severity, title = EXCLUDED.title, details = EXCLUDED.details,
                         recommendation = EXCLUDED.recommendation, last_seen_at = now(),
                         status = CASE WHEN security_findings.status = 'RESOLVED' THEN 'OPEN' ELSE security_findings.status END,
                         resolved_at = CASE WHEN security_findings.status = 'RESOLVED' THEN NULL ELSE security_findings.resolved_at END
           RETURNING id, (xmax = 0) AS inserted`,
          [
            a.organization_id,
            a.vendor_id,
            a.id,
            f.factor,
            f.severity,
            f.checkCode,
            f.fingerprint ?? '',
            f.title,
            f.details ?? null,
            f.recommendation,
            f.controlCode,
          ],
        );
        seen.push(r.rows[0]!.id);
        if (r.rows[0]!.inserted) {
          created++;
          if (!a.vendor_id && (f.severity === 'CRITICAL' || f.severity === 'HIGH'))
            await db.query(
              `INSERT INTO notifications (user_id, organization_id, category, title, link)
               SELECT DISTINCT r.user_id, $1::uuid, 'SECURITY', left($2, 255), '/exposure?tab=findings'
                 FROM user_organization_roles r
                 JOIN organizations ro ON ro.id = r.organization_id
                 JOIN organizations t ON t.id = $1::uuid
                WHERE ro.path @> t.path AND r.role IN ('SUBSIDIARY_CISO', 'HOLDING_CISO')
                  AND (r.expires_at IS NULL OR r.expires_at > now())`,
              [
                a.organization_id,
                `Novo problema ${f.severity === 'CRITICAL' ? 'crítico' : 'alto'}: ${f.title}`,
              ],
            );
        }
      }
      const res = await db.query(
        `UPDATE security_findings SET status = 'RESOLVED', resolved_at = now(), status_changed_at = now(),
                status_reason = 'Deixou de ser detetado na verificação passiva'
          WHERE external_asset_id = $1 AND source = '${SOURCE}' AND status = 'OPEN' AND NOT (id = ANY($2::uuid[]))`,
        [a.id, seen],
      );
      resolved += res.rowCount ?? 0;
      await db.query(
        'UPDATE external_assets SET last_scan_at = now(), last_scan_error = NULL WHERE id = $1',
        [a.id],
      );
      await db.query('COMMIT');
    } catch (err) {
      await db.query('ROLLBACK');
      errors++;
      console.error(`[worker] verificação passiva de ${a.value} falhou`, err);
    }
  }
  return { assets: assets.length, created, resolved, errors };
}
