import { Client } from 'pg';
import { importCatalog } from './catalog';

/** pnpm db:catalog — importa/atualiza o catálogo normativo (db/catalog/*.json). Corre como vciso_owner → vciso_system. */
async function main() {
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error('DATABASE_OWNER_URL é obrigatório');
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query('SET LOCAL ROLE vciso_system');
    const s = await importCatalog(db);
    await db.query('COMMIT');
    console.log(
      `[catalog] ${s.frameworks} referenciais, ${s.controls} requisitos, ${s.mappings} mapeamentos, ${s.measures} medidas, ${s.publicMeasures} medidas públicas, ${s.policyTemplates} templates de políticas novos`,
    );
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error('[catalog]', err instanceof Error ? err.message : err);
  process.exit(1);
});
