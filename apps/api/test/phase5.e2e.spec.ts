import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sendReminders } from '../src/jobs/governance-reminders';
import { createTestApp, tokenFor } from './support/app';
import { asSystem, fixtureIds, type FixtureIds } from './support/db';
import type { UserKey } from './support/fixtures';

let app: NestExpressApplication;
let ids: FixtureIds;
let prevClassification: string | null = null;

const STALE_MFA = Math.floor(Date.now() / 1000) - 3600;
const auth = async (user: UserKey, opts: { mfaAt?: number } = {}) => ({
  authorization: `Bearer ${await tokenFor(app, user, opts)}`,
});
const api = () => request(app.getHttpServer());
const org = (k: keyof FixtureIds['org'], path = '') => `/api/v1/organizations/${ids.org[k]}${path}`;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();
const HOUR = 3_600_000;

beforeAll(async () => {
  app = await createTestApp();
  ids = await fixtureIds();
  prevClassification = await asSystem(async (db) => {
    const r = await db.query<{ c: string | null }>(
      'SELECT nis2_classification AS c FROM organizations WHERE id = $1',
      [ids.org.A],
    );
    await db.query(
      `UPDATE organizations SET nis2_classification = 'ESSENTIAL', regulatory_profile = 'PT' WHERE id = $1`,
      [ids.org.A],
    );
    return r.rows[0]?.c ?? null;
  });
});
afterAll(async () => {
  await asSystem(async (db) => {
    await db.query('UPDATE organizations SET nis2_classification = $2 WHERE id = $1', [
      ids.org.A,
      prevClassification,
    ]);
    // Outros testes contam os fornecedores visíveis em A.
    await db.query(`DELETE FROM vendors WHERE organization_id = $1 AND name = 'CloudCo'`, [ids.org.A]);
  });
  await app?.close();
});

