import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, tokenFor } from './support/app';
import { ensureMandatoryFrameworks } from '../src/db/catalog';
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

const auth = async (user: UserKey) => ({ authorization: `Bearer ${await tokenFor(app, user)}` });
const api = () => request(app.getHttpServer());
const org = (k: keyof FixtureIds['org'], path = '') => `/api/v1/organizations/${ids.org[k]}${path}`;

interface ControlRow {
  orgControlId: string;
  code: string;
  effectiveStatus: string;
  status: string;
}
interface Requirement {
  code: string;
  score: number | null;
  controls: ControlRow[];
}
interface Compliance {
  score: number;
  mappingVersion: string | null;
  domains: { code: string; score: number | null; requirements: Requirement[] }[];
}

async function compliance(
  k: keyof FixtureIds['org'],
  framework: string,
  user: UserKey = 'aCiso',
): Promise<Compliance> {
  const res = await api()
    .get(org(k, `/compliance?framework=${framework}`))
    .set(await auth(user))
    .expect(200);
  return res.body;
}
const requirement = (c: Compliance, code: string) =>
  c.domains.flatMap((d) => d.requirements).find((r) => r.code === code)!;

async function isoControlId(k: keyof FixtureIds['org'], code: string): Promise<string> {
  const c = await compliance(k, 'ISO27001_2022');
  return requirement(c, code).controls[0]!.orgControlId;
}

describe('Catálogo multi-referencial', () => {
  it('lista os 6 referenciais com o pivô ISO 27001 (25 cláusulas + 93 controlos)', async () => {
    const res = await api()
      .get('/api/v1/frameworks')
      .set(await auth('aOwner'))
      .expect(200);
    const byCode = Object.fromEntries(res.body.map((f: { code: string }) => [f.code, f]));
    expect(Object.keys(byCode).sort()).toEqual([
      'DORA',
      'GDPR',
      'ISO27001_2022',
      'NIS2',
      'QNRCS',
      'SOC2_TSC_2017',
    ]);
    expect(byCode.ISO27001_2022).toMatchObject({ isPivot: true, requirements: 118, mappingVersion: null });
    expect(byCode.NIS2).toMatchObject({ isPivot: false, mappingVersion: '1.0' });
  });

  it('expõe os mapeamentos ativos para o pivô', async () => {
    const res = await api()
      .get('/api/v1/frameworks/NIS2/mappings')
      .set(await auth('aCiso'))
      .expect(200);
    const h = res.body.filter((m: { sourceCode: string }) => m.sourceCode === 'ART21.2.H');
    expect(h).toEqual([
      expect.objectContaining({ targetCode: 'A.8.24', strength: 'FULL', version: '1.0', isActive: true }),
    ]);
    await api()
      .get('/api/v1/frameworks/XPTO/controls')
      .set(await auth('aCiso'))
      .expect(404);
  });

  it('requisitos sem mapeamento ativo para o pivô ficam como controlos próprios', async () => {
    const orphans = await asSystem((db) =>
      db.query(`
        SELECT fc.control_code FROM framework_controls fc JOIN frameworks f ON f.id = fc.framework_id
         WHERE NOT f.is_pivot AND fc.parent_control_id IS NOT NULL AND NOT fc.own_control
           AND NOT EXISTS (SELECT 1 FROM control_mappings cm WHERE cm.source_control_id = fc.id AND cm.is_active)`),
    );
    expect(orphans.rows).toEqual([]);
  });
});

