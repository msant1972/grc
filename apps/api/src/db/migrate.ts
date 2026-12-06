import { runMigrations } from './migrator';

async function main() {
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error('DATABASE_OWNER_URL não definido');
  const res = await runMigrations(url, (m) => console.log(`[migrate] ${m}`));
  console.log(`[migrate] aplicadas: ${res.applied.length}, já existentes: ${res.skipped.length}`);
}

main().catch((err) => {
  console.error(`[migrate] ${(err as Error).message}`);
  process.exit(1);
});
