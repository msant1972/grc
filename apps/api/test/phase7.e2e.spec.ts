import { createHash } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dailySnapshots } from '../src/jobs/daily-snapshots';
import { scanExposure } from '../src/jobs/exposure-scan';
import { enqueueScheduledReports, processQueuedGenericReports } from '../src/jobs/report-runs';
import type { HttpInfo, NetDeps } from '../src/modules/exposure/passive-checks';
import { createTestApp, tokenFor } from './support/app';
import { asSystem, fixtureIds, type FixtureIds } from './support/db';
import type { UserKey } from './support/fixtures';

let app: NestExpressApplication;
let ids: FixtureIds;
let processId: string;
let riskId: string;

const auth = async (user: UserKey) => ({ authorization: `Bearer ${await tokenFor(app, user)}` });
const api = () => request(app.getHttpServer());
const org = (k: keyof FixtureIds['org'], path = '') => `/api/v1/organizations/${ids.org[k]}${path}`;
const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

/** Rede simulada: certificado expirado, sem SPF/DMARC, cabeçalhos em falta. */
const badNet: NetDeps = {
  resolveTxt: async () => [],
  resolveCname: async () => [],
  resolveAny: async () => true,
  tls: async () => ({
    authorized: false,
    authorizationError: 'CERT_HAS_EXPIRED',
    protocol: 'TLSv1.3',
    validTo: '2020-01-01T00:00:00Z',
    subjectAltNames: null,
  }),
  http: async (url): Promise<HttpInfo> =>
    url.startsWith('http://')
      ? { status: 301, headers: {}, setCookies: [], location: 'https://x/' }
      : {
          status: 200,
          headers: {
            'strict-transport-security': 'max-age=1',
            'content-security-policy': "frame-ancestors 'none'",
            'x-content-type-options': 'nosniff',
          },
          setCookies: [],
          location: null,
        },
};
const goodNet: NetDeps = {
  ...badNet,
  resolveTxt: async (h) => (h.startsWith('_dmarc') ? [['v=DMARC1; p=reject']] : [['v=spf1 -all']]),
  tls: async () => ({
    authorized: true,
    authorizationError: null,
    protocol: 'TLSv1.3',
    validTo: '2099-01-01T00:00:00Z',
    subjectAltNames: null,
  }),
};

beforeAll(async () => {
  app = await createTestApp();
  ids = await fixtureIds();
  const scope = await api()
    .post(org('A', '/frameworks'))
    .set(await auth('aCiso'))
    .send({ framework: 'ISO27001_2022' });
  expect([201, 409]).toContain(scope.status);
  await asSystem(async (db) => {
    await db.query(
      `UPDATE organizations SET annual_turnover_eur = 36500000, sector = 'Teste' WHERE id = $1`,
      [ids.org.A],
    );
    processId = (
      await db.query<{ id: string }>(
        `INSERT INTO business_processes (organization_id, name, mtpd_hours, rto_hours, rpo_hours, criticality, impact_matrix)
         VALUES ($1, 'Faturação P7', 48, 24, 24, 'HIGH', '{}') RETURNING id`,
        [ids.org.A],
      )
    ).rows[0]!.id;
    riskId = (
      await db.query<{ id: string }>(
        `INSERT INTO risks (organization_id, title, inherent_likelihood, inherent_impact) VALUES ($1, 'Ransomware P7', 5, 5) RETURNING id`,
        [ids.org.A],
      )
    ).rows[0]!.id;
    await db.query(`UPDATE organizations SET loss_tolerance_eur = NULL WHERE id = ANY($1)`, [
      [ids.org.H, ids.org.A],
    ]);
  });
});