describe('Âmbito de referenciais por entidade', () => {
  it('SUBSIDIARY_CISO ativa a ISO 27001 (instancia os 118 controlos); repetir devolve 409', async () => {
    const res = await api()
      .post(org('A', '/frameworks'))
      .set(await auth('aCiso'))
      .send({ framework: 'ISO27001_2022', targetScore: 90, scopeStatement: 'Operações em Portugal' })
      .expect(201);
    expect(res.body).toMatchObject({
      controlsCreated: 118,
      targetScore: 90,
      scopeOrigin: 'LOCAL',
      certificationStatus: 'READINESS',
    });
    await api()
      .post(org('A', '/frameworks'))
      .set(await auth('aCiso'))
      .send({ framework: 'ISO27001_2022' })
      .expect(409);
  });

  it('a NIS2 reutiliza os controlos ISO e só cria os seus controlos próprios', async () => {
    const res = await api()
      .post(org('A', '/frameworks'))
      .set(await auth('aCiso'))
      .send({ framework: 'NIS2' })
      .expect(201);
    expect(res.body.controlsCreated).toBe(9);
  });

  it('papéis só de leitura não alteram o âmbito; CONTROL_OWNER consulta o cumprimento', async () => {
    await api()
      .post(org('A', '/frameworks'))
      .set(await auth('aAdmin'))
      .send({ framework: 'GDPR' })
      .expect(403);
    await api()
      .get(org('A', '/frameworks'))
      .set(await auth('aAdmin'))
      .expect(200);
    const list = await api()
      .get(org('A', '/frameworks'))
      .set(await auth('aOwner'))
      .expect(200);
    expect(list.body.map((f: { framework: { code: string } }) => f.framework.code)).toEqual([
      'ISO27001_2022',
      'NIS2',
    ]);
  });

  it('valida as categorias SOC 2', async () => {
    await api()
      .post(org('A1', '/frameworks'))
      .set(await auth('hCiso'))
      .send({ framework: 'GDPR', soc2Categories: ['PRIVACY'] })
      .expect(400);
  });

  it('uma entidade nova recebe o RGPD por omissão', async () => {
    const child = await api()
      .post(org('A', '/children'))
      .set(await auth('aAdmin'))
      .send({ name: 'Nova BU de teste', orgType: 'BUSINESS_UNIT' })
      .expect(201);
    const list = await api()
      .get(`/api/v1/organizations/${child.body.id}/frameworks`)
      .set(await auth('hCiso'))
      .expect(200);
    expect(list.body.map((f: { framework: { code: string } }) => f.framework.code).sort()).toEqual([
      'GDPR',
      'ISO27001_2022',
    ]);
    expect(
      list.body.find((f: { framework: { code: string } }) => f.framework.code === 'ISO27001_2022'),
    ).toMatchObject({
      framework: { mandatory: true },
      scopeOrigin: 'LOCAL',
    });
    // A ISO 27001 é obrigatória: ninguém a retira (nem o administrador do Grupo).
    await api()
      .delete(`/api/v1/organizations/${child.body.id}/frameworks/ISO27001_2022`)
      .set(await auth('hAdmin'))
      .expect(409);
    await api()
      .put(`/api/v1/organizations/${child.body.id}/frameworks/ISO27001_2022/active`)
      .set(await auth('hAdmin'))
      .send({ active: false })
      .expect(409);
    // O administrador do Grupo liga e desliga um referencial opcional; a ligação fica imposta pelo grupo.
    const on = await api()
      .put(`/api/v1/organizations/${child.body.id}/frameworks/DORA/active`)
      .set(await auth('hAdmin'))
      .send({ active: true })
      .expect(200);
    expect(on.body).toMatchObject({ scopeOrigin: 'MANDATORY_GROUP' });
    await api()
      .put(`/api/v1/organizations/${child.body.id}/frameworks/DORA/active`)
      .set(await auth('hAdmin'))
      .send({ active: true })
      .expect(200); // idempotente
    await api()
      .put(`/api/v1/organizations/${child.body.id}/frameworks/DORA/active`)
      .set(await auth('hAdmin'))
      .send({ active: false })
      .expect(200);
    const after = await api()
      .get(`/api/v1/organizations/${child.body.id}/frameworks`)
      .set(await auth('hCiso'))
      .expect(200);
    expect(after.body.some((f: { framework: { code: string } }) => f.framework.code === 'DORA')).toBe(false);
    // Sem escopo de grupo (ou fora da árvore) não se altera o âmbito.
    await api()
      .put(`/api/v1/organizations/${child.body.id}/frameworks/DORA/active`)
      .set(await auth('bAdmin'))
      .send({ active: true })
      .expect(403);
    await api()
      .put(`/api/v1/organizations/${child.body.id}/frameworks/DORA/active`)
      .set(await auth('aAuditor'))
      .send({ active: true })
      .expect(403);
    // Backfill: uma entidade sem a ISO 27001 fica com ela e com os controlos, sem duplicar.
    await asSystem((db) =>
      db.query(
        `DELETE FROM organization_frameworks WHERE organization_id = $1 AND framework_id = (SELECT id FROM frameworks WHERE code = 'ISO27001_2022')`,
        [child.body.id],
      ),
    );
    const fixed = await asSystem((db) => ensureMandatoryFrameworks(db, ['ISO27001_2022'], child.body.id));
    expect(fixed).toBe(1);
    expect(await asSystem((db) => ensureMandatoryFrameworks(db, ['ISO27001_2022'], child.body.id))).toBe(0);
    const healed = await api()
      .get(`/api/v1/organizations/${child.body.id}/frameworks`)
      .set(await auth('hCiso'))
      .expect(200);
    expect(
      healed.body.some((f: { framework: { code: string } }) => f.framework.code === 'ISO27001_2022'),
    ).toBe(true);
    // Não deixar a entidade nova afetar as outras suites (contagens da árvore).
    await asSystem((db) => db.query('DELETE FROM organizations WHERE id = $1', [child.body.id]));
  });
});

