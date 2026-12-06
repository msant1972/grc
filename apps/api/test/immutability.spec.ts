import { describe, expect, it } from 'vitest';
import { asApp, asSystem, fixtureIds } from './support/db';

describe('Imutabilidade na base de dados', () => {
  it('audit_logs é append-only, até para o role de sistema', async () => {
    await asSystem(async (db) => {
      await db.query(`INSERT INTO audit_logs (action, entity_type, entity_id) VALUES ('TEST', 'test', '1')`);
      await expect(db.query(`UPDATE audit_logs SET action = 'X'`)).rejects.toThrow(/append-only/);
      await expect(db.query(`DELETE FROM audit_logs`)).rejects.toThrow(/append-only/);
      await expect(db.query(`TRUNCATE audit_logs`)).rejects.toThrow(/append-only|permission denied/);
    });
  });

  it('a aplicação não tem UPDATE/DELETE em audit_logs', async () => {
    await asApp(async (db) => {
      await expect(db.query(`UPDATE audit_logs SET action = 'X'`)).rejects.toThrow(/permission denied/);
      await expect(db.query(`DELETE FROM audit_logs`)).rejects.toThrow(/permission denied/);
    });
  });

  it('versões de política aprovadas são imutáveis e só avançam para PUBLISHED/ARCHIVED', async () => {
    const { org } = await fixtureIds();
    await asSystem(async (db) => {
      await db.query('BEGIN');
      try {
        const p = await db.query<{ id: string }>(
          `INSERT INTO policies (organization_id, code, title) VALUES ($1, 'IMM-1', 'Teste') RETURNING id`,
          [org.A],
        );
        const v = await db.query<{ id: string }>(
          `INSERT INTO policy_versions (organization_id, policy_id, version_number, content_markdown, status, sha256_hash)
           VALUES ($1, $2, '1.0', 'conteúdo', 'APPROVED', repeat('a', 64)) RETURNING id`,
          [org.A, p.rows[0]!.id],
        );
        const id = v.rows[0]!.id;
        await db.query('SAVEPOINT s');
        await expect(
          db.query(`UPDATE policy_versions SET content_markdown = 'alterado' WHERE id = $1`, [id]),
        ).rejects.toThrow(/imutáveis/);
        await db.query('ROLLBACK TO SAVEPOINT s');
        await expect(
          db.query(`UPDATE policy_versions SET status = 'DRAFT' WHERE id = $1`, [id]),
        ).rejects.toThrow(/imutáveis/);
        await db.query('ROLLBACK TO SAVEPOINT s');
        await expect(db.query(`DELETE FROM policy_versions WHERE id = $1`, [id])).rejects.toThrow(
          /não podem ser removidas/,
        );
        await db.query('ROLLBACK TO SAVEPOINT s');

        await db.query(`UPDATE policy_versions SET status = 'PUBLISHED' WHERE id = $1`, [id]);
        await db.query(`UPDATE policy_versions SET status = 'ARCHIVED' WHERE id = $1`, [id]);
        await db.query('SAVEPOINT s2');
        await expect(
          db.query(`UPDATE policy_versions SET status = 'PUBLISHED' WHERE id = $1`, [id]),
        ).rejects.toThrow(/imutáveis/);
      } finally {
        await db.query('ROLLBACK');
      }
    });
  });

  it('snapshots da SoA são congelados', async () => {
    const { org } = await fixtureIds();
    await asSystem(async (db) => {
      await db.query('BEGIN');
      try {
        const s = await db.query<{ id: string }>(
          `INSERT INTO soa_snapshots (organization_id, version_label, snapshot_data, sha256_hash) VALUES ($1, 'imm-test', '{}', repeat('b', 64)) RETURNING id`,
          [org.A],
        );
        await expect(
          db.query(`UPDATE soa_snapshots SET version_label = 'v2' WHERE id = $1`, [s.rows[0]!.id]),
        ).rejects.toThrow(/append-only/);
      } finally {
        await db.query('ROLLBACK');
      }
    });
  });
});