afterAll(async () => {
  await asSystem(async (db) => {
    const orgs = [ids.org.A, ids.org.H, ids.org.B, ids.org.A1];
    await db.query(`DELETE FROM report_runs WHERE organization_id = ANY($1) AND report_type = 'REPORT'`, [
      orgs,
    ]);
    await db.query(`DELETE FROM report_definitions WHERE organization_id = ANY($1)`, [orgs]);
    await db.query(`DELETE FROM kpi_definitions WHERE organization_id = ANY($1)`, [orgs]);
    await db.query(`DELETE FROM kpi_measurements WHERE organization_id = ANY($1)`, [orgs]);
    await db.query(`DELETE FROM compliance_snapshots WHERE organization_id = ANY($1)`, [orgs]);
    await db.query(`DELETE FROM security_ratings WHERE organization_id = ANY($1)`, [orgs]);
    await db.query(
      `DELETE FROM remediation_tasks WHERE security_finding_id IS NOT NULL AND organization_id = ANY($1)`,
      [orgs],
    );
    await db.query(`DELETE FROM security_findings WHERE organization_id = ANY($1)`, [orgs]);
    await db.query(`DELETE FROM external_assets WHERE organization_id = ANY($1)`, [orgs]);
    await db.query(`DELETE FROM finding_connectors WHERE organization_id = ANY($1)`, [orgs]);
    await db.query(`DELETE FROM risk_quantifications WHERE organization_id = ANY($1)`, [orgs]);
    await db.query(`DELETE FROM risks WHERE id = $1`, [riskId]);
    await db.query(`DELETE FROM business_processes WHERE id = $1`, [processId]);
    await db.query(
      `DELETE FROM notifications WHERE organization_id = ANY($1) AND category IN ('REPORT_READY', 'SECURITY')`,
      [orgs],
    );
    await db.query(
      `UPDATE organizations SET loss_tolerance_eur = NULL, compliance_target = 85 WHERE id = ANY($1)`,
      [orgs],
    );
  });
  await app?.close();
});

describe('Dashboards', () => {
  it('dashboard da entidade: programas, mosaicos, tarefas e perfil', async () => {
    const r = await api()
      .get(org('A', '/dashboard'))
      .set(await auth('aCiso'));
    expect(r.status).toBe(200);
    expect(r.body.frameworks.map((f: { code: string }) => f.code)).toContain('ISO27001_2022');
    const iso = r.body.frameworks.find((f: { code: string }) => f.code === 'ISO27001_2022');
    expect(iso.trend).toHaveLength(8);
    expect(iso.counts.total).toBeGreaterThan(90);
    expect(r.body.tiles.frameworksInScope).toBeGreaterThanOrEqual(1);
    expect(r.body.isoDomains.map((d: { code: string }) => d.code)).toEqual(['A.5', 'A.6', 'A.7', 'A.8']);
    expect(r.body.risks.scenarios.find((s: { id: string }) => s.id === riskId)).toMatchObject({
      score: 25,
      gauge: 10,
      level: 'CRITICAL',
    });
    expect(r.body.taskProgress.map((t: { key: string }) => t.key)).toEqual([
      'CRITICAL',
      'HIGH',
      'MEDIUM',
      'LOW',
      'RECURRING',
    ]);
    expect(r.body.burnup.weeks).toHaveLength(16);
    expect(r.body.posture.score).not.toBeNull();

    const p = await api()
      .get(org('A', '/dashboard/profile?framework=ISO27001_2022'))
      .set(await auth('aCiso'));
    expect(p.status).toBe(200);
    expect(p.body.axes.length).toBeGreaterThan(5);
    expect(p.body.axes[0].target).toBe(iso.targetScore);

    // O responsável de controlo tem leitura; o auditor recebe a variante do banner.
    expect(
      (
        await api()
          .get(org('A', '/dashboard'))
          .set(await auth('aOwner'))
      ).status,
    ).toBe(200);
    const aud = await api()
      .get(org('A', '/dashboard'))
      .set(await auth('aAuditor'));
    expect(aud.body.auditor).toHaveProperty('open_audits');
  });

  it('dashboard consolidado: só com permissão de grupo, sobre a sub-árvore autorizada', async () => {
    expect(
      (
        await api()
          .get(org('A', '/dashboard/group'))
          .set(await auth('aCiso'))
      ).status,
    ).toBe(403);
    const h = await api()
      .get(org('H', '/dashboard/group'))
      .set(await auth('hCiso'));
    expect(h.status).toBe(200);
    const names = h.body.entities.map((e: { id: string }) => e.id);
    expect(names).toEqual(expect.arrayContaining([ids.org.H, ids.org.A, ids.org.B]));
    expect(h.body.target).toBe(85);
    expect(h.body.riskExposure.aboveAppetite).toBeGreaterThanOrEqual(1);
    expect(h.body.governance.length).toBe(h.body.entities.length);
    // SUBSIDIARY_ADMIN (sub-árvore) consolida A e as filhas, nunca B.
    const a = await api()
      .get(org('A', '/dashboard/group'))
      .set(await auth('aAdmin'));
    expect(a.status).toBe(200);
    const ents = a.body.entities.map((e: { id: string }) => e.id);
    expect(ents).toContain(ids.org.A1);
    expect(ents).not.toContain(ids.org.B);
  });
});