describe('Cumprimento cruzado e controlos', () => {
  it('IMPLEMENTED sem evidência válida é gravado como NEEDS_REVIEW', async () => {
    const id = await isoControlId('A', 'A.8.24');
    const res = await api()
      .patch(org('A', `/controls/${id}`))
      .set(await auth('aCiso'))
      .send({ implementationStatus: 'IMPLEMENTED' })
      .expect(200);
    expect(res.body).toMatchObject({ implementationStatus: 'NEEDS_REVIEW', statusAdjusted: true });
    expect(requirement(await compliance('A', 'NIS2'), 'ART21.2.H').score).toBe(50);
  });

  it('com evidência válida conta 100% no requisito NIS2 mapeado (implementar uma vez, cumprir muitas)', async () => {
    const id = await isoControlId('A', 'A.8.24');
    const evidenceId = await asSystem(async (db) => {
      const ev = await db.query<{ id: string }>(
        `INSERT INTO evidences (organization_id, title, file_path, mime_type, file_size_bytes, sha256_hash, valid_until)
         VALUES ($1, 'Política de criptografia', 'test://x', 'application/pdf', 1, repeat('a', 64), current_date + 30) RETURNING id`,
        [ids.org.A],
      );
      await db.query(
        `INSERT INTO control_evidences (organization_id, organization_control_id, evidence_id) VALUES ($1, $2, $3)`,
        [ids.org.A, id, ev.rows[0]!.id],
      );
      return ev.rows[0]!.id;
    });
    const res = await api()
      .patch(org('A', `/controls/${id}`))
      .set(await auth('aCiso'))
      .send({ implementationStatus: 'IMPLEMENTED' })
      .expect(200);
    expect(res.body).toMatchObject({
      implementationStatus: 'IMPLEMENTED',
      effectiveStatus: 'IMPLEMENTED',
      statusAdjusted: false,
    });

    const nis2 = await compliance('A', 'NIS2');
    expect(nis2.mappingVersion).toBe('1.0');
    expect(requirement(nis2, 'ART21.2.H').score).toBe(100);
    expect(nis2.score).toBeGreaterThan(0);

    // Evidência expirada: o controlo degrada para NEEDS_REVIEW no cálculo.
    await asSystem((db) =>
      db.query(`UPDATE evidences SET valid_until = current_date - 1 WHERE id = $1`, [evidenceId]),
    );
    const after = requirement(await compliance('A', 'NIS2'), 'ART21.2.H');
    expect(after.score).toBe(50);
    expect(after.controls[0]).toMatchObject({ status: 'IMPLEMENTED', effectiveStatus: 'NEEDS_REVIEW' });
  });

  it('CONTROL_OWNER só atualiza os controlos de que é responsável e não os reatribui', async () => {
    const id = await isoControlId('A', 'A.5.15');
    await api()
      .patch(org('A', `/controls/${id}`))
      .set(await auth('aOwner'))
      .send({ implementationStatus: 'IN_PROGRESS' })
      .expect(403);
    await api()
      .patch(org('A', `/controls/${id}`))
      .set(await auth('aCiso'))
      .send({ ownerUserId: ids.user.aOwner, dueDate: '2027-03-31' })
      .expect(200);
    const ok = await api()
      .patch(org('A', `/controls/${id}`))
      .set(await auth('aOwner'))
      .send({ implementationStatus: 'IN_PROGRESS' })
      .expect(200);
    expect(ok.body.implementationStatus).toBe('IN_PROGRESS');
    await api()
      .patch(org('A', `/controls/${id}`))
      .set(await auth('aOwner'))
      .send({ ownerUserId: ids.user.aCiso })
      .expect(403);
  });

  it('lista os responsáveis atribuíveis (só utilizadores com papel na entidade)', async () => {
    const res = await api()
      .get(org('A', '/controls/assignable-owners'))
      .set(await auth('aCiso'))
      .expect(200);
    const emails = res.body.map((u: { email: string }) => u.email);
    expect(emails).toEqual(expect.arrayContaining(['a.ciso@test.local', 'a.owner@test.local']));
    expect(emails).not.toContain('b.ciso@test.local');
  });

  it('o responsável tem de ter um papel na entidade', async () => {
    const id = await isoControlId('A', 'A.5.16');
    await api()
      .patch(org('A', `/controls/${id}`))
      .set(await auth('aCiso'))
      .send({ ownerUserId: ids.user.bCiso })
      .expect(400);
  });

  it('um controlo de B não é alcançável através de A', async () => {
    const bControl = await asSystem(async (db) => {
      await db.query(
        `INSERT INTO organization_controls (organization_id, control_id)
         SELECT $1, fc.id FROM framework_controls fc WHERE fc.control_code = 'A.5.1' ON CONFLICT DO NOTHING`,
        [ids.org.B],
      );
      const r = await db.query<{ id: string }>(
        `SELECT oc.id FROM organization_controls oc JOIN framework_controls fc ON fc.id = oc.control_id
          WHERE oc.organization_id = $1 AND fc.control_code = 'A.5.1'`,
        [ids.org.B],
      );
      return r.rows[0]!.id;
    });
    await api()
      .patch(org('A', `/controls/${bControl}`))
      .set(await auth('aCiso'))
      .send({ implementationStatus: 'IMPLEMENTED' })
      .expect(404);
  });
});

