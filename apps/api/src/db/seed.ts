import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { Client } from 'pg';
import { childPath } from '../modules/organizations/org-path';
import { ARGON2_OPTIONS } from '../modules/auth/password';
import { MfaCrypto } from '../modules/auth/mfa-crypto';
import { addMonths, plan } from '../modules/incidents/deadlines';
import { screenDpia } from '../modules/privacy/dpia-screening';
import {
  inherentRisk,
  questionnaireScore,
  residualRisk,
  REVIEW_MONTHS,
  tierOf,
} from '../modules/vendors/vendor-tiering';
import { canonicalJson, sha256 } from '../common/util/hash';
import { ensureMandatoryFrameworks, importCatalog } from './catalog';
import { seedPhase6Demo } from './seed-phase6';
import { seedPhase7Demo } from './seed-phase7';

/**
 * Seed: catálogo normativo e super-admin da plataforma (sempre); árvore de demonstração (apenas em development).
 * Corre como vciso_owner com SET ROLE vciso_system (BYPASSRLS). Idempotente.
 */
async function main() {
  const url = process.env.DATABASE_OWNER_URL;
  const email = process.env.SEED_SUPERADMIN_EMAIL;
  const password = process.env.SEED_SUPERADMIN_PASSWORD;
  if (!url || !email || !password)
    throw new Error('DATABASE_OWNER_URL, SEED_SUPERADMIN_EMAIL e SEED_SUPERADMIN_PASSWORD são obrigatórios');

  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query('SET LOCAL ROLE vciso_system');

    const cat = await importCatalog(db);
    console.log(
      `[seed] catálogo: ${cat.frameworks} referenciais, ${cat.controls} requisitos, ${cat.mappings} mapeamentos`,
    );

    const fixed = await ensureMandatoryFrameworks(db);
    if (fixed) console.log(`[seed] ISO 27001 acrescentada a ${fixed} entidades`);

    await upsertUser(db, email, 'Administrador da Plataforma', password, true);
    console.log(`[seed] super-admin: ${email}`);

    if (process.env.NODE_ENV === 'development') {
      await seedDemo(db, password);
    }
    await db.query('COMMIT');
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  } finally {
    await db.end();
  }
}

async function upsertUser(
  db: Client,
  email: string,
  fullName: string,
  password: string,
  superAdmin = false,
): Promise<string> {
  const existing = await db.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [
    email,
  ]);
  if (existing.rows[0]) return existing.rows[0].id;
  const hash = await argon2.hash(password, ARGON2_OPTIONS);
  const res = await db.query<{ id: string }>(
    'INSERT INTO users (email, password_hash, full_name, is_super_admin) VALUES ($1, $2, $3, $4) RETURNING id',
    [email.toLowerCase(), hash, fullName, superAdmin],
  );
  return res.rows[0]!.id;
}

async function upsertOrg(
  db: Client,
  name: string,
  orgType: string,
  parent: { id: string; path: string } | null,
  nis2?: string,
): Promise<{ id: string; path: string }> {
  const existing = await db.query<{ id: string; path: string }>(
    'SELECT id, path::text FROM organizations WHERE name = $1',
    [name],
  );
  if (existing.rows[0]) return existing.rows[0];
  const id = randomUUID();
  const path = childPath(parent?.path ?? null, id);
  await db.query(
    `INSERT INTO organizations (id, parent_id, path, name, org_type, nis2_classification, sector)
     VALUES ($1, $2, $3::ltree, $4, $5, $6, 'Transportes')`,
    [id, parent?.id ?? null, path, name, orgType, nis2 ?? null],
  );
  return { id, path };
}

async function grant(db: Client, userId: string, orgId: string, role: string, inherit: boolean) {
  await db.query(
    `INSERT INTO user_organization_roles (user_id, organization_id, role, inherit_to_children)
     VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, organization_id, role) DO NOTHING`,
    [userId, orgId, role, inherit],
  );
}