describe('Heatmaps e histórico', () => {
  it('as cinco vistas', async () => {
    const h = await auth('hCiso');
    const de = await api().get(org('H', '/heatmaps/domain-entity?framework=ISO27001_2022')).set(h);
    expect(de.status).toBe(200);
    expect(de.body.columns.map((c: { id: string }) => c.id)).toContain(ids.org.A);
    expect(de.body.cells.length).toBe(de.body.rows.length);
    const fe = await api().get(org('H', '/heatmaps/framework-entity')).set(h);
    expect(fe.body.rows.length).toBe(4);
    const colA = fe.body.columns.findIndex((c: { id: string }) => c.id === ids.org.A);
    const isoRow = fe.body.rows.findIndex((r: { code: string }) => r.code === 'ISO27001_2022');
    expect(fe.body.cells[isoRow][colA].inScope).toBe(true);

    const a = await auth('aCiso');
    const cs = await api().get(org('A', '/heatmaps/control-status?framework=ISO27001_2022')).set(a);
    expect(cs.status).toBe(200);
    expect(cs.body.groups.flatMap((g: { items: unknown[] }) => g.items).length).toBeGreaterThan(90);
    const cov = await api().get(org('A', '/heatmaps/coverage')).set(a);
    expect(cov.status).toBe(200);
    expect(cov.body.cells[0]).toHaveLength(4);
    const dt = await api().get(org('A', '/heatmaps/domain-time?framework=ISO27001_2022&months=6')).set(a);
    expect(dt.body.columns).toHaveLength(6);
    // Sem permissão de grupo, só a entidade ativa.
    const own = await api().get(org('A', '/heatmaps/domain-entity?framework=ISO27001_2022')).set(a);
    expect(own.body.columns.map((c: { id: string }) => c.id)).toEqual([ids.org.A]);

    expect((await api().get(org('A', '/heatmaps/inexistente')).set(a)).status).toBe(404);
    expect((await api().get(org('A', '/heatmaps/domain-entity')).set(a)).status).toBe(400);
  });

  it('instantâneo diário alimenta o histórico e os KPIs', async () => {
    const r = await asSystem((db) => dailySnapshots(db, ids.org.A));
    expect(r.snapshots).toBeGreaterThan(1);
    expect(r.measurements).toBeGreaterThan(5);
    // Idempotente no dia.
    await asSystem((db) => dailySnapshots(db, ids.org.A));
    const a = await auth('aCiso');
    const hist = await api().get(org('A', '/compliance/history?framework=ISO27001_2022&domains=true')).set(a);
    expect(hist.status).toBe(200);
    const today = new Date().toISOString().slice(0, 10);
    expect(
      hist.body.points.filter(
        (p: { date: string; domain: string | null }) => p.date === today && p.domain === null,
      ),
    ).toHaveLength(1);
    const k = await api().get(org('A', '/kpis')).set(a);
    expect(k.status).toBe(200);
    const posture = k.body.find((x: { code: string }) => x.code === 'POSTURE_SCORE');
    expect(posture.value).not.toBeNull();
    expect(posture.trend.at(-1).value).toBe(posture.value);
    const risks = k.body.find((x: { code: string }) => x.code === 'RISKS_ABOVE_APPETITE');
    expect(risks.value).toBeGreaterThanOrEqual(1);
    expect(risks.status).not.toBe('GREEN');
  });
});

