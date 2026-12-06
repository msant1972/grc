import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expireExceptions } from '../src/jobs/exceptions-expiry';
import { createTestApp, tokenFor } from './support/app';
import { asSystem, fixtureIds, type FixtureIds } from './support/db';
import type { UserKey } from './support/fixtures';

let app: NestExpressApplication;
let ids: FixtureIds;

const auth = async (user: UserKey, opts: { mfaAt?: number } = {}) => ({
  authorization: `Bearer ${await tokenFor(app, user, opts)}`,
});
const api = () => request(app.getHttpServer());
const org = (k: keyof FixtureIds['org'], path = '') => `/api/v1/organizations/${ids.org[k]}${path}`;

/** organization_controls.id de um controlo da entidade (cria-o se ainda não existir). */
async function orgControl(k: keyof FixtureIds['org'], code: string): Promise<string> {
  return asSystem(async (db) => {
    await db.query(
      `INSERT INTO organization_controls (organization_id, control_id)
       SELECT $1, fc.id FROM framework_controls fc JOIN frameworks f ON f.id = fc.framework_id
        WHERE f.is_pivot AND fc.control_code = $2 ON CONFLICT DO NOTHING`,
      [ids.org[k], code],
    );
    const r = await db.query<{ id: string }>(
      `SELECT oc.id FROM organization_controls oc JOIN framework_controls fc ON fc.id = oc.control_id
         JOIN frameworks f ON f.id = fc.framework_id
        WHERE oc.organization_id = $1 AND f.is_pivot AND fc.control_code = $2`,
      [ids.org[k], code],
    );
    return r.rows[0]!.id;
  });
}

async function ensureScope(k: keyof FixtureIds['org'], framework: string) {
  const res = await api()
    .post(org(k, '/frameworks'))
    .set(await auth('aCiso'))
    .send({ framework });
  expect([201, 409]).toContain(res.status);
}

beforeAll(async () => {
  app = await createTestApp();
  ids = await fixtureIds();
  await ensureScope('A', 'ISO27001_2022');
  await ensureScope('A', 'NIS2');
});
afterAll(async () => {
  await asSystem((db) =>
    db.query(
      'UPDATE organizations SET employees = NULL, annual_turnover_eur = NULL, balance_sheet_eur = NULL WHERE id = ANY($1)',
      [[ids.org.A, ids.org.B]],
    ),
  );
  await app?.close();
});