async function seedDemo(db: Client, password: string) {
  const holding = await upsertOrg(db, 'Grupo Demo SGPS', 'HOLDING', null, 'ESSENTIAL');
  const logistica = await upsertOrg(db, 'TechLogística S.A.', 'SUBSIDIARY', holding, 'ESSENTIAL');
  const retalho = await upsertOrg(db, 'Retalho Demo Lda.', 'SUBSIDIARY', holding, 'IMPORTANT');
  const armazens = await upsertOrg(db, 'TechLogística — Armazéns Norte', 'BUSINESS_UNIT', logistica);

  const users: Array<[string, string, string, { id: string }, boolean]> = [
    ['holding.admin@demo.local', 'Admin da Holding', 'HOLDING_ADMIN', holding, true],
    ['holding.ciso@demo.local', 'CISO do Grupo', 'HOLDING_CISO', holding, true],
    ['logistica.ciso@demo.local', 'CISO TechLogística', 'SUBSIDIARY_CISO', logistica, false],
    ['logistica.admin@demo.local', 'Admin TechLogística', 'SUBSIDIARY_ADMIN', logistica, true],
    ['retalho.ciso@demo.local', 'CISO Retalho', 'SUBSIDIARY_CISO', retalho, false],
    ['logistica.dpo@demo.local', 'DPO TechLogística', 'DPO', logistica, false],
    ['logistica.board@demo.local', 'Administradora TechLogística', 'ENTITY_BOARD_MEMBER', logistica, false],
    ['logistica.auditor@demo.local', 'Auditora interna TechLogística', 'ENTITY_AUDITOR', logistica, false],
  ];
  for (const [email, name, role, org, inherit] of users) {
    const id = await upsertUser(db, email, name, password);
    await grant(db, id, org.id, role, inherit);
  }
  console.log(
    `[seed] árvore de demonstração com ${users.length} utilizadores (mesma palavra-passe do super-admin)`,
  );

  // Âmbito de referenciais e estado de implementação de demonstração (só na primeira execução).
  const demo: Array<[{ id: string }, string, string[] | null, number]> = [
    [holding, 'ISO27001_2022', null, 55],
    [holding, 'GDPR', null, 45],
    [holding, 'NIS2', null, 0],
    [logistica, 'ISO27001_2022', null, 70],
    [logistica, 'NIS2', null, 0],
    [logistica, 'GDPR', null, 50],
    [logistica, 'SOC2_TSC_2017', ['SECURITY', 'AVAILABILITY', 'CONFIDENTIALITY'], 0],
    [retalho, 'ISO27001_2022', null, 35],
    [retalho, 'NIS2', null, 0],
    [retalho, 'GDPR', null, 40],
    [armazens, 'ISO27001_2022', null, 25],
    [armazens, 'GDPR', null, 20],
  ];
  const already = await db.query('SELECT 1 FROM organization_frameworks WHERE organization_id = $1 LIMIT 1', [
    holding.id,
  ]);
  if (!already.rowCount) {
    for (const [org, code, soc2, maturity] of demo) {
      await activateDemo(db, org.id, code, soc2);
      if (maturity > 0) await demoStatuses(db, org.id, code, maturity);
    }
    console.log('[seed] referenciais e estados de demonstração');
  }
  await seedRiskDemo(db, { holding, logistica, retalho, armazens });
  await seedPhase5Demo(db, { holding, logistica });
  await seedPhase6Demo(db, logistica.id);
  await seedPhase7Demo(db, { holding, logistica });
}