describe('Biblioteca de KPIs/KRIs', () => {
  it('KPIs personalizados por organização, sem SQL livre', async () => {
    const a = await auth('aCiso');
    const body = {
      code: 'P7_EVID',
      name: 'Evidências válidas (meta interna)',
      kind: 'KPI',
      queryKey: 'EVIDENCE_VALID_PCT',
      unit: 'percent',
      greenThreshold: 95,
      redThreshold: 80,
    };
    const c = await api().post(org('A', '/kpi-definitions')).set(a).send(body);
    expect(c.status).toBe(201);
    expect((await api().post(org('A', '/kpi-definitions')).set(a).send(body)).status).toBe(409);
    expect(
      (
        await api()
          .post(org('A', '/kpi-definitions'))
          .set(a)
          .send({ ...body, code: 'P7_BAD', greenThreshold: 50 })
      ).status,
    ).toBe(400);
    expect(
      (
        await api()
          .post(org('A', '/kpi-definitions'))
          .set(a)
          .send({ ...body, code: 'P7_SQL', queryKey: 'select 1' })
      ).status,
    ).toBe(400);
    expect(
      (
        await api()
          .post(org('A', '/kpi-definitions'))
          .set(await auth('aOwner'))
          .send({ ...body, code: 'P7_OWN' })
      ).status,
    ).toBe(403);
    const defs = await api().get(org('A', '/kpi-definitions')).set(a);
    const platform = defs.body.definitions.find((d: { code: string }) => d.code === 'POSTURE_SCORE');
    expect(
      (
        await api()
          .patch(org('A', `/kpi-definitions/${platform.id}`))
          .set(a)
          .send({ name: 'Outro nome' })
      ).status,
    ).toBe(404);
    expect(
      (
        await api()
          .patch(org('A', `/kpi-definitions/${c.body.id}`))
          .set(a)
          .send({ greenThreshold: 90 })
      ).status,
    ).toBe(200);
    const list = await api().get(org('A', '/kpis')).set(a);
    expect(list.body.find((k: { code: string }) => k.code === 'P7_EVID')).toMatchObject({
      custom: true,
      greenThreshold: 90,
    });
    // Invisível para B.
    expect(
      (
        await api()
          .patch(org('B', `/kpi-definitions/${c.body.id}`))
          .set(await auth('bCiso'))
          .send({ name: 'Outro nome' })
      ).status,
    ).toBe(404);
    expect(
      (
        await api()
          .delete(org('A', `/kpi-definitions/${c.body.id}`))
          .set(a)
      ).status,
    ).toBe(200);
  });

  it('metas de cumprimento e tolerância a perdas', async () => {
    expect(
      (
        await api()
          .patch(org('A', '/reporting-settings'))
          .set(await auth('aCiso'))
          .send({ complianceTarget: 80 })
      ).status,
    ).toBe(200);
    // O CISO da subsidiária gere a quantificação localmente; o administrador não.
    expect(
      (
        await api()
          .patch(org('A', '/reporting-settings'))
          .set(await auth('aAdmin'))
          .send({ lossToleranceEur: 1 })
      ).status,
    ).toBe(403);
    const h = await api()
      .patch(org('H', '/reporting-settings'))
      .set(await auth('hCiso'))
      .send({ lossToleranceEur: 250000 });
    expect(h.body).toEqual({ complianceTarget: 85, lossToleranceEur: 250000 });
  });
});