describe('Propagação de grupo e roll-up', () => {
  it('só o âmbito de grupo propaga; MANDATORY_GROUP não pode ser retirado localmente', async () => {
    await api()
      .post(org('A', '/controls/cascade'))
      .set(await auth('aCiso'))
      .send({ framework: 'SOC2_TSC_2017', scopeOrigin: 'MANDATORY_GROUP' })
      .expect(403);

    const res = await api()
      .post(org('H', '/controls/cascade'))
      .set(await auth('hCiso'))
      .send({ framework: 'SOC2_TSC_2017', scopeOrigin: 'MANDATORY_GROUP' })
      .expect(201);
    expect(res.body.organizations).toBeGreaterThanOrEqual(4);
    expect(res.body.activated).toBe(res.body.organizations);

    const a = await api()
      .get(org('A', '/frameworks'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(
      a.body.find((f: { framework: { code: string } }) => f.framework.code === 'SOC2_TSC_2017'),
    ).toMatchObject({
      scopeOrigin: 'MANDATORY_GROUP',
      soc2Categories: ['SECURITY'],
    });
    await api()
      .delete(org('A', '/frameworks/SOC2_TSC_2017'))
      .set(await auth('aCiso'))
      .expect(403);
    await api()
      .delete(org('B', '/frameworks/SOC2_TSC_2017'))
      .set(await auth('hCiso'))
      .expect(204);
  });

  it('não propaga para fora da sub-árvore', async () => {
    await api()
      .post(org('A', '/controls/cascade'))
      .set(await auth('hCiso'))
      .send({ framework: 'GDPR', scopeOrigin: 'RECOMMENDED_GROUP', organizationIds: [ids.org.B] })
      .expect(400);
  });

  it('roll-up da Holding: pontuação por entidade; vedado a quem não vê o consolidado', async () => {
    const res = await api()
      .get(org('H', '/compliance/rollup?framework=ISO27001_2022'))
      .set(await auth('hCiso'))
      .expect(200);
    const a = res.body.entities.find((e: { id: string }) => e.id === ids.org.A);
    expect(a).toMatchObject({ inScope: true });
    expect(a.score).toBeGreaterThan(0);
    expect(res.body.entities.find((e: { id: string }) => e.id === ids.org.B)).toMatchObject({
      inScope: false,
      score: null,
    });
    await api()
      .get(org('A', '/compliance/rollup?framework=ISO27001_2022'))
      .set(await auth('aCiso'))
      .expect(403);
  });
});
