import { Client } from 'pg';
import { importCatalog } from '../../src/db/catalog';
import { runMigrations } from '../../src/db/migrator';
import { seedFixtures } from './fixtures';
import { loadTestEnv } from './env';

/** Recria a base de testes do zero: esquema vazio, migrations e fixtures. */
export default async function setup() {
  loadTestEnv();
  const ownerUrl = process.env.TEST_DATABASE_OWNER_URL!;
  if (!/\/vciso_test(\?|$)/.test(ownerUrl))
    throw new Error(`Recuso-me a recriar uma base que não é vciso_test: ${ownerUrl}`);

  const db = new Client({ connectionString: ownerUrl });
  await db.connect();
  try {
    await db.query(`DROP SCHEMA IF EXISTS vciso_meta CASCADE`);
    await db.query(`DROP SCHEMA IF EXISTS pgboss CASCADE`);
    await db.query(`DROP SCHEMA IF EXISTS public CASCADE`);
    await db.query(`CREATE SCHEMA public`);
    await db.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);
    await db.query(`CREATE EXTENSION IF NOT EXISTS ltree`);
  } finally {
    await db.end();
  }
  await runMigrations(ownerUrl);
  const cat = new Client({ connectionString: ownerUrl });
  await cat.connect();
  try {
    await cat.query('BEGIN');
    await cat.query('SET LOCAL ROLE vciso_system');
    await importCatalog(cat);
    await cat.query('COMMIT');
  } finally {
    await cat.end();
  }
  await seedFixtures(ownerUrl, process.env.MFA_KEY_FILE!);
}