describe('Relatórios', () => {
  it('modelos, execução pelo worker, download com hash e notificação dos destinatários', async () => {
    const a = await auth('aCiso');
    const t = await api().get(org('A', '/report-templates')).set(a);
    expect(t.body).toHaveLength(12);
    expect(t.body.find((x: { code: string }) => x.code === 'GROUP_CONSOLIDATED').allowed).toBe(false);

    const base = { templateCode: 'FRAMEWORK_STATUS', name: 'Estado ISO P7', outputFormat: 'PDF' };
    expect((await api().post(org('A', '/report-definitions')).set(a).send(base)).status).toBe(400);
    expect(
      (
        await api()
          .post(org('A', '/report-definitions'))
          .set(a)
          .send({ ...base, parameters: { frameworkCode: 'ISO27001_2022' }, outputFormat: 'PPTX' })
      ).status,
    ).toBe(400);
    expect(
      (
        await api()
          .post(org('A', '/report-definitions'))
          .set(a)
          .send({ ...base, parameters: { frameworkCode: 'ISO27001_2022' }, recipients: [ids.user.bCiso] })
      ).status,
    ).toBe(400);
    expect(
      (
        await api()
          .post(org('A', '/report-definitions'))
          .set(a)
          .send({ templateCode: 'GROUP_CONSOLIDATED', name: 'Grupo P7' })
      ).status,
    ).toBe(403);
    const d = await api()
      .post(org('A', '/report-definitions'))
      .set(a)
      .send({
        ...base,
        parameters: { frameworkCode: 'ISO27001_2022' },
        recipients: [ids.user.aDpo, ids.user.aOwner],
      });
    expect(d.status).toBe(201);

    const run = await api()
      .post(org('A', `/report-definitions/${d.body.id}/run`))
      .set(a);
    expect(run.status).toBe(202);
    const done = await asSystem((db) => processQueuedGenericReports(db));
    expect(done.completed).toBeGreaterThanOrEqual(1);
    const runs = await api().get(org('A', '/report-runs')).set(a);
    const mine = runs.body.find((r: { id: string }) => r.id === run.body.id);
    expect(mine.status).toBe('COMPLETED');

    const dl = await api()
      .get(org('A', `/report-runs/${run.body.id}/download`))
      .set(a)
      .buffer(true)
      .parse(binary);
    expect(dl.status).toBe(200);
    expect(dl.headers['content-type']).toContain('application/pdf');
    const buf = dl.body as Buffer;
    expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(createHash('sha256').update(buf).digest('hex')).toBe(mine.sha256);

    // O DPO (destinatário, com leitura dos referenciais) é notificado e descarrega; o responsável de controlo
    // não tem permissão para o modelo: nem notificação nem acesso.
    const n = await api()
      .get('/api/v1/me/notifications?unread=true')
      .set(await auth('aDpo'));
    const note = n.body.items.find(
      (x: { category: string; title: string }) =>
        x.category === 'REPORT_READY' && x.title.includes('Estado ISO P7'),
    );
    expect(note).toBeTruthy();
    expect(
      (
        await api()
          .get(org('A', `/report-runs/${run.body.id}/download`))
          .set(await auth('aDpo'))
      ).status,
    ).toBe(200);
    expect(
      (
        await api()
          .get(org('A', `/report-runs/${run.body.id}/download`))
          .set(await auth('aOwner'))
      ).status,
    ).toBe(404);
    const ownerNotes = await api()
      .get('/api/v1/me/notifications')
      .set(await auth('aOwner'));
    expect(ownerNotes.body.items.some((x: { title: string }) => x.title.includes('Estado ISO P7'))).toBe(
      false,
    );

    expect(
      (
        await api()
          .patch(`/api/v1/me/notifications/${note.id}/read`)
          .set(await auth('aDpo'))
      ).status,
    ).toBe(200);
    expect(
      (
        await api()
          .patch(`/api/v1/me/notifications/${note.id}/read`)
          .set(await auth('aCiso'))
      ).status,
    ).toBe(404);
    expect(
      (
        await api()
          .patch('/api/v1/me/notifications/read-all')
          .set(await auth('aDpo'))
      ).status,
    ).toBe(200);
    expect(
      (
        await api()
          .get('/api/v1/me/notifications?unread=true')
          .set(await auth('aDpo'))
      ).body.unread,
    ).toBe(0);
  });

  it('instantâneo do dashboard (C17) por qualquer utilizador com acesso; CSV e JSON', async () => {
    const o = await auth('aOwner');
    const s = await api().post(org('A', '/reports/dashboard-snapshot')).set(o).send({ view: 'entity' });
    expect(s.status).toBe(202);
    expect(
      (await api().post(org('A', '/reports/dashboard-snapshot')).set(o).send({ view: 'group' })).status,
    ).toBe(403);
    const a = await auth('aCiso');
    const csv = await api()
      .post(org('A', '/report-definitions'))
      .set(a)
      .send({ templateCode: 'VENDOR_RISK', name: 'Fornecedores P7', outputFormat: 'CSV' });
    const r = await api()
      .post(org('A', `/report-definitions/${csv.body.id}/run`))
      .set(a);
    await asSystem((db) => processQueuedGenericReports(db));
    const own = await api().get(org('A', '/report-runs')).set(o);
    expect(own.body.find((x: { id: string }) => x.id === s.body.id).status).toBe('COMPLETED');
    const dl = await api()
      .get(org('A', `/report-runs/${r.body.id}/download`))
      .set(a);
    expect(dl.status).toBe(200);
    expect(dl.headers['content-type']).toContain('text/csv');
    expect(dl.text.split('\r\n')[0]).toContain('Fornecedor;Classe');
  });

  it('agendamento: execução devida gera um pedido e reagenda', async () => {
    const a = await auth('aCiso');
    const d = await api()
      .post(org('A', '/report-definitions'))
      .set(a)
      .send({ templateCode: 'BOARD_QUARTERLY', name: 'Trimestral P7', schedule: 'QUARTERLY' });
    expect(d.status).toBe(201);
    const defs = await api().get(org('A', '/report-definitions')).set(a);
    expect(defs.body.find((x: { id: string }) => x.id === d.body.id).nextRunAt).toBeTruthy();
    await asSystem((db) =>
      db.query(`UPDATE report_definitions SET next_run_at = now() - interval '1 minute' WHERE id = $1`, [
        d.body.id,
      ]),
    );
    expect(await asSystem((db) => enqueueScheduledReports(db))).toBe(1);
    expect(await asSystem((db) => enqueueScheduledReports(db))).toBe(0);
    const q = await asSystem((db) =>
      db.query(`SELECT status FROM report_runs WHERE report_definition_id = $1`, [d.body.id]),
    );
    expect(q.rows).toEqual([{ status: 'QUEUED' }]);
    await asSystem((db) => processQueuedGenericReports(db));
  });
});

