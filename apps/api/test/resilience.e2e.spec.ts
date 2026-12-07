import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sendReminders } from '../src/jobs/governance-reminders';
import { createTestApp, tokenFor } from './support/app';
import { asSystem, fixtureIds, type FixtureIds } from './support/db';
import type { UserKey } from './support/fixtures';

let app: NestExpressApplication;
let ids: FixtureIds;
let prevType: string | null = null;

const auth = async (user: UserKey) => ({ authorization: `Bearer ${await tokenFor(app, user)}` });
const api = () => request(app.getHttpServer());
const org = (k: keyof FixtureIds['org'], path = '') => `/api/v1/organizations/${ids.org[k]}${path}`;
const today = new Date().toISOString().slice(0, 10);
const yearsAgo = (n: number, extraDays = 0) =>
  new Date(Date.now() - n * 365.25 * 86_400_000 - extraDays * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  app = await createTestApp();
  ids = await fixtureIds();
  prevType = await asSystem(async (db) => {
    const r = await db.query<{ t: string | null }>(
      'SELECT dora_entity_type AS t FROM organizations WHERE id = $1',
      [ids.org.A],
    );
    await db.query('UPDATE organizations SET dora_entity_type = NULL WHERE id = $1', [ids.org.A]);
    return r.rows[0]?.t ?? null;
  });
});
afterAll(async () => {
  await asSystem(async (db) => {
    await db.query('DELETE FROM resilience_tests WHERE organization_id = $1', [ids.org.A]);
    await db.query(`DELETE FROM notifications WHERE link LIKE '/resilience%' OR link LIKE '/qnrcs?review=%'`);
    await db.query('UPDATE organizations SET dora_entity_type = $2 WHERE id = $1', [ids.org.A, prevType]);
  });
  await app?.close();
});

const body = (over: Record<string, unknown> = {}) => ({
  title: 'Teste de penetração anual',
  testType: 'PENETRATION',
  scheduledDate: today,
  testerKind: 'EXTERNAL',
  testerName: 'Pentest Lda',
  coversCriticalFunction: true,
  ...over,
});

describe('DORA — programa de testes de resiliência', () => {
  it('só entidades financeiras têm programa de testes', async () => {
    await api()
      .get(org('A', '/resilience-tests'))
      .set(await auth('aCiso'))
      .expect(400);
  });

  it('cria testes, valida regras e calcula o programa (cobertura anual, TLPT, atrasos)', async () => {
    await asSystem((db) =>
      db.query(`UPDATE organizations SET dora_entity_type = 'FINANCIAL_ENTITY' WHERE id = $1`, [ids.org.A]),
    );
    // Um responsável por controlos não gere o programa.
    await api()
      .post(org('A', '/resilience-tests'))
      .set(await auth('aOwner'))
      .send(body())
      .expect(403);
    // Concluído exige data de execução; constatações em aberto não excedem o total; TLPT interno exige independência.
    await api()
      .post(org('A', '/resilience-tests'))
      .set(await auth('aCiso'))
      .send(body({ status: 'COMPLETED' }))
      .expect(400);
    await api()
      .post(org('A', '/resilience-tests'))
      .set(await auth('aCiso'))
      .send(body({ findingsTotal: 1, findingsOpen: 2 }))
      .expect(400);
    await api()
      .post(org('A', '/resilience-tests'))
      .set(await auth('aCiso'))
      .send(body({ testType: 'TLPT', testerKind: 'INTERNAL', independent: false }))
      .expect(400);

    const done = await api()
      .post(org('A', '/resilience-tests'))
      .set(await auth('aCiso'))
      .send(body({ status: 'COMPLETED', executedDate: today, findingsTotal: 4, findingsOpen: 3 }))
      .expect(201);
    await api()
      .post(org('A', '/resilience-tests'))
      .set(await auth('aCiso'))
      .send(
        body({
          title: 'TLPT anterior',
          testType: 'TLPT',
          status: 'COMPLETED',
          executedDate: yearsAgo(3, -60),
          scheduledDate: yearsAgo(3, -60),
        }),
      )
      .expect(201);
    await api()
      .post(org('A', '/resilience-tests'))
      .set(await auth('aCiso'))
      .send(
        body({
          title: 'Análise de vulnerabilidades',
          testType: 'VULNERABILITY_ASSESSMENT',
          scheduledDate: yearsAgo(0, 10),
        }),
      )
      .expect(201);

    const res = await api()
      .get(org('A', '/resilience-tests'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(res.body.tests).toHaveLength(3);
    expect(res.body.programme).toMatchObject({
      completedThisYear: 1,
      annualCriticalCoverageMet: true,
      overdue: 1,
      openFindings: 3,
      tlptAttention: true,
    });
    expect(res.body.programme.nextTlptDue).toBeTruthy();

    // Concluído não se reabre nem se remove.
    await api()
      .patch(org('A', `/resilience-tests/${done.body.id}`))
      .set(await auth('aCiso'))
      .send({ status: 'PLANNED' })
      .expect(409);
    await api()
      .delete(org('A', `/resilience-tests/${done.body.id}`))
      .set(await auth('aCiso'))
      .expect(409);
  });

  it('lembretes: teste em atraso e TLPT a vencer, uma só vez', async () => {
    const first = await asSystem((db) => sendReminders(db));
    expect(first.resilienceTest).toBeGreaterThanOrEqual(1);
    expect(first.tlpt).toBeGreaterThanOrEqual(1);
    const second = await asSystem((db) => sendReminders(db));
    expect(second.resilienceTest).toBe(0);
    expect(second.tlpt).toBe(0);
  });

  it('isolamento: B não vê nem altera os testes de A', async () => {
    await api()
      .get(org('A', '/resilience-tests'))
      .set(await auth('bCiso'))
      .expect(403);
  });
});
