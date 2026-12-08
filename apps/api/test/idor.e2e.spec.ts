import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, tokenFor } from './support/app';
import { asSystem, fixtureIds, type FixtureIds } from './support/db';
import type { UserKey } from './support/fixtures';
import { listRoutes, type RouteInfo } from './support/routes';

/**
 * Prevenção de IDOR (secção 10): para CADA rota registada, um utilizador da sub-empresa A recebe 403/404
 * ao pedir recursos da sub-empresa B. As rotas novas das fases seguintes ficam cobertas automaticamente.
 */
let app: NestExpressApplication;
let ids: FixtureIds;
let routes: RouteInfo[];
/** Ids de recursos de B por nome de parâmetro de rota. */
let bResources: Record<string, string>;

const ATTACKERS: UserKey[] = ['aAdmin', 'aCiso', 'aOwner', 'aDpo'];

beforeAll(async () => {
  app = await createTestApp();
  ids = await fixtureIds();
  routes = listRoutes(app);
  bResources = await asSystem(async (db) => {
    const assignment = await db.query<{ id: string }>(
      `SELECT id FROM user_organization_roles WHERE organization_id = $1 LIMIT 1`,
      [ids.org.B],
    );
    // Um controlo de B (para PATCH /controls/:controlId através de A)
    await db.query(
      `INSERT INTO organization_controls (organization_id, control_id)
       SELECT $1, fc.id FROM framework_controls fc WHERE fc.control_code = 'A.8.8' ON CONFLICT DO NOTHING`,
      [ids.org.B],
    );
    const control = await db.query<{ id: string }>(
      `SELECT oc.id FROM organization_controls oc JOIN framework_controls fc ON fc.id = oc.control_id
        WHERE oc.organization_id = $1 AND fc.control_code = 'A.8.8'`,
      [ids.org.B],
    );
    const B = ids.org.B;
    const one = async (q: string, params: unknown[] = []) =>
      (await db.query<{ id: string }>(q, params)).rows[0]!.id;
    const matrix = JSON.stringify({
      FINANCIAL: [1, 2, 3, 4, 5],
      OPERATIONAL: [1, 1, 2, 3, 4],
      LEGAL_REGULATORY: [1, 1, 1, 2, 3],
      REPUTATIONAL: [1, 1, 2, 2, 3],
    });
    const processId = await one(
      `INSERT INTO business_processes (organization_id, name, mtpd_hours, rto_hours, rpo_hours, criticality, impact_matrix)
       VALUES ($1, 'IDOR processo', 72, 54, 54, 'MEDIUM', $2) RETURNING id`,
      [B, matrix],
    );
    const assetId = await one(
      `INSERT INTO assets (organization_id, name, asset_type) VALUES ($1, 'IDOR ativo', 'SOFTWARE') RETURNING id`,
      [B],
    );
    const riskId = await one(
      `INSERT INTO risks (organization_id, title, inherent_likelihood, inherent_impact) VALUES ($1, 'IDOR risco', 3, 3) RETURNING id`,
      [B],
    );
    const exceptionId = await one(
      `INSERT INTO control_exceptions (organization_id, organization_control_id, justification, expires_at)
       VALUES ($1, $2, 'IDOR exceção com justificação', current_date + 30) RETURNING id`,
      [B, control.rows[0]!.id],
    );
    const assessmentId = await one(
      `INSERT INTO maturity_assessments (organization_id, framework_id, title)
       SELECT $1, id, 'IDOR diagnóstico' FROM frameworks WHERE is_pivot RETURNING id`,
      [B],
    );
    const taskId = await one(
      `INSERT INTO remediation_tasks (organization_id, title, action_plan, priority_score, wave)
       VALUES ($1, 'IDOR tarefa', 'plano', 50, 'WAVE_1_30D') RETURNING id`,
      [B],
    );
    const scopingId = await one(
      `INSERT INTO nis2_scoping_assessments (organization_id, annex, result, rationale)
       VALUES ($1, 'ANNEX_I', 'IMPORTANT', 'IDOR') RETURNING id`,
      [B],
    );
    const snapshotId = await one(
      `INSERT INTO soa_snapshots (organization_id, version_label, snapshot_data, sha256_hash)
       VALUES ($1, 'idor-' || substr(md5(random()::text), 1, 8), '{}', repeat('0', 64)) RETURNING id`,
      [B],
    );
    // Fase 5: incidentes, governação, privacidade e fornecedores de B
    const bUser = await one(
      `SELECT user_id AS id FROM user_organization_roles WHERE organization_id = $1 LIMIT 1`,
      [B],
    );
    const incidentId = await one(
      `INSERT INTO security_incidents (organization_id, title, description, severity, detected_at)
       VALUES ($1, 'IDOR incidente', 'descrição', 'LOW', now()) RETURNING id`,
      [B],
    );
    const policyId = await one(
      `INSERT INTO policies (organization_id, code, title, scope) VALUES ($1, 'IDOR-' || substr(md5(random()::text), 1, 6), 'IDOR política', 'LOCAL') RETURNING id`,
      [B],
    );
    const versionId = await one(
      `INSERT INTO policy_versions (organization_id, policy_id, version_number, content_markdown) VALUES ($1, $2, '1.0', 'IDOR rascunho') RETURNING id`,
      [B, policyId],
    );
    const aiRequestId = await one(
      `INSERT INTO ai_requests (organization_id, kind, policy_id, status, result_markdown) VALUES ($1, 'POLICY_DRAFT', $2, 'DONE', 'Rascunho IDOR com texto suficiente') RETURNING id`,
      [B, policyId],
    );
    const trainingId = await one(
      `INSERT INTO training_records (organization_id, user_id, course_name, audience) VALUES ($1, $2, 'IDOR curso', 'STAFF') RETURNING id`,
      [B, bUser],
    );
    const reviewId = await one(
      `INSERT INTO management_reviews (organization_id, review_date, inputs, decisions, attendees) VALUES ($1, current_date, '{}', '', '{}') RETURNING id`,
      [B],
    );
    const objectiveId = await one(
      `INSERT INTO security_objectives (organization_id, title) VALUES ($1, 'IDOR objetivo') RETURNING id`,
      [B],
    );
    const activityId = await one(
      `INSERT INTO processing_activities (organization_id, name, role, purposes, lawful_basis, data_subject_categories, personal_data_categories, retention_period)
       VALUES ($1, 'IDOR tratamento', 'CONTROLLER', 'fins', 'CONTRACT', '{clientes}', '{contacto}', '5 anos') RETURNING id`,
      [B],
    );
    const dpiaId = await one(
      `INSERT INTO dpias (organization_id, processing_activity_id, necessity_assessment, risks_to_rights, mitigation_measures, residual_risk)
       VALUES ($1, $2, 'n', '[]', 'm', 'LOW') RETURNING id`,
      [B, activityId],
    );
    const dsrId = await one(
      `INSERT INTO data_subject_requests (organization_id, request_type, requester_reference, received_at, due_at)
       VALUES ($1, 'ACCESS', 'IDOR', now(), now() + interval '1 month') RETURNING id`,
      [B],
    );
    const vendorId = await one(
      `INSERT INTO vendors (organization_id, name, service_category, tier, inherent_risk_score) VALUES ($1, 'IDOR fornecedor', 'TI', 'TIER_3_STANDARD', 2) RETURNING id`,
      [B],
    );
    const vendorAssessmentId = await one(
      `INSERT INTO vendor_assessments (organization_id, vendor_id, questionnaire_name, responses) VALUES ($1, $2, 'q', '{}') RETURNING id`,
      [B, vendorId],
    );
    const reportId = await one(
      `INSERT INTO vendor_assurance_reports (organization_id, vendor_id, report_type) VALUES ($1, $2, 'PENTEST') RETURNING id`,
      [B, vendorId],
    );
    // Fase 6: evidências, coletores, auditorias, PBC, constatações, testes e execuções de relatórios de B
    const evidenceId = await one(
      `INSERT INTO evidences (organization_id, title, file_path, mime_type, file_size_bytes, sha256_hash)
       VALUES ($1, 'IDOR evidência', 'evidence/x/idor.pdf', 'application/pdf', 1, repeat('0', 64)) RETURNING id`,
      [B],
    );
    const collectorId = await one(
      `INSERT INTO evidence_collectors (organization_id, target_control_id, name, token_hash)
       SELECT $1, fc.id, 'IDOR coletor', encode(gen_random_bytes(32), 'hex') FROM framework_controls fc
        WHERE fc.control_code = 'A.8.8' RETURNING id`,
      [B],
    );
    const auditId = await one(
      `INSERT INTO audits (organization_id, title, audit_type, framework_id, scheduled_date, period_start, period_end)
       SELECT $1, 'IDOR auditoria', 'INTERNAL_LOCAL', id, current_date, current_date - 90, current_date FROM frameworks WHERE is_pivot RETURNING id`,
      [B],
    );
    const requestId = await one(
      `INSERT INTO audit_requests (organization_id, audit_id, description, status) VALUES ($1, $2, 'IDOR pedido', 'SUBMITTED') RETURNING id`,
      [B, auditId],
    );
    const findingId = await one(
      `INSERT INTO audit_findings (organization_id, audit_id, finding_type, description, status) VALUES ($1, $2, 'MINOR_NC', 'IDOR constatação', 'CAPA_SUBMITTED') RETURNING id`,
      [B, auditId],
    );
    const testId = await one(
      `INSERT INTO control_tests (organization_id, organization_control_id, test_type, test_procedure) VALUES ($1, $2, 'DESIGN', 'IDOR teste') RETURNING id`,
      [B, control.rows[0]!.id],
    );
    const runId = await one(
      `INSERT INTO report_runs (organization_id, report_type, status, file_path) VALUES ($1, 'AUDIT_PACK', 'COMPLETED', 'reports/x/idor.zip') RETURNING id`,
      [B],
    );
    // Fase 7: ativos externos, problemas, conectores, KPIs, modelos de relatório e quantificações de B
    const extAssetId = await one(
      `INSERT INTO external_assets (organization_id, asset_type, value) VALUES ($1, 'DOMAIN', 'idor-b.invalid') RETURNING id`,
      [B],
    );
    const secFindingId = await one(
      `INSERT INTO security_findings (organization_id, external_asset_id, factor, severity, source, check_code, title)
       VALUES ($1, $2, 'DNS', 'LOW', 'INTERNAL_PASSIVE', 'IDOR', 'IDOR problema') RETURNING id`,
      [B, extAssetId],
    );
    const connectorId = await one(
      `INSERT INTO finding_connectors (organization_id, name, source_code, token_hash, token_prefix)
       VALUES ($1, 'IDOR conector', 'IDOR', encode(gen_random_bytes(32), 'hex'), 'vcf_idor') RETURNING id`,
      [B],
    );
    const kpiId = await one(
      `INSERT INTO kpi_definitions (organization_id, code, name, kind, query_key, unit) VALUES ($1, 'IDOR_KPI', 'IDOR', 'KPI', 'DSR_OVERDUE', 'count') RETURNING id`,
      [B],
    );
    const reportDefId = await one(
      `INSERT INTO report_definitions (organization_id, template_code, name) VALUES ($1, 'BOARD_QUARTERLY', 'IDOR') RETURNING id`,
      [B],
    );
    const quantId = await one(
      `INSERT INTO risk_quantifications (organization_id, scenario, title, assumptions) VALUES ($1, 'OTHER', 'IDOR', '{}') RETURNING id`,
      [B],
    );
    return {
      'external-assets:id': extAssetId,
      'security-findings:id': secFindingId,
      'finding-connectors:id': connectorId,
      'kpi-definitions:id': kpiId,
      'report-definitions:id': reportDefId,
      'risk-quantifications:id': quantId,
      'evidences:id': evidenceId,
      organizationControlId: control.rows[0]!.id,
      collectorId,
      auditId,
      requestId,
      findingId,
      testId,
      runId,
      'incidents:id': incidentId,
      stage: 'EARLY_WARNING',
      'policies:id': policyId,
      vid: versionId,
      rid: aiRequestId,
      'training:id': trainingId,
      'management-reviews:id': reviewId,
      'objectives:id': objectiveId,
      'activities:id': activityId,
      'dpias:id': dpiaId,
      'requests:id': dsrId,
      'vendors:id': vendorId,
      vendorAssessmentId,
      reportId,
      assignmentId: assignment.rows[0]!.id,
      holdingId: ids.org.H,
      controlId: control.rows[0]!.id,
      code: 'ISO27001_2022',
      processId,
      assetId,
      riskId,
      exceptionId,
      assessmentId,
      taskId,
      scopingId,
      snapshotId,
    };
  });
});
afterAll(async () => {
  // Os snapshots da SoA e as versões de enquadramento são imutáveis e ficam (a base de testes é recriada a cada corrida).
  if (bResources) {
    await asSystem(async (db) => {
      await db.query('DELETE FROM security_findings WHERE id = $1', [bResources['security-findings:id']]);
      await db.query('DELETE FROM external_assets WHERE id = $1', [bResources['external-assets:id']]);
      await db.query('DELETE FROM finding_connectors WHERE id = $1', [bResources['finding-connectors:id']]);
      await db.query('DELETE FROM kpi_definitions WHERE id = $1', [bResources['kpi-definitions:id']]);
      await db.query('DELETE FROM report_definitions WHERE id = $1', [bResources['report-definitions:id']]);
      await db.query('DELETE FROM risk_quantifications WHERE id = $1', [
        bResources['risk-quantifications:id'],
      ]);
      await db.query('DELETE FROM control_exceptions WHERE id = $1', [bResources.exceptionId]);
      await db.query('DELETE FROM report_runs WHERE id = $1', [bResources.runId]);
      await db.query('DELETE FROM control_tests WHERE id = $1', [bResources.testId]);
      await db.query('DELETE FROM audits WHERE id = $1', [bResources.auditId]);
      await db.query('DELETE FROM evidence_collectors WHERE id = $1', [bResources.collectorId]);
      await db.query('DELETE FROM evidences WHERE id = $1', [bResources['evidences:id']]);
      await db.query('DELETE FROM security_incidents WHERE id = $1', [bResources['incidents:id']]);
      await db.query('DELETE FROM ai_requests WHERE id = $1', [bResources.rid]);
      await db.query('DELETE FROM policy_versions WHERE id = $1', [bResources.vid]);
      await db.query('DELETE FROM policies WHERE id = $1', [bResources['policies:id']]);
      await db.query('DELETE FROM training_records WHERE id = $1', [bResources['training:id']]);
      await db.query('DELETE FROM management_reviews WHERE id = $1', [bResources['management-reviews:id']]);
      await db.query('DELETE FROM security_objectives WHERE id = $1', [bResources['objectives:id']]);
      await db.query('DELETE FROM dpias WHERE id = $1', [bResources['dpias:id']]);
      await db.query('DELETE FROM processing_activities WHERE id = $1', [bResources['activities:id']]);
      await db.query('DELETE FROM data_subject_requests WHERE id = $1', [bResources['requests:id']]);
      await db.query('DELETE FROM vendors WHERE id = $1', [bResources['vendors:id']]);
      await db.query('DELETE FROM remediation_tasks WHERE id = $1', [bResources.taskId]);
      await db.query('DELETE FROM maturity_assessments WHERE id = $1', [bResources.assessmentId]);
      await db.query('DELETE FROM risks WHERE id = $1', [bResources.riskId]);
      await db.query('DELETE FROM assets WHERE id = $1', [bResources.assetId]);
      await db.query('DELETE FROM business_processes WHERE id = $1', [bResources.processId]);
    });
  }
  await app?.close();
});