describe('Superfície de ataque e rating', () => {
  let assetId: string;

  it('inventário, prova de controlo e verificação passiva', async () => {
    const a = await auth('aCiso');
    expect(
      (
        await api()
          .post(org('A', '/external-assets'))
          .set(a)
          .send({ assetType: 'DOMAIN', value: 'não é domínio' })
      ).status,
    ).toBe(400);
    expect(
      (
        await api()
          .post(org('A', '/external-assets'))
          .set(a)
          .send({ assetType: 'IP', value: '192.0.2.10', activeScanAuthorized: true })
      ).status,
    ).toBe(400);
    const c = await api()
      .post(org('A', '/external-assets'))
      .set(a)
      .send({ assetType: 'DOMAIN', value: 'p7-teste.invalid' });
    expect(c.status).toBe(201);
    expect(c.body.challenge.name).toBe('_vciso-challenge.p7-teste.invalid');
    assetId = c.body.id;
    expect(
      (
        await api()
          .post(org('A', '/external-assets'))
          .set(a)
          .send({ assetType: 'DOMAIN', value: 'P7-TESTE.invalid' })
      ).status,
    ).toBe(409);
    expect(
      (
        await api()
          .post(org('A', `/external-assets/${assetId}/scan`))
          .set(a)
      ).status,
    ).toBe(409);
    expect(
      (
        await api()
          .post(org('A', `/external-assets/${assetId}/verify`))
          .set(a)
      ).status,
    ).toBe(422);
    expect(
      (
        await api()
          .post(org('A', '/external-assets'))
          .set(await auth('aOwner'))
          .send({ assetType: 'DOMAIN', value: 'x.invalid' })
      ).status,
    ).toBe(403);

    await asSystem((db) =>
      db.query(`UPDATE external_assets SET ownership_verified_at = now() WHERE id = $1`, [assetId]),
    );
    expect(
      (
        await api()
          .post(org('A', `/external-assets/${assetId}/scan`))
          .set(a)
      ).status,
    ).toBe(202);
    const s = await asSystem((db) => scanExposure(db, assetId, badNet));
    expect(s).toMatchObject({ assets: 1, errors: 0 });
    expect(s.created).toBeGreaterThanOrEqual(3);

    const f = await api().get(org('A', '/security-findings')).set(a);
    const codes = f.body.map((x: { checkCode: string }) => x.checkCode);
    expect(codes).toEqual(expect.arrayContaining(['TLS_CERT_EXPIRED', 'SPF_MISSING', 'DMARC_MISSING']));
    expect(f.body[0]).toMatchObject({ severity: 'CRITICAL', controlCode: 'A.8.24' });
    // O CISO recebe o aviso do problema crítico novo.
    const notes = await api().get('/api/v1/me/notifications').set(a);
    expect(notes.body.items.some((n: { category: string }) => n.category === 'SECURITY')).toBe(true);

    const sum = await api().get(org('A', '/exposure/summary')).set(a);
    expect(sum.status).toBe(200);
    expect(sum.body.rating.score).toBeLessThan(850);
    expect(sum.body.rating.factors.find((x: { factor: string }) => x.factor === 'SSL_TLS').score).toBe(700);
    expect(sum.body.severityTrend).toHaveLength(8);
    expect(sum.body.rating.topIssues[0].title).toContain('expirado');
  });

  it('tratamento dos problemas, tarefa de remediação e resolução automática', async () => {
    const a = await auth('aCiso');
    const f = (await api().get(org('A', '/security-findings')).set(a)).body as {
      id: string;
      checkCode: string;
    }[];
    const spf = f.find((x) => x.checkCode === 'SPF_MISSING')!;
    const cert = f.find((x) => x.checkCode === 'TLS_CERT_EXPIRED')!;
    expect(
      (
        await api()
          .patch(org('A', `/security-findings/${spf.id}`))
          .set(a)
          .send({ status: 'ACCEPTED' })
      ).status,
    ).toBe(400);
    expect(
      (
        await api()
          .patch(org('A', `/security-findings/${spf.id}`))
          .set(await auth('aOwner'))
          .send({ status: 'RESOLVED' })
      ).status,
    ).toBe(403);
    expect(
      (
        await api()
          .patch(org('A', `/security-findings/${spf.id}`))
          .set(a)
          .send({ status: 'ACCEPTED', reason: 'Domínio sem correio' })
      ).status,
    ).toBe(200);
    const t = await api()
      .post(org('A', `/security-findings/${cert.id}/task`))
      .set(a);
    expect(t.status).toBe(201);
    expect(
      (
        await api()
          .post(org('A', `/security-findings/${cert.id}/task`))
          .set(a)
      ).status,
    ).toBe(409);

    await asSystem((db) => scanExposure(db, assetId, goodNet));
    const all = (await api().get(org('A', '/security-findings?status=ALL')).set(a)).body as {
      checkCode: string;
      status: string;
    }[];
    expect(all.find((x) => x.checkCode === 'TLS_CERT_EXPIRED')!.status).toBe('RESOLVED');
    expect(all.find((x) => x.checkCode === 'SPF_MISSING')!.status).toBe('ACCEPTED');
    // Volta a aparecer: reabre.
    await asSystem((db) => scanExposure(db, assetId, badNet));
    const again = (await api().get(org('A', '/security-findings')).set(a)).body as { checkCode: string }[];
    expect(again.map((x) => x.checkCode)).toContain('TLS_CERT_EXPIRED');
  });

  it('conector externo autenticado por token (dark web)', async () => {
    const a = await auth('aCiso');
    const c = await api()
      .post(org('A', '/finding-connectors'))
      .set(a)
      .send({ name: 'Monitor P7', sourceCode: 'darkweb_p7', defaultFactor: 'DARK_WEB' });
    expect(c.status).toBe(201);
    expect(c.body.token).toMatch(/^vcf_/);
    const hook = () => api().post('/api/v1/integrations/webhooks/findings');
    expect((await hook().send({})).status).toBe(401);
    expect(
      (await hook().set('authorization', 'Bearer vcf_invalidinvalidinvalidinvalid').send({ findings: [] }))
        .status,
    ).toBe(401);
    expect((await hook().set('authorization', `Bearer ${c.body.token}`).send({ findings: [] })).status).toBe(
      400,
    );
    const ok = await hook()
      .set('authorization', `Bearer ${c.body.token}`)
      .send({
        findings: [
          {
            severity: 'HIGH',
            checkCode: 'CREDENTIALS_EXPOSED',
            fingerprint: 'leak-1',
            title: 'Credenciais expostas num leak',
            asset: 'p7-teste.invalid',
            controlCode: 'A.5.17',
          },
          { severity: 'LOW', checkCode: 'BRAND_MENTION', title: 'Menção à marca num fórum' },
        ],
      });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ created: 2, updated: 0, resolved: 0 });
    const again = await hook()
      .set('authorization', `Bearer ${c.body.token}`)
      .send({
        findings: [
          { severity: 'LOW', checkCode: 'BRAND_MENTION', title: 'Menção resolvida', resolved: true },
        ],
      });
    expect(again.body).toEqual({ created: 0, updated: 0, resolved: 1 });
    const f = await api().get(org('A', '/security-findings?factor=DARK_WEB')).set(a);
    expect(f.body).toHaveLength(1);
    expect(f.body[0]).toMatchObject({
      source: 'DARKWEB_P7',
      controlCode: 'A.5.17',
      asset: 'p7-teste.invalid',
    });
    const sum = await api().get(org('A', '/exposure/summary')).set(a);
    expect(sum.body.rating.factors.find((x: { factor: string }) => x.factor === 'DARK_WEB').score).toBe(775);
    // Rotação invalida o token anterior.
    const rot = await api()
      .post(org('A', `/finding-connectors/${c.body.id}/rotate`))
      .set(a);
    expect(
      (
        await hook()
          .set('authorization', `Bearer ${c.body.token}`)
          .send({ findings: [{ severity: 'LOW', checkCode: 'X', title: 'xxx' }] })
      ).status,
    ).toBe(401);
    expect(rot.body.token).not.toBe(c.body.token);
    // Rating diário gravado.
    await asSystem((db) => dailySnapshots(db, ids.org.A));
    const hist = await api().get(org('A', '/security-ratings')).set(a);
    expect(hist.body.some((h: { factor: string }) => h.factor === 'OVERALL')).toBe(true);
  });
});