describe('Incidentes — triagem, prazos e submissões', () => {
  let incidentId: string;

  it('um responsável por controlos pode reportar mas não triar', async () => {
    const res = await api()
      .post(org('A', '/incidents'))
      .set(await auth('aOwner'))
      .send({
        title: 'Ransomware no ERP',
        description: 'Cifra de ficheiros no servidor ERP',
        severity: 'HIGH',
        detectedAt: iso(2 * HOUR),
      });
    expect(res.status).toBe(201);
    incidentId = res.body.id;
    expect(res.body.submissions).toEqual([]);
    const triage = await api()
      .patch(org('A', `/incidents/${incidentId}/triage`))
      .set(await auth('aOwner'))
      .send({ criteria: { severeDisruption: true, financialLoss: false, considerableDamage: false } });
    expect(triage.status).toBe(403);
  });

  it('a triagem NIS2 cria os prazos e escala à Holding (uma vez)', async () => {
    const res = await api()
      .patch(org('A', `/incidents/${incidentId}/triage`))
      .set(await auth('aCiso'))
      .send({
        criteria: { severeDisruption: true, financialLoss: false, considerableDamage: false },
        awareAt: iso(HOUR),
        maliciousSuspected: true,
      });
    expect(res.status).toBe(200);
    expect(res.body.isNis2Significant).toBe(true);
    expect(res.body.submissions.map((s: { stage: string }) => s.stage).sort()).toEqual(
      ['EARLY_WARNING', 'END_OF_IMPACT', 'FINAL_REPORT', 'NOTIFICATION'].sort(),
    );
    const ew = res.body.submissions.find((s: { stage: string }) => s.stage === 'EARLY_WARNING');
    expect(Date.parse(ew.dueAt) - Date.parse(res.body.awareAt)).toBe(24 * HOUR);
    expect(res.body.earlyWarningDueAt).toBeTruthy();

    // Repetir a triagem não volta a escalar.
    await api()
      .patch(org('A', `/incidents/${incidentId}/triage`))
      .set(await auth('aCiso'))
      .send({ severity: 'CRITICAL' });
    const detail = await api()
      .get(org('A', `/incidents/${incidentId}`))
      .set(await auth('aCiso'));
    const escalations = detail.body.timeline.filter(
      (t: { metadata: { event?: string } | null }) => t.metadata?.event === 'ESCALATED',
    );
    expect(escalations).toHaveLength(1);
    const n = await asSystem((db) =>
      db.query('SELECT 1 FROM notifications WHERE user_id = $1 AND link = $2', [
        ids.user.hCiso,
        `/incidents?id=${incidentId}`,
      ]),
    );
    expect(n.rowCount).toBe(1);
  });

  it('submissão exige MFA recente, fica com hash e é imutável', async () => {
    const url = org('A', `/incidents/${incidentId}/submissions/EARLY_WARNING`);
    const body = {
      payload: { summary: 'Alerta precoce', suspectedMalicious: true },
      externalReference: 'CNCS-2026-001',
    };
    const stale = await api()
      .post(url)
      .set(await auth('aCiso', { mfaAt: STALE_MFA }))
      .send(body);
    expect(stale.status).toBe(401);
    expect(stale.body.code).toBe('MFA_STEP_UP_REQUIRED');
    const ok = await api()
      .post(url)
      .set(await auth('aCiso'))
      .send(body);
    expect(ok.status).toBe(201);
    expect(ok.body.sha256Hash).toMatch(/^[0-9a-f]{64}$/);
    const again = await api()
      .post(url)
      .set(await auth('aCiso'))
      .send(body);
    expect(again.status).toBe(409);
    await expect(
      asSystem((db) =>
        db.query(`UPDATE incident_submissions SET payload = '{}' WHERE id = $1`, [ok.body.id]),
      ),
    ).rejects.toThrow();
    const detail = await api()
      .get(org('A', `/incidents/${incidentId}`))
      .set(await auth('aCiso'));
    expect(detail.body.earlyWarningSubmittedAt).toBeTruthy();
    // Perfil PT: o relatório final depende da comunicação do fim do impacto.
    const early = await api()
      .post(org('A', `/incidents/${incidentId}/submissions/FINAL_REPORT`))
      .set(await auth('aCiso'))
      .send({ payload: {} });
    expect(early.status).toBe(409);
  });

  it('violação de dados: notificação tardia à CNPD exige justificação; DPO notificado', async () => {
    const created = await api()
      .post(org('A', '/incidents'))
      .set(await auth('aCiso'))
      .send({
        title: 'Fuga de dados de clientes',
        description: 'Base de dados exposta',
        severity: 'MEDIUM',
        detectedAt: iso(90 * HOUR),
      });
    const id = created.body.id as string;
    const res = await api()
      .patch(org('A', `/incidents/${id}/triage`))
      .set(await auth('aCiso'))
      .send({ isPersonalDataBreach: true, gdprRiskLevel: 'RISK', awareAt: iso(80 * HOUR) });
    expect(res.status).toBe(200);
    const sa = res.body.submissions.find((s: { stage: string }) => s.stage === 'SA_NOTIFICATION');
    expect(sa.urgency).toBe('RED');
    expect(
      res.body.timeline.some(
        (t: { metadata: { event?: string } | null }) => t.metadata?.event === 'DPO_NOTIFIED',
      ),
    ).toBe(true);
    const dpo = await asSystem((db) =>
      db.query('SELECT 1 FROM notifications WHERE user_id = $1 AND link = $2', [
        ids.user.aDpo,
        `/incidents?id=${id}`,
      ]),
    );
    expect(dpo.rowCount).toBe(1);
    const url = org('A', `/incidents/${id}/submissions/SA_NOTIFICATION`);
    const late = await api()
      .post(url)
      .set(await auth('aCiso'))
      .send({ payload: { nature: 'exposição' } });
    expect(late.status).toBe(400);
    const ok = await api()
      .post(url)
      .set(await auth('aCiso'))
      .send({
        payload: { nature: 'exposição' },
        delayJustification: 'Âmbito dos dados afetados só confirmado após análise forense.',
      });
    expect(ok.status).toBe(201);
    expect(ok.body.delayJustification).toBeTruthy();
  });

  it('não encerra com comunicações pendentes; dossiê com hash', async () => {
    await api()
      .patch(org('A', `/incidents/${incidentId}`))
      .set(await auth('aCiso'))
      .send({ status: 'RESOLVED' });
    const close = await api()
      .patch(org('A', `/incidents/${incidentId}`))
      .set(await auth('aCiso'))
      .send({ status: 'CLOSED' });
    expect(close.status).toBe(409);
    const dossier = await api()
      .get(org('A', `/incidents/${incidentId}/regulatory-dossier`))
      .set(await auth('aCiso'));
    expect(dossier.status).toBe(200);
    expect(dossier.body.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(dossier.body.submissions.length).toBeGreaterThanOrEqual(4);
    // A Holding vê o incidente na consolidação (sub-árvore)
    const list = await api()
      .get(`${org('H', '/incidents')}?scope=subtree`)
      .set(await auth('hCiso'));
    expect(list.body.some((i: { id: string }) => i.id === incidentId)).toBe(true);
  });
});

describe('Governação — políticas, adendas e tomada de conhecimento', () => {
  let localPolicy: string;
  let localVersion: string;
  let groupVersion: string;

  it('ciclo de vida de uma política local com aprovação por MFA', async () => {
    const created = await api()
      .post(org('A', '/policies'))
      .set(await auth('aCiso'))
      .send({
        code: 'POL-A-01',
        title: 'Política de controlo de acessos',
        contentMarkdown: '# Controlo de acessos\nRegras.',
      });
    expect(created.status).toBe(201);
    localPolicy = created.body.id;
    localVersion = created.body.versions[0].id;
    expect(
      (
        await api()
          .post(org('A', `/policy-versions/${localVersion}/submit`))
          .set(await auth('aCiso'))
      ).status,
    ).toBe(201);
    const stale = await api()
      .post(org('A', `/policy-versions/${localVersion}/approve`))
      .set(await auth('aCiso', { mfaAt: STALE_MFA }));
    expect(stale.status).toBe(401);
    const approved = await api()
      .post(org('A', `/policy-versions/${localVersion}/approve`))
      .set(await auth('aCiso'));
    expect(approved.status).toBe(201);
    expect(approved.body.sha256Hash).toMatch(/^[0-9a-f]{64}$/);
    const published = await api()
      .post(org('A', `/policy-versions/${localVersion}/publish`))
      .set(await auth('aCiso'));
    expect(published.body.status).toBe('PUBLISHED');
    const p = await api()
      .get(org('A', `/policies/${localPolicy}`))
      .set(await auth('aCiso'));
    expect(p.body.nextReviewDate).toBeTruthy();
    // Uma versão aprovada não pode ser editada.
    const edit = await api()
      .put(org('A', `/policy-versions/${localVersion}`))
      .set(await auth('aCiso'))
      .send({ contentMarkdown: 'Texto alterado depois' });
    expect(edit.status).toBe(409);
  });

  it('políticas de grupo só na Holding, aprovadas e publicadas pelo administrador do grupo', async () => {
    const atA = await api()
      .post(org('A', '/policies'))
      .set(await auth('aCiso'))
      .send({ code: 'POL-X', title: 'Tentativa de grupo', scope: 'MANDATORY_GROUP' });
    expect(atA.status).toBe(400);
    const created = await api()
      .post(org('H', '/policies'))
      .set(await auth('hAdmin'))
      .send({
        code: 'POL-GRP-E2E',
        title: 'Uso aceitável (grupo)',
        scope: 'MANDATORY_GROUP',
        contentMarkdown: '# Uso aceitável\nRegras do grupo.',
      });
    expect(created.status).toBe(201);
    groupVersion = created.body.versions[0].id;
    await api()
      .post(org('H', `/policy-versions/${groupVersion}/submit`))
      .set(await auth('hAdmin'));
    const byAdmin = await api()
      .post(org('H', `/policy-versions/${groupVersion}/approve`))
      .set(await auth('hAdmin'));
    expect(byAdmin.status).toBe(201);
    // O CISO continua a poder aprovar, mas a versão já está aprovada.
    expect(
      (
        await api()
          .post(org('H', `/policy-versions/${groupVersion}/approve`))
          .set(await auth('hCiso'))
      ).status,
    ).toBe(409);
    expect(
      (
        await api()
          .post(org('H', `/policy-versions/${groupVersion}/publish`))
          .set(await auth('hAdmin'))
      ).status,
    ).toBe(201);
    const list = await api()
      .get(org('A', '/policies'))
      .set(await auth('aOwner'));
    const inherited = list.body.find((p: { code: string }) => p.code === 'POL-GRP-E2E');
    expect(inherited.inherited).toBe(true);
    expect(inherited.currentVersion.id).toBe(groupVersion);
  });

  it('adenda local a uma política de grupo', async () => {
    const put = await api()
      .put(org('A', `/policy-versions/${groupVersion}/addendum`))
      .set(await auth('aCiso'))
      .send({ contentMarkdown: 'Na Sub A aplica-se também o procedimento local.' });
    expect(put.status).toBe(200);
    await api()
      .post(org('A', `/policy-versions/${groupVersion}/addendum/submit`))
      .set(await auth('aCiso'));
    const ok = await api()
      .post(org('A', `/policy-versions/${groupVersion}/addendum/approve`))
      .set(await auth('aCiso'));
    expect(ok.body.status).toBe('APPROVED');
    // A subsidiária não pode alterar a política de grupo
    const edit = await api()
      .post(org('A', `/policy-versions/${groupVersion}/submit`))
      .set(await auth('aCiso'));
    expect(edit.status).toBe(404);
  });

  it('campanha de tomada de conhecimento', async () => {
    const c = await api()
      .post(org('A', `/policy-versions/${localVersion}/campaign`))
      .set(await auth('aCiso'))
      .send({});
    expect(c.status).toBe(201);
    expect(c.body.requested).toBeGreaterThanOrEqual(3);
    const mine = await api()
      .get(org('A', '/policy-acknowledgments/mine'))
      .set(await auth('aOwner'));
    expect(mine.body.some((m: { policyVersionId: string }) => m.policyVersionId === localVersion)).toBe(true);
    const ack = await api()
      .post(org('A', `/policy-versions/${localVersion}/acknowledge`))
      .set(await auth('aOwner'));
    expect(ack.body.acknowledgedAt).toBeTruthy();
    const after = await api()
      .get(org('A', '/policy-acknowledgments/mine'))
      .set(await auth('aOwner'));
    expect(after.body.some((m: { policyVersionId: string }) => m.policyVersionId === localVersion)).toBe(
      false,
    );
  });

  it('formação, objetivos (PATCH parcial não repõe valores), revisão pela direção e contactos', async () => {
    const t = await api()
      .post(org('A', '/training'))
      .set(await auth('aCiso'))
      .send({
        userId: ids.user.aOwner,
        courseName: 'Sensibilização 2026',
        audience: 'STAFF',
        completedAt: iso(0),
        validUntil: new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10),
      });
    expect(t.status).toBe(201);
    const tr = await api()
      .get(org('A', '/training'))
      .set(await auth('aCiso'));
    expect(tr.body.stats.trained).toBeGreaterThanOrEqual(1);
    expect(tr.body.records.find((r: { id: string }) => r.id === t.body.id).state).toBe('EXPIRING');

    const o = await api()
      .post(org('A', '/objectives'))
      .set(await auth('aCiso'))
      .send({ title: 'MFA em 100% dos acessos', status: 'AT_RISK', targetValue: 100 });
    const patched = await api()
      .patch(org('A', `/objectives/${o.body.id}`))
      .set(await auth('aCiso'))
      .send({ currentValue: 80 });
    expect(patched.body.status).toBe('AT_RISK');
    expect(Number(patched.body.currentValue)).toBe(80);

    const agenda = await api()
      .get(org('A', '/management-reviews/agenda'))
      .set(await auth('aCiso'));
    expect(agenda.body.inputs.c_performance.incidents.length).toBeGreaterThanOrEqual(1);
    const r = await api()
      .post(org('A', '/management-reviews'))
      .set(await auth('aCiso'))
      .send({
        title: 'Revisão anual 2026',
        reviewDate: '2026-11-30',
        inputs: agenda.body.inputs,
        attendees: [ids.user.aCiso, ids.user.hCiso],
      });
    expect(r.status).toBe(201);
    expect(
      (
        await api()
          .post(org('A', `/management-reviews/${r.body.id}/approve`))
          .set(await auth('aCiso'))
      ).status,
    ).toBe(400);
    await api()
      .patch(org('A', `/management-reviews/${r.body.id}`))
      .set(await auth('aCiso'))
      .send({ decisions: 'Reforçar MFA e formação.' });
    expect(
      (
        await api()
          .post(org('A', `/management-reviews/${r.body.id}/approve`))
          .set(await auth('aCiso'))
      ).status,
    ).toBe(201);
    expect(
      (
        await api()
          .patch(org('A', `/management-reviews/${r.body.id}`))
          .set(await auth('aCiso'))
          .send({ decisions: 'x' })
      ).status,
    ).toBe(409);

    const c = await api()
      .put(org('A', '/governance/contacts'))
      .set(await auth('aAdmin'))
      .send({
        cyberOfficerUserId: ids.user.aCiso,
        contactPoint: { name: 'SOC Sub A', email: 'soc@suba.test' },
      });
    expect(c.status).toBe(200);
    expect(c.body.cyberOfficerUserId).toBe(ids.user.aCiso);
    const bad = await api()
      .put(org('A', '/governance/contacts'))
      .set(await auth('aAdmin'))
      .send({ cyberOfficerUserId: ids.user.bCiso });
    expect(bad.status).toBe(400);
  });

  it('lembretes do worker são idempotentes', async () => {
    const first = await asSystem((db) => sendReminders(db));
    expect(first.training).toBeGreaterThanOrEqual(1);
    const second = await asSystem((db) => sendReminders(db));
    expect(second.training).toBe(0);
  });
});

