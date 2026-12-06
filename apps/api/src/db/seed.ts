import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { Client } from 'pg';
import { childPath } from '../modules/organizations/org-path';
import { ARGON2_OPTIONS } from '../modules/auth/password';
import { importCatalog } from './catalog';

/**
 * Seed: catálogo normativo e super-admin da plataforma (sempre); árvore de demonstração (apenas em development).
 * Corre como vciso_owner com SET ROLE vciso_system (BYPASSRLS). Idempotente.
 */
async function main() {
  const url = process.env.DATABASE_OWNER_URL;
  const email = process.env.SEED_SUPERADMIN_EMAIL;
  const password = process.env.SEED_SUPERADMIN_PASSWORD;
  if (!url || !email || !password)
    throw new Error('DATABASE_OWNER_URL, SEED_SUPERADMIN_EMAIL e SEED_SUPERADMIN_PASSWORD são obrigatórios');

  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query('SET LOCAL ROLE vciso_system');

    const cat = await importCatalog(db);
    console.log(
      `[seed] catálogo: ${cat.frameworks} referenciais, ${cat.controls} requisitos, ${cat.mappings} mapeamentos`,
    );

    await upsertUser(db, email, 'Administrador da Plataforma', password, true);
    console.log(`[seed] super-admin: ${email}`);

    if (process.env.NODE_ENV === 'development') {
      await seedDemo(db, password);
    }
    await db.query('COMMIT');
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  } finally {
    await db.end();
  }
}

async function upsertUser(
  db: Client,
  email: string,
  fullName: string,
  password: string,
  superAdmin = false,
): Promise<string> {
  const existing = await db.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [
    email,
  ]);
  if (existing.rows[0]) return existing.rows[0].id;
  const hash = await argon2.hash(password, ARGON2_OPTIONS);
  const res = await db.query<{ id: string }>(
    'INSERT INTO users (email, password_hash, full_name, is_super_admin) VALUES ($1, $2, $3, $4) RETURNING id',
    [email.toLowerCase(), hash, fullName, superAdmin],
  );
  return res.rows[0]!.id;
}

async function upsertOrg(
  db: Client,
  name: string,
  orgType: string,
  parent: { id: string; path: string } | null,
  nis2?: string,
): Promise<{ id: string; path: string }> {
  const existing = await db.query<{ id: string; path: string }>(
    'SELECT id, path::text FROM organizations WHERE name = $1',
    [name],
  );
  if (existing.rows[0]) return existing.rows[0];
  const id = randomUUID();
  const path = childPath(parent?.path ?? null, id);
  await db.query(
    `INSERT INTO organizations (id, parent_id, path, name, org_type, nis2_classification, sector)
     VALUES ($1, $2, $3::ltree, $4, $5, $6, 'Transportes')`,
    [id, parent?.id ?? null, path, name, orgType, nis2 ?? null],
  );
  return { id, path };
}

async function grant(db: Client, userId: string, orgId: string, role: string, inherit: boolean) {
  await db.query(
    `INSERT INTO user_organization_roles (user_id, organization_id, role, inherit_to_children)
     VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, organization_id, role) DO NOTHING`,
    [userId, orgId, role, inherit],
  );
}

