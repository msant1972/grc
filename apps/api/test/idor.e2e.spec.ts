import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, tokenFor } from './support/app';
import { asSystem, fixtureIds, type FixtureIds } from './support/db';
import type { UserKey } from './support/fixtures';
import { listRoutes, type RouteInfo } from './support/routes';

/**
 * Prevenção de IDOR (secção 10): para CADA rota registada, um utilizador da sub-empresa A recebe 403/404
 * ao pedir recursos da sub-empresa B. As rotas novas das fases seguintes ficam cobertas automaticamente.
 */
let app: NestExpressApplication;
let ids: FixtureIds;
let routes: RouteInfo[];
/** Ids de recursos de B por nome de parâmetro de rota. */
let bResources: Record<string, string>;

const ATTACKERS: UserKey[] = ['aAdmin', 'aCiso', 'aOwner'];

beforeAll(async () => {
  app = await createTestApp();
  ids = await fixtureIds();
  routes = listRoutes(app);
  bResources = await asSystem(async (db) => {
    const assignment = await db.query<{ id: string }>(
      `SELECT id FROM user_organization_roles WHERE organization_id = $1 LIMIT 1`,
      [ids.org.B],
    );
    // Um controlo de B (para PATCH /controls/:controlId através de A)
    await db.query(
      `INSERT INTO organization_controls (organization_id, control_id)
       SELECT $1, fc.id FROM framework_controls fc WHERE fc.control_code = 'A.8.8' ON CONFLICT DO NOTHING`,
      [ids.org.B],
    );
    const control = await db.query<{ id: string }>(
      `SELECT oc.id FROM organization_controls oc JOIN framework_controls fc ON fc.id = oc.control_id
        WHERE oc.organization_id = $1 AND fc.control_code = 'A.8.8'`,
      [ids.org.B],
    );
    return {
      assignmentId: assignment.rows[0]!.id,
      holdingId: ids.org.H,
      controlId: control.rows[0]!.id,
      code: 'ISO27001_2022',
    };
  });
});
afterAll(async () => {
  await app?.close();
});

function fill(path: string, orgId: string): string {
  return path.replace(/:(\w+)/g, (_m, name: string) =>
    name === 'orgId' ? orgId : (bResources[name] ?? randomUUID()),
  );
}

function send(method: string, url: string, token: string, headers: Record<string, string> = {}) {
  const agent = request(app.getHttpServer());
  const m = method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
  let req = agent[m](url).set('authorization', `Bearer ${token}`);
  for (const [k, v] of Object.entries(headers)) req = req.set(k, v);
  return ['post', 'put', 'patch'].includes(m) ? req.send({}) : req;
}

describe('IDOR — isolamento entre sub-empresas em todas as rotas', () => {
  it('a enumeração encontra as rotas de tenant (o teste não passa vazio)', () => {
    const orgRoutes = routes.filter((r) => r.path.includes(':orgId'));
    expect(orgRoutes.length).toBeGreaterThanOrEqual(8);
  });

  it('rotas com :orgId = B são recusadas a utilizadores de A', async () => {
    const failures: string[] = [];
    for (const user of ATTACKERS) {
      const token = await tokenFor(app, user);
      for (const r of routes.filter((x) => x.path.includes(':orgId'))) {
        const url = fill(r.path, ids.org.B);
        for (const headers of [{}, { 'x-organization-id': ids.org.B }] as Record<string, string>[]) {
          const res = await send(r.method, url, token, headers);
          if (![403, 404].includes(res.status)) failures.push(`${user} ${r.method} ${url} -> ${res.status}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('o cabeçalho X-Organization-Id = B é recusado em todas as rotas autenticadas', async () => {
    const failures: string[] = [];
    const token = await tokenFor(app, 'aAdmin');
    for (const r of routes.filter((x) => !x.isPublic)) {
      const url = fill(r.path, ids.org.B);
      const res = await send(r.method, url, token, { 'x-organization-id': ids.org.B });
      if (![403, 404].includes(res.status)) failures.push(`${r.method} ${url} -> ${res.status}`);
    }
    expect(failures).toEqual([]);
  });

  it('recursos de B não são alcançáveis através da organização A (ids de B no URL de A)', async () => {
    const failures: string[] = [];
    const token = await tokenFor(app, 'aAdmin'); // tem users.manage em A
    for (const r of routes.filter((x) => x.path.includes(':orgId') && /:(?!orgId)\w+/.test(x.path))) {
      const url = fill(r.path, ids.org.A);
      const res = await send(r.method, url, token);
      if (![403, 404].includes(res.status)) failures.push(`${r.method} ${url} -> ${res.status}`);
    }
    expect(failures).toEqual([]);
    // O recurso de B continua intacto
    const still = await asSystem((db) =>
      db.query(`SELECT 1 FROM user_organization_roles WHERE id = $1`, [bResources.assignmentId]),
    );
    expect(still.rowCount).toBe(1);
  });

  it('A também não alcança a Holding (dados internos da ascendente)', async () => {
    const token = await tokenFor(app, 'aCiso');
    for (const r of routes.filter((x) => x.path.includes(':orgId'))) {
      const res = await send(r.method, fill(r.path, ids.org.H), token);
      expect([403, 404], `${r.method} ${r.path}`).toContain(res.status);
    }
  });
});
