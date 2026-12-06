import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ClientBase } from 'pg';
import { ZipFile } from 'yazl';
import { extensionOf } from '../common/storage/file-type';
import { resolveStored, storedPath } from '../common/storage/storage';
import { toCsv } from '../common/util/csv';

interface Run {
  id: string;
  organization_id: string;
  requested_by: string | null;
  parameters: { frameworkId?: string; auditId?: string | null };
}

interface ManifestEntry {
  path: string;
  sha256: string;
  size: number;
  evidenceId?: string;
  recordedSha256?: string;
  integrity?: 'OK' | 'MISMATCH' | 'MISSING';
}

const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

function hashFile(abs: string): Promise<{ sha256: string; size: number }> {
  return new Promise((ok, fail) => {
    const h = createHash('sha256');
    let size = 0;
    createReadStream(abs)
      .on('data', (c) => {
        h.update(c);
        size += (c as Buffer).length;
      })
      .on('error', fail)
      .on('end', () => ok({ sha256: h.digest('hex'), size }));
  });
}

/** Nome de ficheiro/pasta seguro dentro do ZIP. */
const safe = (s: string, max = 80) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._]+/, '')
    .slice(0, max) || 'item';

const fmtDate = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? '' : String(d));

/**
 * Pacotes de auditoria em fila (report_runs QUEUED, tipo AUDIT_PACK). Cada execução é reclamada com
 * FOR UPDATE SKIP LOCKED, pelo que vários disparos (LISTEN e varrimento periódico) não a duplicam.
 */