/** Fase 5: políticas, formação, incidente com prazos, privacidade e fornecedores (só na primeira execução). */
async function seedPhase5Demo(db: Client, o: { holding: { id: string }; logistica: { id: string } }) {
  const done = await db.query(`SELECT 1 FROM policies WHERE organization_id = $1 AND code = 'POL-GRP-001'`, [
    o.holding.id,
  ]);
  if (done.rowCount) return;
  const uid = async (email: string) =>
    (await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])).rows[0]!.id;
  const hCiso = await uid('holding.ciso@demo.local');
  const hAdmin = await uid('holding.admin@demo.local');
  const lCiso = await uid('logistica.ciso@demo.local');
  const lAdmin = await uid('logistica.admin@demo.local');
  const lDpo = await uid('logistica.dpo@demo.local');
  const lBoard = await uid('logistica.board@demo.local');
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
  const day = (d: Date) => d.toISOString().slice(0, 10);

  // --- Políticas ---
  const policy = async (
    orgId: string,
    code: string,
    title: string,
    scope: string,
    content: string,
    status: 'PUBLISHED' | 'IN_REVIEW',
    approver: string,
  ) => {
    const p = await db.query<{ id: string }>(
      `INSERT INTO policies (organization_id, code, title, scope, next_review_date) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [orgId, code, title, scope, status === 'PUBLISHED' ? day(addMonths(daysAgo(90), 12)) : null],
    );
    const published = status === 'PUBLISHED';
    const hash = published
      ? sha256(canonicalJson({ policyId: p.rows[0]!.id, code, versionNumber: '1.0', content }))
      : null;
    const v = await db.query<{ id: string }>(
      `INSERT INTO policy_versions (organization_id, policy_id, version_number, content_markdown, status, sha256_hash, approved_by, approved_at, approval_ip, published_at, created_by, change_summary)
       VALUES ($1, $2, '1.0', $3, $4, $5, $6, $7, $8, $7, $6, 'Versão inicial') RETURNING id`,
      [
        orgId,
        p.rows[0]!.id,
        content,
        status,
        hash,
        published ? approver : null,
        published ? daysAgo(90).toISOString() : null,
        published ? '127.0.0.1' : null,
      ],
    );
    return v.rows[0]!.id;
  };
  const grp = await policy(
    o.holding.id,
    'POL-GRP-001',
    'Política de Segurança da Informação do Grupo',
    'MANDATORY_GROUP',
    '# Política de Segurança da Informação\n\n1. A segurança da informação é responsabilidade de todos.\n2. O acesso é concedido pelo princípio do menor privilégio.\n3. Os incidentes são reportados de imediato à equipa de resposta.',
    'PUBLISHED',
    hCiso,
  );
  await policy(
    o.holding.id,
    'POL-GRP-002',
    'Política de Uso Aceitável',
    'MANDATORY_GROUP',
    '# Uso aceitável\n\nRegras de utilização dos sistemas do grupo.',
    'IN_REVIEW',
    hCiso,
  );
  const local = await policy(
    o.logistica.id,
    'POL-TL-001',
    'Controlo de Acessos — TechLogística',
    'LOCAL',
    '# Controlo de acessos\n\nMFA obrigatório em todos os acessos remotos e privilegiados; revisão trimestral de acessos.',
    'PUBLISHED',
    lCiso,
  );
  for (const [vid, users] of [
    [grp, [lCiso, lAdmin, lDpo, lBoard]],
    [local, [lCiso, lAdmin, lDpo, lBoard]],
  ] as const) {
    for (const u of users)
      await db.query(
        `INSERT INTO policy_acknowledgments (policy_version_id, organization_id, user_id, is_board_member, acknowledged_at, requested_at)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
        [
          vid,
          o.logistica.id,
          u,
          u === lBoard,
          u === lCiso || u === lAdmin ? daysAgo(60).toISOString() : null,
          daysAgo(80).toISOString(),
        ],
      );
  }

  // --- Formação e objetivos ---
  const training: Array<[string, string, string, Date | null, string | null]> = [
    [
      lBoard,
      'Cibersegurança para órgãos de direção (NIS2 Art. 20.º)',
      'BOARD',
      daysAgo(200),
      day(addMonths(daysAgo(200), 12)),
    ],
    [lCiso, 'Sensibilização anual 2026', 'STAFF', daysAgo(30), day(addMonths(daysAgo(30), 12))],
    [lAdmin, 'Sensibilização anual 2025', 'STAFF', daysAgo(345), day(addMonths(daysAgo(345), 12))],
    [lDpo, 'Gestão privilegiada de sistemas', 'PRIVILEGED_IT', null, null],
  ];
  for (const [u, course, aud, at, until] of training)
    await db.query(
      `INSERT INTO training_records (organization_id, user_id, course_name, audience, completed_at, valid_until, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [o.logistica.id, u, course, aud, at?.toISOString() ?? null, until, lCiso],
    );
  await db.query(
    `INSERT INTO security_objectives (organization_id, title, kpi_code, target_value, current_value, owner_user_id, due_date, status) VALUES
     ($1, 'MFA em 100% dos acessos remotos', 'KPI-MFA', 100, 82, $2, $3, 'AT_RISK'),
     ($1, 'Formação anual de todos os colaboradores', 'KPI-TRAIN', 100, 75, $2, $3, 'ON_TRACK')`,
    [o.logistica.id, lCiso, day(addMonths(new Date(), 4))],
  );
  await db.query(`UPDATE organizations SET cyber_officer_user_id = $2, contact_point = $3 WHERE id = $1`, [
    o.logistica.id,
    lCiso,
    JSON.stringify({ name: 'SOC TechLogística', email: 'soc@techlogistica.demo', phone: '+351 210 000 000' }),
  ]);

  // --- Incidente significativo em curso (prazos NIS2 a decorrer) ---
  const aware = new Date(Date.now() - 10 * 3_600_000);
  const detected = new Date(aware.getTime() - 30 * 60_000);
  const inc = await db.query<{ id: string }>(
    `INSERT INTO security_incidents (organization_id, title, description, severity, significance_criteria, is_nis2_significant, detected_at, aware_at, status, created_by, triaged_at, malicious_suspected)
     VALUES ($1, 'Ransomware no sistema de gestão de frota', 'Cifra de servidores do TMS; operações de expedição afetadas.', 'CRITICAL',
             '{"severeDisruption": true, "financialLoss": true, "considerableDamage": false}', true, $2, $3, 'OPEN', $4, $3, true) RETURNING id`,
    [o.logistica.id, detected.toISOString(), aware.toISOString(), lCiso],
  );
  const facts = {
    profile: 'PT' as const,
    classification: 'ESSENTIAL',
    trustServiceProvider: false,
    isNis2Significant: true,
    isPersonalDataBreach: false,
    gdprRiskLevel: null,
    gdprRole: 'CONTROLLER' as const,
    detectedAt: detected,
    awareAt: aware,
    impactEndedAt: null,
    resolvedAt: null,
    submitted: {},
  };
  for (const p of plan(facts))
    await db.query(
      `INSERT INTO incident_submissions (incident_id, organization_id, regime, stage, recipient, due_at, payload) VALUES ($1, $2, $3, $4, $5, $6, '{}')`,
      [inc.rows[0]!.id, o.logistica.id, p.regime, p.stage, p.recipient, p.dueAt?.toISOString() ?? null],
    );
  const ew = plan(facts).find((p) => p.stage === 'EARLY_WARNING')!;
  const nt = plan(facts).find((p) => p.stage === 'NOTIFICATION')!;
  await db.query(
    `UPDATE security_incidents SET early_warning_due_at = $2, notification_due_at = $3 WHERE id = $1`,
    [inc.rows[0]!.id, ew.dueAt!.toISOString(), nt.dueAt!.toISOString()],
  );
  for (const [type, content, meta] of [
    ['STATUS_CHANGE', 'Incidente registado', { event: 'CREATED' }],
    ['CONTAINMENT', 'Servidores do TMS isolados da rede; contas de serviço suspensas.', null],
    ['IOC', 'Hash do executável: 3f1a…; domínio C2 update-cdn[.]example', null],
    ['STATUS_CHANGE', 'Escalado à gestão de segurança do grupo', { event: 'ESCALATED' }],
  ] as const)
    await db.query(
      `INSERT INTO incident_timeline_entries (organization_id, incident_id, entry_type, content, metadata, created_by) VALUES ($1, $2, $3, $4, $5, $6)`,
      [o.logistica.id, inc.rows[0]!.id, type, content, meta ? JSON.stringify(meta) : null, lCiso],
    );

  // --- Privacidade ---
  const activity = async (
    name: string,
    purposes: string,
    basis: string,
    subjects: string[],
    data: string[],
    special: boolean,
    retention: string,
    screening: Record<string, boolean>,
  ) => {
    const r = await db.query<{ id: string }>(
      `INSERT INTO processing_activities (organization_id, name, role, purposes, lawful_basis, data_subject_categories, personal_data_categories, special_categories, retention_period, dpia_screening, dpia_required, owner_user_id)
       VALUES ($1, $2, 'CONTROLLER', $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [
        o.logistica.id,
        name,
        purposes,
        basis,
        subjects,
        data,
        special,
        retention,
        JSON.stringify(screening),
        screenDpia(screening).required || special,
        lDpo,
      ],
    );
    return r.rows[0]!.id;
  };
  await activity(
    'Gestão de recursos humanos',
    'Processamento salarial e gestão de pessoal',
    'LEGAL_OBLIGATION',
    ['Trabalhadores'],
    ['Identificação', 'Dados bancários', 'Saúde (baixas)'],
    true,
    '10 anos após cessação',
    { VULNERABLE_SUBJECTS: true },
  );
  const gps = await activity(
    'Geolocalização da frota',
    'Gestão de rotas e segurança dos motoristas',
    'LEGITIMATE_INTERESTS',
    ['Motoristas'],
    ['Localização GPS', 'Identificação'],
    false,
    '12 meses',
    { SYSTEMATIC_MONITORING: true, VULNERABLE_SUBJECTS: true, LARGE_SCALE: true },
  );
  await db.query(
    `INSERT INTO dpias (organization_id, processing_activity_id, title, necessity_assessment, risks_to_rights, mitigation_measures, residual_risk, status, created_by)
     VALUES ($1, $2, 'AIPD — Geolocalização da frota', 'Necessária para a segurança e eficiência operacional; alternativas menos intrusivas avaliadas.',
             '[{"risk":"Monitorização fora do horário de trabalho","likelihood":"MEDIUM","severity":"HIGH"}]',
             'Desativação automática fora do horário; acesso restrito; retenção de 12 meses.', 'MEDIUM', 'IN_REVIEW', $3)`,
    [o.logistica.id, gps, lDpo],
  );
  const keyFile = process.env.MFA_KEY_FILE;
  const dsrId = randomUUID();
  const received = daysAgo(24);
  await db.query(
    `INSERT INTO data_subject_requests (id, organization_id, request_type, requester_reference, requester_details_enc, received_at, due_at, status, assignee_id)
     VALUES ($1, $2, 'ACCESS', 'DSR-2026-014', $3, $4, $5, 'IN_PROGRESS', $6)`,
    [
      dsrId,
      o.logistica.id,
      keyFile
        ? new MfaCrypto(keyFile).encrypt(
            JSON.stringify({ name: 'Titular de demonstração', email: 'titular@exemplo.demo' }),
            `dsr:${dsrId}`,
          )
        : null,
      received.toISOString(),
      addMonths(received, 1).toISOString(),
      lDpo,
    ],
  );

  // --- Fornecedores ---
  const vendor = async (
    orgId: string,
    name: string,
    cat: string,
    dims: [number, number, number],
    shared: boolean,
    personal: boolean,
    clauses: object,
  ) => {
    const d = { dataAccessLevel: dims[0], operationalDependency: dims[1], networkAccess: dims[2] };
    const tier = tierOf(d);
    const r = await db.query<{ id: string }>(
      `INSERT INTO vendors (organization_id, name, service_category, is_group_shared, tier, inherent_risk_score, data_access_level, operational_dependency, network_access, processes_personal_data, contract_clauses_status, status, next_review_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'ACTIVE', $12) RETURNING id`,
      [
        orgId,
        name,
        cat,
        shared,
        tier,
        inherentRisk(d),
        dims[0],
        dims[1],
        dims[2],
        personal,
        JSON.stringify(clauses),
        day(addMonths(daysAgo(30), REVIEW_MONTHS[tier])),
      ],
    );
    return { id: r.rows[0]!.id, inherent: inherentRisk(d) };
  };
  const cloud = await vendor(o.holding.id, 'CloudCo Portugal', 'Cloud IaaS', [5, 5, 4], true, true, {
    INCIDENT_NOTIFICATION: { present: true, hours: 12 },
    RIGHT_TO_AUDIT: { present: true },
    SECURITY_REQUIREMENTS: { present: true },
    SUBCONTRACTING: { present: true },
    BUSINESS_CONTINUITY: { present: true },
    EXIT_STRATEGY: { present: true },
    VULNERABILITY_DISCLOSURE: { present: true },
    DPA_ART28: { present: true },
  });
  const answers = {
    GOVERNANCE: 'YES',
    CERTIFICATION: 'YES',
    ACCESS_CONTROL: 'YES',
    ENCRYPTION: 'YES',
    VULN_MGMT: 'PARTIAL',
    INCIDENT_RESPONSE: 'YES',
    BCP: 'YES',
    SUPPLY_CHAIN: 'PARTIAL',
    PRIVACY: 'YES',
  } as const;
  const score = questionnaireScore(answers);
  await db.query(
    `INSERT INTO vendor_assessments (organization_id, vendor_id, questionnaire_name, responses, calculated_score, reviewed_by, completed_at) VALUES ($1, $2, 'Questionário base de segurança', $3, $4, $5, $6)`,
    [
      o.holding.id,
      cloud.id,
      JSON.stringify({ answers, notes: null }),
      score,
      hCiso,
      daysAgo(30).toISOString(),
    ],
  );
  await db.query(
    `INSERT INTO vendor_assurance_reports (organization_id, vendor_id, report_type, issuer, period_start, period_end, valid_until, opinion, cuecs, reviewed_by, reviewed_at) VALUES
     ($1, $2, 'SOC2_TYPE_II', 'Auditora Independente', $3, $4, $5, 'UNQUALIFIED', $6, $7, now()),
     ($1, $2, 'ISO27001_CERTIFICATE', 'Entidade Certificadora', NULL, NULL, $8, NULL, '[]', $7, now())`,
    [
      o.holding.id,
      cloud.id,
      day(daysAgo(400)),
      day(daysAgo(35)),
      day(addMonths(daysAgo(35), 12)),
      JSON.stringify([
        { description: 'Gestão dos utilizadores e MFA nas contas do cliente', implemented: true },
        { description: 'Cifra dos dados com chaves geridas pelo cliente', implemented: false },
      ]),
      hCiso,
      day(new Date(Date.now() + 45 * 86_400_000)),
    ],
  );
  await db.query(
    `UPDATE vendors SET residual_risk_score = $2, has_iso27001 = true, has_soc2 = true, owner_user_id = $3 WHERE id = $1`,
    [cloud.id, residualRisk(cloud.inherent, score), hAdmin],
  );
  await vendor(o.logistica.id, 'TransRoute SaaS', 'Software de gestão de rotas', [3, 4, 2], false, true, {
    INCIDENT_NOTIFICATION: { present: true, hours: 72 },
    SECURITY_REQUIREMENTS: { present: true },
  });
  await vendor(o.logistica.id, 'Limpezas Industriais Lda.', 'Serviços de limpeza', [1, 2, 1], false, false, {
    SECURITY_REQUIREMENTS: { present: true },
  });
  await db.query(
    `INSERT INTO processing_activity_vendors (organization_id, processing_activity_id, vendor_id, dpa_signed) VALUES ($1, $2, $3, true)`,
    [o.logistica.id, gps, cloud.id],
  );
  console.log(
    '[seed] Fase 5: políticas, formação, incidente NIS2, privacidade e fornecedores de demonstração',
  );
}

