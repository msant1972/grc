import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, tokenFor } from './support/app';
import { asSystem, fixtureIds, type FixtureIds } from './support/db';
import type { UserKey } from './support/fixtures';

let app: NestExpressApplication;
let ids: FixtureIds;
let prevType: string | null = null;

const auth = async (user: UserKey) => ({ authorization: `Bearer ${await tokenFor(app, user)}` });
const api = () => request(app.getHttpServer());
const org = (k: keyof FixtureIds['org'], path = '') => `/api/v1/organizations/${ids.org[k]}${path}`;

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
    // Outras suites contam os fornecedores visíveis em A.
    await db.query(
      `DELETE FROM vendors WHERE organization_id = $1 AND (name LIKE 'DORA %' OR name LIKE '=DORA%')`,
      [ids.org.A],
    );
    await db.query('UPDATE organizations SET dora_entity_type = $2 WHERE id = $1', [ids.org.A, prevType]);
  });
  await app?.close();
});

const vendorBody = (over: Record<string, unknown> = {}) => ({
  name: 'DORA Cloud Pagamentos',
  serviceCategory: 'Cloud',
  dataAccessLevel: 1,
  operationalDependency: 1,
  networkAccess: 1,
  ...over,
});

describe('DORA — terceiros prestadores de serviços de TIC', () => {
  let vendorId: string;

  it('uma entidade não financeira não pode marcar fornecedores como serviços de TIC DORA', async () => {
    await api()
      .post(org('A', '/vendors'))
      .set(await auth('aCiso'))
      .send(vendorBody({ doraIctProvider: true }))
      .expect(400);
    await api()
      .get(org('A', '/vendors/dora/register'))
      .set(await auth('aCiso'))
      .expect(400);
  });

  it('entidade financeira: função crítica torna o fornecedor crítico e exige as cláusulas do art. 30.º', async () => {
    await asSystem((db) =>
      db.query(`UPDATE organizations SET dora_entity_type = 'FINANCIAL_ENTITY' WHERE id = $1`, [ids.org.A]),
    );
    const res = await api()
      .post(org('A', '/vendors'))
      .set(await auth('aCiso'))
      .send(
        vendorBody({
          doraIctProvider: true,
          doraSupportsCriticalFunction: true,
          doraSupportedFunction: 'Processamento de pagamentos',
          doraServiceType: 'CLOUD_IAAS',
          doraProviderLei: '5493001KJTIIGC8Y1R12',
          doraProviderCountry: 'IE',
          doraSubstitutability: 'DIFFICULT',
        }),
      )
      .expect(201);
    vendorId = res.body.id;
    expect(res.body.tier).toBe('TIER_1_CRITICAL');
    const doraClauses = res.body.contract.clauses.filter((c: { key: string }) => c.key.startsWith('DORA_'));
    expect(doraClauses).toHaveLength(15);
    expect(res.body.contract.gaps.filter((g: { key: string }) => g.key.startsWith('DORA_'))).toHaveLength(15);

    // Declarar as cláusulas do n.º 2 reduz as lacunas.
    const present = Object.fromEntries(
      doraClauses.slice(0, 9).map((c: { key: string }) => [c.key, { present: true }]),
    );
    const upd = await api()
      .patch(org('A', `/vendors/${vendorId}`))
      .set(await auth('aCiso'))
      .send({ contractClausesStatus: present })
      .expect(200);
    expect(upd.body.contract.gaps.filter((g: { key: string }) => g.key.startsWith('DORA_'))).toHaveLength(6);
  });

  it('um fornecedor não crítico só exige as cláusulas do art. 30.º, n.º 2', async () => {
    const res = await api()
      .post(org('A', '/vendors'))
      .set(await auth('aCiso'))
      .send(vendorBody({ name: 'DORA Ferramenta de apoio', doraIctProvider: true }))
      .expect(201);
    expect(res.body.contract.clauses.filter((c: { key: string }) => c.key.startsWith('DORA_'))).toHaveLength(
      9,
    );
  });

  it('subcontratados: registo e remoção', async () => {
    const add = await api()
      .post(org('A', `/vendors/${vendorId}/subcontractors`))
      .set(await auth('aCiso'))
      .send({
        name: 'Datacenter Sub',
        serviceDescription: 'Alojamento físico',
        country: 'DE',
        supportsCriticalFunction: true,
      })
      .expect(201);
    expect(add.body.subcontractors).toHaveLength(1);
    await api()
      .post(org('A', `/vendors/${vendorId}/subcontractors`))
      .set(await auth('aCiso'))
      .send({ name: 'X', serviceDescription: 'Y' })
      .expect(400);
    const del = await api()
      .delete(org('A', `/vendors/${vendorId}/subcontractors/${add.body.subcontractors[0].id}`))
      .set(await auth('aCiso'))
      .expect(200);
    expect(del.body.subcontractors).toHaveLength(0);
    await api()
      .post(org('A', `/vendors/${vendorId}/subcontractors`))
      .set(await auth('aCiso'))
      .send({
        name: 'Datacenter Sub',
        serviceDescription: 'Alojamento físico',
        supportsCriticalFunction: true,
      })
      .expect(201);
  });

  it('registo de informação: lista, concentração e lacunas; CSV com BOM e sem injeção de fórmulas', async () => {
    await api()
      .post(org('A', '/vendors'))
      .set(await auth('aCiso'))
      .send(vendorBody({ name: '=DORA cmd|calc', doraIctProvider: true, doraServiceType: 'CLOUD_SAAS' }))
      .expect(201);
    const res = await api()
      .get(org('A', '/vendors/dora/register'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(res.body.arrangements).toHaveLength(3);
    expect(res.body.concentration.criticalArrangements).toBe(1);
    expect(res.body.concentration.topProviderCriticalSharePct).toBe(100);
    expect(res.body.concentration.hardToSubstitute).toEqual([
      expect.objectContaining({ provider: 'DORA Cloud Pagamentos', substitutability: 'DIFFICULT' }),
    ]);
    expect(res.body.gaps.exitPlanNotTested).toBe(1);
    expect(res.body.gaps.missingLei).toBe(2);

    const csv = await api()
      .get(org('A', '/vendors/dora/register.csv'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    const text = csv.text;
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain('LEI do prestador');
    expect(text).toContain("'=DORA cmd|calc");
    expect(text.split('\r\n').filter(Boolean)).toHaveLength(4);
  });

  it('o registo de A não é acessível a B', async () => {
    await api()
      .get(org('A', '/vendors/dora/register'))
      .set(await auth('bCiso'))
      .expect(403);
    await api()
      .get(org('A', '/vendors/dora/register.csv'))
      .set(await auth('bCiso'))
      .expect(403);
  });
});