export async function processQueuedReports(db: ClientBase): Promise<{ completed: number; failed: number }> {
  let completed = 0;
  let failed = 0;
  for (;;) {
    const { rows } = await db.query<Run>(
      `UPDATE report_runs SET status = 'RUNNING', started_at = now()
        WHERE id = (SELECT id FROM report_runs WHERE status = 'QUEUED' AND report_type = 'AUDIT_PACK'
                     ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1)
        RETURNING id, organization_id, requested_by, parameters`,
    );
    const run = rows[0];
    if (!run) break;
    try {
      const r = await buildAuditPack(db, run);
      await db.query(
        `UPDATE report_runs SET status = 'COMPLETED', file_path = $2, sha256_hash = $3, file_size_bytes = $4,
                data_as_of = $5, completed_at = now(), error = NULL WHERE id = $1`,
        [run.id, r.path, r.sha256, r.size, r.dataAsOf],
      );
      if (run.requested_by)
        await db.query(
          `INSERT INTO notifications (user_id, organization_id, category, title, link)
           VALUES ($1, $2, 'REPORT_READY', 'Pacote de auditoria pronto para download', '/audits?tab=pack')`,
          [run.requested_by, run.organization_id],
        );
      completed++;
    } catch (err) {
      failed++;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[worker] pacote de auditoria ${run.id} falhou:`, err);
      await db.query(
        `UPDATE report_runs SET status = 'FAILED', error = $2, completed_at = now() WHERE id = $1`,
        [run.id, msg.slice(0, 2000)],
      );
      if (run.requested_by)
        await db.query(
          `INSERT INTO notifications (user_id, organization_id, category, title, link)
           VALUES ($1, $2, 'REPORT_READY', 'Falha na geração do pacote de auditoria', '/audits?tab=pack')`,
          [run.requested_by, run.organization_id],
        );
    }
  }
  return { completed, failed };
}

/** Execuções presas em RUNNING (ex.: worker reiniciado a meio) voltam à fila. */
export async function requeueStale(db: ClientBase, minutes = 30): Promise<number> {
  const r = await db.query(
    `UPDATE report_runs SET status = 'QUEUED', started_at = NULL
      WHERE status = 'RUNNING' AND started_at < now() - make_interval(mins => $1)`,
    [minutes],
  );
  return r.rowCount ?? 0;
}

/**
 * Gera o ZIP (secção 4.8): sumário executivo, SoA e registo de riscos em CSV, políticas aprovadas, evidências por
 * código de controlo, artefactos da auditoria (PBC, constatações, testes) e manifest_integridade.json com o SHA-256
 * de cada ficheiro e a verificação das evidências contra o hash registado no carregamento.
 */
export async function buildAuditPack(db: ClientBase, run: Run) {
  const dataAsOf = new Date();
  const orgId = run.organization_id;
  const auditId = run.parameters.auditId ?? null;
  const [org] = (
    await db.query(`SELECT id, name, path::text AS path FROM organizations WHERE id = $1`, [orgId])
  ).rows;
  if (!org) throw new Error('Organização inexistente');
  const audit = auditId
    ? (await db.query(`SELECT * FROM audits WHERE id = $1 AND organization_id = $2`, [auditId, orgId]))
        .rows[0]
    : null;
  if (auditId && !audit) throw new Error('Auditoria inexistente');
  const frameworkId: string = audit?.framework_id ?? run.parameters.frameworkId;
  const [fw] = (await db.query(`SELECT id, code, name FROM frameworks WHERE id = $1`, [frameworkId])).rows;
  if (!fw) throw new Error('Referencial inexistente');
  const periodStart: string | null = audit?.period_start ? fmtDate(audit.period_start).slice(0, 10) : null;
  const periodEnd: string | null = audit?.period_end ? fmtDate(audit.period_end).slice(0, 10) : null;

  const zip = new ZipFile();
  const manifest: ManifestEntry[] = [];
  const mtime = dataAsOf;
  const addText = (path: string, content: string) => {
    const buf = Buffer.from(content, 'utf8');
    zip.addBuffer(buf, path, { mtime });
    manifest.push({ path, sha256: sha256(buf), size: buf.length });
  };

  // 1. Declaração de aplicabilidade do referencial.
  const soa = (
    await db.query(
      `SELECT fc.control_code, fc.title, fc.domain, oc.is_applicable, oc.justification, oc.implementation_status,
              oc.control_frequency, u.full_name AS owner,
              (SELECT string_agg(DISTINCT s.control_code, ', ') FROM control_mappings cm
                 JOIN framework_controls s ON s.id = cm.source_control_id
                WHERE cm.target_control_id = fc.id AND s.framework_id = $2 AND s.framework_id <> fc.framework_id
                  AND cm.is_active) AS mapped_from,
              (SELECT count(*) FROM control_evidences ce JOIN evidences e ON e.id = ce.evidence_id
                WHERE ce.organization_control_id = oc.id AND e.status IN ('VALID', 'EXPIRING_SOON')
                  AND (e.valid_until IS NULL OR e.valid_until >= current_date))::int AS valid_evidence,
              (SELECT t.result || ' (' || to_char(t.tested_at, 'YYYY-MM-DD') || ')' FROM control_tests t
                WHERE t.organization_control_id = oc.id AND t.result <> 'PENDING'
                ORDER BY t.tested_at DESC NULLS LAST LIMIT 1) AS last_test
         FROM organization_controls oc
         JOIN framework_controls fc ON fc.id = oc.control_id
         LEFT JOIN users u ON u.id = oc.owner_user_id
        WHERE oc.organization_id = $1 AND (fc.framework_id = $2 OR fc.id IN (SELECT cm.target_control_id FROM control_mappings cm
                   JOIN framework_controls s ON s.id = cm.source_control_id
                  WHERE s.framework_id = $2 AND cm.is_active))
        ORDER BY fc.sort_order, fc.control_code`,
      [orgId, frameworkId],
    )
  ).rows;
  addText(
    '01_declaracao_aplicabilidade.csv',
    toCsv(
      [
        'Controlo',
        'Requisitos do referencial',
        'Título',
        'Domínio',
        'Aplicável',
        'Justificação',
        'Estado',
        'Frequência',
        'Responsável',
        'Evidências válidas',
        'Último teste',
      ],
      soa.map((r) => [
        r.control_code,
        r.mapped_from,
        r.title,
        r.domain,
        r.is_applicable ? 'Sim' : 'Não',
        r.justification,
        r.implementation_status,
        r.control_frequency,
        r.owner,
        r.valid_evidence,
        r.last_test,
      ]),
    ),
  );
  const [soaSnap] = (
    await db.query(
      `SELECT version_label, sha256_hash, approved_at FROM soa_snapshots WHERE organization_id = $1
        ORDER BY created_at DESC LIMIT 1`,
      [orgId],
    )
  ).rows;

  // 2. Registo de riscos.
  const risks = (
    await db.query(
      `SELECT r.title, r.inherent_likelihood, r.inherent_impact, r.residual_likelihood, r.residual_impact,
              r.treatment_strategy, r.status, u.full_name AS owner, r.created_at
         FROM risks r LEFT JOIN users u ON u.id = r.owner_user_id
        WHERE r.organization_id = $1
        ORDER BY r.inherent_likelihood * r.inherent_impact DESC, r.title`,
      [orgId],
    )
  ).rows;
  addText(
    '02_registo_riscos.csv',
    toCsv(
      [
        'Risco',
        'Prob. inerente',
        'Impacto inerente',
        'Nível inerente',
        'Prob. residual',
        'Impacto residual',
        'Nível residual',
        'Tratamento',
        'Estado',
        'Responsável',
        'Criado em',
      ],
      risks.map((r) => [
        r.title,
        r.inherent_likelihood,
        r.inherent_impact,
        r.inherent_likelihood * r.inherent_impact,
        r.residual_likelihood,
        r.residual_impact,
        r.residual_likelihood && r.residual_impact ? r.residual_likelihood * r.residual_impact : '',
        r.treatment_strategy,
        r.status,
        r.owner,
        fmtDate(r.created_at).slice(0, 10),
      ]),
    ),
  );

  // 3. Políticas em vigor (última versão aprovada/publicada): próprias e de grupo herdadas dos ascendentes.
  const policies = (
    await db.query(
      `SELECT DISTINCT ON (p.id) p.code, p.title, p.scope, v.version_number, v.status, v.content_markdown,
              v.sha256_hash, v.approved_at, o.name AS org_name
         FROM policies p
         JOIN policy_versions v ON v.policy_id = p.id AND v.status IN ('APPROVED', 'PUBLISHED')
         JOIN organizations o ON o.id = p.organization_id
        WHERE p.organization_id = $1
           OR (p.scope <> 'LOCAL' AND o.path @> (SELECT path FROM organizations WHERE id = $1))
        ORDER BY p.id, (v.status = 'PUBLISHED') DESC, v.approved_at DESC NULLS LAST`,
      [orgId],
    )
  ).rows;
  for (const p of policies) {
    const header = `<!-- ${p.code} v${p.version_number} · ${p.status} · ${p.org_name} · aprovada em ${fmtDate(p.approved_at)} · sha256 ${p.sha256_hash ?? '-'} -->\n\n`;
    addText(
      `03_politicas/${safe(p.code, 40)}_v${safe(p.version_number, 20)}.md`,
      header + p.content_markdown,
    );
  }

  // 4. Evidências por código de controlo.
  const evParams: unknown[] = [orgId, frameworkId];
  let evFilter = `e.status IN ('VALID', 'EXPIRING_SOON') AND (e.valid_until IS NULL OR e.valid_until >= current_date)`;
  if (periodStart && periodEnd) {
    // Janela da auditoria: evidência produzida no período ou válida durante ele (mesmo que já expirada hoje).
    evParams.push(periodStart, periodEnd);
    evFilter = `e.status <> 'REJECTED' AND e.valid_from <= $4::date AND (e.valid_until IS NULL OR e.valid_until >= $3::date)`;
  }
  const evs = (
    await db.query(
      `SELECT e.id, e.title, e.file_path, e.sha256_hash, e.file_size_bytes, e.valid_from, e.valid_until, e.status,
              e.source_type, fc.control_code
         FROM control_evidences ce
         JOIN evidences e ON e.id = ce.evidence_id
         JOIN organization_controls oc ON oc.id = ce.organization_control_id
         JOIN framework_controls fc ON fc.id = oc.control_id
        WHERE ce.organization_id = $1 AND (fc.framework_id = $2 OR fc.id IN (SELECT cm.target_control_id FROM control_mappings cm
                   JOIN framework_controls s ON s.id = cm.source_control_id
                  WHERE s.framework_id = $2 AND cm.is_active)) AND ${evFilter}
        ORDER BY fc.sort_order, fc.control_code, e.valid_from`,
      evParams,
    )
  ).rows;
  let integrityIssues = 0;
  const evIndex: unknown[][] = [];
  for (const e of evs) {
    const ext = extensionOf(e.file_path);
    const path = `04_evidencias/${safe(e.control_code, 40)}/${safe(e.title, 60)}_${String(e.id).slice(0, 8)}.${ext}`;
    let abs: string;
    try {
      abs = resolveStored(e.file_path);
      const h = await hashFile(abs);
      const integrity = h.sha256 === e.sha256_hash ? 'OK' : 'MISMATCH';
      if (integrity !== 'OK') integrityIssues++;
      zip.addFile(abs, path, { mtime });
      manifest.push({
        path,
        sha256: h.sha256,
        size: h.size,
        evidenceId: e.id,
        recordedSha256: e.sha256_hash,
        integrity,
      });
    } catch {
      integrityIssues++;
      manifest.push({
        path,
        sha256: '',
        size: 0,
        evidenceId: e.id,
        recordedSha256: e.sha256_hash,
        integrity: 'MISSING',
      });
    }
    evIndex.push([
      e.control_code,
      e.title,
      path,
      e.source_type,
      fmtDate(e.valid_from).slice(0, 10),
      fmtDate(e.valid_until).slice(0, 10),
      e.status,
      e.sha256_hash,
    ]);
  }
  addText(
    '04_evidencias/indice.csv',
    toCsv(
      [
        'Controlo',
        'Evidência',
        'Ficheiro',
        'Origem',
        'Válida desde',
        'Válida até',
        'Estado',
        'SHA-256 registado',
      ],
      evIndex,
    ),
  );

  // 5. Artefactos da auditoria.
  let findingsSummary = '';
  if (audit) {
    const reqs = (
      await db.query(
        `SELECT r.description, fc.control_code, u.full_name AS assignee, r.due_date, r.status, r.submitted_at,
                r.reviewed_at, r.review_comment, array_length(r.evidence_ids, 1) AS n_evidences
           FROM audit_requests r
           LEFT JOIN organization_controls oc ON oc.id = r.organization_control_id
           LEFT JOIN framework_controls fc ON fc.id = oc.control_id
           LEFT JOIN users u ON u.id = r.assignee_id
          WHERE r.audit_id = $1 ORDER BY r.created_at`,
        [auditId],
      )
    ).rows;
    addText(
      '05_auditoria/pedidos_pbc.csv',
      toCsv(
        [
          'Pedido',
          'Controlo',
          'Responsável',
          'Prazo',
          'Estado',
          'Entregue em',
          'Revisto em',
          'Comentário',
          'N.º evidências',
        ],
        reqs.map((r) => [
          r.description,
          r.control_code,
          r.assignee,
          fmtDate(r.due_date).slice(0, 10),
          r.status,
          fmtDate(r.submitted_at),
          fmtDate(r.reviewed_at),
          r.review_comment,
          r.n_evidences ?? 0,
        ]),
      ),
    );
    const finds = (
      await db.query(
        `SELECT f.finding_type, f.description, fc.control_code, f.root_cause, f.corrective_action, u.full_name AS owner,
                f.due_date, f.status, f.verified_at
           FROM audit_findings f
           LEFT JOIN framework_controls fc ON fc.id = f.control_id
           LEFT JOIN users u ON u.id = f.owner_user_id
          WHERE f.audit_id = $1 ORDER BY f.created_at`,
        [auditId],
      )
    ).rows;
    addText(
      '05_auditoria/constatacoes.csv',
      toCsv(
        [
          'Tipo',
          'Descrição',
          'Controlo',
          'Causa raiz',
          'Ação corretiva',
          'Responsável',
          'Prazo',
          'Estado',
          'Verificada em',
        ],
        finds.map((f) => [
          f.finding_type,
          f.description,
          f.control_code,
          f.root_cause,
          f.corrective_action,
          f.owner,
          fmtDate(f.due_date).slice(0, 10),
          f.status,
          fmtDate(f.verified_at),
        ]),
      ),
    );
    const byType = (t: string) => finds.filter((f) => f.finding_type === t).length;
    findingsSummary = `| Tipo | N.º |\n|---|---|\n| NC maior | ${byType('MAJOR_NC')} |\n| NC menor | ${byType('MINOR_NC')} |\n| Observação | ${byType('OBSERVATION')} |\n| Oportunidade de melhoria | ${byType('OFI')} |\n\nEm aberto: ${finds.filter((f) => f.status !== 'VERIFIED_CLOSED').length}.`;
    const tests = (
      await db.query(
        `SELECT fc.control_code, t.test_type, t.test_procedure, t.control_frequency, t.period_start, t.period_end,
                t.population_size, t.sample_size, t.exceptions_found, t.exceptions_description, t.result, t.conclusion,
                u.full_name AS tester, t.tested_at
           FROM control_tests t
           JOIN organization_controls oc ON oc.id = t.organization_control_id
           JOIN framework_controls fc ON fc.id = oc.control_id
           LEFT JOIN users u ON u.id = t.tested_by
          WHERE t.audit_id = $1 ORDER BY fc.sort_order`,
        [auditId],
      )
    ).rows;
    addText(
      '05_auditoria/testes_controlos.csv',
      toCsv(
        [
          'Controlo',
          'Tipo',
          'Procedimento',
          'Frequência',
          'Início',
          'Fim',
          'População',
          'Amostra',
          'Exceções',
          'Descrição das exceções',
          'Resultado',
          'Conclusão',
          'Testado por',
          'Testado em',
        ],
        tests.map((t) => [
          t.control_code,
          t.test_type === 'DESIGN' ? 'Desenho (ToD)' : 'Eficácia operacional (ToE)',
          t.test_procedure,
          t.control_frequency,
          fmtDate(t.period_start).slice(0, 10),
          fmtDate(t.period_end).slice(0, 10),
          t.population_size,
          t.sample_size,
          t.exceptions_found,
          t.exceptions_description,
          t.result,
          t.conclusion,
          t.tester,
          fmtDate(t.tested_at),
        ]),
      ),
    );
  }

  // 0. Sumário executivo (depois dos dados, para incluir os números).
  const applicable = soa.filter((r) => r.is_applicable);
  const implemented = applicable.filter((r) => r.implementation_status === 'IMPLEMENTED').length;
  const withEvidence = applicable.filter((r) => r.valid_evidence > 0).length;
  const pct = (n: number) => (applicable.length ? `${Math.round((n / applicable.length) * 100)}%` : '—');
  const highRisks = risks.filter(
    (r) => r.inherent_likelihood * r.inherent_impact >= 15 && r.status !== 'CLOSED',
  ).length;
  const summary = `# Pacote de auditoria — ${org.name}

- **Referencial:** ${fw.name} (${fw.code})
${audit ? `- **Auditoria:** ${audit.title} (${audit.audit_type})${periodStart ? `\n- **Período:** ${periodStart} a ${periodEnd}` : ''}\n` : ''}- **Dados à data de:** ${dataAsOf.toISOString()}
- **Gerado por:** plataforma vCISO GRC (pedido ${run.id})

## Estado dos controlos

| Indicador | Valor |
|---|---|
| Controlos no âmbito | ${soa.length} |
| Aplicáveis | ${applicable.length} |
| Implementados | ${implemented} (${pct(implemented)}) |
| Com evidência válida | ${withEvidence} (${pct(withEvidence)}) |
| Em revisão (NEEDS_REVIEW) | ${applicable.filter((r) => r.implementation_status === 'NEEDS_REVIEW').length} |
| Última SoA publicada | ${soaSnap ? `${soaSnap.version_label} (sha256 ${soaSnap.sha256_hash})` : '—'} |

## Riscos

${risks.length} riscos registados; ${highRisks} com nível inerente elevado (≥ 15) ainda não fechados.

## Políticas

${policies.length} políticas aprovadas incluídas (pasta 03_politicas).

## Evidências

${evs.length} ficheiros de evidência incluídos (pasta 04_evidencias, organizados por código de controlo).
${integrityIssues ? `\n**Atenção:** ${integrityIssues} evidência(s) com falha de integridade ou em falta — ver manifest_integridade.json.\n` : '\nTodas as evidências conferem com o SHA-256 registado no carregamento.\n'}
${audit ? `## Constatações\n\n${findingsSummary}\n` : ''}
## Integridade

O ficheiro \`manifest_integridade.json\` lista o SHA-256 de cada ficheiro deste pacote. O hash do próprio ZIP fica
registado na plataforma (report_runs) e no trilho de auditoria.
`;
  addText('00_sumario_executivo.md', summary);

  const manifestJson = JSON.stringify(
    {
      generator: 'vciso-grc',
      runId: run.id,
      organization: { id: org.id, name: org.name },
      framework: { id: fw.id, code: fw.code, name: fw.name },
      audit: audit
        ? { id: audit.id, title: audit.title, type: audit.audit_type, periodStart, periodEnd }
        : null,
      dataAsOf: dataAsOf.toISOString(),
      algorithm: 'SHA-256',
      integrityIssues,
      files: [...manifest].sort((a, b) => a.path.localeCompare(b.path)),
    },
    null,
    2,
  );
  zip.addBuffer(Buffer.from(manifestJson, 'utf8'), 'manifest_integridade.json', { mtime });
  zip.end();

  const rel = storedPath('reports', orgId, run.id, 'zip', dataAsOf);
  const abs = resolveStored(rel);
  await mkdir(dirname(abs), { recursive: true, mode: 0o750 });
  const tmp = join(dirname(abs), `.${run.id}.tmp`);
  try {
    await new Promise<void>((ok, fail) => {
      const out = createWriteStream(tmp, { mode: 0o640 });
      zip.outputStream
        .on('error', fail)
        .pipe(out)
        .on('error', fail)
        .on('close', () => ok());
    });
    await rename(tmp, abs);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
  const { sha256: zipHash } = await hashFile(abs);
  const { size } = await stat(abs);
  await db.query(
    `INSERT INTO audit_logs (organization_id, user_id, action, entity_type, entity_id, payload_diff)
     VALUES ($1, NULL, 'AUDIT_PACK_GENERATED', 'report_runs', $2, $3)`,
    [
      orgId,
      run.id,
      JSON.stringify({ after: { sha256: zipHash, size, files: manifest.length + 1, integrityIssues } }),
    ],
  );
  return {
    path: rel,
    sha256: zipHash,
    size,
    dataAsOf: dataAsOf.toISOString(),
    files: manifest.length + 1,
    integrityIssues,
  };
}