describe('Quantificação financeira do risco', () => {
  it('cenário de indisponibilidade a partir da BIA, ransomware e índice de suscetibilidade', async () => {
    const a = await auth('aCiso');
    const triple = (min: number, likely: number, max: number) => ({ min, likely, max });
    const base = {
      title: 'Paragem da faturação P7',
      scenario: 'PROCESS_OUTAGE',
      businessProcessId: processId,
      assumptions: {
        revenueDependencyPct: 40,
        responseCostEur: triple(10000, 30000, 90000),
        reputationalLossEur: triple(0, 20000, 100000),
      },
    };
    const q = await api().post(org('A', '/risk-quantifications')).set(a).send(base);
    expect(q.status).toBe(201);
    expect(q.body.assumptions.resolved).toMatchObject({
      downtimeSource: 'BIA',
      downtimeDays: { min: 1, likely: 2, max: 4 },
      turnoverSource: 'ORGANIZATION',
    });
    expect(q.body.dailyRevenueLossEur).toBe(40000);
    expect(q.body.lossLikelyEur).toBe(2 * 40000 + 30000 + 20000);
    expect(q.body.p10).toBeLessThan(q.body.p50);
    expect(q.body.p50).toBeLessThan(q.body.p90);
    expect(q.body.simulation.iterations).toBe(10000);
    // Tolerância definida pela Holding (250 000 €).
    expect(q.body.toleranceEur).toBe(250000);
    expect(q.body.aboveTolerance).toBe(false);

    const noDays = { ...base, businessProcessId: null };
    expect((await api().post(org('A', '/risk-quantifications')).set(a).send(noDays)).status).toBe(400);
    expect(
      (
        await api()
          .post(org('A', '/risk-quantifications'))
          .set(a)
          .send({ ...base, assumptions: { ...base.assumptions, responseCostEur: triple(5, 1, 9) } })
      ).status,
    ).toBe(400);
    expect(
      (
        await api()
          .post(org('A', '/risk-quantifications'))
          .set(await auth('aOwner'))
          .send(base)
      ).status,
    ).toBe(403);
    expect(
      (
        await api()
          .post(org('A', '/risk-quantifications'))
          .set(await auth('aAdmin'))
          .send(base)
      ).status,
    ).toBe(403);

    const sim = await api()
      .post(org('A', `/risk-quantifications/${q.body.id}/simulate`))
      .set(a);
    expect(sim.status).toBe(200);
    expect(sim.body.simulation.seed).not.toBe(q.body.simulation.seed);
    expect(sim.body.lossLikelyEur).toBe(q.body.lossLikelyEur);

    const rw = await api()
      .post(org('A', '/risk-quantifications'))
      .set(a)
      .send({
        title: 'Ransomware P7',
        scenario: 'RANSOMWARE',
        riskId,
        assumptions: {
          ...base.assumptions,
          revenueDependencyPct: 100,
          downtimeDays: triple(3, 7, 21),
          personalData: true,
        },
      });
    expect(rw.status).toBe(201);
    expect(rw.body.ransomwareSusceptibility).toBeGreaterThan(0);
    expect(rw.body.regulatoryFineCapEur).toBe(20_000_000);
    expect(rw.body.aboveTolerance).toBe(true);

    const s = await api().get(org('A', '/ransomware-susceptibility')).set(a);
    expect(s.status).toBe(200);
    expect(s.body.contributors).toHaveLength(7);
    expect(s.body.benchmark).toBeNull();
    expect(s.body.impact.id).toBe(rw.body.id);
    expect(
      (
        await api()
          .get(org('A', '/ransomware-susceptibility'))
          .set(await auth('aOwner'))
      ).status,
    ).toBe(403);
    expect(
      (
        await api()
          .get(org('B', `/risk-quantifications/${rw.body.id}`))
          .set(await auth('bCiso'))
      ).status,
    ).toBe(404);
  });
});
