import type { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import { asApp, asSystem, fixtureIds } from './support/db';

async function withCtx<T>(
  db: Client,
  ctx: { orgIds: string[]; ancestors?: string[]; userId?: string },
  fn: () => Promise<T>,
) {
  await db.query('BEGIN');
  try {
    await db.query(
      `SELECT set_config('app.org_ids', $1, true), set_config('app.ancestor_org_ids', $2, true), set_config('app.user_id', $3, true)`,
      [`{${ctx.orgIds.join(',')}}`, `{${(ctx.ancestors ?? []).join(',')}}`, ctx.userId ?? ''],
    );
    return await fn();
  } finally {
    await db.query('ROLLBACK');
  }
}

describe('Row-Level Security (vciso_app)', () => {
  it('todas as tabelas com organization_id têm RLS ativa, forçada e com políticas', async () => {
    const rows = await asSystem(
      async (db) =>
        (
          await db.query<{ relname: string; rls: boolean; force: boolean; policies: number }>(`
          SELECT c.relname, c.relrowsecurity AS rls, c.relforcerowsecurity AS force,
                 (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
          FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relkind = 'r'
            AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'organization_id' AND NOT a.attisdropped)`)
        ).rows,
    );
    expect(rows.length).toBeGreaterThan(40);
    const bad = rows.filter((r) => !r.rls || !r.force || r.policies === 0).map((r) => r.relname);
    expect(bad).toEqual([]);
  });

  it('o role da aplicação não tem BYPASSRLS, não é dono de tabelas e não pode assumir vciso_system', async () => {
    await asApp(async (db) => {
      const r = await db.query(`SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = current_user`);
      expect(r.rows[0]).toEqual({ rolbypassrls: false, rolsuper: false });
      const owned = await db.query(
        `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public' AND tableowner = current_user`,
      );
      expect(owned.rows[0].n).toBe(0);
      await expect(db.query('SET ROLE vciso_system')).rejects.toThrow(/permission denied/);
    });
  });

  it('sem contexto, as tabelas de tenant devolvem zero linhas', async () => {
    await asApp(async (db) => {
      for (const t of [
        'organizations',
        'risks',
        'vendors',
        'policies',
        'user_organization_roles',
        'audit_logs',
      ]) {
        const r = await db.query(`SELECT count(*)::int AS n FROM ${t}`);
        expect(r.rows[0].n, t).toBe(0);
      }
    });
  });

  it('isolamento horizontal: A não vê, não altera e não insere dados de B', async () => {
    const { org } = await fixtureIds();
    await asApp((db) =>
      withCtx(db, { orgIds: [org.A], ancestors: [org.H] }, async () => {
        const risks = await db.query<{ organization_id: string }>('SELECT organization_id FROM risks');
        expect(risks.rows.length).toBeGreaterThan(0);
        expect(new Set(risks.rows.map((r) => r.organization_id))).toEqual(new Set([org.A]));

        const upd = await db.query(`UPDATE risks SET title = 'x' WHERE organization_id = $1`, [org.B]);
        expect(upd.rowCount).toBe(0);
        const del = await db.query(`DELETE FROM risks WHERE organization_id = $1`, [org.B]);
        expect(del.rowCount).toBe(0);

        await db.query('SAVEPOINT s');
        await expect(
          db.query(
            `INSERT INTO risks (organization_id, title, inherent_likelihood, inherent_impact) VALUES ($1, 'intruso', 1, 1)`,
            [org.B],
          ),
        ).rejects.toThrow(/row-level security/);
        await db.query('ROLLBACK TO SAVEPOINT s');

        // Mover uma linha própria para outra organização também é bloqueado (WITH CHECK)
        await expect(
          db.query(`UPDATE risks SET organization_id = $1 WHERE organization_id = $2`, [org.B, org.A]),
        ).rejects.toThrow(/row-level security/);
      }),
    );
  });

  it('organizações: A vê-se a si e às ascendentes, nunca a irmã B', async () => {
    const { org } = await fixtureIds();
    await asApp((db) =>
      withCtx(db, { orgIds: [org.A], ancestors: [org.H] }, async () => {
        const r = await db.query<{ id: string }>('SELECT id FROM organizations');
        expect(new Set(r.rows.map((x) => x.id))).toEqual(new Set([org.A, org.H]));
      }),
    );
  });

  it('partilha de grupo: só recursos marcados como partilhados e versões publicadas', async () => {
    const { org } = await fixtureIds();
    await asApp((db) =>
      withCtx(db, { orgIds: [org.A], ancestors: [org.H] }, async () => {
        // Outros testes criam dados próprios em A: verifica-se a inclusão/exclusão dos registos da Holding.
        const vendors = (await db.query<{ name: string }>('SELECT name FROM vendors')).rows.map(
          (v) => v.name,
        );
        expect(vendors).toContain('Fornecedor Partilhado');
        expect(vendors).not.toContain('Fornecedor Interno H');

        const policies = (await db.query<{ code: string }>('SELECT code FROM policies')).rows.map(
          (p) => p.code,
        );
        expect(policies).toContain('POL-GRP-01');
        expect(policies).not.toContain('POL-H-LOCAL');

        const versions = await db.query<{ version_number: string }>(
          `SELECT v.version_number FROM policy_versions v JOIN policies p ON p.id = v.policy_id WHERE p.code = 'POL-GRP-01'`,
        );
        expect(versions.rows.map((v) => v.version_number)).toEqual(['1.0']);

        // Leitura partilhada não dá escrita
        const upd = await db.query(`UPDATE vendors SET name = 'x' WHERE organization_id = $1`, [org.H]);
        expect(upd.rowCount).toBe(0);
      }),
    );
  });

  it('a partilha só funciona para ascendentes reais definidos no contexto (B não vê partilhas se H não for ascendente no contexto)', async () => {
    const { org } = await fixtureIds();
    await asApp((db) =>
      withCtx(db, { orgIds: [org.B] }, async () => {
        const vendors = await db.query('SELECT name FROM vendors');
        expect(vendors.rowCount).toBe(0);
      }),
    );
  });

  it('catálogo normativo é só de leitura para a aplicação', async () => {
    await asApp(async (db) => {
      await expect(
        db.query(
          `INSERT INTO frameworks (code, name, version, framework_type) VALUES ('X', 'X', '1', 'STANDARD')`,
        ),
      ).rejects.toThrow(/permission denied/);
    });
  });
});