async function seedDemo(db: Client, password: string) {
  const holding = await upsertOrg(db, 'Grupo Demo SGPS', 'HOLDING', null, 'ESSENTIAL');
  const logistica = await upsertOrg(db, 'TechLogística S.A.', 'SUBSIDIARY', holding, 'ESSENTIAL');
  const retalho = await upsertOrg(db, 'Retalho Demo Lda.', 'SUBSIDIARY', holding, 'IMPORTANT');
  const armazens = await upsertOrg(db, 'TechLogística — Armazéns Norte', 'BUSINESS_UNIT', logistica);

  const users: Array<[string, string, string, { id: string }, boolean]> = [
    ['holding.admin@demo.local', 'Admin da Holding', 'HOLDING_ADMIN', holding, true],
    ['holding.ciso@demo.local', 'CISO do Grupo', 'HOLDING_CISO', holding, true],
    ['logistica.ciso@demo.local', 'CISO TechLogística', 'SUBSIDIARY_CISO', logistica, false],
    ['logistica.admin@demo.local', 'Admin TechLogística', 'SUBSIDIARY_ADMIN', logistica, true],
    ['retalho.ciso@demo.local', 'CISO Retalho', 'SUBSIDIARY_CISO', retalho, false],
  ];
  for (const [email, name, role, org, inherit] of users) {
    const id = await upsertUser(db, email, name, password);
    await grant(db, id, org.id, role, inherit);
  }
  console.log(
    `[seed] árvore de demonstração com ${users.length} utilizadores (mesma palavra-passe do super-admin)`,
  );

  // Âmbito de referenciais e estado de implementação de demonstração (só na primeira execução).
  const demo: Array<[{ id: string }, string, string[] | null, number]> = [
    [holding, 'ISO27001_2022', null, 55],
    [holding, 'GDPR', null, 45],
    [holding, 'NIS2', null, 0],
    [logistica, 'ISO27001_2022', null, 70],
    [logistica, 'NIS2', null, 0],
    [logistica, 'GDPR', null, 50],
    [logistica, 'SOC2_TSC_2017', ['SECURITY', 'AVAILABILITY', 'CONFIDENTIALITY'], 0],
    [retalho, 'ISO27001_2022', null, 35],
    [retalho, 'NIS2', null, 0],
    [retalho, 'GDPR', null, 40],
    [armazens, 'ISO27001_2022', null, 25],
    [armazens, 'GDPR', null, 20],
  ];
  const already = await db.query('SELECT 1 FROM organization_frameworks WHERE organization_id = $1 LIMIT 1', [
    holding.id,
  ]);
  if (!already.rowCount) {
    for (const [org, code, soc2, maturity] of demo) {
      await activateDemo(db, org.id, code, soc2);
      if (maturity > 0) await demoStatuses(db, org.id, code, maturity);
    }
    console.log('[seed] referenciais e estados de demonstração');
  }
  await seedRiskDemo(db, { holding, logistica, retalho, armazens });
}

