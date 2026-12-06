import 'reflect-metadata';
import { Client } from 'pg';
import { PgBoss } from 'pg-boss';
import { loadConfig } from './config';
import { expireExceptions } from './jobs/exceptions-expiry';
import { processQueuedReports, requeueStale } from './jobs/audit-pack';
import { maintainEvidence } from './jobs/evidence-expiry';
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

  // Cofre de evidências: expiração, controlos sem evidência válida, prazos PBC/CAPA e tokens de coletores (00:30).
  const EVIDENCE = 'evidence-expiry';
  await boss.createQueue(EVIDENCE);
  await boss.schedule(EVIDENCE, '30 0 * * *', null, { tz: 'Europe/Lisbon' });
  await boss.work(EVIDENCE, async () => {
    const r = await asSystem(maintainEvidence);
    console.log(`[worker] evidências: ${JSON.stringify(r)}`);
  });
  await boss.send(EVIDENCE, {});

  // Pacotes de auditoria: a API insere report_runs (QUEUED) e faz pg_notify('report_runs'); o worker escuta o canal
  // e, como rede de segurança, varre a fila a cada minuto. As execuções são reclamadas com SKIP LOCKED.
  let draining: Promise<void> = Promise.resolve();
  const drain = () => {
    draining = draining
      .then(async () => {
        const r = await asSystem(processQueuedReports);
        if (r.completed || r.failed) console.log(`[worker] pacotes de auditoria: ${JSON.stringify(r)}`);
      })
      .catch((err) => console.error('[worker] fila de relatórios', err));
    return draining;
  };
  await asSystem((db) => requeueStale(db));
  const REPORTS = 'report-runs-sweep';
  await boss.createQueue(REPORTS);
  await boss.schedule(REPORTS, '* * * * *', null, { tz: 'Europe/Lisbon' });
  await boss.work(REPORTS, async () => {
    await asSystem((db) => requeueStale(db));
    await drain();
  });
  const listener = new Client({ connectionString: ownerUrl });
  await listener.connect();
  listener.on('notification', () => void drain());
  listener.on('error', (err) => console.error('[worker] LISTEN report_runs', err));
  await listener.query('LISTEN report_runs');
  void drain();

  const stop = async () => {
    await listener.end().catch(() => {});
    await boss.stop({ graceful: true });
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

void main();
