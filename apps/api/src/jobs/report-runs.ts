import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Client, ClientBase } from 'pg';
import { sha256Buffer, storedPath, writeStored } from '../common/storage/storage';
import * as schema from '../db/generated/schema';
import { CatalogService } from '../modules/frameworks/catalog.service';
import { can } from '../modules/rbac/permissions';
import type { Role } from '../modules/rbac/roles';
import { nextRunAt } from '../modules/reporting/indicators';
import { ReportBuilder } from '../modules/reporting/report-builder';
import { renderCsv, renderJson, renderPdf } from '../modules/reporting/report-doc';
import type { TemplateCode } from '../modules/reporting/reporting.schemas';
import { TEMPLATES } from '../modules/reporting/templates';

interface Run {
  id: string;
  organization_id: string;
  requested_by: string | null;
  template_code: TemplateCode;
  output_format: 'PDF' | 'CSV' | 'JSON';
  title: string | null;
  parameters: { frameworkCode?: string; view?: 'entity' | 'group' };
  recipients: string[];
}

/** O utilizador ainda pode ver este modelo nesta organização? (papéis efetivos atuais) */
async function canReceive(
  db: ClientBase,
  userId: string,
  orgId: string,
  template: TemplateCode,
): Promise<boolean> {
  const { rows } = await db.query<{ roles: Role[] | null }>(
    'SELECT roles FROM auth_org_context($1::uuid, $2::uuid)',
    [userId, orgId],
  );
  const roles = rows[0]?.roles ?? [];
  const t = TEMPLATES[template];
  return can(roles, t.requires, 'read') && (!t.group || can(roles, 'dashboards.group.view', 'read'));
}

/**
 * Relatórios em fila (report_runs QUEUED, tipo REPORT): monta o documento, gera PDF/CSV/JSON, grava em
 * storage/reports com SHA-256 e notifica o requerente e os destinatários que ainda têm permissão para o modelo.
 */
export async function processQueuedGenericReports(
  db: ClientBase,
): Promise<{ completed: number; failed: number }> {
  const catalog = new CatalogService(drizzle(db as unknown as Client, { schema }) as never);
  const builder = new ReportBuilder(drizzle(db as unknown as Client, { schema }), catalog);
  let completed = 0;
  let failed = 0;
  for (;;) {
    const { rows } = await db.query<Run>(
      `UPDATE report_runs SET status = 'RUNNING', started_at = now()
        WHERE id = (SELECT id FROM report_runs WHERE status = 'QUEUED' AND report_type = 'REPORT'
                     ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1)
        RETURNING id, organization_id, requested_by, template_code, output_format, title, parameters, recipients`,
    );
    const run = rows[0];
    if (!run) break;
    const users = [...new Set([run.requested_by, ...(run.recipients ?? [])].filter((u): u is string => !!u))];
    try {
      if (!run.template_code || !TEMPLATES[run.template_code])
        throw new Error('Modelo de relatório desconhecido');
      const doc = await builder.build({
        organizationId: run.organization_id,
        templateCode: run.template_code,
        title: run.title,
        parameters: run.parameters ?? {},
      });
      const fmt = run.output_format ?? 'PDF';
      const buf = fmt === 'CSV' ? renderCsv(doc) : fmt === 'JSON' ? renderJson(doc) : await renderPdf(doc);
      const rel = storedPath('reports', run.organization_id, randomUUID(), fmt.toLowerCase());
      await writeStored(rel, buf);
      await db.query(
        `UPDATE report_runs SET status = 'COMPLETED', file_path = $2, sha256_hash = $3, file_size_bytes = $4,
                data_as_of = $5, completed_at = now(), error = NULL WHERE id = $1`,
        [run.id, rel, sha256Buffer(buf), buf.length, doc.dataAsOf],
      );
      for (const u of users)
        if (await canReceive(db, u, run.organization_id, run.template_code))
          await db.query(
            `INSERT INTO notifications (user_id, organization_id, category, title, link)
             VALUES ($1, $2, 'REPORT_READY', left($3, 255), '/reports?tab=runs')`,
            [u, run.organization_id, `Relatório pronto: ${doc.title}`],
          );
      completed++;
    } catch (err) {
      failed++;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[worker] relatório ${run.id} falhou:`, err);
      await db.query(
        `UPDATE report_runs SET status = 'FAILED', error = $2, completed_at = now() WHERE id = $1`,
        [run.id, msg.slice(0, 2000)],
      );
      if (run.requested_by)
        await db.query(
          `INSERT INTO notifications (user_id, organization_id, category, title, link)
           VALUES ($1, $2, 'REPORT_READY', 'Falha na geração de um relatório', '/reports?tab=runs')`,
          [run.requested_by, run.organization_id],
        );
    }
  }
  return { completed, failed };
}

/** Relatórios agendados com execução devida: cria a execução (em nome de quem criou o modelo) e reagenda. */
export async function enqueueScheduledReports(db: ClientBase): Promise<number> {
  const { rows } = await db.query<{
    id: string;
    organization_id: string;
    template_code: TemplateCode;
    name: string;
    parameters: Record<string, unknown>;
    output_format: string;
    schedule_cron: 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';
    recipients: string[];
    created_by: string | null;
  }>(
    `SELECT id, organization_id, template_code, name, parameters, output_format, schedule_cron, recipients, created_by
       FROM report_definitions
      WHERE is_active AND schedule_cron IS NOT NULL AND next_run_at <= now()
      FOR UPDATE SKIP LOCKED`,
  );
  let n = 0;
  for (const d of rows) {
    // Quem criou o modelo tem de continuar a poder gerir relatórios e ver o modelo nesta organização.
    const ok =
      d.created_by &&
      (await canReceive(db, d.created_by, d.organization_id, d.template_code)) &&
      can(
        ((
          await db.query<{ roles: Role[] | null }>('SELECT roles FROM auth_org_context($1::uuid, $2::uuid)', [
            d.created_by,
            d.organization_id,
          ])
        ).rows[0]?.roles ?? []) as Role[],
        'reports.manage',
        'write',
      );
    const next = nextRunAt(d.schedule_cron, new Date()).toISOString();
    if (!ok) {
      await db.query('UPDATE report_definitions SET next_run_at = $2, is_active = false WHERE id = $1', [
        d.id,
        next,
      ]);
      continue;
    }
    await db.query(
      `INSERT INTO report_runs (organization_id, report_definition_id, requested_by, report_type, template_code,
                                output_format, title, parameters, recipients)
       VALUES ($1, $2, $3, 'REPORT', $4, $5, $6, $7, $8)`,
      [
        d.organization_id,
        d.id,
        d.created_by,
        d.template_code,
        d.output_format,
        d.name,
        d.parameters,
        d.recipients,
      ],
    );
    await db.query('UPDATE report_definitions SET next_run_at = $2, last_run_at = now() WHERE id = $1', [
      d.id,
      next,
    ]);
    n++;
  }
  return n;
}