/** Fase 4: dimensão das entidades, BIA, ativos e riscos de demonstração na TechLogística (só na primeira execução). */
async function seedRiskDemo(
  db: Client,
  o: Record<'holding' | 'logistica' | 'retalho' | 'armazens', { id: string }>,
) {
  const done = await db.query('SELECT 1 FROM business_processes WHERE organization_id = $1 LIMIT 1', [
    o.logistica.id,
  ]);
  if (done.rowCount) return;
  const figures: Array<[{ id: string }, number, number, number]> = [
    [o.holding, 25, 4e6, 30e6],
    [o.logistica, 180, 42e6, 35e6],
    [o.retalho, 120, 28e6, 20e6],
    [o.armazens, 60, 9e6, 6e6],
  ];
  for (const [org, emp, turn, bal] of figures) {
    await db.query(
      'UPDATE organizations SET employees = $2, annual_turnover_eur = $3, balance_sheet_eur = $4 WHERE id = $1',
      [org.id, emp, turn, bal],
    );
  }
  const L = o.logistica.id;
  const ciso =
    (await db.query<{ id: string }>(`SELECT id FROM users WHERE email = 'logistica.ciso@demo.local'`)).rows[0]
      ?.id ?? null;
  const proc = async (name: string, dept: string, m: Record<string, number[]>, mtpd: number, crit: string) =>
    (
      await db.query<{ id: string }>(
        `INSERT INTO business_processes (organization_id, name, department, owner_user_id, mtpd_hours, rto_hours, rpo_hours, criticality, impact_matrix)
         VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8) RETURNING id`,
        [L, name, dept, ciso, mtpd, Math.max(1, Math.floor(mtpd * 0.75)), crit, JSON.stringify(m)],
      )
    ).rows[0]!.id;
  const expedicao = await proc(
    'Expedição e rastreio de encomendas',
    'Operações',
    {
      FINANCIAL: [2, 3, 4, 5, 5],
      OPERATIONAL: [3, 4, 5, 5, 5],
      LEGAL_REGULATORY: [1, 2, 3, 4, 4],
      REPUTATIONAL: [2, 3, 4, 4, 5],
    },
    4,
    'CRITICAL',
  );
  const faturacao = await proc(
    'Faturação a clientes',
    'Financeiro',
    {
      FINANCIAL: [1, 1, 2, 3, 4],
      OPERATIONAL: [1, 1, 2, 3, 3],
      LEGAL_REGULATORY: [1, 1, 2, 3, 4],
      REPUTATIONAL: [1, 1, 1, 2, 3],
    },
    168,
    'LOW',
  );
  const asset = async (name: string, type: string, p: string | null, c: number, i: number, a: number) =>
    (
      await db.query<{ id: string }>(
        `INSERT INTO assets (organization_id, business_process_id, name, asset_type, confidentiality, integrity, availability, owner_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [L, p, name, type, c, i, a, ciso],
      )
    ).rows[0]!.id;
  const tms = await asset('TMS — gestão de transportes', 'SOFTWARE', expedicao, 3, 4, 5);
  const erp = await asset('ERP financeiro', 'SOFTWARE', faturacao, 4, 5, 3);
  await asset('Base de dados de clientes', 'DATA', faturacao, 5, 4, 3);
  const risks: Array<[string, string | null, number, number, number | null, number | null, string | null]> = [
    ['Ransomware paralisa o TMS', tms, 4, 5, 3, 4, 'MITIGATE'],
    ['Fuga de dados de clientes por credenciais comprometidas', erp, 3, 4, 2, 4, 'MITIGATE'],
    ['Indisponibilidade do fornecedor de cloud', tms, 2, 4, null, null, 'TRANSFER'],
    ['Erro humano na configuração de firewalls', null, 3, 3, null, null, null],
    ['Falha de energia no armazém central', null, 2, 2, null, null, null],
  ];
  for (const [title, a, il, ii, rl, ri, st] of risks) {
    await db.query(
      `INSERT INTO risks (organization_id, asset_id, title, inherent_likelihood, inherent_impact, residual_likelihood, residual_impact, treatment_strategy, owner_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [L, a, title, il, ii, rl, ri, st, ciso],
    );
  }
  console.log('[seed] BIA, ativos e riscos de demonstração');
}

/** Ativa o referencial e instancia os controlos (próprios + alvos ISO dos mapeamentos ativos), como o FrameworksService. */
async function activateDemo(db: Client, orgId: string, code: string, soc2: string[] | null) {
  await db.query(
    `INSERT INTO organization_frameworks (organization_id, framework_id, soc2_categories, certification_status, target_score)
     SELECT $1, id, $3::varchar[], 'READINESS', 85 FROM frameworks WHERE code = $2 ON CONFLICT DO NOTHING`,
    [orgId, code, soc2],
  );
  await db.query(
    `INSERT INTO organization_controls (organization_id, control_id)
     SELECT $1::uuid, fc.id FROM framework_controls fc JOIN frameworks f ON f.id = fc.framework_id
      WHERE f.code = $2 AND fc.parent_control_id IS NOT NULL AND (f.is_pivot OR fc.own_control)
        AND ($3::text[] IS NULL OR fc.tsc_category = ANY ($3::text[]))
     UNION
     SELECT $1::uuid, cm.target_control_id FROM control_mappings cm
       JOIN framework_controls fc ON fc.id = cm.source_control_id JOIN frameworks f ON f.id = fc.framework_id
      WHERE cm.is_active AND f.code = $2 AND NOT f.is_pivot AND ($3::text[] IS NULL OR fc.tsc_category = ANY ($3::text[]))
     ON CONFLICT DO NOTHING`,
    [orgId, code, soc2],
  );
}

/**
 * Estados determinísticos (hash do controlo) com a maturidade indicada; os IMPLEMENTED ficam ligados a uma evidência
 * de demonstração válida (sem ela contariam como NEEDS_REVIEW).
 */
async function demoStatuses(db: Client, orgId: string, code: string, maturity: number) {
  await db.query(
    `UPDATE organization_controls oc SET implementation_status = CASE
        WHEN h < $3 THEN 'IMPLEMENTED' WHEN h < $3 + 10 THEN 'NEEDS_REVIEW' WHEN h < $3 + 30 THEN 'IN_PROGRESS' ELSE 'NOT_STARTED' END
       FROM (SELECT oc2.id, abs(hashtext(oc2.organization_id::text || fc.control_code)) % 100 AS h
               FROM organization_controls oc2 JOIN framework_controls fc ON fc.id = oc2.control_id JOIN frameworks f ON f.id = fc.framework_id
              WHERE oc2.organization_id = $1 AND f.code = $2) x
      WHERE oc.id = x.id AND oc.implementation_status = 'NOT_STARTED'`,
    [orgId, code, maturity],
  );
  const ev = await db.query<{ id: string }>(
    `INSERT INTO evidences (organization_id, title, source_type, file_path, mime_type, file_size_bytes, sha256_hash, valid_until)
     VALUES ($1, $2, 'SYSTEM_GENERATED', 'demo://evidencia', 'text/plain', 0, repeat('0', 64), current_date + 365) RETURNING id`,
    [orgId, `Evidência de demonstração (${code})`],
  );
  await db.query(
    `INSERT INTO control_evidences (organization_id, organization_control_id, evidence_id)
     SELECT $1, oc.id, $2 FROM organization_controls oc
      WHERE oc.organization_id = $1 AND oc.implementation_status = 'IMPLEMENTED' ON CONFLICT DO NOTHING`,
    [orgId, ev.rows[0]!.id],
  );
}

main().catch((err) => {
  console.error('[seed]', err);
  process.exit(1);
});