describe('Privacidade — RoPA, AIPD e pedidos de titulares', () => {
  let activityId: string;

  it('só o DPO edita o RoPA; triagem marca AIPD obrigatória; exportação CSV', async () => {
    const body = {
      name: 'Gestão de clientes',
      role: 'CONTROLLER',
      purposes: 'Execução de contratos e faturação',
      lawfulBasis: 'CONTRACT',
      dataSubjectCategories: ['Clientes'],
      personalDataCategories: ['Identificação', 'Contacto', 'Faturação'],
      retentionPeriod: '10 anos (obrigações fiscais)',
      dpiaScreening: { LARGE_SCALE: true, MATCHING_COMBINING: true },
    };
    expect(
      (
        await api()
          .post(org('A', '/privacy/activities'))
          .set(await auth('aCiso'))
          .send(body)
      ).status,
    ).toBe(403);
    const res = await api()
      .post(org('A', '/privacy/activities'))
      .set(await auth('aDpo'))
      .send(body);
    expect(res.status).toBe(201);
    activityId = res.body.id;
    expect(res.body.dpiaRequired).toBe(true);
    const csv = await api()
      .get(org('A', '/privacy/activities/export'))
      .set(await auth('aDpo'));
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text.charCodeAt(0)).toBe(0xfeff);
    expect(csv.text).toContain('Gestão de clientes');
  });

  it('AIPD: parecer do DPO antes da aprovação; risco residual elevado → consulta prévia; alteração material reabre', async () => {
    const d = await api()
      .post(org('A', '/privacy/dpias'))
      .set(await auth('aDpo'))
      .send({
        processingActivityId: activityId,
        title: 'AIPD clientes',
        necessityAssessment: 'Necessário para o contrato',
        risksToRights: [{ risk: 'Acesso indevido', likelihood: 'MEDIUM', severity: 'HIGH' }],
        mitigationMeasures: 'Cifra e controlo de acessos',
        residualRisk: 'HIGH',
      });
    expect(d.status).toBe(201);
    expect(d.body.priorConsultationRequired).toBe(true);
    await api()
      .post(org('A', `/privacy/dpias/${d.body.id}/submit`))
      .set(await auth('aDpo'));
    expect(
      (
        await api()
          .post(org('A', `/privacy/dpias/${d.body.id}/approve`))
          .set(await auth('aCiso'))
      ).status,
    ).toBe(400);
    await api()
      .put(org('A', `/privacy/dpias/${d.body.id}/dpo-opinion`))
      .set(await auth('aDpo'))
      .send({ opinion: 'Favorável com consulta prévia à CNPD.' });
    expect(
      (
        await api()
          .post(org('A', `/privacy/dpias/${d.body.id}/approve`))
          .set(await auth('aDpo'))
      ).status,
    ).toBe(403);
    const ok = await api()
      .post(org('A', `/privacy/dpias/${d.body.id}/approve`))
      .set(await auth('aCiso'));
    expect(ok.body.status).toBe('APPROVED');
    await api()
      .patch(org('A', `/privacy/activities/${activityId}`))
      .set(await auth('aDpo'))
      .send({ purposes: 'Execução de contratos, faturação e marketing' });
    const list = await api()
      .get(org('A', '/privacy/dpias'))
      .set(await auth('aDpo'));
    expect(list.body.find((x: { id: string }) => x.id === d.body.id).status).toBe('REQUIRES_REVIEW');
  });

  it('pedidos de titulares: dados cifrados, prazo de 1 mês, prorrogação única e conclusão com identidade verificada', async () => {
    const res = await api()
      .post(org('A', '/privacy/requests'))
      .set(await auth('aDpo'))
      .send({
        requestType: 'ACCESS',
        requesterReference: 'DSR-001',
        requesterDetails: { name: 'Maria Teste', email: 'maria@example.test' },
        receivedAt: '2026-11-30T10:00:00Z',
      });
    expect(res.status).toBe(201);
    expect(res.body.dueAt.slice(0, 10)).toBe('2026-12-30');
    expect(res.body.requesterDetails.email).toBe('maria@example.test');
    const raw = await asSystem((db) =>
      db.query<{ enc: Buffer }>(
        'SELECT requester_details_enc AS enc FROM data_subject_requests WHERE id = $1',
        [res.body.id],
      ),
    );
    expect(raw.rows[0]!.enc.toString('utf8')).not.toContain('maria@example.test');
    const list = await api()
      .get(org('A', '/privacy/requests'))
      .set(await auth('aCiso'));
    expect(JSON.stringify(list.body)).not.toContain('maria@example.test');

    const ext = await api()
      .post(org('A', `/privacy/requests/${res.body.id}/extend`))
      .set(await auth('aDpo'))
      .send({ months: 2, reason: 'Complexidade e número de pedidos' });
    expect(ext.body.extendedDueAt.slice(0, 10)).toBe('2027-02-28');
    expect(
      (
        await api()
          .post(org('A', `/privacy/requests/${res.body.id}/extend`))
          .set(await auth('aDpo'))
          .send({ months: 1, reason: 'Outra prorrogação' })
      ).status,
    ).toBe(409);
    await api()
      .patch(org('A', `/privacy/requests/${res.body.id}`))
      .set(await auth('aDpo'))
      .send({ status: 'IN_PROGRESS' });
    const noId = await api()
      .patch(org('A', `/privacy/requests/${res.body.id}`))
      .set(await auth('aDpo'))
      .send({ status: 'COMPLETED', responseSummary: 'Cópia enviada' });
    expect(noId.status).toBe(400);
    const done = await api()
      .patch(org('A', `/privacy/requests/${res.body.id}`))
      .set(await auth('aDpo'))
      .send({
        status: 'COMPLETED',
        identityVerified: true,
        responseSummary: 'Cópia dos dados enviada por correio registado',
      });
    expect(done.body.status).toBe('COMPLETED');
    expect(done.body.closedAt).toBeTruthy();
  });
});

