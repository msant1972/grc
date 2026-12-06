import 'reflect-metadata';
import { Client } from 'pg';
import { PgBoss } from 'pg-boss';
import { loadConfig } from './config';
import { expireExceptions } from './jobs/exceptions-expiry';
import { sendReminders } from './jobs/governance-reminders';

/**
 * Processo worker (PM2 fork, 1 instância): único sítio onde correm tarefas agendadas e assíncronas.
 * As tarefas de manutenção usam a ligação do dono com SET ROLE vciso_system (BYPASSRLS), porque atravessam tenants.
 */
async function main() {
  const config = loadConfig();
  const ownerUrl = config.DATABASE_OWNER_URL ?? config.DATABASE_URL;
  const boss = new PgBoss({ connectionString: ownerUrl, schema: 'pgboss' });
  boss.on('error', (err) => console.error('[worker] pg-boss error', err));
  await boss.start();
  console.log('[worker] pg-boss iniciado');

  const asSystem = async <T>(fn: (db: Client) => Promise<T>): Promise<T> => {
    const db = new Client({ connectionString: ownerUrl });
    await db.connect();
    try {
      await db.query('SET ROLE vciso_system');
      return await fn(db);
    } finally {
      await db.end();
    }
  };

  // Exceções: expiração diária (00:15) e avisos de expiração próxima.
  const EXCEPTIONS = 'exceptions-expiry';
  await boss.createQueue(EXCEPTIONS);
  await boss.schedule(EXCEPTIONS, '15 0 * * *', null, { tz: 'Europe/Lisbon' });
  await boss.work(EXCEPTIONS, async () => {
    const r = await asSystem(expireExceptions);
    console.log(`[worker] exceções: ${r.expired} expiradas, ${r.warned} avisos`);
  });
  // Recupera o atraso no arranque (ex.: servidor desligado à hora agendada).
  await boss.send(EXCEPTIONS, {});

  // Lembretes de governação, privacidade e fornecedores (07:30).
  const REMINDERS = 'governance-reminders';
  await boss.createQueue(REMINDERS);
  await boss.schedule(REMINDERS, '30 7 * * *', null, { tz: 'Europe/Lisbon' });
  await boss.work(REMINDERS, async () => {
    const r = await asSystem(sendReminders);
    console.log(`[worker] lembretes: ${JSON.stringify(r)}`);
  });
  await boss.send(REMINDERS, {});

  const stop = async () => {
    await boss.stop({ graceful: true });
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

void main();
