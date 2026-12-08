import ExcelJS from 'exceljs';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, tokenFor } from './support/app';
import { asSystem, fixtureIds, type FixtureIds } from './support/db';
import type { UserKey } from './support/fixtures';

let app: NestExpressApplication;
let ids: FixtureIds;
let processName: string;

const auth = async (user: UserKey) => ({ authorization: `Bearer ${await tokenFor(app, user)}` });
const api = () => request(app.getHttpServer());
const org = (k: keyof FixtureIds['org'], path = '') => `/api/v1/organizations/${ids.org[k]}${path}`;
const PREFIX = 'XLS ';

async function xlsx(rows: (string | number | null)[][], header?: string[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Ativos');
  ws.addRow(
    header ?? [
      'Nome',
      'Tipo',
      'Processo de negócio',
      'Confidencialidade (1-5)',
      'Integridade (1-5)',
      'Disponibilidade (1-5)',
      'Responsável (email)',
    ],
  );
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

beforeAll(async () => {
  app = await createTestApp();
  ids = await fixtureIds();
  processName = `${PREFIX}Faturação`;
  await asSystem((db) =>
    db.query(
      `INSERT INTO business_processes (organization_id, name, mtpd_hours, rto_hours, rpo_hours, criticality, impact_matrix)
       VALUES ($1, $2, 24, 18, 18, 'HIGH', '{}')`,
      [ids.org.A, processName],
    ),
  );
});
afterAll(async () => {
  await asSystem(async (db) => {
    await db.query(`DELETE FROM assets WHERE name LIKE 'XLS %'`);
    await db.query(`DELETE FROM business_processes WHERE name LIKE 'XLS %'`);
  });
  await app?.close();
});

describe('Inventário de ativos em Excel', () => {
  it('importa: cria, atualiza pelo nome e reconhece tipos em português, processos e responsáveis', async () => {
    const file = await xlsx([
      [`${PREFIX}Servidor ERP`, 'Hardware', processName, 4, 5, 3, 'a.owner@test.local'],
      [`${PREFIX}Base de dados clientes`, 'DATA', '', 5, 4, 4, ''],
      [null, null, null, null, null, null, null],
    ]);
    const res = await api()
      .post(org('A', '/assets/import'))
      .set(await auth('aCiso'))
      .attach('file', file, 'ativos.xlsx')
      .expect(200);
    expect(res.body).toMatchObject({ applied: true, created: 2, updated: 0, errors: [] });

    const again = await api()
      .post(org('A', '/assets/import'))
      .set(await auth('aCiso'))
      .attach(
        'file',
        await xlsx([
          [`${PREFIX}Servidor ERP`, 'hardware', processName.toUpperCase(), 4, 5, 5, 'a.owner@test.local'],
          [`${PREFIX}Base de dados clientes`, 'Dados', '', 5, 4, 4, ''],
        ]),
        'ativos.xlsx',
      )
      .expect(200);
    expect(again.body).toMatchObject({ applied: true, created: 0, updated: 1, unchanged: 1 });

    const list = await api()
      .get(org('A', '/assets'))
      .set(await auth('aCiso'))
      .expect(200);
    const erp = list.body.find((a: { name: string }) => a.name === `${PREFIX}Servidor ERP`);
    expect(erp).toMatchObject({ assetType: 'HARDWARE', availability: 5, processName, criticality: 5 });
    expect(erp.ownerUserId).toBeTruthy();
  });

  it('com erros em qualquer linha não aplica nenhuma e indica a linha', async () => {
    const res = await api()
      .post(org('A', '/assets/import'))
      .set(await auth('aCiso'))
      .attach(
        'file',
        await xlsx([
          [`${PREFIX}Novo portátil`, 'Hardware', '', 3, 3, 3, ''],
          [`${PREFIX}Ativo mau`, 'Nave espacial', 'Processo inexistente', 7, 3, 3, 'b.admin@test.local'],
          [`${PREFIX}Novo portátil`, 'Hardware', '', 3, 3, 3, ''],
        ]),
        'ativos.xlsx',
      )
      .expect(200);
    expect(res.body.applied).toBe(false);
    const rows = res.body.errors.map((e: { row: number }) => e.row);
    expect(rows).toContain(3);
    expect(rows).toContain(4);
    expect(res.body.errors.length).toBeGreaterThanOrEqual(4);
    const list = await api()
      .get(org('A', '/assets'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(list.body.some((a: { name: string }) => a.name === `${PREFIX}Novo portátil`)).toBe(false);
  });

  it('recusa ficheiros que não são .xlsx, cabeçalhos errados e quem não gere ativos', async () => {
    await api()
      .post(org('A', '/assets/import'))
      .set(await auth('aCiso'))
      .attach('file', Buffer.from('nome;tipo\nx;y'), 'ativos.csv')
      .expect(400);
    await api()
      .post(org('A', '/assets/import'))
      .set(await auth('aCiso'))
      .attach('file', await xlsx([['a', 'b']], ['Coisa', 'Outra']), 'ativos.xlsx')
      .expect(400);
    await api()
      .post(org('A', '/assets/import'))
      .set(await auth('aOwner'))
      .attach('file', await xlsx([[`${PREFIX}Portátil`, 'Hardware', '', 3, 3, 3, '']]), 'ativos.xlsx')
      .expect(403);
    await api()
      .post(org('B', '/assets/import'))
      .set(await auth('aCiso'))
      .attach('file', await xlsx([[`${PREFIX}Portátil`, 'Hardware', '', 3, 3, 3, '']]), 'ativos.xlsx')
      .expect(403);
  });

  it('exporta um .xlsx com os ativos da entidade, que volta a importar sem alterações', async () => {
    const res = await api()
      .get(org('A', '/assets/export'))
      .set(await auth('aAuditor'))
      .buffer(true)
      .parse(binary)
      .expect(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="ativos-.*\.xlsx"/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as Buffer);
    const ws = wb.getWorksheet('Ativos')!;
    const names = ws.getColumn(1).values.slice(2);
    expect(names).toContain(`${PREFIX}Servidor ERP`);
    expect(wb.getWorksheet('Listas')).toBeTruthy();

    const back = await api()
      .post(org('A', '/assets/import'))
      .set(await auth('aCiso'))
      .attach('file', res.body as Buffer, 'ativos.xlsx')
      .expect(200);
    expect(back.body).toMatchObject({ applied: true, created: 0, updated: 0 });

    await api()
      .get(org('B', '/assets/export'))
      .set(await auth('aCiso'))
      .expect(403);
  });
});