describe('Fornecedores — classificação, contrato, avaliação e relatórios', () => {
  let vendorId: string;

  it('classifica, calcula o risco e valida a partilha com o grupo', async () => {
    expect(
      (
        await api()
          .post(org('A', '/vendors'))
          .set(await auth('aOwner'))
          .send({
            name: 'XYZ',
            serviceCategory: 'TI',
            dataAccessLevel: 1,
            operationalDependency: 1,
            networkAccess: 1,
          })
      ).status,
    ).toBe(403);
    const shared = await api()
      .post(org('A', '/vendors'))
      .set(await auth('aCiso'))
      .send({
        name: 'Partilha indevida',
        serviceCategory: 'TI',
        dataAccessLevel: 1,
        operationalDependency: 1,
        networkAccess: 1,
        isGroupShared: true,
      });
    expect(shared.status).toBe(400);
    const res = await api()
      .post(org('A', '/vendors'))
      .set(await auth('aCiso'))
      .send({
        name: 'CloudCo',
        serviceCategory: 'Cloud IaaS',
        dataAccessLevel: 5,
        operationalDependency: 4,
        networkAccess: 3,
        processesPersonalData: true,
        status: 'ACTIVE',
        contractClausesStatus: { INCIDENT_NOTIFICATION: { present: true, hours: 48 } },
      });
    expect(res.status).toBe(201);
    vendorId = res.body.id;
    expect(res.body.tier).toBe('TIER_1_CRITICAL');
    expect(res.body.inherentRiskScore).toBe(20);
    expect(res.body.reviewMonths).toBe(6);
    expect(res.body.contract.gaps.some((g: { key: string }) => g.key === 'INCIDENT_NOTIFICATION')).toBe(true);
    const patched = await api()
      .patch(org('A', `/vendors/${vendorId}`))
      .set(await auth('aCiso'))
      .send({ contactEmail: 'security@cloudco.test' });
    expect(patched.body.status).toBe('ACTIVE');
    expect(patched.body.contractClausesStatus.INCIDENT_NOTIFICATION.hours).toBe(48);
  });

  it('avaliação concluída reduz o risco residual; relatórios atualizam as certificações', async () => {
    const answers = {
      GOVERNANCE: 'YES',
      CERTIFICATION: 'YES',
      ACCESS_CONTROL: 'YES',
      ENCRYPTION: 'YES',
      VULN_MGMT: 'YES',
      INCIDENT_RESPONSE: 'YES',
      BCP: 'YES',
      SUPPLY_CHAIN: 'YES',
      PRIVACY: 'YES',
    };
    const a = await api()
      .post(org('A', `/vendors/${vendorId}/assessments`))
      .set(await auth('aCiso'))
      .send({ responses: answers, complete: true });
    expect(a.status).toBe(201);
    expect(a.body.residualRiskScore).toBe(8);
    const soc = await api()
      .post(org('A', `/vendors/${vendorId}/assurance-reports`))
      .set(await auth('aCiso'))
      .send({ reportType: 'SOC2_TYPE_II' });
    expect(soc.status).toBe(400);
    const iso27 = await api()
      .post(org('A', `/vendors/${vendorId}/assurance-reports`))
      .set(await auth('aCiso'))
      .send({
        reportType: 'ISO27001_CERTIFICATE',
        issuer: 'Certificadora',
        validUntil: '2028-01-31',
        cuecs: [{ description: 'Gerir os acessos dos utilizadores do cliente' }],
      });
    expect(iso27.status).toBe(201);
    expect(iso27.body.hasIso27001).toBe(true);
    expect(iso27.body.assuranceReports[0].cuecs).toHaveLength(1);
  });

  it('fornecedores partilhados pela Holding são visíveis mas só de leitura nas subsidiárias', async () => {
    const list = await api()
      .get(org('A', '/vendors'))
      .set(await auth('aCiso'));
    const shared = list.body.find((v: { name: string }) => v.name === 'Fornecedor Partilhado');
    expect(shared.inherited).toBe(true);
    expect(list.body.some((v: { name: string }) => v.name === 'Fornecedor Interno H')).toBe(false);
    const edit = await api()
      .patch(org('A', `/vendors/${shared.id}`))
      .set(await auth('aCiso'))
      .send({ contactEmail: 'x@y.test' });
    expect(edit.status).toBe(404);
  });
});