/** Fase 4: dimensão das entidades, BIA, ativos e riscos de demonstração na TechLogística (só na primeira execução). */
async function seedRiskDemo(
  db: Client,
  o: Record<'holding' | 'logistica' | 'retalho' | 'armazens', { id: string }>,
) {
  const done = await db.query('SELECT 1 FROM business_processes WHERE organization_id = $1 LIMIT 1', [
    o.logistica.id,
  ]);
  if (done.rowCount) return;
  const figures: Array<[{ id: string }, number, number, number]> = [
    [o.holding, 25, 4e6, 30e6],
    [o.logistica, 180, 42e6, 35e6],
    [o.retalho, 120, 28e6, 20e6],
    [o.armazens, 60, 9e6, 6e6],
  ];
  for (const [org, emp, turn, bal] of figures) {
    await db.query(
      'UPDATE organizations SET employees = $2, annual_turnover_eur = $3, balance_sheet_eur = $4 WHERE id = $1',
      [org.id, emp, turn, bal],
    );
  }
  const L = o.logistica.id;
  const ciso =
    (await db.query<{ id: string }>(`SELECT id FROM users WHERE email = 'logistica.ciso@demo.local'`)).rows[0]
      ?.id ?? null;
  const proc = async (name: string, dept: string, m: Record<string, number[]>, mtpd: number, crit: string) =>
    (
      await db.query<{ id: string }>(
        `INSERT INTO business_processes (organization_id, name, department, owner_user_id, mtpd_hours, rto_hours, rpo_hours, criticality, impact_matrix)
         VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8) RETURNING id`,
        [L, name, dept, ciso, mtpd, Math.max(1, Math.floor(mtpd * 0.75)), crit, JSON.stringify(m)],
      )
    ).rows[0]!.id;
  const expedicao = await proc(
    'Expedição e rastreio de encomendas',
    'Operações',
    {
      FINANCIAL: [2, 3, 4, 5, 5],
      OPERATIONAL: [3, 4, 5, 5, 5],
      LEGAL_REGULATORY: [1, 2, 3, 4, 4],
      REPUTATIONAL: [2, 3, 4, 4, 5],
    },
    4,
    'CRITICAL',
  );
  const faturacao = await proc(
    'Faturação a clientes',
    'Financeiro',
    {
      FINANCIAL: [1, 1, 2, 3, 4],
      OPERATIONAL: [1, 1, 2, 3, 3],
      LEGAL_REGULATORY: [1, 1, 2, 3, 4],
      REPUTATIONAL: [1, 1, 1, 2, 3],
    },
    168,
    'LOW',
  );
  const asset = async (name: string, type: string, p: string | null, c: number, i: number, a: number) =>
    (
      await db.query<{ id: string }>(
        `INSERT INTO assets (organization_id, business_process_id, name, asset_type, confidentiality, integrity, availability, owner_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [L, p, name, type, c, i, a, ciso],
      )
    ).rows[0]!.id;
  const tms = await asset('TMS — gestão de transportes', 'SOFTWARE', expedicao, 3, 4, 5);
  const erp = await asset('ERP financeiro', 'SOFTWARE', faturacao, 4, 5, 3);
  await asset('Base de dados de clientes', 'DATA', faturacao, 5, 4, 3);
  const risks: Array<[string, string | null, number, number, number | null, number | null, string | null]> = [
    ['Ransomware paralisa o TMS', tms, 4, 5, 3, 4, 'MITIGATE'],
    ['Fuga de dados de clientes por credenciais comprometidas', erp, 3, 4, 2, 4, 'MITIGATE'],
    ['Indisponibilidade do fornecedor de cloud', tms, 2, 4, null, null, 'TRANSFER'],
    ['Erro humano na configuração de firewalls', null, 3, 3, null, null, null],
    ['Falha de energia no armazém central', null, 2, 2, null, null, null],
  ];
  for (const [title, a, il, ii, rl, ri, st] of risks) {
    await db.query(
      `INSERT INTO risks (organization_id, asset_id, title, inherent_likelihood, inherent_impact, residual_likelihood, residual_impact, treatment_strategy, owner_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [L, a, title, il, ii, rl, ri, st, ciso],
    );
  }
  console.log('[seed] BIA, ativos e riscos de demonstração');
}

/** Ativa o referencial e instancia os controlos (próprios + alvos ISO dos mapeamentos ativos), como o FrameworksService. */
async function activateDemo(db: Client, orgId: string, code: string, soc2: string[] | null) {
  await db.query(
    `INSERT INTO organization_frameworks (organization_id, framework_id, soc2_categories, certification_status, target_score)
     SELECT $1, id, $3::varchar[], 'READINESS', 85 FROM frameworks WHERE code = $2 ON CONFLICT DO NOTHING`,
    [orgId, code, soc2],
  );
  await db.query(
    `INSERT INTO organization_controls (organization_id, control_id)
     SELECT $1::uuid, fc.id FROM framework_controls fc JOIN frameworks f ON f.id = fc.framework_id
      WHERE f.code = $2 AND fc.parent_control_id IS NOT NULL AND (f.is_pivot OR fc.own_control)
        AND ($3::text[] IS NULL OR fc.tsc_category = ANY ($3::text[]))
     UNION
     SELECT $1::uuid, cm.target_control_id FROM control_mappings cm
       JOIN framework_controls fc ON fc.id = cm.source_control_id JOIN frameworks f ON f.id = fc.framework_id
      WHERE cm.is_active AND f.code = $2 AND NOT f.is_pivot AND ($3::text[] IS NULL OR fc.tsc_category = ANY ($3::text[]))
     ON CONFLICT DO NOTHING`,
    [orgId, code, soc2],
  );
}

/**
 * Estados determinísticos (hash do controlo) com a maturidade indicada; os IMPLEMENTED ficam ligados a uma evidência
 * de demonstração válida (sem ela contariam como NEEDS_REVIEW).
 */
async function demoStatuses(db: Client, orgId: string, code: string, maturity: number) {
  await db.query(
    `UPDATE organization_controls oc SET implementation_status = CASE
        WHEN h < $3 THEN 'IMPLEMENTED' WHEN h < $3 + 10 THEN 'NEEDS_REVIEW' WHEN h < $3 + 30 THEN 'IN_PROGRESS' ELSE 'NOT_STARTED' END
       FROM (SELECT oc2.id, abs(hashtext(oc2.organization_id::text || fc.control_code)) % 100 AS h
               FROM organization_controls oc2 JOIN framework_controls fc ON fc.id = oc2.control_id JOIN frameworks f ON f.id = fc.framework_id
              WHERE oc2.organization_id = $1 AND f.code = $2) x
      WHERE oc.id = x.id AND oc.implementation_status = 'NOT_STARTED'`,
    [orgId, code, maturity],
  );
  const ev = await db.query<{ id: string }>(
    `INSERT INTO evidences (organization_id, title, source_type, file_path, mime_type, file_size_bytes, sha256_hash, valid_until)
     VALUES ($1, $2, 'SYSTEM_GENERATED', 'demo://evidencia', 'text/plain', 0, repeat('0', 64), current_date + 365) RETURNING id`,
    [orgId, `Evidência de demonstração (${code})`],
  );
  await db.query(
    `INSERT INTO control_evidences (organization_id, organization_control_id, evidence_id)
     SELECT $1, oc.id, $2 FROM organization_controls oc
      WHERE oc.organization_id = $1 AND oc.implementation_status = 'IMPLEMENTED' ON CONFLICT DO NOTHING`,
    [orgId, ev.rows[0]!.id],
  );
}

main().catch((err) => {
  console.error('[seed]', err);
  process.exit(1);
});