/** Substitui os parâmetros: `segmento:param` (ex.: `incidents:id`) tem prioridade sobre o nome do parâmetro. */
function fill(path: string, orgId: string): string {
  return path.replace(/([\w-]+)\/:(\w+)/g, (_m, seg: string, name: string) => {
    if (name === 'orgId') return `${seg}/${orgId}`;
    return `${seg}/${bResources[`${seg}:${name}`] ?? bResources[name] ?? randomUUID()}`;
  });
}

/**
 * Corpos válidos para as rotas cujo esquema exige campos: sem eles a validação devolveria 400 antes de o serviço
 * procurar o recurso, e o teste deixaria de exercer o isolamento.
 */
const SAMPLE_BODIES: { match: RegExp; body: object }[] = [
  { match: /\/risks\/:riskId\/controls$/, body: { organizationControlIds: [] } },
  {
    match: /\/risks\/:riskId\/accept$/,
    body: { justification: 'Aceitação de teste com justificação suficiente' },
  },
  { match: /\/exceptions\/:exceptionId\/decision$/, body: { decision: 'APPROVED' } },
  {
    match: /\/nis2-scoping\/:scopingId\/authority$/,
    body: { qualification: 'ESSENTIAL', decidedAt: '2026-01-01' },
  },
  { match: /\/soa\/controls\/:controlId$/, body: { isApplicable: true } },
  { match: /\/incidents\/:id\/timeline$/, body: { entryType: 'NOTE', content: 'IDOR' } },
  { match: /\/policies\/:id\/versions$/, body: { contentMarkdown: 'Conteúdo de teste IDOR' } },
  { match: /\/policy-versions\/:vid(\/addendum)?$/, body: { contentMarkdown: 'Conteúdo de teste IDOR' } },
  { match: /\/activities\/:id\/vendors$/, body: { vendors: [] } },
  { match: /\/activities\/:id\/controls$/, body: { organizationControlIds: [] } },
  { match: /\/dpias\/:id\/dpo-opinion$/, body: { opinion: 'Parecer IDOR' } },
  { match: /\/requests\/:id\/extend$/, body: { months: 1, reason: 'Motivo de teste IDOR' } },
  { match: /\/vendors\/:id\/assessments$/, body: { responses: {} } },
  { match: /\/vendors\/:id\/assurance-reports$/, body: { reportType: 'PENTEST' } },
  { match: /\/evidences\/:id\/controls$/, body: { organizationControlId: randomUUID() } },
  { match: /\/evidences\/:id\/reject$/, body: { reason: 'Motivo de teste IDOR' } },
  { match: /\/audits\/:auditId\/requests$/, body: { description: 'Pedido de teste IDOR' } },
  { match: /\/requests\/:requestId\/submit$/, body: { evidenceIds: [randomUUID()] } },
  { match: /\/requests\/:requestId\/review$/, body: { decision: 'ACCEPT' } },
  {
    match: /\/audits\/:auditId\/findings$/,
    body: { findingType: 'OBSERVATION', description: 'Constatação IDOR' },
  },
  {
    match: /\/findings\/:findingId\/capa$/,
    body: { rootCause: 'Causa de teste', correctiveAction: 'Ação de teste' },
  },
  { match: /\/findings\/:findingId\/verify$/, body: { decision: 'CLOSE' } },
  { match: /\/security-findings\/:id$/, body: { status: 'RESOLVED' } },
  { match: /\/qnrcs\/measures\/:measureId$/, body: { status: 'MET' } },
  { match: /\/qnrcs\/public-measures\/:measureId$/, body: { status: 'MET' } },
  { match: /\/incidents\/:id\/delay-notices$/, body: { stage: 'DORA_INITIAL', reason: 'Aviso IDOR' } },
  { match: /\/policies\/:id\/controls$/, body: { controlIds: [] } },
  { match: /\/policies\/from-template$/, body: { templateId: randomUUID() } },
  { match: /\/profile$/, body: { profileDescription: 'Perfil IDOR' } },
  { match: /\/rjc\/annual-reports$/, body: { year: 2024 } },
  { match: /\/rjc\/agreements$/, body: { name: 'Acordo IDOR', joinedAt: '2026-01-01' } },
  {
    match: /\/vendors\/:id\/subcontractors$/,
    body: { name: 'Subcontratado IDOR', serviceDescription: 'Serviço de teste' },
  },
];

