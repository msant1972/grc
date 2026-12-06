import 'reflect-metadata';
import { PgBoss } from 'pg-boss';
import { loadConfig } from './config';

/**
 * Processo worker (PM2 fork, 1 instância): único sítio onde correm tarefas agendadas e assíncronas.
 * Os handlers são registados nas fases seguintes (snapshots, expiração de evidências, relatórios...).
 */
async function main() {
  const config = loadConfig();
  const boss = new PgBoss({ connectionString: config.DATABASE_OWNER_URL ?? config.DATABASE_URL, schema: 'pgboss' });
  boss.on('error', (err) => console.error('[worker] pg-boss error', err));
  await boss.start();
  console.log('[worker] pg-boss iniciado');

  const stop = async () => {
    await boss.stop({ graceful: true });
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

void main();
