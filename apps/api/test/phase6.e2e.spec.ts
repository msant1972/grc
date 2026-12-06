import { createHash } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveStored } from '../src/common/storage/storage';
import { processQueuedReports } from '../src/jobs/audit-pack';
import { maintainEvidence } from '../src/jobs/evidence-expiry';
import { createTestApp, tokenFor } from './support/app';
import { asSystem, fixtureIds, type FixtureIds } from './support/db';
import type { UserKey } from './support/fixtures';

let app: NestExpressApplication;
let ids: FixtureIds;
const ctl: Record<string, string> = {};
const CODES = ['A.5.30', 'A.5.31', 'A.8.15', 'A.8.16', 'A.5.33'];

const auth = async (user: UserKey) => ({ authorization: `Bearer ${await tokenFor(app, user)}` });
const api = () => request(app.getHttpServer());
const org = (k: keyof FixtureIds['org'], path = '') => `/api/v1/organizations/${ids.org[k]}${path}`;
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const pdf = (text: string) => Buffer.from(`%PDF-1.7\n% ${text}\n1 0 obj\n<<>>\nendobj\n%%EOF\n`);

async function upload(user: UserKey, file: Buffer, name: string, fields: Record<string, string> = {}) {
  let r = api()
    .post(org('A', '/evidences/upload'))
    .set(await auth(user))
    .attach('file', file, name);
  for (const [k, v] of Object.entries({ title: `Evidência ${name}`, ...fields })) r = r.field(k, v);
  return r;
}

beforeAll(async () => {
  app = await createTestApp();
  ids = await fixtureIds();
  const scope = await api()
    .post(org('A', '/frameworks'))
    .set(await auth('aCiso'))
    .send({ framework: 'ISO27001_2022' });
  expect([201, 409]).toContain(scope.status);
  await asSystem(async (db) => {
    for (const code of CODES) {
      const r = await db.query<{ id: string }>(
        `SELECT oc.id FROM organization_controls oc JOIN framework_controls fc ON fc.id = oc.control_id
           JOIN frameworks f ON f.id = fc.framework_id
          WHERE oc.organization_id = $1 AND f.is_pivot AND fc.control_code = $2`,
        [ids.org.A, code],
      );
      ctl[code] = r.rows[0]!.id;
    }
    // A.5.30 e A.8.15 pertencem ao responsável de controlo; A.5.33 ao CISO (teste de independência).
    await db.query(`UPDATE organization_controls SET owner_user_id = $2 WHERE id = ANY ($1)`, [
      [ctl['A.5.30'], ctl['A.8.15'], ctl['A.5.31']],
      ids.user.aOwner,
    ]);
    await db.query(`UPDATE organization_controls SET owner_user_id = $2 WHERE id = $1`, [
      ctl['A.5.33'],
      ids.user.aCiso,
    ]);
  });
});

afterAll(async () => {
  await asSystem(async (db) => {
    await db.query(`DELETE FROM report_runs WHERE organization_id = $1`, [ids.org.A]);
    await db.query(`DELETE FROM control_tests WHERE organization_id = $1`, [ids.org.A]);
    await db.query(`DELETE FROM audits WHERE organization_id = $1`, [ids.org.A]);
    await db.query(`DELETE FROM evidence_collectors WHERE organization_id = $1`, [ids.org.A]);
    await db.query(`DELETE FROM evidences WHERE organization_id = $1`, [ids.org.A]);
    await db.query(
      `UPDATE organization_controls SET owner_user_id = NULL, implementation_status = 'NOT_STARTED', control_frequency = NULL
        WHERE id = ANY ($1)`,
      [Object.values(ctl)],
    );
  });
  await app?.close();
});

