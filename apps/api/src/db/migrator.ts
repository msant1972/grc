import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';

export const MIGRATIONS_DIR = join(__dirname, '..', '..', 'db', 'migrations');

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

/**
 * Aplica as migrations SQL de db/migrations por ordem, cada uma na sua transação, como vciso_owner.
 * Uma migration já aplicada cujo conteúdo mudou interrompe o processo (as migrations são imutáveis).
 */
export async function runMigrations(ownerUrl: string, log: (msg: string) => void = () => {}): Promise<MigrationResult> {
  const client = new Client({ connectionString: ownerUrl });
  await client.connect();
  const result: MigrationResult = { applied: [], skipped: [] };
  try {
    await client.query(`CREATE SCHEMA IF NOT EXISTS vciso_meta`);
    await client.query(`REVOKE ALL ON SCHEMA vciso_meta FROM PUBLIC`);
    await client.query(`
      CREATE TABLE IF NOT EXISTS vciso_meta.schema_migrations (
        filename TEXT PRIMARY KEY,
        sha256 CHAR(64) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
    // Impede duas execuções concorrentes.
    await client.query(`SELECT pg_advisory_lock(hashtext('vciso_migrations'))`);

    const applied = new Map<string, string>(
      (await client.query<{ filename: string; sha256: string }>(`SELECT filename, sha256 FROM vciso_meta.schema_migrations`)).rows.map(
        (r) => [r.filename, r.sha256],
      ),
    );

    const files = readdirSync(MIGRATIONS_DIR)
      .filter((f) => /^\d{4}_.+\.sql$/.test(f))
      .sort();

    for (const file of files) {
      const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
      const hash = createHash('sha256').update(sql).digest('hex');
      const previous = applied.get(file);
      if (previous) {
        if (previous !== hash) {
          throw new Error(`A migration ${file} foi alterada depois de aplicada (checksum diferente). Crie uma nova migration.`);
        }
        result.skipped.push(file);
        continue;
      }
      log(`a aplicar ${file}`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(`INSERT INTO vciso_meta.schema_migrations (filename, sha256) VALUES ($1, $2)`, [file, hash]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Falha na migration ${file}: ${(err as Error).message}`);
      }
      result.applied.push(file);
    }
  } finally {
    await client.query(`SELECT pg_advisory_unlock(hashtext('vciso_migrations'))`).catch(() => {});
    await client.end();
  }
  return result;
}