function send(method: string, url: string, token: string, headers: Record<string, string> = {}, path = '') {
  const agent = request(app.getHttpServer());
  const m = method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
  let req = agent[m](url).set('authorization', `Bearer ${token}`);
  for (const [k, v] of Object.entries(headers)) req = req.set(k, v);
  const body = SAMPLE_BODIES.find((b) => b.match.test(path))?.body ?? {};
  return ['post', 'put', 'patch'].includes(m) ? req.send(body) : req;
}

describe('IDOR — isolamento entre sub-empresas em todas as rotas', () => {
  it('a enumeração encontra as rotas de tenant (o teste não passa vazio)', () => {
    const orgRoutes = routes.filter((r) => r.path.includes(':orgId'));
    expect(orgRoutes.length).toBeGreaterThanOrEqual(8);
  });

  it('rotas com :orgId = B são recusadas a utilizadores de A', async () => {
    const failures: string[] = [];
    for (const user of ATTACKERS) {
      const token = await tokenFor(app, user);
      for (const r of routes.filter((x) => x.path.includes(':orgId'))) {
        const url = fill(r.path, ids.org.B);
        for (const headers of [{}, { 'x-organization-id': ids.org.B }] as Record<string, string>[]) {
          const res = await send(r.method, url, token, headers, r.path);
          if (![403, 404].includes(res.status)) failures.push(`${user} ${r.method} ${url} -> ${res.status}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('o cabeçalho X-Organization-Id = B é recusado em todas as rotas autenticadas', async () => {
    const failures: string[] = [];
    const token = await tokenFor(app, 'aAdmin');
    for (const r of routes.filter((x) => !x.isPublic)) {
      const url = fill(r.path, ids.org.B);
      const res = await send(r.method, url, token, { 'x-organization-id': ids.org.B });
      if (![403, 404].includes(res.status)) failures.push(`${r.method} ${url} -> ${res.status}`);
    }
    expect(failures).toEqual([]);
  });

  it('recursos de B não são alcançáveis através da organização A (ids de B no URL de A)', async () => {
    const failures: string[] = [];
    const token = await tokenFor(app, 'aAdmin'); // tem users.manage em A
    for (const r of routes.filter((x) => x.path.includes(':orgId') && /:(?!orgId)\w+/.test(x.path))) {
      const url = fill(r.path, ids.org.A);
      const res = await send(r.method, url, token, {}, r.path);
      if (![403, 404].includes(res.status)) failures.push(`${r.method} ${url} -> ${res.status}`);
    }
    expect(failures).toEqual([]);
    // O recurso de B continua intacto
    const still = await asSystem((db) =>
      db.query(`SELECT 1 FROM user_organization_roles WHERE id = $1`, [bResources.assignmentId]),
    );
    expect(still.rowCount).toBe(1);
  });

  it('A também não alcança a Holding (dados internos da ascendente)', async () => {
    const token = await tokenFor(app, 'aCiso');
    for (const r of routes.filter((x) => x.path.includes(':orgId'))) {
      const res = await send(r.method, fill(r.path, ids.org.H), token);
      expect([403, 404], `${r.method} ${r.path}`).toContain(res.status);
    }
  });
});