describe('Cofre de evidências', () => {
  let evId: string;
  const content = pdf('relatório de backups');

  it('carrega com SHA-256, liga a controlos e guarda fora da raiz web', async () => {
    const res = await upload('aOwner', content, 'backups.pdf', {
      validUntil: day(120),
      organizationControlIds: `${ctl['A.5.30']},${ctl['A.8.15']}`,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      sha256Hash: sha(content),
      mimeType: 'application/pdf',
      status: 'VALID',
      sourceType: 'MANUAL_UPLOAD',
      originalFilename: 'backups.pdf',
      duplicateOf: null,
    });
    expect(res.body.filePath).toBeUndefined();
    expect(res.body.controls.map((c: { code: string }) => c.code).sort()).toEqual(['A.5.30', 'A.8.15']);
    evId = res.body.id;
    const path = await asSystem(
      async (db) =>
        (await db.query<{ file_path: string }>('SELECT file_path FROM evidences WHERE id = $1', [evId]))
          .rows[0]!.file_path,
    );
    expect(path).toMatch(new RegExp(`^evidence/${ids.org.A}/\\d{4}/\\d{2}/${evId}\\.pdf$`));
  });

  it('assinala duplicados e calcula o estado pela validade', async () => {
    const dup = await upload('aOwner', content, 'copia.pdf');
    expect(dup.status).toBe(201);
    expect(dup.body.duplicateOf.id).toBe(evId);
    const soon = await upload('aOwner', pdf('quase'), 'quase.pdf', { validUntil: day(10) });
    expect(soon.body.status).toBe('EXPIRING_SOON');
    expect(soon.body.daysToExpiry).toBe(10);
  });

  it('recusa conteúdo que não corresponde à extensão, formatos não permitidos e datas incoerentes', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    expect((await upload('aOwner', png, 'falso.pdf')).status).toBe(415);
    expect((await upload('aOwner', Buffer.from('MZ\x90\x00', 'latin1'), 'virus.exe')).status).toBe(415);
    expect(
      (await upload('aOwner', pdf('x'), 'x.pdf', { validFrom: day(0), validUntil: day(-1) })).status,
    ).toBe(400);
    expect(
      (
        await api()
          .post(org('A', '/evidences/upload'))
          .set(await auth('aOwner'))
          .field('title', 'Sem ficheiro')
      ).status,
    ).toBe(400);
    // controlo de outra entidade
    const other = await asSystem(
      async (db) =>
        (
          await db.query<{ id: string }>(
            'SELECT id FROM organization_controls WHERE organization_id = $1 LIMIT 1',
            [ids.org.B],
          )
        ).rows[0]?.id,
    );
    if (other)
      expect((await upload('aOwner', pdf('y'), 'y.pdf', { organizationControlIds: other })).status).toBe(400);
  });

  it('download em streaming (anexo) e verificação de integridade', async () => {
    const res = await api()
      .get(org('A', `/evidences/${evId}/download`))
      .set(await auth('aCiso'))
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="backups.pdf"/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(sha(res.body as Buffer)).toBe(sha(content));
    const ok = await api()
      .get(org('A', `/evidences/${evId}/verify`))
      .set(await auth('aCiso'));
    expect(ok.body).toMatchObject({ ok: true, actual: sha(content) });
    // Adulteração no disco é detetada
    const path = await asSystem(
      async (db) =>
        (await db.query<{ file_path: string }>('SELECT file_path FROM evidences WHERE id = $1', [evId]))
          .rows[0]!.file_path,
    );
    const dupId = await asSystem(
      async (db) =>
        (
          await db.query<{ id: string }>(
            `SELECT id FROM evidences WHERE organization_id = $1 AND original_filename = 'copia.pdf'`,
            [ids.org.A],
          )
        ).rows[0]!.id,
    );
    const dupPath = await asSystem(
      async (db) =>
        (await db.query<{ file_path: string }>('SELECT file_path FROM evidences WHERE id = $1', [dupId]))
          .rows[0]!.file_path,
    );
    expect(dupPath).not.toBe(path);
    await appendFile(resolveStored(dupPath), 'adulterado');
    const bad = await api()
      .get(org('A', `/evidences/${dupId}/verify`))
      .set(await auth('aCiso'));
    expect(bad.body.ok).toBe(false);
  });

  it('só o autor ou um gestor do cofre altera/remove; rejeição só pelo CISO/auditor', async () => {
    const mine = await upload('aDpo', pdf('dpo'), 'dpo.pdf');
    expect(mine.status).toBe(201);
    expect(
      (
        await api()
          .patch(org('A', `/evidences/${mine.body.id}`))
          .set(await auth('aOwner'))
          .send({ title: 'Outro título' })
      ).status,
    ).toBe(403);
    expect(
      (
        await api()
          .post(org('A', `/evidences/${mine.body.id}/reject`))
          .set(await auth('aOwner'))
          .send({ reason: 'Não serve' })
      ).status,
    ).toBe(403);
    const rej = await api()
      .post(org('A', `/evidences/${mine.body.id}/reject`))
      .set(await auth('aAuditor'))
      .send({ reason: 'Ilegível' });
    expect(rej.status).toBe(201);
    expect(rej.body).toMatchObject({ status: 'REJECTED', rejectionReason: 'Ilegível' });
    expect(
      (
        await api()
          .delete(org('A', `/evidences/${mine.body.id}`))
          .set(await auth('aDpo'))
      ).status,
    ).toBe(204);
  });

  it('tarefa diária: aviso a 15 dias, expiração e controlo implementado passa a NEEDS_REVIEW', async () => {
    const exp = await upload('aOwner', pdf('vai expirar'), 'expira.pdf', {
      validUntil: day(40),
      organizationControlIds: ctl['A.5.31']!,
    });
    await asSystem(async (db) => {
      await db.query(`UPDATE organization_controls SET implementation_status = 'IMPLEMENTED' WHERE id = $1`, [
        ctl['A.5.31'],
      ]);
      // Simula a passagem do tempo
      await db.query(`UPDATE evidences SET valid_until = current_date - 1 WHERE id = $1`, [exp.body.id]);
      await db.query(`UPDATE evidences SET status = 'VALID', valid_until = current_date + 7 WHERE id = $1`, [
        evId,
      ]);
    });
    const r = await asSystem(maintainEvidence);
    expect(r.expired).toBeGreaterThanOrEqual(1);
    expect(r.expiringSoon).toBeGreaterThanOrEqual(1);
    expect(r.controlsDegraded).toBeGreaterThanOrEqual(1);
    const state = await asSystem(async (db) => ({
      exp: (await db.query('SELECT status FROM evidences WHERE id = $1', [exp.body.id])).rows[0].status,
      soon: (await db.query('SELECT status FROM evidences WHERE id = $1', [evId])).rows[0].status,
      ctl: (
        await db.query('SELECT implementation_status s FROM organization_controls WHERE id = $1', [
          ctl['A.5.31'],
        ])
      ).rows[0].s,
      notif: (
        await db.query(
          `SELECT count(*)::int n FROM notifications WHERE user_id = $1 AND category = 'EVIDENCE_EXPIRY'`,
          [ids.user.aOwner],
        )
      ).rows[0].n,
      log: (
        await db.query(
          `SELECT count(*)::int n FROM audit_logs WHERE entity_id = $1 AND action = 'CONTROL_STATUS_UPDATED'`,
          [ctl['A.5.31']],
        )
      ).rows[0].n,
    }));
    expect(state).toMatchObject({ exp: 'EXPIRED', soon: 'EXPIRING_SOON', ctl: 'NEEDS_REVIEW' });
    expect(state.notif).toBeGreaterThanOrEqual(2);
    expect(state.log).toBe(1);
    // Idempotente
    const again = await asSystem(maintainEvidence);
    expect(again).toMatchObject({ expired: 0, controlsDegraded: 0 });
    await asSystem((db) =>
      db.query(`UPDATE evidences SET valid_until = current_date + 120, status = 'VALID' WHERE id = $1`, [
        evId,
      ]),
    );
  });
});

