import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, tokenFor } from './support/app';
import { asSystem, fixtureIds, type FixtureIds } from './support/db';

let app: NestExpressApplication;
let ids: FixtureIds;

beforeAll(async () => {
  app = await createTestApp();
  ids = await fixtureIds();
  // Um incidente significativo com alerta precoce pendente em A e outro em B
  await asSystem(async (db) => {
    for (const k of ['A', 'B'] as const) {
      const inc = await db.query<{ id: string }>(
        `INSERT INTO security_incidents (organization_id, title, description, severity, is_nis2_significant, detected_at, aware_at)
         VALUES ($1, $2, 'teste', 'CRITICAL', true, now() - interval '2 hours', now() - interval '2 hours') RETURNING id`,
        [ids.org[k], `Ransomware ${k}`],
      );
      await db.query(
        `INSERT INTO incident_submissions (incident_id, organization_id, regime, stage, recipient, due_at, payload)
         VALUES ($1, $2, 'NIS2', 'EARLY_WARNING', 'CNCS', now() + interval '22 hours', '{}')`,
        [inc.rows[0]!.id, ids.org[k]],
      );
    }
  });
});
afterAll(async () => {
  await app?.close();
});

const api = () => request(app.getHttpServer());

describe('APIs do shell (Fase 2)', () => {
  it('banner de crise: a Holding vê os prazos de toda a sub-árvore', async () => {
    const res = await api()
      .get(`/api/v1/organizations/${ids.org.H}/incidents/active-deadlines`)
      .set('authorization', `Bearer ${await tokenFor(app, 'hCiso')}`)
      .expect(200);
    expect(res.body.map((d: { title: string }) => d.title).sort()).toEqual(['Ransomware A', 'Ransomware B']);
    expect(res.body[0]).toMatchObject({ regime: 'NIS2', stage: 'EARLY_WARNING' });
  });

  it('banner de crise: a subsidiária só vê os seus prazos', async () => {
    const res = await api()
      .get(`/api/v1/organizations/${ids.org.A}/incidents/active-deadlines`)
      .set('authorization', `Bearer ${await tokenFor(app, 'aCiso')}`)
      .expect(200);
    expect(res.body.map((d: { title: string }) => d.title)).toEqual(['Ransomware A']);
  });

  it('preferências: tema guardado por utilizador e valores inválidos recusados', async () => {
    const h = { authorization: `Bearer ${await tokenFor(app, 'aOwner')}` };
    await api()
      .patch('/api/v1/me/preferences')
      .set(h)
      .send({ uiTheme: 'DARK' })
      .expect(200, { uiTheme: 'DARK' });
    await api().patch('/api/v1/me/preferences').set(h).send({ uiTheme: 'ROXO' }).expect(400);
    const me = await api().get('/api/v1/me').set(h).expect(200);
    expect(me.body.user.uiTheme).toBe('DARK');
  });
});
