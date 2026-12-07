import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, tokenFor } from './support/app';
import { fixtureIds, type FixtureIds } from './support/db';
import type { UserKey } from './support/fixtures';

let app: NestExpressApplication;
let ids: FixtureIds;

beforeAll(async () => {
  app = await createTestApp();
  ids = await fixtureIds();
});
afterAll(async () => {
  await app?.close();
});

const auth = async (user: UserKey) => ({ authorization: `Bearer ${await tokenFor(app, user)}` });
const api = () => request(app.getHttpServer());
const org = (k: keyof FixtureIds['org'], path = '') => `/api/v1/organizations/${ids.org[k]}${path}`;

describe('QNRCS: nível comunicado pelo CNCS e medidas mínimas', () => {
  it('sem âmbito: visão inativa e sem nível registado', async () => {
    const res = await api().get(org('B', '/qnrcs')).set(await auth('bCiso')).expect(200);
    expect(res.body.active).toBe(false);
    expect(res.body.notice.level).toBeNull();
  });

  it('registar o nível ativa o QNRCS; Básico traz 43 medidas, Substancial acumula as do Básico', async () => {
    await api()
      .patch(org('A'))
      .set(await auth('hAdmin'))
      .send({ qnrcsLevel: 'BASICO', qnrcsLevelNotifiedAt: '2026-09-01', qnrcsLevelReference: 'Ofício CNCS 123/2026', qnrcsRiskScore: 80 })
      .expect(200);
    const b = await api().get(org('A', '/qnrcs')).set(await auth('aCiso')).expect(200);
    expect(b.body.active).toBe(true);
    expect(b.body.notice).toMatchObject({ level: 'BASICO', reference: 'Ofício CNCS 123/2026', riskScore: 80 });
    expect(b.body.summary).toMatchObject({ level: 'BASICO', measures: 43, NOT_ASSESSED: 43 });
    expect(b.body.objectives.map((o: { code: string }) => o.code)).toEqual(['GR', 'ID', 'PR', 'DE', 'RS', 'RC']);
    expect(b.body.levels.map((l: { measures: number }) => l.measures)).toEqual([43, 102, 153]);

    await api().patch(org('A')).set(await auth('hAdmin')).send({ qnrcsLevel: 'SUBSTANCIAL' }).expect(200);
    const s = await api().get(org('A', '/qnrcs')).set(await auth('aCiso')).expect(200);
    expect(s.body.summary.measures).toBe(102);
  });

  it('avaliar uma medida atualiza o resumo; um estado inválido é recusado', async () => {
    const o = await api().get(org('A', '/qnrcs')).set(await auth('aCiso')).expect(200);
    const measure = o.body.controls[0].measures[0];
    await api()
      .put(org('A', `/qnrcs/measures/${measure.id}`))
      .set(await auth('aCiso'))
      .send({ status: 'MET', notes: 'Política aprovada' })
      .expect(200);
    const after = await api().get(org('A', '/qnrcs')).set(await auth('aCiso')).expect(200);
    expect(after.body.summary.MET).toBe(1);
    expect(after.body.summary.verifiedPct).toBeGreaterThan(0);
    await api()
      .put(org('A', `/qnrcs/measures/${measure.id}`))
      .set(await auth('aCiso'))
      .send({ status: 'INVALIDO' })
      .expect(400);
  });

  it('o nível e o estado das medidas de A não são visíveis a B', async () => {
    const res = await api().get(org('B', '/qnrcs')).set(await auth('bCiso')).expect(200);
    expect(res.body.active).toBe(false);
    await api().get(org('A', '/qnrcs')).set(await auth('bCiso')).expect(403);
  });

  it('retirar o nível limpa a notificação associada', async () => {
    await api().patch(org('A')).set(await auth('hAdmin')).send({ qnrcsLevel: null }).expect(200);
    const res = await api().get(org('A', '/qnrcs')).set(await auth('aCiso')).expect(200);
    expect(res.body.notice).toMatchObject({ level: null, reference: null, notifiedAt: null });
  });
});
