import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, tokenFor } from './support/app';
import { asSystem, fixtureIds, type FixtureIds } from './support/db';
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

const api = () => request(app.getHttpServer());
const auth = async (u: UserKey) => ({ authorization: `Bearer ${await tokenFor(app, u)}` });

describe('RBAC hierárquico', () => {
  it('HOLDING_ADMIN vê a sub-árvore completa e as permissões herdadas numa subsidiária', async () => {
    const h = await auth('hAdmin');
    const tree = await api().get(`/api/v1/organizations/${ids.org.H}/tree`).set(h).expect(200);
    expect(tree.body).toHaveLength(4);
    const perms = await api()
      .get('/api/v1/me/permissions')
      .set(h)
      .set('x-organization-id', ids.org.B)
      .expect(200);
    expect(perms.body.roles).toEqual(['HOLDING_ADMIN']);
    expect(perms.body.permissions['org.manage'].write).toBe(true);
  });

  it('SUBSIDIARY_CISO local só vê a sua entidade (sem filhas nem irmãs)', async () => {
    const h = await auth('aCiso');
    const me = await api().get('/api/v1/me').set(h).expect(200);
    expect(me.body.organizations.map((o: { id: string }) => o.id)).toEqual([ids.org.A]);
    const tree = await api().get(`/api/v1/organizations/${ids.org.A}/tree`).set(h).expect(200);
    expect(tree.body.map((o: { id: string }) => o.id)).toEqual([ids.org.A]);
    await api().get(`/api/v1/organizations/${ids.org.A1}`).set(h).expect(403);
  });

  it('criar sub-empresas: HOLDING_ADMIN sim; SUBSIDIARY_ADMIN só filhas da sua; CISO não', async () => {
    await api()
      .post(`/api/v1/organizations/${ids.org.B}/children`)
      .set(await auth('hAdmin'))
      .send({ name: 'Filha de B pela Holding', orgType: 'BUSINESS_UNIT' })
      .expect(201);
    const created = await api()
      .post(`/api/v1/organizations/${ids.org.A}/children`)
      .set(await auth('aAdmin'))
      .send({ name: 'Filha de A pelo admin de A', orgType: 'BUSINESS_UNIT' })
      .expect(201);
    expect(created.body.parentId).toBe(ids.org.A);
    expect(created.body.path.startsWith(created.body.path.split('.').slice(0, 2).join('.'))).toBe(true);
    await api()
      .post(`/api/v1/organizations/${ids.org.A}/children`)
      .set(await auth('aCiso'))
      .send({ name: 'Não deve', orgType: 'BUSINESS_UNIT' })
      .expect(403);
    await api()
      .post(`/api/v1/organizations/${ids.org.A}/children`)
      .set(await auth('aAdmin'))
      .send({ name: 'Tipo inválido', orgType: 'HOLDING' })
      .expect(400);
  });

  it('"Apenas filhas": SUBSIDIARY_ADMIN edita as filhas mas não a própria entidade', async () => {
    const h = await auth('aAdmin');
    await api().patch(`/api/v1/organizations/${ids.org.A}`).set(h).send({ sector: 'Energia' }).expect(403);
    const res = await api()
      .patch(`/api/v1/organizations/${ids.org.A1}`)
      .set(h)
      .send({ sector: 'Energia' })
      .expect(200);
    expect(res.body.sector).toBe('Energia');
  });

  it('sub-holding: editar e remover; remoção recusada com filhas ou registos imutáveis', async () => {
    const h = await auth('hAdmin');
    const sub = await api()
      .post(`/api/v1/organizations/${ids.org.H}/children`)
      .set(h)
      .send({ name: 'Sub-holding temporária', orgType: 'SUB_HOLDING' })
      .expect(201);
    const subId: string = sub.body.id;
    const edited = await api()
      .patch(`/api/v1/organizations/${subId}`)
      .set(h)
      .send({
        name: 'Sub-holding renomeada',
        taxId: '500000000',
        riskAppetiteThreshold: 8,
        regulatoryProfile: 'EU',
      })
      .expect(200);
    expect(edited.body).toMatchObject({
      name: 'Sub-holding renomeada',
      taxId: '500000000',
      riskAppetiteThreshold: 8,
    });

    // Com uma filha, não remove; sem filhas, remove.
    const child = await api()
      .post(`/api/v1/organizations/${subId}/children`)
      .set(h)
      .send({ name: 'Filha da sub-holding', orgType: 'SUBSIDIARY' })
      .expect(201);
    await api().delete(`/api/v1/organizations/${subId}`).set(h).expect(409);

    // Um snapshot da SoA (imutável) impede a remoção da filha, com 409 e não 500.
    await asSystem((db) =>
      db.query(
        `INSERT INTO soa_snapshots (organization_id, version_label, snapshot_data, sha256_hash) VALUES ($1, 'v1', '{}', repeat('a', 64))`,
        [child.body.id],
      ),
    );
    const blocked = await api().delete(`/api/v1/organizations/${child.body.id}`).set(h).expect(409);
    expect(blocked.body.message).toContain('SoA');

    const other = await api()
      .post(`/api/v1/organizations/${subId}/children`)
      .set(h)
      .send({ name: 'Filha removível', orgType: 'BUSINESS_UNIT' })
      .expect(201);
    await api().delete(`/api/v1/organizations/${other.body.id}`).set(h).expect(204);
    const tree = await api().get(`/api/v1/organizations/${subId}/tree`).set(h).expect(200);
    expect(tree.body.map((o: { id: string }) => o.id)).toEqual([subId, child.body.id]);
    await api().delete(`/api/v1/organizations/${ids.org.H}`).set(h).expect(403); // Holding nunca
  });

  it('gestão de utilizadores: admin local gere a sua entidade; CISO não; regras de papel aplicadas', async () => {
    const h = await auth('aAdmin');
    const add = await api()
      .post(`/api/v1/organizations/${ids.org.A}/members`)
      .set(h)
      .send({
        email: 'novo.owner@test.local',
        fullName: 'Novo Owner',
        initialPassword: 'Password-Forte-123',
        role: 'CONTROL_OWNER',
        inheritToChildren: true,
      })
      .expect(201);
    expect(add.body.inheritToChildren).toBe(false); // CONTROL_OWNER é sempre local
    await api()
      .post(`/api/v1/organizations/${ids.org.A}/members`)
      .set(h)
      .send({ email: 'x@test.local', role: 'HOLDING_CISO' })
      .expect(400);
    await api()
      .get(`/api/v1/organizations/${ids.org.A}/members`)
      .set(await auth('aCiso'))
      .expect(403);
    await api()
      .post(`/api/v1/organizations/${ids.org.A}/members`)
      .set(h)
      .send({ email: 'fraca@test.local', fullName: 'Fraca', initialPassword: 'curta', role: 'CONTROL_OWNER' })
      .expect(400);
    // Não pode remover os próprios papéis
    const own = await asSystem(
      async (db) =>
        (
          await db.query(
            `SELECT id FROM user_organization_roles WHERE user_id = $1 AND organization_id = $2`,
            [ids.user.aAdmin, ids.org.A],
          )
        ).rows[0].id,
    );
    await api().delete(`/api/v1/organizations/${ids.org.A}/members/${own}`).set(h).expect(409);
  });

  it('super-admin cria Holdings e nomeia o admin, mas não atua dentro dos tenants', async () => {
    const s = await auth('super');
    const holding = await api()
      .post('/api/v1/platform/holdings')
      .set(s)
      .send({ name: 'Nova Holding SA' })
      .expect(201);
    expect(holding.body.orgType).toBe('HOLDING');
    const admin = await api()
      .post(`/api/v1/platform/holdings/${holding.body.id}/admins`)
      .set(s)
      .send({ email: 'nova.admin@test.local', fullName: 'Admin Nova', initialPassword: 'Password-Forte-123' })
      .expect(201);
    expect(admin.body).toMatchObject({ role: 'HOLDING_ADMIN', inheritToChildren: true });
    // Não pode nomear admin de uma organização que não é Holding raiz
    await api()
      .post(`/api/v1/platform/holdings/${ids.org.A}/admins`)
      .set(s)
      .send({ email: 'z@test.local' })
      .expect(404);
    await api().get(`/api/v1/organizations/${ids.org.H}`).set(s).expect(403);
    await api()
      .get('/api/v1/platform/holdings')
      .set(await auth('hAdmin'))
      .expect(403);
  });

  it('as mutações ficam no trilho de auditoria com a organização correta e sem palavras-passe', async () => {
    const rows = await asSystem(
      async (db) =>
        (
          await db.query(
            `SELECT action, organization_id, payload_diff::text AS p FROM audit_logs WHERE action IN ('ROLE_ASSIGNED', 'USER_CREATED', 'ORG_UPDATED') ORDER BY id`,
          )
        ).rows,
    );
    expect(rows.length).toBeGreaterThan(0);
    // Outras suites também atualizam entidades (ficheiros em paralelo): basta existir o registo desta.
    expect(rows.some((r) => r.action === 'ORG_UPDATED' && r.organization_id === ids.org.A1)).toBe(true);
    expect(JSON.stringify(rows)).not.toMatch(/Password-Forte|password_hash|initialPassword"\s*:\s*"[^[]/);
  });
});
