import { createHash, randomBytes } from 'node:crypto';
import type { Client } from 'pg';
import { dailySnapshots } from '../jobs/daily-snapshots';
import { nextRunAt } from '../modules/reporting/indicators';
import { simulate, type QuantAssumptions } from '../modules/risks/quant';

/**
 * Fase 7: superfície externa verificada da TechLogística com constatações, conector de entrada, tolerância ao risco da
 * Holding, quantificação de ransomware, referência setorial (valor de DEMONSTRAÇÃO, não publicado) e relatórios agendados.
 * Gera ainda ~8 meses de histórico (compliance_snapshots, kpi_measurements, security_ratings) a partir da fotografia de
 * hoje, com uma progressão gradual, para os gráficos de tendência. Só na primeira execução.
 */
export async function seedPhase7Demo(
  db: Client,
  orgs: { holding: { id: string }; logistica: { id: string } },
) {
  const { holding, logistica } = orgs;
  const done = await db.query('SELECT 1 FROM external_assets WHERE organization_id = $1 LIMIT 1', [
    logistica.id,
  ]);
  if (done.rowCount) return;

  const user = async (email: string) =>
    (await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])).rows[0]?.id ?? null;
  const ciso = await user('logistica.ciso@demo.local');
  const holdingCiso = await user('holding.ciso@demo.local');
  const board = await user('logistica.board@demo.local');

  await db.query(
    'UPDATE organizations SET loss_tolerance_eur = 2000000, compliance_target = 85 WHERE id = $1',
    [holding.id],
  );
  await db.query('UPDATE organizations SET compliance_target = 80 WHERE id = $1', [logistica.id]);

  // Ativos externos (domínios reservados .example: nunca são analisados de verdade).
  const asset = async (
    type: string,
    value: string,
    verified: boolean,
    vendorId: string | null = null,
    notes: string | null = null,
  ) =>
    (
      await db.query<{ id: string }>(
        `INSERT INTO external_assets (organization_id, vendor_id, asset_type, value, ownership_verified_at, verification_token,
                                      last_scan_at, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [
          logistica.id,
          vendorId,
          type,
          value,
          verified ? new Date(Date.now() - 200 * 86_400_000) : null,
          randomBytes(16).toString('hex'),
          verified ? new Date(Date.now() - 6 * 3_600_000) : null,
          notes,
          ciso,
        ],
      )
    ).rows[0]!.id;
  const domain = await asset(
    'DOMAIN',
    'techlogistica.example',
    true,
    null,
    'Domínio principal (demonstração)',
  );
  const portal = await asset(
    'WEB_APP',
    'https://portal.techlogistica.example',
    true,
    null,
    'Portal de clientes',
  );
  const tracking = await asset('SUBDOMAIN', 'tracking.techlogistica.example', true);
  await asset('IP', '198.51.100.10', false, null, 'Gateway VPN — falta a evidência de autorização');
  const vendor = (
    await db.query<{ id: string }>(
      "SELECT id FROM vendors WHERE organization_id = $1 AND name = 'TransRoute SaaS'",
      [logistica.id],
    )
  ).rows[0];
  const vendorAsset = vendor
    ? await asset('DOMAIN', 'transroute.example', true, vendor.id, 'Fornecedor do TMS')
    : null;

  const connector = (
    await db.query<{ id: string }>(
      `INSERT INTO finding_connectors (organization_id, name, source_code, default_factor, token_hash, token_prefix,
                                       last_received_at, received_count, created_by)
       VALUES ($1, 'Scanner de vulnerabilidades (demo)', 'VULN_SCANNER', 'NETWORK', $2, 'vcf_demo', now() - interval '2 days', 3, $3)
       RETURNING id`,
      [logistica.id, createHash('sha256').update(randomBytes(32)).digest('hex'), ciso],
    )
  ).rows[0]!.id;

  type F = [string | null, string, string, string, string, string, string, number, string, string | null];
  // asset, factor, severity, source, check_code, title, recommendation, dias desde a 1.ª deteção, estado, vendor
  const findings: F[] = [
    [
      domain,
      'DNS',
      'HIGH',
      'INTERNAL_PASSIVE',
      'DMARC_MISSING',
      'Sem registo DMARC',
      'Publicar _dmarc com p=quarantine e evoluir para p=reject.',
      120,
      'OPEN',
      null,
    ],
    [
      domain,
      'DNS',
      'MEDIUM',
      'INTERNAL_PASSIVE',
      'SPF_SOFTFAIL',
      'SPF termina em ~all',
      'Terminar o SPF em -all depois de validar os remetentes.',
      120,
      'OPEN',
      null,
    ],
    [
      portal,
      'SSL_TLS',
      'HIGH',
      'INTERNAL_PASSIVE',
      'TLS_LEGACY',
      'TLS 1.0/1.1 ainda aceites',
      'Desativar TLS < 1.2 no balanceador.',
      75,
      'OPEN',
      null,
    ],
    [
      portal,
      'WEB_APP',
      'MEDIUM',
      'INTERNAL_PASSIVE',
      'HSTS_MISSING',
      'Cabeçalho HSTS ausente',
      'Enviar Strict-Transport-Security com max-age ≥ 15552000.',
      75,
      'OPEN',
      null,
    ],
    [
      portal,
      'WEB_APP',
      'LOW',
      'INTERNAL_PASSIVE',
      'SERVER_VERSION',
      'Versão do servidor exposta',
      'Remover a versão do cabeçalho Server.',
      75,
      'RESOLVED',
      null,
    ],
    [
      tracking,
      'SSL_TLS',
      'MEDIUM',
      'INTERNAL_PASSIVE',
      'CERT_EXPIRING',
      'Certificado expira em menos de 30 dias',
      'Renovar e automatizar (ACME).',
      10,
      'OPEN',
      null,
    ],
    [
      tracking,
      'WEB_APP',
      'LOW',
      'INTERNAL_PASSIVE',
      'CSP_MISSING',
      'Sem Content-Security-Policy',
      'Definir uma CSP restritiva.',
      40,
      'ACCEPTED',
      null,
    ],
    [
      null,
      'NETWORK',
      'CRITICAL',
      'VULN_SCANNER',
      'CVE-2024-3400',
      'Firewall com vulnerabilidade crítica explorável',
      'Aplicar o hotfix do fabricante e rever os logs.',
      5,
      'OPEN',
      null,
    ],
    [
      null,
      'NETWORK',
      'HIGH',
      'VULN_SCANNER',
      'RDP_EXPOSED',
      'RDP exposto à Internet',
      'Fechar a porta 3389 e usar VPN com MFA.',
      30,
      'RESOLVED',
      null,
    ],
    [
      null,
      'DARK_WEB',
      'HIGH',
      'VULN_SCANNER',
      'LEAKED_CREDENTIALS',
      'Credenciais de colaboradores em fuga pública',
      'Forçar reposição de palavras-passe e confirmar MFA.',
      20,
      'OPEN',
      null,
    ],
  ];
  if (vendorAsset && vendor) {
    findings.push([
      vendorAsset,
      'SSL_TLS',
      'HIGH',
      'INTERNAL_PASSIVE',
      'CERT_UNTRUSTED',
      'Certificado não confiável',
      'Pedir ao fornecedor um certificado de AC pública.',
      50,
      'OPEN',
      vendor.id,
    ]);
    findings.push([
      vendorAsset,
      'DNS',
      'MEDIUM',
      'INTERNAL_PASSIVE',
      'DMARC_MISSING',
      'Sem registo DMARC',
      'Pedir ao fornecedor que publique DMARC.',
      50,
      'OPEN',
      vendor.id,
    ]);
  }
  for (const [assetId, factor, sev, source, code, title, rec, age, status, vendorId] of findings) {
    await db.query(
      `INSERT INTO security_findings (organization_id, external_asset_id, vendor_id, factor, severity, source, check_code, title,
                                      recommendation, status, first_seen_at, last_seen_at, resolved_at, status_reason,
                                      status_changed_by, status_changed_at, connector_id, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::varchar, now() - make_interval(days => $11::int), now() - interval '6 hours',
               CASE WHEN $10::varchar = 'RESOLVED' THEN now() - make_interval(days => $11::int / 2) END,
               CASE WHEN $10::varchar = 'ACCEPTED' THEN 'Subdomínio só serve conteúdo estático sem sessão; revisto trimestralmente.' END,
               CASE WHEN $10::varchar = 'ACCEPTED' THEN $12::uuid END, CASE WHEN $10::varchar = 'ACCEPTED' THEN now() - interval '15 days' END,
               $13, '{"demo": true}'::jsonb)`,
      [
        logistica.id,
        assetId,
        vendorId,
        factor,
        sev,
        source,
        code,
        title,
        rec,
        status,
        age,
        ciso,
        source === 'VULN_SCANNER' ? connector : null,
      ],
    );
  }

  // Referência setorial — valor de DEMONSTRAÇÃO, explicitamente sem fonte publicada.
  await db.query(
    `INSERT INTO industry_benchmarks (sector, metric, value, source_name, source_year)
     SELECT 'Transportes', m, v, 'Valor de demonstração (sem fonte publicada)', 2026
       FROM (VALUES ('RANSOMWARE_SUSCEPTIBILITY', 45), ('SECURITY_RATING', 640), ('COMPLIANCE_SCORE', 62)) AS t(m, v)
      WHERE NOT EXISTS (SELECT 1 FROM industry_benchmarks WHERE sector = 'Transportes' AND metric = t.m)`,
  );

  // Quantificação do cenário de ransomware ligada ao risco e ao processo crítico da BIA.
  const ctx = (
    await db.query<{
      risk: string | null;
      bp: string | null;
      rto: number | null;
      mtpd: number | null;
      turnover: string;
      nis2: string | null;
      name: string | null;
    }>(
      `SELECT (SELECT id FROM risks WHERE organization_id = o.id AND title ILIKE 'Ransomware%' LIMIT 1) AS risk,
              bp.id AS bp, bp.rto_hours AS rto, bp.mtpd_hours AS mtpd, bp.name, o.annual_turnover_eur AS turnover,
              o.nis2_classification AS nis2
         FROM organizations o
         LEFT JOIN business_processes bp ON bp.organization_id = o.id AND bp.name = 'Gestão de armazém'
        WHERE o.id = $1`,
      [logistica.id],
    )
  ).rows[0]!;
  const downtime = {
    min: (ctx.rto ?? 18) / 24,
    likely: (ctx.mtpd ?? 24) / 24,
    max: (2 * (ctx.mtpd ?? 24)) / 24,
  };
  const input = {
    annualTurnoverEur: null,
    revenueDependencyPct: 70,
    downtimeDays: null,
    responseCostEur: { min: 80_000, likely: 180_000, max: 450_000 },
    reputationalLossEur: { min: 50_000, likely: 250_000, max: 900_000 },
    personalData: true,
  };
  const full: QuantAssumptions = {
    annualTurnoverEur: Number(ctx.turnover),
    revenueDependencyPct: input.revenueDependencyPct,
    downtimeDays: downtime,
    responseCostEur: input.responseCostEur,
    reputationalLossEur: input.reputationalLossEur,
    nis2Classification: ctx.nis2,
    personalData: true,
  };
  const res = simulate(full, 20260701);
  const stored = {
    ...input,
    resolved: {
      annualTurnoverEur: full.annualTurnoverEur,
      turnoverSource: 'ORGANIZATION',
      downtimeDays: downtime,
      downtimeSource: 'BIA',
      bia: ctx.bp ? { process: ctx.name, rtoHours: ctx.rto, mtpdHours: ctx.mtpd } : null,
      nis2Classification: ctx.nis2,
      personalData: true,
    },
  };
  await db.query(
    `INSERT INTO risk_quantifications (organization_id, risk_id, scenario, business_process_id, title, assumptions,
            loss_min_eur, loss_likely_eur, loss_max_eur, loss_p10_eur, loss_p50_eur, loss_p90_eur, daily_revenue_loss_eur,
            reputational_loss_eur, regulatory_fine_cap_eur, ransomware_susceptibility, simulation, calculated_at, created_by)
     VALUES ($1, $2, 'RANSOMWARE', $3, 'Ransomware no armazém central', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 58, $14, now(), $15)`,
    [
      logistica.id,
      ctx.risk,
      ctx.bp,
      JSON.stringify(stored),
      res.lossMin,
      res.lossLikely,
      res.lossMax,
      res.p10,
      res.p50,
      res.p90,
      res.dailyRevenueLoss,
      input.reputationalLossEur.likely,
      res.fineCap,
      JSON.stringify({
        iterations: res.iterations,
        seed: res.seed,
        mean: res.mean,
        histogram: res.histogram,
        interruption: res.interruption,
        fineCaps: res.fineCaps,
      }),
      ciso,
    ],
  );

  // Relatórios agendados.
  const defs: [string, string, string, string, object, string, string | null, (string | null)[]][] = [
    [
      holding.id,
      'GROUP_CONSOLIDATED',
      'Consolidado do grupo — mensal',
      'PDF',
      {},
      'MONTHLY',
      holdingCiso,
      [holdingCiso],
    ],
    [
      logistica.id,
      'BOARD_QUARTERLY',
      'Relatório trimestral ao conselho',
      'PDF',
      {},
      'QUARTERLY',
      ciso,
      [board],
    ],
    [logistica.id, 'EXTERNAL_RATING', 'Rating externo — semanal', 'CSV', {}, 'WEEKLY', ciso, []],
  ];
  for (const [orgId, code, name, fmt, params, sched, by, recipients] of defs) {
    await db.query(
      `INSERT INTO report_definitions (organization_id, template_code, name, output_format, parameters, schedule_cron, next_run_at,
                                       recipients, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::uuid[], $9)`,
      [
        orgId,
        code,
        name,
        fmt,
        JSON.stringify(params),
        sched,
        nextRunAt(sched as 'WEEKLY', new Date()),
        recipients.filter(Boolean),
        by,
      ],
    );
  }

  // Fotografia de hoje e histórico sintético para trás (de 14 em 14 dias, ~8 meses), com progressão gradual.
  await dailySnapshots(db);
  const steps = 17;
  for (let k = 1; k <= steps; k++) {
    const days = k * 14;
    const f = 1 - (0.35 * k) / steps; // há 8 meses ≈ 65 % do valor atual
    const wobble = 1 + (((k * 37) % 7) - 3) / 200;
    await db.query(
      `INSERT INTO compliance_snapshots (organization_id, framework_id, domain, snapshot_date, score, controls_total,
                 controls_implemented, controls_in_progress, controls_needs_review, controls_not_started, controls_not_applicable,
                 mapping_version)
       SELECT organization_id, framework_id, domain, current_date - $1::int, LEAST(100, round(score * $2 * $3, 2)), controls_total,
              floor(controls_implemented * $2)::int, controls_in_progress, controls_needs_review,
              controls_not_started + controls_implemented - floor(controls_implemented * $2)::int, controls_not_applicable, mapping_version
         FROM compliance_snapshots WHERE snapshot_date = current_date
       ON CONFLICT DO NOTHING`,
      [days, f, wobble],
    );
    await db.query(
      `INSERT INTO kpi_measurements (kpi_id, organization_id, measured_on, value)
       SELECT m.kpi_id, m.organization_id, current_date - $1::int,
              CASE WHEN d.unit = 'count' THEN round(m.value / $2) + $4
                   WHEN d.higher_is_better THEN LEAST(CASE WHEN d.unit = 'percent' THEN 100 ELSE 1e9 END, round(m.value * $2 * $3, 2))
                   ELSE LEAST(100, round(m.value / $2, 2)) END
         FROM kpi_measurements m JOIN kpi_definitions d ON d.id = m.kpi_id
        WHERE m.measured_on = current_date
       ON CONFLICT DO NOTHING`,
      [days, f, wobble, Math.round(k / 4)],
    );
    await db.query(
      `INSERT INTO security_ratings (organization_id, vendor_id, factor, rating_date, score, grade, open_findings)
       SELECT organization_id, vendor_id, factor, current_date - $1::int, s,
              CASE WHEN s >= 700 THEN 'A' WHEN s >= 600 THEN 'B' WHEN s >= 400 THEN 'C' WHEN s >= 200 THEN 'D' ELSE 'E' END,
              open_findings + $4
         FROM (SELECT *, LEAST(850, round(score * $2::numeric * $3))::int AS s FROM security_ratings
                WHERE rating_date = current_date) r
       ON CONFLICT DO NOTHING`,
      [days, f, wobble, Math.round(k / 5)],
    );
  }
  console.log(
    `[seed] fase 7: ${findings.length} constatações, quantificação de ransomware, ${defs.length} relatórios e ${steps} pontos de histórico`,
  );
}