describe('Coletores automáticos (webhook)', () => {
  let collectorId: string;
  let token: string;
  const hook = () => api().post('/api/v1/integrations/webhooks/evidence');

  it('o CISO cria o coletor; o token só é mostrado uma vez', async () => {
    expect(
      (
        await api()
          .post(org('A', '/evidence-collectors'))
          .set(await auth('aOwner'))
          .send({ name: 'Scanner', organizationControlId: ctl['A.8.16'] })
      ).status,
    ).toBe(403);
    const res = await api()
      .post(org('A', '/evidence-collectors'))
      .set(await auth('aCiso'))
      .send({ name: 'Scanner de vulnerabilidades', organizationControlId: ctl['A.8.16'], validityDays: 7 });
    expect(res.status).toBe(201);
    expect(res.body.token).toMatch(/^vce_/);
    expect(res.body.tokenHash).toBeUndefined();
    collectorId = res.body.id;
    token = res.body.token;
    const list = await api()
      .get(org('A', '/evidence-collectors'))
      .set(await auth('aCiso'));
    expect(list.body[0].token).toBeUndefined();
    expect(list.body[0].tokenHash).toBeUndefined();
    expect(list.body[0]).toMatchObject({ code: 'A.8.16', tokenPrefix: token.slice(0, 12) });
  });

  it('recebe JSON e ficheiros com o token Bearer e liga ao controlo', async () => {
    const res = await hook()
      .set('authorization', `Bearer ${token}`)
      .send({ title: 'Scan semanal', data: { critical: 0, high: 2 } });
    expect(res.status).toBe(201);
    const file = await hook().set('authorization', `Bearer ${token}`).attach('file', pdf('scan'), 'scan.pdf');
    expect(file.status).toBe(201);
    const ev = await api()
      .get(org('A', `/evidences/${res.body.id}`))
      .set(await auth('aCiso'));
    expect(ev.body).toMatchObject({
      sourceType: 'API_WEBHOOK',
      title: 'Scan semanal',
      collectorName: 'Scanner de vulnerabilidades',
      mimeType: 'application/json',
    });
    expect(ev.body.controls[0].code).toBe('A.8.16');
    expect(ev.body.validUntil).toBe(day(7));
    const c = await asSystem(
      async (db) =>
        (
          await db.query('SELECT received_count, last_received_at FROM evidence_collectors WHERE id = $1', [
            collectorId,
          ])
        ).rows[0],
    );
    expect(c.received_count).toBe(2);
    const log = await asSystem(
      async (db) =>
        (
          await db.query(
            `SELECT count(*)::int n FROM audit_logs WHERE action = 'EVIDENCE_WEBHOOK' AND entity_id = $1`,
            [res.body.id],
          )
        ).rows[0].n,
    );
    expect(log).toBe(1);
  });

  it('token inválido, coletor inativo ou token rodado são recusados', async () => {
    expect((await hook().send({ data: {} })).status).toBe(401);
    expect(
      (await hook().set('authorization', 'Bearer vce_invalidoinvalidoinvalido').send({ data: {} })).status,
    ).toBe(401);
    expect((await hook().set('authorization', `Bearer ${token}`).send({})).status).toBe(400);
    expect(
      (await hook().set('authorization', `Bearer ${token}`).attach('file', Buffer.from('MZ'), 'x.exe'))
        .status,
    ).toBe(415);
    const rot = await api()
      .post(org('A', `/evidence-collectors/${collectorId}/rotate`))
      .set(await auth('aCiso'));
    expect(rot.status).toBe(201);
    expect((await hook().set('authorization', `Bearer ${token}`).send({ data: {} })).status).toBe(401);
    expect(
      (
        await hook()
          .set('authorization', `Bearer ${rot.body.token}`)
          .send({ data: { ok: 1 } })
      ).status,
    ).toBe(201);
    await api()
      .patch(org('A', `/evidence-collectors/${collectorId}`))
      .set(await auth('aCiso'))
      .send({ isActive: false })
      .expect(200);
    expect((await hook().set('authorization', `Bearer ${rot.body.token}`).send({ data: {} })).status).toBe(
      401,
    );
  });
});

