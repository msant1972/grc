import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { Client } from 'pg';
import { generateSecret } from 'otplib';
import { MfaCrypto } from '../../src/modules/auth/mfa-crypto';
import { ARGON2_OPTIONS } from '../../src/modules/auth/password';
import { childPath } from '../../src/modules/organizations/org-path';

export const PASSWORD = 'Test-Password-1234!';

/**
 * Árvore de teste:
 *   H (HOLDING)
 *   ├── A (SUBSIDIARY) ── A1 (BUSINESS_UNIT)
 *   └── B (SUBSIDIARY)
 */
export const ORG_NAMES = { H: 'Test Holding', A: 'Test Sub A', A1: 'Test BU A1', B: 'Test Sub B' } as const;

export const USERS = {
  super: { email: 'super@test.local', role: null, org: null, inherit: false, superAdmin: true },
  hAdmin: { email: 'h.admin@test.local', role: 'HOLDING_ADMIN', org: 'H', inherit: true },
  hCiso: { email: 'h.ciso@test.local', role: 'HOLDING_CISO', org: 'H', inherit: true },
  aAdmin: { email: 'a.admin@test.local', role: 'SUBSIDIARY_ADMIN', org: 'A', inherit: true },
  aCiso: { email: 'a.ciso@test.local', role: 'SUBSIDIARY_CISO', org: 'A', inherit: false },
  aOwner: { email: 'a.owner@test.local', role: 'CONTROL_OWNER', org: 'A', inherit: false },
  aDpo: { email: 'a.dpo@test.local', role: 'DPO', org: 'A', inherit: false },
  aAuditor: { email: 'a.auditor@test.local', role: 'ENTITY_AUDITOR', org: 'A', inherit: false },
  bAdmin: { email: 'b.admin@test.local', role: 'SUBSIDIARY_ADMIN', org: 'B', inherit: true },
  bCiso: { email: 'b.ciso@test.local', role: 'SUBSIDIARY_CISO', org: 'B', inherit: false },
} as const;
export type UserKey = keyof typeof USERS;

/** Cria a árvore, utilizadores (com MFA já inscrito) e dados de exemplo. Corre como vciso_system (BYPASSRLS). */
export async function seedFixtures(ownerUrl: string, mfaKeyFile: string): Promise<void> {
  const crypto = new MfaCrypto(mfaKeyFile);
  const db = new Client({ connectionString: ownerUrl });
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query('SET LOCAL ROLE vciso_system');
    const hash = await argon2.hash(PASSWORD, ARGON2_OPTIONS);

    const orgs: Record<string, { id: string; path: string }> = {};
    const mk = async (key: keyof typeof ORG_NAMES, type: string, parent: keyof typeof ORG_NAMES | null) => {
      const id = randomUUID();
      const path = childPath(parent ? orgs[parent]!.path : null, id);
      await db.query(
        `INSERT INTO organizations (id, parent_id, path, name, org_type) VALUES ($1, $2, $3::ltree, $4, $5)`,
        [id, parent ? orgs[parent]!.id : null, path, ORG_NAMES[key], type],
      );
      orgs[key] = { id, path };
    };
    await mk('H', 'HOLDING', null);
    await mk('A', 'SUBSIDIARY', 'H');
    await mk('B', 'SUBSIDIARY', 'H');
    await mk('A1', 'BUSINESS_UNIT', 'A');

    for (const u of Object.values(USERS)) {
      const id = randomUUID();
      const secret = generateSecret();
      await db.query(
        `INSERT INTO users (id, email, password_hash, full_name, is_super_admin, mfa_enabled, mfa_secret_enc)
         VALUES ($1, $2, $3, $4, $5, true, $6)`,
        [id, u.email, hash, u.email, 'superAdmin' in u && u.superAdmin, crypto.encrypt(secret, id)],
      );
      if (u.role && u.org) {
        await db.query(
          `INSERT INTO user_organization_roles (user_id, organization_id, role, inherit_to_children) VALUES ($1, $2, $3, $4)`,
          [id, orgs[u.org]!.id, u.role, u.inherit],
        );
      }
    }

    // Dados de tenant para os testes de isolamento
    for (const k of ['H', 'A', 'B'] as const) {
      await db.query(
        `INSERT INTO risks (organization_id, title, inherent_likelihood, inherent_impact) VALUES ($1, $2, 3, 4)`,
        [orgs[k]!.id, `Risco ${k}`],
      );
    }
    // Fornecedores da Holding: um partilhado com o grupo, outro interno
    await db.query(
      `INSERT INTO vendors (organization_id, name, service_category, is_group_shared, tier, inherent_risk_score)
       VALUES ($1, 'Fornecedor Partilhado', 'Cloud', true, 'TIER_1_CRITICAL', 16),
              ($1, 'Fornecedor Interno H', 'Consultoria', false, 'TIER_3_STANDARD', 4)`,
      [orgs.H!.id],
    );
    // Política de grupo obrigatória com versão publicada e versão em rascunho; política local da Holding
    const pol = await db.query<{ id: string }>(
      `INSERT INTO policies (organization_id, code, title, scope) VALUES ($1, 'POL-GRP-01', 'Política de Segurança do Grupo', 'MANDATORY_GROUP') RETURNING id`,
      [orgs.H!.id],
    );
    await db.query(
      `INSERT INTO policy_versions (organization_id, policy_id, version_number, content_markdown, status)
       VALUES ($1, $2, '1.0', 'Texto publicado', 'PUBLISHED'), ($1, $2, '2.0', 'Rascunho', 'DRAFT')`,
      [orgs.H!.id, pol.rows[0]!.id],
    );
    await db.query(
      `INSERT INTO policies (organization_id, code, title, scope) VALUES ($1, 'POL-H-LOCAL', 'Política interna da Holding', 'LOCAL')`,
      [orgs.H!.id],
    );
    await db.query('COMMIT');
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  } finally {
    await db.end();
  }
}
