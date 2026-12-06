import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { Client } from 'pg';
import { childPath } from '../modules/organizations/org-path';
import { ARGON2_OPTIONS } from '../modules/auth/password';

/**
 * Seed: super-admin da plataforma (sempre) e árvore de demonstração (apenas em development).
 * Corre como vciso_owner com SET ROLE vciso_system (BYPASSRLS). Idempotente.
 */
async function main() {
  const url = process.env.DATABASE_OWNER_URL;
  const email = process.env.SEED_SUPERADMIN_EMAIL;
  const password = process.env.SEED_SUPERADMIN_PASSWORD;
  if (!url || !email || !password) throw new Error('DATABASE_OWNER_URL, SEED_SUPERADMIN_EMAIL e SEED_SUPERADMIN_PASSWORD são obrigatórios');

  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query('SET LOCAL ROLE vciso_system');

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

async function upsertUser(db: Client, email: string, fullName: string, password: string, superAdmin = false): Promise<string> {
  const existing = await db.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [email]);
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
  const existing = await db.query<{ id: string; path: string }>('SELECT id, path::text FROM organizations WHERE name = $1', [name]);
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
  await upsertOrg(db, 'TechLogística — Armazéns Norte', 'BUSINESS_UNIT', logistica);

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
  console.log(`[seed] árvore de demonstração com ${users.length} utilizadores (mesma palavra-passe do super-admin)`);
}

main().catch((err) => {
  console.error('[seed]', err);
  process.exit(1);
});