describe('Auditorias, PBC, constatações e testes', () => {
  let isoId: string;
  let auditId: string;
  let requestId: string;
  let goodEv: string;
  let expiredEv: string;

  beforeAll(async () => {
    isoId = await asSystem(
      async (db) => (await db.query<{ id: string }>(`SELECT id FROM frameworks WHERE is_pivot`)).rows[0]!.id,
    );
    const ok = await upload('aOwner', pdf('política de logs'), 'logs.pdf', {
      organizationControlIds: ctl['A.8.15']!,
      validFrom: day(-20),
    });
    goodEv = ok.body.id;
    expiredEv = await asSystem(
      async (db) =>
        (
          await db.query<{ id: string }>(
            `SELECT id FROM evidences WHERE organization_id = $1 AND status = 'EXPIRED' LIMIT 1`,
            [ids.org.A],
          )
        ).rows[0]!.id,
    );
  });

  it('cria auditorias com validação do tipo, referencial e auditor líder', async () => {
    const base = {
      title: 'Auditoria interna ISO 2026',
      auditType: 'INTERNAL_LOCAL',
      frameworkId: isoId,
      scheduledDate: day(0),
    };
    expect(
      (
        await api()
          .post(org('A', '/audits'))
          .set(await auth('aOwner'))
          .send(base)
      ).status,
    ).toBe(403);
    expect(
      (
        await api()
          .post(org('A', '/audits'))
          .set(await auth('aAdmin'))
          .send(base)
      ).status,
    ).toBe(403);
    expect(
      (
        await api()
          .post(org('A', '/audits'))
          .set(await auth('aCiso'))
          .send({ ...base, auditType: 'SOC2_TYPE_II', periodStart: day(-90), periodEnd: day(0) })
      ).status,
    ).toBe(400);
    expect(
      (
        await api()
          .post(org('A', '/audits'))
          .set(await auth('aCiso'))
          .send({ ...base, leadAuditorId: ids.user.aOwner })
      ).status,
    ).toBe(400);
    const res = await api()
      .post(org('A', '/audits'))
      .set(await auth('aCiso'))
      .send({ ...base, leadAuditorId: ids.user.aAuditor, periodStart: day(-95), periodEnd: day(0) });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'PLANNED', framework: { code: 'ISO27001_2022' } });
    auditId = res.body.id;
  });

  it('PBC: o responsável entrega, o CISO não pode aceitar, o auditor devolve e aceita', async () => {
    const created = await api()
      .post(org('A', `/audits/${auditId}/requests`))
      .set(await auth('aCiso'))
      .send({
        description: 'Registos de auditoria do SIEM (últimos 3 meses)',
        organizationControlId: ctl['A.8.15'],
        assigneeId: ids.user.aOwner,
        dueDate: day(10),
      });
    expect(created.status).toBe(201);
    requestId = created.body.id;
    // O responsável vê a auditoria e só os seus pedidos
    const list = await api()
      .get(org('A', '/audits'))
      .set(await auth('aOwner'));
    expect(list.body.map((a: { id: string }) => a.id)).toContain(auditId);
    const mine = await api()
      .get(org('A', '/audit-requests/mine'))
      .set(await auth('aOwner'));
    expect(mine.body.some((m: { r: { id: string } }) => m.r.id === requestId)).toBe(true);

    const url = org('A', `/audits/${auditId}/requests/${requestId}`);
    expect(
      (
        await api()
          .post(`${url}/submit`)
          .set(await auth('aOwner'))
          .send({ evidenceIds: [expiredEv] })
      ).status,
    ).toBe(400);
    expect(
      (
        await api()
          .post(`${url}/submit`)
          .set(await auth('aDpo'))
          .send({ evidenceIds: [goodEv] })
      ).status,
    ).toBe(403);
    const sub = await api()
      .post(`${url}/submit`)
      .set(await auth('aOwner'))
      .send({ evidenceIds: [goodEv], note: 'Exportação do SIEM' });
    expect(sub.status).toBe(201);
    expect(sub.body.status).toBe('SUBMITTED');
    expect(
      (
        await api()
          .post(`${url}/review`)
          .set(await auth('aCiso'))
          .send({ decision: 'ACCEPT' })
      ).status,
    ).toBe(403);
    expect(
      (
        await api()
          .post(`${url}/review`)
          .set(await auth('aAuditor'))
          .send({ decision: 'RETURN' })
      ).status,
    ).toBe(400);
    const ret = await api()
      .post(`${url}/review`)
      .set(await auth('aAuditor'))
      .send({ decision: 'RETURN', comment: 'Falta o mês de março' });
    expect(ret.body.status).toBe('RETURNED');
    await api()
      .post(`${url}/submit`)
      .set(await auth('aOwner'))
      .send({ evidenceIds: [goodEv] })
      .expect(201);
    const acc = await api()
      .post(`${url}/review`)
      .set(await auth('aAuditor'))
      .send({ decision: 'ACCEPT' });
    expect(acc.body).toMatchObject({ status: 'ACCEPTED', reviewedBy: ids.user.aAuditor });
    // A evidência entregue já não pode ser removida
    expect(
      (
        await api()
          .delete(org('A', `/evidences/${goodEv}`))
          .set(await auth('aOwner'))
      ).status,
    ).toBe(409);
    const n = await asSystem(
      async (db) =>
        (
          await db.query(`SELECT count(*)::int n FROM notifications WHERE user_id = $1 AND link LIKE $2`, [
            ids.user.aOwner,
            `/audits?id=${auditId}%`,
          ])
        ).rows[0].n,
    );
    expect(n).toBeGreaterThanOrEqual(3); // atribuição, devolução, aceitação
  });

  it('constatações: NC maior degrada o controlo; CAPA pelo responsável, verificação pelo auditor', async () => {
    await asSystem((db) =>
      db.query(`UPDATE organization_controls SET implementation_status = 'IMPLEMENTED' WHERE id = $1`, [
        ctl['A.8.15'],
      ]),
    );
    const f = await api()
      .post(org('A', `/audits/${auditId}/findings`))
      .set(await auth('aAuditor'))
      .send({
        findingType: 'MAJOR_NC',
        description: 'Registos não são revistos',
        organizationControlId: ctl['A.8.15'],
        ownerUserId: ids.user.aOwner,
      });
    expect(f.status).toBe(201);
    expect(f.body.dueDate).toBe(day(90));
    const status = await asSystem(
      async (db) =>
        (
          await db.query('SELECT implementation_status s FROM organization_controls WHERE id = $1', [
            ctl['A.8.15'],
          ])
        ).rows[0].s,
    );
    expect(status).toBe('NEEDS_REVIEW');
    const url = org('A', `/audits/${auditId}/findings/${f.body.id}`);
    expect(
      (
        await api()
          .post(`${url}/verify`)
          .set(await auth('aAuditor'))
          .send({ decision: 'CLOSE' })
      ).status,
    ).toBe(409);
    expect(
      (
        await api()
          .patch(url)
          .set(await auth('aOwner'))
          .send({ description: 'Outra descrição' })
      ).status,
    ).toBe(403);
    expect(
      (
        await api()
          .patch(url)
          .set(await auth('aCiso'))
          .send({ findingType: 'MINOR_NC' })
      ).status,
    ).toBe(403);
    await api()
      .patch(url)
      .set(await auth('aOwner'))
      .send({ rootCause: 'Sem responsável atribuído' })
      .expect(200);
    const capa = await api()
      .post(`${url}/capa`)
      .set(await auth('aOwner'))
      .send({ rootCause: 'Sem responsável atribuído', correctiveAction: 'Revisão semanal com registo' });
    expect(capa.body.status).toBe('CAPA_SUBMITTED');
    expect(
      (
        await api()
          .post(`${url}/verify`)
          .set(await auth('aCiso'))
          .send({ decision: 'CLOSE' })
      ).status,
    ).toBe(403);
    const re = await api()
      .post(`${url}/verify`)
      .set(await auth('aAuditor'))
      .send({ decision: 'REOPEN', notes: 'Sem evidência da revisão' });
    expect(re.body.status).toBe('OPEN');
    await api()
      .post(`${url}/capa`)
      .set(await auth('aOwner'))
      .send({
        rootCause: 'Sem responsável atribuído',
        correctiveAction: 'Revisão semanal com registo assinado',
      })
      .expect(201);
    const closed = await api()
      .post(`${url}/verify`)
      .set(await auth('aAuditor'))
      .send({ decision: 'CLOSE', notes: 'Verificado' });
    expect(closed.body).toMatchObject({ status: 'VERIFIED_CLOSED', verifiedBy: ids.user.aAuditor });
    // Observações fecham sem CAPA
    const obs = await api()
      .post(org('A', `/audits/${auditId}/findings`))
      .set(await auth('aCiso'))
      .send({ findingType: 'OBSERVATION', description: 'Documentar o procedimento' });
    expect(obs.body.dueDate).toBeNull();
    await api()
      .post(org('A', `/audits/${auditId}/findings/${obs.body.id}/verify`))
      .set(await auth('aAuditor'))
      .send({ decision: 'CLOSE' })
      .expect(201);
  });

  it('testes de controlos: independência, período obrigatório, coerência e imutabilidade do resultado', async () => {
    const base = {
      organizationControlId: ctl['A.8.15'],
      auditId,
      testType: 'OPERATING_EFFECTIVENESS',
      testProcedure: 'Inspeção de uma amostra de revisões semanais',
    };
    expect(
      (
        await api()
          .post(org('A', '/control-tests'))
          .set(await auth('aCiso'))
          .send(base)
      ).status,
    ).toBe(400);
    expect(
      (
        await api()
          .post(org('A', '/control-tests'))
          .set(await auth('aCiso'))
          .send({ ...base, organizationControlId: ctl['A.5.33'], periodStart: day(-90), periodEnd: day(0) })
      ).status,
    ).toBe(403);
    expect(
      (
        await api()
          .post(org('A', '/control-tests'))
          .set(await auth('aOwner'))
          .send({ ...base, periodStart: day(-90), periodEnd: day(0) })
      ).status,
    ).toBe(403);
    await asSystem((db) =>
      db.query(`UPDATE organization_controls SET control_frequency = 'WEEKLY' WHERE id = $1`, [
        ctl['A.8.15'],
      ]),
    );
    const guide = await api()
      .get(
        org(
          'A',
          `/control-tests/sample-guide?organizationControlId=${ctl['A.8.15']}&periodStart=${day(-90)}&periodEnd=${day(0)}`,
        ),
      )
      .set(await auth('aCiso'));
    expect(guide.body.frequency).toBe('WEEKLY');
    expect(guide.body.population).toBeGreaterThanOrEqual(13);
    const t = await api()
      .post(org('A', '/control-tests'))
      .set(await auth('aCiso'))
      .send({ ...base, periodStart: day(-90), periodEnd: day(0) });
    expect(t.status, JSON.stringify(t.body)).toBe(201);
    expect(t.body).toMatchObject({ controlFrequency: 'WEEKLY', sampleSize: 5, result: 'PENDING' });
    expect(t.body.populationSize).toBe(guide.body.population);
    const url = org('A', `/control-tests/${t.body.id}`);
    expect(
      (
        await api()
          .patch(url)
          .set(await auth('aCiso'))
          .send({ exceptionsFound: 1, result: 'PASSED', conclusion: 'ok' })
      ).status,
    ).toBe(400);
    expect(
      (
        await api()
          .patch(url)
          .set(await auth('aCiso'))
          .send({ exceptionsFound: 2, result: 'FAILED', conclusion: 'Ineficaz' })
      ).status,
    ).toBe(400); // sem descrição
    expect(
      (
        await api()
          .patch(url)
          .set(await auth('aCiso'))
          .send({
            exceptionsFound: 2,
            exceptionsDescription: 'Duas semanas sem revisão',
            result: 'FAILED',
            conclusion: 'Ineficaz',
          })
      ).status,
    ).toBe(400); // sem evidências da amostra
    await asSystem((db) =>
      db.query(`UPDATE organization_controls SET implementation_status = 'IMPLEMENTED' WHERE id = $1`, [
        ctl['A.8.15'],
      ]),
    );
    const done = await api()
      .patch(url)
      .set(await auth('aCiso'))
      .send({
        exceptionsFound: 2,
        exceptionsDescription: 'Duas semanas sem revisão',
        result: 'FAILED',
        conclusion: 'Ineficaz',
        sampleEvidenceIds: [goodEv],
      });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ result: 'FAILED', testedBy: ids.user.aCiso });
    expect(
      (
        await api()
          .patch(url)
          .set(await auth('aCiso'))
          .send({ conclusion: 'alterada' })
      ).status,
    ).toBe(409);
    expect(
      (
        await api()
          .delete(url)
          .set(await auth('aCiso'))
      ).status,
    ).toBe(409);
    const st = await asSystem(
      async (db) =>
        (
          await db.query('SELECT implementation_status s FROM organization_controls WHERE id = $1', [
            ctl['A.8.15'],
          ])
        ).rows[0].s,
    );
    expect(st).toBe('NEEDS_REVIEW');
    // O responsável do controlo consulta os testes dos seus controlos
    const ownerView = await api()
      .get(org('A', '/control-tests'))
      .set(await auth('aOwner'));
    expect(ownerView.body.map((x: { id: string }) => x.id)).toContain(t.body.id);
  });

  it('cobertura da janela: ocorrências esperadas pela frequência e lacunas', async () => {
    const res = await api()
      .get(org('A', `/audits/${auditId}/soc2-coverage`))
      .set(await auth('aAuditor'));
    expect(res.status).toBe(200);
    const row = res.body.controls.find((c: { code: string }) => c.code === 'A.8.15');
    expect(row.frequency).toBe('WEEKLY');
    expect(row.expected).toBeGreaterThanOrEqual(13);
    expect(row.covered).toBeGreaterThanOrEqual(1);
    expect(row.covered).toBeLessThanOrEqual(2); // duas evidências do controlo, possivelmente na mesma semana
    expect(row.missingCount).toBe(row.expected - row.covered);
    expect(row.toeResult).toBe('FAILED');
    expect(res.body.summary.withoutFrequency).toBeGreaterThan(0);
    expect(
      (
        await api()
          .get(org('A', `/audits/${auditId}/soc2-coverage`))
          .set(await auth('aOwner'))
      ).status,
    ).toBe(403);
  });

  it('programa de auditoria interna com cobertura e alertas', async () => {
    const res = await api()
      .get(org('A', '/audit-programme'))
      .set(await auth('aCiso'));
    expect(res.status).toBe(200);
    const iso = res.body.frameworks.find(
      (f: { framework: { code: string } }) => f.framework.code === 'ISO27001_2022',
    );
    expect(iso.covered).toBeGreaterThanOrEqual(1);
    expect(iso.total).toBeGreaterThan(90);
    expect(iso.audits.map((a: { id: string }) => a.id)).toContain(auditId);
    expect(iso.alerts.some((a: string) => a.includes('nunca foram testados'))).toBe(true);
  });

  it('conclusão: exige PBC fechados; uma auditoria concluída fica bloqueada', async () => {
    const extra = await api()
      .post(org('A', `/audits/${auditId}/requests`))
      .set(await auth('aAuditor'))
      .send({ description: 'Pedido adicional em aberto' });
    expect(extra.status).toBe(201);
    expect(
      (
        await api()
          .patch(org('A', `/audits/${auditId}`))
          .set(await auth('aCiso'))
          .send({ status: 'COMPLETED' })
      ).status,
    ).toBe(409);
    await api()
      .delete(org('A', `/audits/${auditId}/requests/${extra.body.id}`))
      .set(await auth('aCiso'))
      .expect(204);
    const done = await api()
      .patch(org('A', `/audits/${auditId}`))
      .set(await auth('aCiso'))
      .send({ status: 'COMPLETED', conclusion: 'Sistema conforme com uma NC maior corrigida' });
    expect(done.status).toBe(200);
    expect(done.body.completedAt).toBeTruthy();
    expect(
      (
        await api()
          .patch(org('A', `/audits/${auditId}`))
          .set(await auth('aCiso'))
          .send({ title: 'Mudado' })
      ).status,
    ).toBe(409);
    expect(
      (
        await api()
          .delete(org('A', `/audits/${auditId}`))
          .set(await auth('aCiso'))
      ).status,
    ).toBe(409);
  });

  it('trilho de auditoria: filtros, paginação e exportação; vedado ao responsável de controlo', async () => {
    const res = await api()
      .get(org('A', '/audit-logs?entityType=evidences&pageSize=5'))
      .set(await auth('aCiso'));
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeLessThanOrEqual(5);
    expect(res.body.total).toBeGreaterThan(5);
    expect(res.body.items.every((i: { entityType: string }) => i.entityType === 'evidences')).toBe(true);
    expect(res.body.entityTypes).toContain('audit_requests');
    expect(
      (
        await api()
          .get(org('A', '/audit-logs'))
          .set(await auth('aAdmin'))
      ).status,
    ).toBe(200);
    expect(
      (
        await api()
          .get(org('A', '/audit-logs'))
          .set(await auth('aOwner'))
      ).status,
    ).toBe(403);
    const csv = await api()
      .get(org('A', '/audit-logs/export?action=PBC'))
      .set(await auth('aAuditor'));
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain('PBC_ACCEPT');
  });

  it('pacote de auditoria assíncrono com manifesto de integridade', async () => {
    expect(
      (
        await api()
          .post(org('A', '/reports/audit-pack'))
          .set(await auth('aOwner'))
          .send({ auditId })
      ).status,
    ).toBe(403);
    const q = await api()
      .post(org('A', '/reports/audit-pack'))
      .set(await auth('aAuditor'))
      .send({ auditId });
    expect(q.status).toBe(202);
    expect(q.body.status).toBe('QUEUED');
    expect(
      (
        await api()
          .post(org('A', '/reports/audit-pack'))
          .set(await auth('aAuditor'))
          .send({ auditId })
      ).status,
    ).toBe(409);
    const r = await asSystem(processQueuedReports);
    expect(r).toEqual({ completed: 1, failed: 0 });
    const runs = await api()
      .get(org('A', '/reports/runs'))
      .set(await auth('aAuditor'));
    const run = runs.body.find((x: { id: string }) => x.id === q.body.id);
    expect(run).toMatchObject({ status: 'COMPLETED', reportType: 'AUDIT_PACK' });
    expect(run.filePath).toBeUndefined();
    const dl = await api()
      .get(org('A', `/reports/runs/${run.id}/download`))
      .set(await auth('aAuditor'))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(dl.status).toBe(200);
    const zip = dl.body as Buffer;
    expect(zip.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    expect(sha(zip)).toBe(run.sha256Hash);
    const names = zip.toString('latin1');
    for (const n of [
      'manifest_integridade.json',
      '00_sumario_executivo.md',
      '01_declaracao_aplicabilidade.csv',
      '02_registo_riscos.csv',
      '05_auditoria/pedidos_pbc.csv',
      '04_evidencias/A.8.15/',
    ])
      expect(names).toContain(n);
    const n = await asSystem(
      async (db) =>
        (
          await db.query(
            `SELECT count(*)::int n FROM notifications WHERE user_id = $1 AND category = 'REPORT_READY'`,
            [ids.user.aAuditor],
          )
        ).rows[0].n,
    );
    expect(n).toBe(1);
  });
});
