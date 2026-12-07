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
    const res = await api()
      .get(org('B', '/qnrcs'))
      .set(await auth('bCiso'))
      .expect(200);
    expect(res.body.active).toBe(false);
    expect(res.body.notice.level).toBeNull();
  });

  it('registar o nível ativa o QNRCS; Básico traz 43 medidas, Substancial acumula as do Básico', async () => {
    await api()
      .patch(org('A'))
      .set(await auth('hAdmin'))
      .send({
        qnrcsLevel: 'BASICO',
        qnrcsLevelNotifiedAt: '2026-09-01',
        qnrcsLevelReference: 'Ofício CNCS 123/2026',
        qnrcsRiskScore: 80,
      })
      .expect(200);
    const b = await api()
      .get(org('A', '/qnrcs'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(b.body.active).toBe(true);
    expect(b.body.notice).toMatchObject({
      level: 'BASICO',
      reference: 'Ofício CNCS 123/2026',
      riskScore: 80,
    });
    expect(b.body.summary).toMatchObject({ level: 'BASICO', measures: 43, NOT_ASSESSED: 43 });
    expect(b.body.objectives.map((o: { code: string }) => o.code)).toEqual([
      'GR',
      'ID',
      'PR',
      'DE',
      'RS',
      'RC',
    ]);
    expect(b.body.levels.map((l: { measures: number }) => l.measures)).toEqual([43, 102, 153]);

    await api()
      .patch(org('A'))
      .set(await auth('hAdmin'))
      .send({ qnrcsLevel: 'SUBSTANCIAL' })
      .expect(200);
    const s = await api()
      .get(org('A', '/qnrcs'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(s.body.summary.measures).toBe(102);
  });

  it('avaliar uma medida atualiza o resumo; um estado inválido é recusado', async () => {
    const o = await api()
      .get(org('A', '/qnrcs'))
      .set(await auth('aCiso'))
      .expect(200);
    const measure = o.body.controls[0].measures[0];
    await api()
      .put(org('A', `/qnrcs/measures/${measure.id}`))
      .set(await auth('aCiso'))
      .send({ status: 'MET', notes: 'Política aprovada' })
      .expect(200);
    const after = await api()
      .get(org('A', '/qnrcs'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(after.body.summary.MET).toBe(1);
    expect(after.body.summary.verifiedPct).toBeGreaterThan(0);
    await api()
      .put(org('A', `/qnrcs/measures/${measure.id}`))
      .set(await auth('aCiso'))
      .send({ status: 'INVALIDO' })
      .expect(400);
  });

  it('o nível e o estado das medidas de A não são visíveis a B', async () => {
    const res = await api()
      .get(org('B', '/qnrcs'))
      .set(await auth('bCiso'))
      .expect(200);
    expect(res.body.active).toBe(false);
    await api()
      .get(org('A', '/qnrcs'))
      .set(await auth('bCiso'))
      .expect(403);
  });

  it('retirar o nível limpa a notificação associada', async () => {
    await api()
      .patch(org('A'))
      .set(await auth('hAdmin'))
      .send({ qnrcsLevel: null })
      .expect(200);
    const res = await api()
      .get(org('A', '/qnrcs'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(res.body.notice).toMatchObject({ level: null, reference: null, notifiedAt: null });
  });
});

describe('QNRCS Anexo IV: entidades públicas relevantes (Grupos A e B)', () => {
  it('sem qualificação: pré-visualização do catálogo (B 18 medidas, A 40) e nada a avaliar', async () => {
    await api()
      .patch(org('A'))
      .set(await auth('hAdmin'))
      .send({ qnrcsLevel: 'BASICO' })
      .expect(200);
    const res = await api()
      .get(org('A', '/qnrcs'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(res.body.publicEntity.group).toBeNull();
    expect(res.body.publicEntity.preview).toEqual([
      { group: 'B', measures: 18 },
      { group: 'A', measures: 40 },
    ]);
    expect(res.body.publicEntity.measures).toEqual([]);
  });

  it('Grupo B: 18 medidas; avaliar atualiza o resumo', async () => {
    await api()
      .patch(org('A'))
      .set(await auth('hAdmin'))
      .send({ qnrcsPublicGroup: 'B' })
      .expect(200);
    const res = await api()
      .get(org('A', '/qnrcs'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(res.body.publicEntity.summary).toMatchObject({ group: 'B', measures: 18, NOT_ASSESSED: 18 });
    const m = res.body.publicEntity.measures[0];
    await api()
      .put(org('A', `/qnrcs/public-measures/${m.id}`))
      .set(await auth('aCiso'))
      .send({ status: 'MET', notes: 'Ponto de contacto designado' })
      .expect(200);
    await api()
      .put(org('A', `/qnrcs/public-measures/${m.id}`))
      .set(await auth('aCiso'))
      .send({ status: 'XX' })
      .expect(400);
    const after = await api()
      .get(org('A', '/qnrcs'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(after.body.publicEntity.summary).toMatchObject({ MET: 1, verifiedPct: 5.56 });
  });

  it('Grupo B não avalia medidas exclusivas do Grupo A', async () => {
    const res = await api()
      .get(org('A', '/qnrcs'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(res.body.publicEntity.measures.every((x: { group: string }) => x.group === 'B')).toBe(true);
    await api()
      .patch(org('A'))
      .set(await auth('hAdmin'))
      .send({ qnrcsPublicGroup: 'A' })
      .expect(200);
    const a = await api()
      .get(org('A', '/qnrcs'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(a.body.publicEntity.summary).toMatchObject({ group: 'A', measures: 40, MET: 1 });
    const onlyA = a.body.publicEntity.measures.find((x: { group: string }) => x.group === 'A');
    await api()
      .patch(org('A'))
      .set(await auth('hAdmin'))
      .send({ qnrcsPublicGroup: 'B' })
      .expect(200);
    await api()
      .put(org('A', `/qnrcs/public-measures/${onlyA.id}`))
      .set(await auth('aCiso'))
      .send({ status: 'MET' })
      .expect(404);
  });

  it('B não vê nem avalia as medidas de A; retirar o grupo limpa a vista', async () => {
    const res = await api()
      .get(org('A', '/qnrcs'))
      .set(await auth('aCiso'))
      .expect(200);
    const id = res.body.publicEntity.measures[0].id;
    await api()
      .get(org('A', '/qnrcs'))
      .set(await auth('bCiso'))
      .expect(403);
    await api()
      .put(org('A', `/qnrcs/public-measures/${id}`))
      .set(await auth('bCiso'))
      .send({ status: 'MET' })
      .expect(403);
    await api()
      .patch(org('A'))
      .set(await auth('hAdmin'))
      .send({ qnrcsPublicGroup: null, qnrcsLevel: null })
      .expect(200);
    const after = await api()
      .get(org('A', '/qnrcs'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(after.body.publicEntity.group).toBeNull();
  });
});

describe('DORA: autoridade de supervisão', () => {
  it('aceita BDP, ASF ou CMVM e recusa outros valores', async () => {
    await api()
      .patch(org('A'))
      .set(await auth('hAdmin'))
      .send({ doraAuthority: 'XPTO' })
      .expect(400);
    const res = await api()
      .patch(org('A'))
      .set(await auth('hAdmin'))
      .send({ doraAuthority: 'ASF' })
      .expect(200);
    expect(res.body.doraAuthority).toBe('ASF');
    await api()
      .patch(org('A'))
      .set(await auth('hAdmin'))
      .send({ doraAuthority: null })
      .expect(200);
  });
});
