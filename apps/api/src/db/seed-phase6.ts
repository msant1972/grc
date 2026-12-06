import { randomBytes, randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { sha256Buffer, storedPath, writeStored } from '../common/storage/storage';

/** PDF mínimo válido (uma página, Helvetica) para evidências de demonstração. */
export function simplePdf(title: string, lines: string[]): Buffer {
  const ascii = (s: string) =>
    s
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^\x20-\x7e]/g, '-')
      .replace(/([()\\])/g, '\\$1');
  const body = [`BT /F1 16 Tf 56 780 Td (${ascii(title)}) Tj ET`]
    .concat(lines.map((l, i) => `BT /F1 11 Tf 56 ${740 - i * 18} Td (${ascii(l)}) Tj ET`))
    .join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(body)} >>\nstream\n${body}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysFrom = (n: number) => new Date(Date.now() + n * 86_400_000);

/**
 * Fase 6: cofre de evidências com ficheiros reais, coletor automático, auditoria interna em curso (PBC, constatações,
 * testes), auditoria SOC 2 Type II planeada e auditoria de certificação. Só na primeira execução.
 */
export async function seedPhase6Demo(db: Client, logisticaId: string) {
  // Evidências de demonstração das fases anteriores passam a ter ficheiro real (para o download e o pacote).
  const placeholders = await db.query<{
    id: string;
    organization_id: string;
    title: string;
    created_at: Date;
  }>(`SELECT id, organization_id, title, created_at FROM evidences WHERE file_path = 'demo://evidencia'`);
  for (const p of placeholders.rows) {
    const buf = Buffer.from(
      `${p.title}\n\nEvidência gerada automaticamente para a demonstração da plataforma.\nCriada em ${p.created_at.toISOString()}.\n`,
      'utf8',
    );
    const rel = storedPath('evidence', p.organization_id, p.id, 'txt', p.created_at);
    await writeStored(rel, buf);
    await db.query(
      `UPDATE evidences SET file_path = $2, mime_type = 'text/plain; charset=utf-8', file_size_bytes = $3, sha256_hash = $4,
              original_filename = 'evidencia-demo.txt' WHERE id = $1`,
      [p.id, rel, buf.length, sha256Buffer(buf)],
    );
  }

  const done = await db.query(`SELECT 1 FROM audits WHERE organization_id = $1 LIMIT 1`, [logisticaId]);
  if (done.rowCount) return;

  const uid = async (email: string) =>
    (await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])).rows[0]!.id;
  const lCiso = await uid('logistica.ciso@demo.local');
  const lAdmin = await uid('logistica.admin@demo.local');
  const lDpo = await uid('logistica.dpo@demo.local');
  const lAuditor = await uid('logistica.auditor@demo.local');
  const oc = async (code: string) =>
    (
      await db.query<{ id: string }>(
        `SELECT oc.id FROM organization_controls oc JOIN framework_controls fc ON fc.id = oc.control_id
           JOIN frameworks f ON f.id = fc.framework_id WHERE oc.organization_id = $1 AND f.is_pivot AND fc.control_code = $2`,
        [logisticaId, code],
      )
    ).rows[0]!.id;
  const ctl = {
    policy: await oc('A.5.1'),
    access: await oc('A.5.15'),
    supplierContract: await oc('A.5.20'),
    incident: await oc('A.5.24'),
    training: await oc('A.6.3'),
    vuln: await oc('A.8.8'),
    backup: await oc('A.8.13'),
    logging: await oc('A.8.15'),
  };
  const freq: Array<[string, string]> = [
    [ctl.backup, 'WEEKLY'],
    [ctl.vuln, 'MONTHLY'],
    [ctl.access, 'QUARTERLY'],
    [ctl.training, 'ANNUAL'],
    [ctl.logging, 'CONTINUOUS'],
    [ctl.policy, 'ANNUAL'],
  ];
  for (const [id, f] of freq) {
    await db.query(
      `UPDATE organization_controls SET control_frequency = $2, owner_user_id = coalesce(owner_user_id, $3) WHERE id = $1`,
      [id, f, lAdmin],
    );
  }

  const evidence = async (o: {
    title: string;
    file: Buffer;
    ext: string;
    mime: string;
    controls: string[];
    validFrom: Date;
    validUntil: Date | null;
    by?: string | null;
    source?: 'MANUAL_UPLOAD' | 'API_WEBHOOK';
    collectorId?: string;
    name?: string;
  }) => {
    const id = randomUUID();
    const rel = storedPath('evidence', logisticaId, id, o.ext, o.validFrom);
    await writeStored(rel, o.file);
    const until = o.validUntil ? iso(o.validUntil) : null;
    const today = iso(new Date());
    const status = !until
      ? 'VALID'
      : until < today
        ? 'EXPIRED'
        : until <= iso(daysFrom(15))
          ? 'EXPIRING_SOON'
          : 'VALID';
    await db.query(
      `INSERT INTO evidences (id, organization_id, title, source_type, file_path, mime_type, file_size_bytes, sha256_hash,
                              status, valid_from, valid_until, uploaded_by, original_filename, collector_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        id,
        logisticaId,
        o.title,
        o.source ?? 'MANUAL_UPLOAD',
        rel,
        o.mime,
        o.file.length,
        sha256Buffer(o.file),
        status,
        iso(o.validFrom),
        until,
        o.source === 'API_WEBHOOK' ? null : (o.by ?? lCiso),
        o.name ?? `${o.title.slice(0, 60)}.${o.ext}`,
        o.collectorId ?? null,
        o.validFrom.toISOString(),
      ],
    );
    for (const c of o.controls)
      await db.query(
        `INSERT INTO control_evidences (organization_id, organization_control_id, evidence_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [logisticaId, c, id],
      );
    return id;
  };
  const PDF = 'application/pdf';

  const polEv = await evidence({
    title: 'Política de Segurança da Informação v1.0 (aprovada)',
    file: simplePdf('Politica de Seguranca da Informacao - TechLogistica', [
      'Versao 1.0 aprovada pela Administracao.',
      'Ambito: todas as operacoes e sistemas da TechLogistica S.A.',
      'Revisao anual obrigatoria.',
    ]),
    ext: 'pdf',
    mime: PDF,
    controls: [ctl.policy],
    validFrom: daysFrom(-90),
    validUntil: daysFrom(275),
  });
  // Relatórios semanais de cópias de segurança (com duas semanas em falta: lacunas na janela SOC 2).
  const backupEvs: string[] = [];
  for (let w = 21; w >= 0; w--) {
    if (w === 9 || w === 4) continue;
    const at = daysFrom(-w * 7 - 1);
    backupEvs.push(
      await evidence({
        title: `Relatório de cópias de segurança — ${iso(at)}`,
        file: simplePdf('Relatorio semanal de copias de seguranca', [
          `Semana terminada em ${iso(at)}`,
          'Tarefas: 42 concluidas, 0 falhadas.',
          'Teste de reposicao por amostragem: OK.',
        ]),
        ext: 'pdf',
        mime: PDF,
        controls: [ctl.backup],
        validFrom: at,
        validUntil: new Date(at.getTime() + 120 * 86_400_000),
        by: lAdmin,
      }),
    );
  }
  const accessEv = await evidence({
    title: 'Revisão trimestral de acessos privilegiados — T2',
    file: Buffer.from(
      'utilizador;sistema;perfil;decisao\nadmin.erp;ERP;Administrador;Mantido\nfornecedor.x;VPN;Acesso remoto;Removido\n',
      'utf8',
    ),
    ext: 'csv',
    mime: 'text/csv; charset=utf-8',
    controls: [ctl.access],
    validFrom: daysFrom(-60),
    validUntil: daysFrom(30),
    by: lAdmin,
  });
  await evidence({
    title: 'Registo de formação de sensibilização 2026',
    file: Buffer.from('colaborador;curso;concluido\nAna;Phishing 2026;sim\nRui;Phishing 2026;sim\n', 'utf8'),
    ext: 'csv',
    mime: 'text/csv; charset=utf-8',
    controls: [ctl.training],
    validFrom: daysFrom(-355),
    validUntil: daysFrom(10),
    by: lDpo,
  });
  await evidence({
    title: 'Contrato de subcontratação (Art. 28.º) — CloudCo',
    file: simplePdf('Acordo de tratamento de dados - CloudCo', [
      'Clausulas do Art. 28.o RGPD.',
      'Validade: 1 ano.',
    ]),
    ext: 'pdf',
    mime: PDF,
    controls: [ctl.supplierContract],
    validFrom: daysFrom(-370),
    validUntil: daysFrom(-5),
    by: lDpo,
  });
  await evidence({
    title: 'Plano de resposta a incidentes (aprovado)',
    file: simplePdf('Plano de resposta a incidentes', [
      'Papeis e contactos do CSIRT.',
      'Prazos NIS2: 24h / 72h / 1 mes.',
    ]),
    ext: 'pdf',
    mime: PDF,
    controls: [ctl.incident],
    validFrom: daysFrom(-120),
    validUntil: daysFrom(245),
  });

  // Coletor automático (scanner de vulnerabilidades) e envios mensais.
  const token = `vce_${randomBytes(32).toString('base64url')}`;
  const collector = await db.query<{ id: string }>(
    `INSERT INTO evidence_collectors (organization_id, target_control_id, name, token_hash, token_prefix, validity_days, created_by, received_count, last_received_at)
     SELECT $1, oc.control_id, 'Scanner de vulnerabilidades', $3, $4, 45, $5, 5, now() - interval '3 days'
       FROM organization_controls oc WHERE oc.id = $2 RETURNING id`,
    [logisticaId, ctl.vuln, sha256Buffer(Buffer.from(token)), token.slice(0, 12), lCiso],
  );
  for (let m = 4; m >= 0; m--) {
    const at = daysFrom(-m * 30 - 3);
    const data = {
      scanner: 'scanner-demo',
      scope: '10.0.0.0/24',
      critical: m === 3 ? 1 : 0,
      high: 2 + m,
      medium: 9,
      low: 21,
    };
    await evidence({
      title: `Varrimento de vulnerabilidades — ${iso(at)}`,
      file: Buffer.from(JSON.stringify(data, null, 2), 'utf8'),
      ext: 'json',
      mime: 'application/json',
      controls: [ctl.vuln],
      validFrom: at,
      validUntil: new Date(at.getTime() + 45 * 86_400_000),
      source: 'API_WEBHOOK',
      collectorId: collector.rows[0]!.id,
      name: `scan-${iso(at)}.json`,
    });
  }

  // Auditorias
  const fw = async (code: string) =>
    (await db.query<{ id: string }>('SELECT id FROM frameworks WHERE code = $1', [code])).rows[0]!.id;
  const internal = await db.query<{ id: string }>(
    `INSERT INTO audits (organization_id, title, audit_type, framework_id, lead_auditor_id, scheduled_date, period_start, period_end, status, scope, created_by)
     VALUES ($1, 'Auditoria interna ISO 27001 — 2026', 'INTERNAL_LOCAL', $2, $3, $4, $5, $6, 'IN_PROGRESS',
             'SGSI da TechLogística: operações, TI e armazéns (cláusulas 4–10 e Anexo A).', $7) RETURNING id`,
    [
      logisticaId,
      await fw('ISO27001_2022'),
      lAuditor,
      iso(daysFrom(-14)),
      iso(daysFrom(-365)),
      iso(daysFrom(0)),
      lCiso,
    ],
  );
  const auditId = internal.rows[0]!.id;
  await db.query(
    `INSERT INTO audits (organization_id, title, audit_type, framework_id, audit_firm, scheduled_date, period_start, period_end, status, scope, created_by)
     VALUES ($1, 'SOC 2 Type II — plataforma de rotas', 'SOC2_TYPE_II', $2, 'Firma de auditoria (exemplo)', $3, $4, $5, 'PLANNED',
             'Segurança, disponibilidade e confidencialidade da plataforma de gestão de rotas.', $6),
            ($1, 'Certificação ISO 27001 — auditoria de concessão (fase 2)', 'EXTERNAL_CERTIFICATION', $7, 'Entidade certificadora (exemplo)', $8, NULL, NULL, 'PLANNED', NULL, $6)`,
    [
      logisticaId,
      await fw('SOC2_TSC_2017'),
      iso(daysFrom(45)),
      iso(daysFrom(-150)),
      iso(daysFrom(30)),
      lCiso,
      await fw('ISO27001_2022'),
      iso(daysFrom(60)),
    ],
  );

  const pbc = async (o: {
    description: string;
    control: string;
    assignee: string;
    due: number;
    status: string;
    evidences?: string[];
    comment?: string;
  }) => {
    const submitted = o.status !== 'OPEN';
    const reviewed = o.status === 'ACCEPTED' || o.status === 'RETURNED';
    await db.query(
      `INSERT INTO audit_requests (organization_id, audit_id, organization_control_id, description, assignee_id, due_date, status, evidence_ids,
                                   submitted_at, submitted_by, reviewed_at, reviewed_by, review_comment)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        logisticaId,
        auditId,
        o.control,
        o.description,
        o.assignee,
        iso(daysFrom(o.due)),
        o.status,
        o.evidences ?? [],
        submitted ? daysFrom(-5).toISOString() : null,
        submitted ? o.assignee : null,
        reviewed ? daysFrom(-2).toISOString() : null,
        reviewed ? lAuditor : null,
        o.comment ?? null,
      ],
    );
  };
  await pbc({
    description: 'Política de segurança aprovada e evidência da sua comunicação',
    control: ctl.policy,
    assignee: lCiso,
    due: -7,
    status: 'ACCEPTED',
    evidences: [polEv],
  });
  await pbc({
    description: 'Relatórios de cópias de segurança e testes de reposição (últimos 3 meses)',
    control: ctl.backup,
    assignee: lAdmin,
    due: 3,
    status: 'SUBMITTED',
    evidences: backupEvs.slice(-12),
  });
  await pbc({
    description: 'Revisões trimestrais de acessos privilegiados',
    control: ctl.access,
    assignee: lAdmin,
    due: 5,
    status: 'RETURNED',
    evidences: [accessEv],
    comment: 'Falta a revisão do primeiro trimestre.',
  });
  await pbc({
    description: 'Registos de formação de sensibilização do pessoal',
    control: ctl.training,
    assignee: lDpo,
    due: -3,
    status: 'OPEN',
  });
  await pbc({
    description: 'Configuração de retenção e revisão dos registos de eventos (SIEM)',
    control: ctl.logging,
    assignee: lAdmin,
    due: 10,
    status: 'OPEN',
  });

  const finding = async (
    type: string,
    description: string,
    control: string,
    owner: string | null,
    due: number | null,
    status = 'OPEN',
    root?: string,
    action?: string,
  ) =>
    db.query(
      `INSERT INTO audit_findings (organization_id, audit_id, finding_type, description, organization_control_id, control_id, owner_user_id, due_date, status, root_cause, corrective_action, created_by, capa_submitted_at)
       SELECT $1, $2, $3, $4, $5, oc.control_id, $6, $7::date, $8::varchar, $9, $10, $11, CASE WHEN $8::varchar = 'CAPA_SUBMITTED' THEN now() END
         FROM organization_controls oc WHERE oc.id = $5`,
      [
        logisticaId,
        auditId,
        type,
        description,
        control,
        owner,
        due === null ? null : iso(daysFrom(due)),
        status,
        root ?? null,
        action ?? null,
        lAuditor,
      ],
    );
  await finding(
    'MINOR_NC',
    'A revisão de acessos privilegiados do 1.º trimestre não foi realizada nem documentada.',
    ctl.access,
    lAdmin,
    170,
  );
  await finding(
    'MINOR_NC',
    'Duas semanas sem relatório de cópias de segurança no período auditado.',
    ctl.backup,
    lAdmin,
    150,
    'CAPA_SUBMITTED',
    'O relatório dependia de envio manual durante as férias do responsável.',
    'Envio automático do relatório pelo coletor da plataforma e responsável suplente nomeado.',
  );
  await finding(
    'OBSERVATION',
    'O teste de reposição não é feito num ambiente isolado.',
    ctl.backup,
    null,
    null,
  );
  await finding(
    'OFI',
    'Automatizar a recolha mensal de evidências de registo de eventos com um coletor.',
    ctl.logging,
    null,
    null,
  );

  await db.query(
    `INSERT INTO control_tests (organization_id, organization_control_id, audit_id, test_type, test_procedure, control_frequency,
                                population_size, sample_size, exceptions_found, result, tested_by, tested_at, conclusion, sample_evidence_ids, created_by)
     VALUES ($1, $2, $3, 'DESIGN', 'Inspeção da política, da ata de aprovação e da evidência de comunicação.', 'ANNUAL', 1, 1, 0, 'PASSED', $4, now() - interval '3 days',
             'O desenho do controlo é adequado.', $5, $4)`,
    [logisticaId, ctl.policy, auditId, lAuditor, [polEv]],
  );
  await db.query(
    `INSERT INTO control_tests (organization_id, organization_control_id, audit_id, test_type, test_procedure, control_frequency, period_start, period_end,
                                population_size, sample_size, exceptions_found, exceptions_description, result, tested_by, tested_at, conclusion, sample_evidence_ids, created_by)
     VALUES ($1, $2, $3, 'OPERATING_EFFECTIVENESS', 'Seleção aleatória de semanas e verificação do relatório e do teste de reposição.', 'WEEKLY', $4, $5,
             22, 10, 2, 'Duas semanas sem relatório (semanas 4 e 9 antes da data de teste).', 'FAILED', $6, now() - interval '2 days',
             'Controlo não eficaz no período: ver NC menor associada.', $7, $6)`,
    [
      logisticaId,
      ctl.backup,
      auditId,
      iso(daysFrom(-154)),
      iso(daysFrom(0)),
      lAuditor,
      backupEvs.slice(0, 8),
    ],
  );
  await db.query(
    `INSERT INTO control_tests (organization_id, organization_control_id, audit_id, test_type, test_procedure, control_frequency, period_start, period_end,
                                population_size, sample_size, created_by)
     VALUES ($1, $2, $3, 'OPERATING_EFFECTIVENESS', 'Inspeção dos relatórios mensais do scanner e do tratamento das vulnerabilidades críticas.', 'MONTHLY', $4, $5, 5, 2, $6)`,
    [logisticaId, ctl.vuln, auditId, iso(daysFrom(-150)), iso(daysFrom(0)), lAuditor],
  );
  console.log('[seed] fase 6: evidências, coletor, auditorias, PBC, constatações e testes de demonstração');
}