describe('Incidentes DORA — entidade financeira', () => {
  let incidentId: string;
  let prev: string | null = null;

  beforeAll(async () => {
    prev = await asSystem(async (db) => {
      const r = await db.query<{ t: string | null }>(
        'SELECT dora_entity_type AS t FROM organizations WHERE id = $1',
        [ids.org.A],
      );
      await db.query(`UPDATE organizations SET dora_entity_type = NULL WHERE id = $1`, [ids.org.A]);
      return r.rows[0]?.t ?? null;
    });
  });
  afterAll(async () => {
    await asSystem(async (db) => {
      await db.query('UPDATE organizations SET dora_entity_type = $2, dora_authority = NULL WHERE id = $1', [
        ids.org.A,
        prev,
      ]);
      // O banner de crise de outras suites só vê incidentes abertos.
      await db.query(`UPDATE security_incidents SET status = 'CLOSED' WHERE id = $1`, [incidentId]);
    });
  });

  it('só uma entidade declarada financeira pode classificar um incidente como severo', async () => {
    const res = await api()
      .post(org('A', '/incidents'))
      .set(await auth('aCiso'))
      .send({
        title: 'Indisponibilidade de pagamentos',
        description: 'Falha no processamento',
        severity: 'CRITICAL',
        detectedAt: iso(2 * HOUR),
      });
    expect(res.status).toBe(201);
    incidentId = res.body.id;
    await api()
      .patch(org('A', `/incidents/${incidentId}/triage`))
      .set(await auth('aCiso'))
      .send({ doraMajor: true })
      .expect(400);
  });

  it('classificado como severo: planeia notificação inicial, intercalar e final; substitui a NIS2', async () => {
    await asSystem((db) =>
      db.query(
        `UPDATE organizations SET dora_entity_type = 'FINANCIAL_ENTITY', dora_authority = 'CMVM' WHERE id = $1`,
        [ids.org.A],
      ),
    );
    const res = await api()
      .patch(org('A', `/incidents/${incidentId}/triage`))
      .set(await auth('aCiso'))
      .send({
        doraMajor: true,
        awareAt: iso(HOUR),
        criteria: { severeDisruption: true, financialLoss: false, considerableDamage: false },
      })
      .expect(200);
    expect(res.body.isDoraMajor).toBe(true);
    expect(res.body.doraApplies).toBe(true);
    expect(res.body.nis2Applies).toBe(false);
    const stages = res.body.submissions.map((s: { stage: string }) => s.stage).sort();
    expect(stages).toEqual(['DORA_FINAL', 'DORA_INITIAL', 'DORA_INTERMEDIATE']);
    const initial = res.body.submissions.find((s: { stage: string }) => s.stage === 'DORA_INITIAL');
    expect(initial.regime).toBe('DORA');
    expect(initial.recipient).toBe('CMVM — Comissão do Mercado de Valores Mobiliários');
    expect(initial.dueAt).toBeTruthy();
  });

  it('aviso de atraso à autoridade (art. 5.º, n.º 4): regista-se, é imutável e aparece na etapa', async () => {
    const url = org('A', `/incidents/${incidentId}/delay-notices`);
    await api()
      .post(url)
      .set(await auth('aOwner'))
      .send({ stage: 'DORA_INITIAL', reason: 'Sem acesso aos sistemas afetados' })
      .expect(403);
    // O relatório final ainda não tem prazo em curso.
    await api()
      .post(url)
      .set(await auth('aCiso'))
      .send({ stage: 'DORA_FINAL', reason: 'Sem acesso aos sistemas afetados' })
      .expect(400);
    const ok = await api()
      .post(url)
      .set(await auth('aCiso'))
      .send({
        stage: 'DORA_INITIAL',
        reason: 'Sem acesso aos sistemas afetados',
        expectedSubmissionAt: iso(-2 * HOUR),
      })
      .expect(201);
    expect(ok.body.afterDeadline).toBe(false);
    expect(ok.body.recipient).toContain('CMVM');
    const d = await api()
      .get(org('A', `/incidents/${incidentId}`))
      .set(await auth('aCiso'))
      .expect(200);
    const initial = d.body.submissions.find((x: { stage: string }) => x.stage === 'DORA_INITIAL');
    expect(initial.delayNotices).toHaveLength(1);
    expect(initial.delayNotices[0].reason).toContain('Sem acesso');
    await expect(
      asSystem((db) => db.query('UPDATE incident_delay_notices SET reason = $1', ['x'])),
    ).rejects.toThrow(/imutáveis/);
  });

  it('a submissão inicial liberta o prazo do intercalar (72 h) e do final; relatórios intercalares repetem-se', async () => {
    const base = org('A', `/incidents/${incidentId}/submissions`);
    await api()
      .post(`${base}/DORA_FINAL`)
      .set(await auth('aCiso'))
      .send({ payload: {} })
      .expect(409);
    await api()
      .post(`${base}/DORA_INITIAL`)
      .set(await auth('aCiso'))
      .send({ payload: { summary: 'inicial' } })
      .expect(201);
    const d1 = await api()
      .get(org('A', `/incidents/${incidentId}`))
      .set(await auth('aCiso'))
      .expect(200);
    const interm = d1.body.submissions.find((s: { stage: string }) => s.stage === 'DORA_INTERMEDIATE');
    expect(interm.dueAt).toBeTruthy();
    expect(d1.body.submissions.find((s: { stage: string }) => s.stage === 'DORA_FINAL').dueAt).toBeTruthy();
    await api()
      .post(`${base}/DORA_INTERMEDIATE`)
      .set(await auth('aCiso'))
      .send({ payload: { n: 1 } })
      .expect(201);
    await api()
      .post(`${base}/DORA_INTERMEDIATE`)
      .set(await auth('aCiso'))
      .send({ payload: { n: 2 } })
      .expect(201);
    const d2 = await api()
      .get(org('A', `/incidents/${incidentId}`))
      .set(await auth('aCiso'))
      .expect(200);
    expect(
      d2.body.submissions.filter((s: { stage: string }) => s.stage === 'DORA_INTERMEDIATE'),
    ).toHaveLength(2);
    // Já há comunicações DORA: a classificação não pode ser retirada.
    await api()
      .patch(org('A', `/incidents/${incidentId}/triage`))
      .set(await auth('aCiso'))
      .send({ doraMajor: false })
      .expect(409);
  });
});