describe('Enquadramento NIS2', () => {
  it('só quem gere o âmbito corre o enquadramento; sem efeito de grupo exige justificação', async () => {
    const body = {
      annex: 'ANNEX_I',
      sector: 'Transportes',
      employees: 30,
      annualTurnoverEur: 5e6,
      balanceSheetEur: 4e6,
    };
    await api()
      .post(org('A', '/nis2-scoping'))
      .set(await auth('aAdmin'))
      .send(body)
      .expect(403);
    await api()
      .post(org('A', '/nis2-scoping'))
      .set(await auth('aCiso'))
      .send({ ...body, groupEffect: false })
      .expect(400);
    const res = await api()
      .post(org('A', '/nis2-scoping'))
      .set(await auth('aCiso'))
      .send({
        ...body,
        groupEffect: false,
        independenceJustification: 'Entidade autónoma sem controlo da Holding (teste)',
      })
      .expect(201);
    expect(res.body).toMatchObject({ result: 'OUT_OF_SCOPE', sizeCategory: 'SMALL', groupEffect: false });
  });

  it('com efeito de grupo soma os dados de toda a árvore (incluindo entidades que o CISO local não vê)', async () => {
    await asSystem((db) =>
      db.query(
        'UPDATE organizations SET employees = 400, annual_turnover_eur = 80e6, balance_sheet_eur = 60e6 WHERE id = $1',
        [ids.org.B],
      ),
    );
    const res = await api()
      .post(org('A', '/nis2-scoping'))
      .set(await auth('aCiso'))
      .send({ annex: 'ANNEX_I', employees: 30, annualTurnoverEur: 5e6, balanceSheetEur: 4e6 })
      .expect(201);
    expect(res.body).toMatchObject({
      result: 'ESSENTIAL',
      sizeCategory: 'LARGE',
      groupEffect: true,
      employees: 430,
    });
    expect(res.body.inputs.own.employees).toBe(30);
    expect(res.body.rationale).toMatch(/Efeito de grupo/);

    const ov = await api()
      .get(org('A', '/nis2-scoping'))
      .set(await auth('aOwner'))
      .expect(200);
    expect(ov.body.classification).toBe('ESSENTIAL');
    expect(ov.body.history.length).toBeGreaterThanOrEqual(2);
    expect(ov.body.groupFigures.entities).toBeGreaterThanOrEqual(4);
    // Totais agregados apenas: o CISO de A não obtém os dados individuais de B.
    expect(JSON.stringify(ov.body)).not.toContain(ids.org.B);
  });

  it('as versões são imutáveis; a qualificação da autoridade regista-se uma vez e prevalece', async () => {
    const ov = await api()
      .get(org('A', '/nis2-scoping'))
      .set(await auth('aCiso'))
      .expect(200);
    const latest = ov.body.history[0];
    await expect(
      asSystem((db) =>
        db.query(`UPDATE nis2_scoping_assessments SET result = 'IMPORTANT' WHERE id = $1`, [latest.id]),
      ),
    ).rejects.toThrow(/imutável/);
    await expect(
      asSystem((db) => db.query('DELETE FROM nis2_scoping_assessments WHERE id = $1', [latest.id])),
    ).rejects.toThrow(/imutável/);

    await api()
      .post(org('A', `/nis2-scoping/${latest.id}/authority`))
      .set(await auth('aCiso'))
      .send({ qualification: 'IMPORTANT', decidedAt: '2026-11-30' })
      .expect(201);
    await api()
      .post(org('A', `/nis2-scoping/${latest.id}/authority`))
      .set(await auth('aCiso'))
      .send({ qualification: 'ESSENTIAL', decidedAt: '2026-12-01' })
      .expect(409);
    const after = await api()
      .get(org('A', '/nis2-scoping'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(after.body.classification).toBe('IMPORTANT');
  });
});

describe('Diagnóstico de maturidade e plano de remediação', () => {
  let assessmentId: string;

  it('cria o diagnóstico com os 118 itens ISO e o questionário guiado', async () => {
    await api()
      .post(org('A', '/assessments'))
      .set(await auth('aAdmin'))
      .send({ framework: 'ISO27001_2022', title: 'Diagnóstico inicial' })
      .expect(403);
    await api()
      .post(org('A', '/assessments'))
      .set(await auth('aCiso'))
      .send({ framework: 'SOC2_TSC_2017', title: 'Sem âmbito?' })
      .expect((r) => expect([201, 400]).toContain(r.status));
    const res = await api()
      .post(org('A', '/assessments'))
      .set(await auth('aCiso'))
      .send({ framework: 'ISO27001_2022', title: 'Diagnóstico inicial', targetMaturity: 3 })
      .expect(201);
    assessmentId = res.body.id;
    expect(res.body.items).toHaveLength(118);
    expect(res.body.questions).toHaveLength(24);
    expect(res.body.scale).toHaveLength(6);
  });

  it('o questionário pré-preenche os controlos da pergunta; a resposta por controlo prevalece', async () => {
    const d = await api()
      .get(org('A', `/assessments/${assessmentId}`))
      .set(await auth('aOwner'))
      .expect(200);
    const q = d.body.questions.find((x: { id: string }) => x.id === 'gov-context');
    const a88 = d.body.items.find((i: { code: string }) => i.code === 'A.8.8');
    await api()
      .put(org('A', `/assessments/${assessmentId}/answers`))
      .set(await auth('aOwner'))
      .send({ answers: { 'gov-context': 1 } })
      .expect(403);
    const res = await api()
      .put(org('A', `/assessments/${assessmentId}/answers`))
      .set(await auth('aCiso'))
      .send({
        answers: { 'gov-context': 1 },
        responses: [
          { controlId: a88.controlId, currentMaturity: 0, notes: 'Sem gestão de vulnerabilidades' },
        ],
      })
      .expect(200);
    expect(res.body.progress.answered).toBe(q.controlIds.length + 1);
    expect(res.body.answers).toEqual({ 'gov-context': 1 });
    expect(res.body.items.find((i: { code: string }) => i.code === 'A.8.8').currentMaturity).toBe(0);
    await api()
      .put(org('A', `/assessments/${assessmentId}/answers`))
      .set(await auth('aCiso'))
      .send({ answers: { 'nao-existe': 2 } })
      .expect(400);
  });

  it('concluir pré-preenche o estado dos controlos e fecha o diagnóstico', async () => {
    const res = await api()
      .post(org('A', `/assessments/${assessmentId}/complete`))
      .set(await auth('aCiso'))
      .expect(201);
    expect(res.body.status).toBe('COMPLETED');
    const st = await asSystem((db) =>
      db.query<{ s: string }>(
        `SELECT oc.implementation_status s FROM organization_controls oc JOIN framework_controls fc ON fc.id = oc.control_id
          WHERE oc.organization_id = $1 AND fc.control_code = 'A.8.8'`,
        [ids.org.A],
      ),
    );
    expect(st.rows[0]!.s).toBe('NOT_STARTED');
    await api()
      .put(org('A', `/assessments/${assessmentId}/answers`))
      .set(await auth('aCiso'))
      .send({ answers: { 'gov-context': 2 } })
      .expect(409);
  });

  it('gera o plano em vagas com prioridade, severidade e prazo; regenerar substitui as tarefas por iniciar', async () => {
    const res = await api()
      .post(org('A', `/assessments/${assessmentId}/roadmap`))
      .set(await auth('aCiso'))
      .expect(201);
    expect(res.body.created).toBeGreaterThan(0);
    for (const t of res.body.tasks) {
      expect(['WAVE_1_30D', 'WAVE_2_90D', 'WAVE_3_180D']).toContain(t.wave);
      expect(t.priorityScore).toBeGreaterThan(0);
      expect(t.priorityScore).toBeLessThanOrEqual(100);
      expect(t.targetMaturity).toBe(3);
      expect(t.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    // A cláusula 4.1 (governação, respondida no questionário com nível 1) gera tarefa.
    const gov = res.body.tasks.find((t: { title: string }) => t.title.startsWith('4.1 '));
    expect(gov).toBeDefined();
    const again = await api()
      .post(org('A', `/assessments/${assessmentId}/roadmap`))
      .set(await auth('aCiso'))
      .expect(201);
    expect(again.body.replaced).toBe(res.body.created);
    expect(again.body.created).toBe(res.body.created);
  });

  it('CONTROL_OWNER só atualiza as tarefas atribuídas, sem reatribuir nem mudar o prazo', async () => {
    const list = await api()
      .get(org('A', `/remediation-tasks?wave=WAVE_1_30D`))
      .set(await auth('aOwner'))
      .expect(200);
    const all = await api()
      .get(org('A', '/remediation-tasks'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(list.body.every((t: { wave: string }) => t.wave === 'WAVE_1_30D')).toBe(true);
    const task = all.body[0];
    await api()
      .patch(org('A', `/remediation-tasks/${task.id}`))
      .set(await auth('aOwner'))
      .send({ status: 'IN_PROGRESS' })
      .expect(403);
    await api()
      .patch(org('A', `/remediation-tasks/${task.id}`))
      .set(await auth('aCiso'))
      .send({ assigneeId: ids.user.aOwner })
      .expect(200);
    const upd = await api()
      .patch(org('A', `/remediation-tasks/${task.id}`))
      .set(await auth('aOwner'))
      .send({ status: 'IN_PROGRESS' })
      .expect(200);
    expect(upd.body.status).toBe('IN_PROGRESS');
    await api()
      .patch(org('A', `/remediation-tasks/${task.id}`))
      .set(await auth('aOwner'))
      .send({ dueDate: '2030-01-01' })
      .expect(403);
    await api()
      .patch(org('A', `/remediation-tasks/${task.id}`))
      .set(await auth('aCiso'))
      .send({ assigneeId: ids.user.bCiso })
      .expect(400);
  });
});

describe('BIA e ativos', () => {
  let processId: string;
  const matrix = {
    FINANCIAL: [1, 2, 3, 3, 4],
    OPERATIONAL: [1, 2, 4, 5, 5],
    LEGAL_REGULATORY: [1, 1, 2, 3, 4],
    REPUTATIONAL: [1, 1, 2, 3, 3],
  };

  it('deriva MTPD, RTO sugerido e criticidade da matriz de impacto', async () => {
    const res = await api()
      .post(org('A', '/bia/processes'))
      .set(await auth('aCiso'))
      .send({ name: 'Expedição de encomendas', department: 'Operações', impactMatrix: matrix })
      .expect(201);
    processId = res.body.id;
    expect(res.body).toMatchObject({ mtpdHours: 24, rtoHours: 18, rpoHours: 18, criticality: 'HIGH' });
  });

  it('rejeita impacto decrescente e RTO acima do MTPD', async () => {
    await api()
      .post(org('A', '/bia/processes'))
      .set(await auth('aCiso'))
      .send({ name: 'Inválido', impactMatrix: { ...matrix, FINANCIAL: [3, 2, 3, 3, 4] } })
      .expect(400);
    await api()
      .patch(org('A', `/bia/processes/${processId}`))
      .set(await auth('aCiso'))
      .send({ rtoHours: 48 })
      .expect(400);
    const ok = await api()
      .patch(org('A', `/bia/processes/${processId}`))
      .set(await auth('aCiso'))
      .send({ rtoHours: 8 })
      .expect(200);
    expect(ok.body.rtoHours).toBe(8);
  });

  it('ativos: criticidade = máx(C, I, D); o processo tem de ser da entidade', async () => {
    const res = await api()
      .post(org('A', '/assets'))
      .set(await auth('aCiso'))
      .send({
        name: 'ERP',
        assetType: 'SOFTWARE',
        businessProcessId: processId,
        confidentiality: 3,
        integrity: 5,
        availability: 4,
      })
      .expect(201);
    expect(res.body.criticality).toBe(5);
    const bProcess = await asSystem(
      async (db) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO business_processes (organization_id, name, mtpd_hours, rto_hours, rpo_hours, criticality, impact_matrix)
           VALUES ($1, 'Processo de B', 72, 54, 54, 'MEDIUM', '{}') RETURNING id`,
            [ids.org.B],
          )
        ).rows[0]!.id,
    );
    await api()
      .post(org('A', '/assets'))
      .set(await auth('aCiso'))
      .send({ name: 'Ativo cruzado', assetType: 'DATA', businessProcessId: bProcess })
      .expect(400);
    await api()
      .post(org('A', '/assets'))
      .set(await auth('aOwner'))
      .send({ name: 'Portátil', assetType: 'HARDWARE' })
      .expect(403);
    const list = await api()
      .get(org('A', '/bia/processes'))
      .set(await auth('aOwner'))
      .expect(200);
    expect(list.body.find((p: { id: string }) => p.id === processId).assets).toBe(1);
  });
});

describe('Riscos — matriz 5×5 e aceitação', () => {
  let riskId: string;

  it('cria riscos com nível e alimenta o heatmap', async () => {
    const res = await api()
      .post(org('A', '/risks'))
      .set(await auth('aCiso'))
      .send({
        title: 'Ransomware no ERP',
        inherentLikelihood: 4,
        inherentImpact: 4,
        ownerUserId: ids.user.aOwner,
        treatmentStrategy: 'MITIGATE',
      })
      .expect(201);
    riskId = res.body.id;
    expect(res.body).toMatchObject({ inherentScore: 16, level: 'HIGH', aboveAppetite: true });
    const hm = await api()
      .get(org('A', '/risks/heatmap'))
      .set(await auth('aOwner'))
      .expect(200);
    expect(hm.body.inherent[3][3]).toBeGreaterThanOrEqual(1);
    expect(hm.body.appetiteThreshold).toBe(9);
    const cell = await api()
      .get(org('A', '/risks?likelihood=4&impact=4'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(cell.body.some((r: { id: string }) => r.id === riskId)).toBe(true);
  });

  it('liga controlos só da própria entidade', async () => {
    const a = await orgControl('A', 'A.8.13');
    const b = await orgControl('B', 'A.8.13');
    await api()
      .put(org('A', `/risks/${riskId}/controls`))
      .set(await auth('aCiso'))
      .send({ organizationControlIds: [b] })
      .expect(400);
    const res = await api()
      .put(org('A', `/risks/${riskId}/controls`))
      .set(await auth('aCiso'))
      .send({ organizationControlIds: [a] })
      .expect(200);
    expect(res.body.linkedControls.map((c: { code: string }) => c.code)).toEqual(['A.8.13']);
  });

  it('acima do apetite: o proprietário aceita e fica pendente do CISO da Holding', async () => {
    const body = { justification: 'Custo de mitigação desproporcionado face ao benefício esperado' };
    await api()
      .post(org('A', `/risks/${riskId}/accept`))
      .set(await auth('aCiso'))
      .send(body)
      .expect(403);
    const res = await api()
      .post(org('A', `/risks/${riskId}/accept`))
      .set(await auth('aOwner'))
      .send(body)
      .expect(201);
    expect(res.body).toMatchObject({
      status: 'OPEN',
      pendingHoldingApproval: true,
      treatmentStrategy: 'ACCEPT',
    });
    await api()
      .post(org('A', `/risks/${riskId}/holding-approval`))
      .set(await auth('aCiso'))
      .expect(403);
    const ok = await api()
      .post(org('A', `/risks/${riskId}/holding-approval`))
      .set(await auth('hCiso'))
      .expect(201);
    expect(ok.body).toMatchObject({ status: 'ACCEPTED', holdingApprovedBy: ids.user.hCiso });
  });

  it('reavaliar um risco aceite revoga a aceitação', async () => {
    const res = await api()
      .patch(org('A', `/risks/${riskId}`))
      .set(await auth('aCiso'))
      .send({ residualLikelihood: 2, residualImpact: 3 })
      .expect(200);
    expect(res.body).toMatchObject({
      status: 'OPEN',
      acceptedBy: null,
      holdingApprovedBy: null,
      residualScore: 6,
      level: 'MEDIUM',
    });
  });

  it('dentro do apetite a aceitação do proprietário basta; CONTROL_OWNER só edita os seus riscos', async () => {
    const low = await api()
      .post(org('A', '/risks'))
      .set(await auth('aCiso'))
      .send({
        title: 'Falha de impressora',
        inherentLikelihood: 2,
        inherentImpact: 2,
        ownerUserId: ids.user.aOwner,
      })
      .expect(201);
    const acc = await api()
      .post(org('A', `/risks/${low.body.id}/accept`))
      .set(await auth('aOwner'))
      .send({ justification: 'Impacto residual negligenciável para o negócio' })
      .expect(201);
    expect(acc.body.status).toBe('ACCEPTED');
    await api()
      .patch(org('A', `/risks/${riskId}`))
      .set(await auth('aOwner'))
      .send({ treatmentPlan: 'Backups imutáveis' })
      .expect(200);
    await api()
      .patch(org('A', `/risks/${riskId}`))
      .set(await auth('aOwner'))
      .send({ ownerUserId: ids.user.aCiso })
      .expect(403);
    const other = await api()
      .post(org('A', '/risks'))
      .set(await auth('aCiso'))
      .send({ title: 'Risco de outro responsável', inherentLikelihood: 3, inherentImpact: 3 })
      .expect(201);
    await api()
      .patch(org('A', `/risks/${other.body.id}`))
      .set(await auth('aOwner'))
      .send({ title: 'Mudado' })
      .expect(403);
    await api()
      .post(org('A', '/risks'))
      .set(await auth('aOwner'))
      .send({ title: 'Novo', inherentLikelihood: 1, inherentImpact: 1 })
      .expect(403);
  });
});

describe('Exceções', () => {
  let exceptionId: string;
  const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

  it('CONTROL_OWNER pede (prazo ≤ 12 meses, uma exceção ativa por controlo)', async () => {
    const ctl = await orgControl('A', 'A.8.7');
    // A propagação SOC 2 de outros testes pode ter elevado o controlo a MANDATORY_GROUP.
    await asSystem((db) =>
      db.query(`UPDATE organization_controls SET scope_origin = 'LOCAL' WHERE id = $1`, [ctl]),
    );
    const body = {
      organizationControlId: ctl,
      justification: 'Sistema legado sem suporte a antivírus moderno',
      expiresAt: inDays(90),
    };
    await api()
      .post(org('A', '/exceptions'))
      .set(await auth('aOwner'))
      .send({ ...body, expiresAt: inDays(400) })
      .expect(400);
    await api()
      .post(org('A', '/exceptions'))
      .set(await auth('aAdmin'))
      .send(body)
      .expect(403);
    const res = await api()
      .post(org('A', '/exceptions'))
      .set(await auth('aOwner'))
      .send(body)
      .expect(201);
    exceptionId = res.body.id;
    expect(res.body.status).toBe('REQUESTED');
    await api()
      .post(org('A', '/exceptions'))
      .set(await auth('aOwner'))
      .send(body)
      .expect(409);
  });

  it('só o CISO decide (e não o requerente); a recusa exige fundamentação', async () => {
    await api()
      .post(org('A', `/exceptions/${exceptionId}/decision`))
      .set(await auth('aOwner'))
      .send({ decision: 'APPROVED' })
      .expect(403);
    await api()
      .post(org('A', `/exceptions/${exceptionId}/decision`))
      .set(await auth('aCiso'))
      .send({ decision: 'REJECTED' })
      .expect(400);
    const res = await api()
      .post(org('A', `/exceptions/${exceptionId}/decision`))
      .set(await auth('aCiso'))
      .send({ decision: 'APPROVED', notes: 'Com segmentação de rede compensatória' })
      .expect(201);
    expect(res.body).toMatchObject({ status: 'APPROVED', approvedBy: ids.user.aCiso });
    await api()
      .post(org('A', `/exceptions/${exceptionId}/decision`))
      .set(await auth('aCiso'))
      .send({ decision: 'APPROVED' })
      .expect(409);
  });

  it('controlo imposto pela Holding exige aprovação de grupo', async () => {
    const ctl = await orgControl('A', 'A.8.9');
    await asSystem((db) =>
      db.query(`UPDATE organization_controls SET scope_origin = 'MANDATORY_GROUP' WHERE id = $1`, [ctl]),
    );
    const req = await api()
      .post(org('A', '/exceptions'))
      .set(await auth('aOwner'))
      .send({
        organizationControlId: ctl,
        justification: 'Configuração standard incompatível com a aplicação X',
        expiresAt: inDays(30),
      })
      .expect(201);
    await api()
      .post(org('A', `/exceptions/${req.body.id}/decision`))
      .set(await auth('aCiso'))
      .send({ decision: 'APPROVED' })
      .expect(403);
    await api()
      .post(org('A', `/exceptions/${req.body.id}/decision`))
      .set(await auth('hCiso'))
      .send({ decision: 'APPROVED' })
      .expect(201);
  });

  it('o worker expira as exceções vencidas e notifica requerente e aprovador', async () => {
    await asSystem((db) =>
      db.query(`UPDATE control_exceptions SET expires_at = current_date - 1 WHERE id = $1`, [exceptionId]),
    );
    const listed = await api()
      .get(org('A', '/exceptions'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(listed.body.find((e: { id: string }) => e.id === exceptionId).effectiveStatus).toBe('EXPIRED');
    const r = await asSystem((db) => expireExceptions(db));
    expect(r.expired).toBeGreaterThanOrEqual(1);
    const rows = await asSystem((db) =>
      db.query<{ status: string; n: number }>(
        `SELECT e.status, (SELECT count(*)::int FROM notifications n WHERE n.link = '/risk-quantification?exception=' || e.id) n
           FROM control_exceptions e WHERE e.id = $1`,
        [exceptionId],
      ),
    );
    expect(rows.rows[0]).toEqual({ status: 'EXPIRED', n: 2 });
    const again = await asSystem((db) => expireExceptions(db));
    expect(again.expired).toBe(0);
  });
});

describe('Declaração de Aplicabilidade', () => {
  let lockedCode: string;
  let freeCode: string;

  beforeAll(async () => {
    const maps = await api()
      .get('/api/v1/frameworks/NIS2/mappings')
      .set(await auth('aCiso'))
      .expect(200);
    const locked = new Set<string>(
      maps.body
        .filter((m: { strength: string }) => m.strength !== 'RELATED')
        .map((m: { targetCode: string }) => m.targetCode),
    );
    lockedCode = [...locked].find((c) => c.startsWith('A.'))!;
    const soa = await api()
      .get(org('A', '/soa'))
      .set(await auth('aCiso'))
      .expect(200);
    freeCode = soa.body.controls.find(
      (c: { code: string; scopeOrigin: string | null }) =>
        !locked.has(c.code) && c.scopeOrigin !== 'MANDATORY_GROUP',
    ).code;
  });

  it('lista os 93 controlos do Anexo A', async () => {
    const res = await api()
      .get(org('A', '/soa'))
      .set(await auth('aAdmin'))
      .expect(200);
    expect(res.body.controls).toHaveLength(93);
    expect(res.body.controls.find((c: { code: string }) => c.code === lockedCode).nis2Required).toBe(true);
  });

  it('exclusões: justificação obrigatória, bloqueio NIS2 e controlos impostos pela Holding', async () => {
    const free = await orgControl('A', freeCode);
    await api()
      .patch(org('A', `/soa/controls/${free}`))
      .set(await auth('aCiso'))
      .send({ isApplicable: false })
      .expect(400);
    await api()
      .patch(org('A', `/soa/controls/${free}`))
      .set(await auth('aAdmin'))
      .send({ isApplicable: false, justification: 'Sem desenvolvimento de software interno na entidade' })
      .expect(403);
    const ok = await api()
      .patch(org('A', `/soa/controls/${free}`))
      .set(await auth('aCiso'))
      .send({ isApplicable: false, justification: 'Sem desenvolvimento de software interno na entidade' })
      .expect(200);
    expect(ok.body.isApplicable).toBe(false);

    const locked = await orgControl('A', lockedCode);
    await api()
      .patch(org('A', `/soa/controls/${locked}`))
      .set(await auth('aCiso'))
      .send({ isApplicable: false, justification: 'Tentativa de exclusão de um controlo exigido pela NIS2' })
      .expect(409);

    const mandatory = await orgControl('A', 'A.8.9'); // marcado MANDATORY_GROUP no teste das exceções
    if (lockedCode !== 'A.8.9') {
      await api()
        .patch(org('A', `/soa/controls/${mandatory}`))
        .set(await auth('aCiso'))
        .send({
          isApplicable: false,
          justification: 'Tentativa de exclusão de um controlo imposto pela Holding',
        })
        .expect((r) => expect([403, 409]).toContain(r.status));
    }
  });

  it('publicar exige aprovação local e MFA recente; os snapshots são imutáveis e verificáveis', async () => {
    await api()
      .post(org('A', '/soa/publish'))
      .set(await auth('aAdmin'))
      .expect(403);
    const stale = await api()
      .post(org('A', '/soa/publish'))
      .set(await auth('aCiso', { mfaAt: Math.floor(Date.now() / 1000) - 3600 }))
      .expect(401);
    expect(stale.body.code).toBe('MFA_STEP_UP_REQUIRED');
    const v1 = await api()
      .post(org('A', '/soa/publish'))
      .set(await auth('aCiso'))
      .expect(201);
    const v2 = await api()
      .post(org('A', '/soa/publish'))
      .set(await auth('aCiso'))
      .expect(201);
    expect(v1.body.versionLabel).toMatch(/^v\d+$/);
    expect(Number(v2.body.versionLabel.slice(1))).toBe(Number(v1.body.versionLabel.slice(1)) + 1);
    expect(v1.body.sha256Hash).toMatch(/^[0-9a-f]{64}$/);

    const snap = await api()
      .get(org('A', `/soa/snapshots/${v1.body.id}`))
      .set(await auth('aOwner'))
      .expect(200);
    expect(snap.body.integrityVerified).toBe(true);
    expect(snap.body.snapshotData.controls).toHaveLength(93);
    const list = await api()
      .get(org('A', '/soa/snapshots'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(list.body.length).toBeGreaterThanOrEqual(2);

    const csv = await api()
      .get(org('A', `/soa/snapshots/${v1.body.id}/export?format=csv`))
      .set(await auth('aCiso'))
      .expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain('Código;Controlo;Tema;Aplicável');
    expect(csv.text).toContain(v1.body.sha256Hash);

    await expect(
      asSystem((db) => db.query(`UPDATE soa_snapshots SET version_label = 'x' WHERE id = $1`, [v1.body.id])),
    ).rejects.toThrow();
    await expect(
      asSystem((db) => db.query('DELETE FROM soa_snapshots WHERE id = $1', [v1.body.id])),
    ).rejects.toThrow();
  });
});
