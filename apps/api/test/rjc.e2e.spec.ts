import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reportDeadline } from '../src/modules/rjc/rjc.service';
import { sendReminders } from '../src/jobs/governance-reminders';
import { createTestApp, tokenFor } from './support/app';
import { asSystem, fixtureIds, type FixtureIds } from './support/db';
import type { UserKey } from './support/fixtures';

let app: NestExpressApplication;
let ids: FixtureIds;
let aCisoId: string;

beforeAll(async () => {
  app = await createTestApp();
  ids = await fixtureIds();
  await asSystem(async (db) => {
    await db.query(
      `UPDATE organizations SET nis2_classification = 'ESSENTIAL', cyber_officer_user_id = NULL, cyber_officer_notified_at = NULL, contact_point_notified_at = NULL WHERE id = $1`,
      [ids.org.A],
    );
    const r = await db.query(`SELECT id FROM users WHERE email = 'a.ciso@test.local'`);
    aCisoId = r.rows[0].id;
  });
});
afterAll(async () => {
  await asSystem(async (db) => {
    await db.query('DELETE FROM rjc_annual_reports WHERE organization_id = $1', [ids.org.A]);
    await db.query('DELETE FROM info_sharing_agreements WHERE organization_id = $1', [ids.org.A]);
    await db.query(
      `UPDATE organizations SET nis2_classification = NULL, cyber_officer_user_id = NULL,
         cyber_officer_notified_at = NULL, contact_point_notified_at = NULL WHERE id = $1`,
      [ids.org.A],
    );
    await db.query(`DELETE FROM notifications WHERE link LIKE '/rjc?%' AND organization_id = $1`, [
      ids.org.A,
    ]);
  });
  await app?.close();
});

const auth = async (user: UserKey) => ({ authorization: `Bearer ${await tokenFor(app, user)}` });
const api = () => request(app.getHttpServer());
const org = (k: keyof FixtureIds['org'], path = '') => `/api/v1/organizations/${ids.org[k]}/rjc${path}`;

describe('RJC: prazo do relatório anual', () => {
  it('último dia útil de janeiro', () => {
    expect(reportDeadline(2025)).toBe('2026-01-30'); // 31/01/2026 é sábado
    expect(reportDeadline(2026)).toBe('2027-01-29'); // 31/01/2027 é domingo
    expect(reportDeadline(2023)).toBe('2024-01-31'); // quarta-feira
  });
});

describe('RJC: relatório anual (art. 30.º) e acordos (art. 24.º)', () => {
  let reportId: string;
  let agreementId: string;

  it('estado: aplica-se a entidade essencial sem responsável designado', async () => {
    const res = await api()
      .get(org('A', '/status'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(res.body.applies).toBe(true);
    expect(res.body.officer.designated).toBe(false);
    expect(res.body.annualReport.mandatory).toBe(true);
  });

  it('cria relatório com estatística, recusa duplicado e controlo de papel', async () => {
    const year = new Date().getUTCFullYear() - 1;
    const res = await api()
      .post(org('A', '/annual-reports'))
      .set(await auth('aCiso'))
      .send({ year })
      .expect(201);
    reportId = res.body.id;
    expect(res.body.status).toBe('DRAFT');
    expect(res.body.snapshot.quarters).toHaveLength(4);
    await api()
      .post(org('A', '/annual-reports'))
      .set(await auth('aCiso'))
      .send({ year })
      .expect(409);
    await api()
      .post(org('A', '/annual-reports'))
      .set(await auth('aAuditor'))
      .send({ year: 2024 })
      .expect(403);
  });

  it('assinatura exige o responsável designado; depois do rascunho o texto é imutável', async () => {
    await api()
      .patch(org('A', `/annual-reports/${reportId}`))
      .set(await auth('aCiso'))
      .send({ activitiesSummary: 'Atividades do ano' })
      .expect(200);
    await api()
      .patch(org('A', `/annual-reports/${reportId}`))
      .set(await auth('aCiso'))
      .send({ status: 'SIGNED' })
      .expect(400);
    await asSystem((db) =>
      db.query('UPDATE organizations SET cyber_officer_user_id = $2 WHERE id = $1', [ids.org.A, aCisoId]),
    );
    await api()
      .patch(org('A', `/annual-reports/${reportId}`))
      .set(await auth('aAdmin'))
      .send({ status: 'SIGNED' })
      .expect(403);
    await api()
      .patch(org('A', `/annual-reports/${reportId}`))
      .set(await auth('aCiso'))
      .send({ status: 'SUBMITTED' })
      .expect(409);
    const signed = await api()
      .patch(org('A', `/annual-reports/${reportId}`))
      .set(await auth('aCiso'))
      .send({ status: 'SIGNED' })
      .expect(200);
    expect(signed.body.signedBy).toBe(aCisoId);
    await api()
      .patch(org('A', `/annual-reports/${reportId}`))
      .set(await auth('aCiso'))
      .send({ otherInfo: 'x' })
      .expect(409);
    await api()
      .post(org('A', `/annual-reports/${reportId}/refresh`))
      .set(await auth('aCiso'))
      .expect(409);
    await api()
      .patch(org('A', `/annual-reports/${reportId}`))
      .set(await auth('aCiso'))
      .send({ status: 'SUBMITTED' })
      .expect(200);
  });

  it('exporta Markdown com a estrutura do art. 30.º', async () => {
    const res = await api()
      .get(org('A', `/annual-reports/${reportId}/export`))
      .set(await auth('aCiso'))
      .expect(200);
    expect(res.body.markdown).toContain('Atividades do ano');
    expect(res.body.markdown).toContain('Estatística trimestral');
  });

  it('acordos de partilha: CRUD, validação de datas e notificação pendente', async () => {
    const c = await api()
      .post(org('A', '/agreements'))
      .set(await auth('aCiso'))
      .send({ name: 'CSIRT setorial', joinedAt: '2026-03-01', tlp: 'AMBER' })
      .expect(201);
    agreementId = c.body.id;
    let list = await api()
      .get(org('A', '/agreements'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(list.body[0].pendingNotification).toBe(true);
    await api()
      .patch(org('A', `/agreements/${agreementId}`))
      .set(await auth('aCiso'))
      .send({ withdrawnAt: '2026-01-01' })
      .expect(400);
    await api()
      .patch(org('A', `/agreements/${agreementId}`))
      .set(await auth('aCiso'))
      .send({ notifiedAt: '2026-03-05' })
      .expect(200);
    list = await api()
      .get(org('A', '/agreements'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(list.body[0].pendingNotification).toBe(false);
    await api()
      .delete(org('A', `/agreements/${agreementId}`))
      .set(await auth('aCiso'))
      .expect(204);
  });

  it('isolamento: utilizador de B não vê dados de A', async () => {
    await api()
      .get(org('A', '/annual-reports'))
      .set(await auth('bCiso'))
      .expect(403);
  });

  it('lembretes: responsável por comunicar gera aviso uma só vez', async () => {
    const run = () => asSystem((db) => sendReminders(db));
    await asSystem((db) =>
      db.query(`DELETE FROM notifications WHERE link LIKE '/rjc?%' AND organization_id = $1`, [ids.org.A]),
    );
    const first = await run();
    expect(first.rjcContacts).toBeGreaterThanOrEqual(1);
    const second = await run();
    expect(second.rjcContacts).toBe(0);
  });
});
