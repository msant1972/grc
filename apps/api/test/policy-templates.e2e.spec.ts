import type { NestExpressApplication } from '@nestjs/platform-express';
import PDFDocument from 'pdfkit';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ZipFile } from 'yazl';
import { processAiRequests } from '../src/jobs/ai-requests';
import { createTestApp, tokenFor } from './support/app';
import { asSystem, fixtureIds, type FixtureIds } from './support/db';
import type { UserKey } from './support/fixtures';

let app: NestExpressApplication;
let ids: FixtureIds;
const calls: { body: { messages: { content: string }[] } }[] = [];

const mockFetch = (async (_url: string, init?: RequestInit) => {
  calls.push({ body: JSON.parse(String(init?.body)) });
  return new Response(
    JSON.stringify({
      model: 'anthropic/claude-sonnet-4.5',
      choices: [
        {
          message: { content: '# Política Geral\n\n## 1. Objetivo\nProteger a informação da Test Sub A.' },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 100, completion_tokens: 200, cost: 0.01 },
    }),
  );
}) as unknown as typeof fetch;

beforeAll(async () => {
  app = await createTestApp();
  ids = await fixtureIds();
});
afterAll(async () => {
  await asSystem(async (db) => {
    await db.query(`DELETE FROM policies WHERE code LIKE 'T-%' AND organization_id IN ($1, $2)`, [
      ids.org.A,
      ids.org.H,
    ]);
    await db.query(`UPDATE organizations SET profile_description = NULL WHERE id = $1`, [ids.org.A]);
    await db.query(
      `UPDATE platform_ai_settings SET enabled = false, api_key_enc = NULL, api_key_last4 = NULL, model = NULL WHERE id = 1`,
    );
    await db.query(
      `UPDATE policy_templates SET name = 'Política Geral de Segurança da Informação e Cibersegurança (PSI)' WHERE code = 'POL-01'`,
    );
  });
  await app?.close();
});

const auth = async (u: UserKey) => ({ authorization: `Bearer ${await tokenFor(app, u)}` });
const api = () => request(app.getHttpServer());
const org = (k: keyof FixtureIds['org'], p = '') => `/api/v1/organizations/${ids.org[k]}${p}`;

function docx(text: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const z = new ZipFile();
    z.addBuffer(
      Buffer.from(
        `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
      ),
      '[Content_Types].xml',
    );
    z.addBuffer(
      Buffer.from(
        `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
      ),
      '_rels/.rels',
    );
    z.addBuffer(
      Buffer.from(
        `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Política importada</w:t></w:r></w:p><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
      ),
      'word/document.xml',
    );
    z.end();
    const chunks: Buffer[] = [];
    z.outputStream
      .on('data', (c: Buffer) => chunks.push(c))
      .on('end', () => resolve(Buffer.concat(chunks)))
      .on('error', reject);
  });
}

function pdf(text: string): Promise<Buffer> {
  return new Promise((resolve) => {
    const d = new PDFDocument();
    const chunks: Buffer[] = [];
    d.on('data', (c: Buffer) => chunks.push(c)).on('end', () => resolve(Buffer.concat(chunks)));
    d.text(text);
    d.end();
  });
}

describe('Templates de políticas: catálogo da plataforma', () => {
  it('o catálogo traz 43 templates em 9 domínios, todos com prompt e controlos', async () => {
    const res = await api()
      .get('/api/v1/platform/policy-templates')
      .set(await auth('super'))
      .expect(200);
    expect(res.body).toHaveLength(43);
    expect(new Set(res.body.map((t: { domain: string }) => t.domain)).size).toBe(9);
    expect(res.body.every((t: { controlCount: number }) => t.controlCount > 0)).toBe(true);
    const one = await api()
      .get(`/api/v1/platform/policy-templates/${res.body[0].id}`)
      .set(await auth('super'))
      .expect(200);
    expect(one.body.generationPrompt).toContain('{{perfil}}');
    expect(one.body.generationPrompt).toContain('{{requisitos}}');
    expect(one.body.controls[0]).toMatchObject({
      frameworkCode: expect.any(String),
      controlCode: expect.any(String),
    });
  });

  it('só o super-admin edita; a edição fica auditada', async () => {
    const list = (
      await api()
        .get('/api/v1/platform/policy-templates')
        .set(await auth('super'))
    ).body;
    const t = list.find((x: { code: string }) => x.code === 'POL-01');
    await api()
      .get('/api/v1/platform/policy-templates')
      .set(await auth('aAdmin'))
      .expect(403);
    await api()
      .patch(`/api/v1/platform/policy-templates/${t.id}`)
      .set(await auth('hAdmin'))
      .send({ name: 'X' })
      .expect(403);
    await api()
      .patch(`/api/v1/platform/policy-templates/${t.id}`)
      .set(await auth('super'))
      .send({ reviewCycleMonths: 99 })
      .expect(400);
    const up = await api()
      .patch(`/api/v1/platform/policy-templates/${t.id}`)
      .set(await auth('super'))
      .send({ name: 'PSI (editada)' })
      .expect(200);
    expect(up.body.name).toBe('PSI (editada)');
    const audit = await asSystem((db) =>
      db.query(`SELECT 1 FROM audit_logs WHERE action = 'POLICY_TEMPLATE_UPDATE' AND entity_id = $1`, [t.id]),
    );
    expect(audit.rowCount).toBeGreaterThan(0);
    // O catálogo de controlos do template é substituível.
    const full = (
      await api()
        .get(`/api/v1/platform/policy-templates/${t.id}`)
        .set(await auth('super'))
    ).body;
    const keep = full.controls.slice(0, 2).map((c: { id: string }) => c.id);
    const set = await api()
      .put(`/api/v1/platform/policy-templates/${t.id}/controls`)
      .set(await auth('super'))
      .send({ controlIds: keep })
      .expect(200);
    expect(set.body.controls).toHaveLength(2);
    await api()
      .put(`/api/v1/platform/policy-templates/${t.id}/controls`)
      .set(await auth('super'))
      .send({ controlIds: full.controls.map((c: { id: string }) => c.id) })
      .expect(200);
  });
});

describe('Templates de políticas: instanciação e geração', () => {
  let policyId: string;

  it('lista para a entidade (sem o prompt) e instancia sem IA', async () => {
    const list = await api()
      .get(org('A', '/policy-templates'))
      .set(await auth('aCiso'))
      .expect(200);
    expect(list.body).toHaveLength(43);
    expect(list.body[0].generationPrompt).toBeUndefined();
    const t = list.body.find((x: { code: string }) => x.code === 'POL-09');
    const res = await api()
      .post(org('A', '/policies/from-template'))
      .set(await auth('aCiso'))
      .send({ templateId: t.id, code: 'T-AUP', generate: true })
      .expect(201);
    expect(res.body).toMatchObject({ request: null, aiAvailable: false });
    policyId = res.body.policyId;
    const ctl = await api()
      .get(org('A', `/policies/${policyId}/controls`))
      .set(await auth('aCiso'))
      .expect(200);
    expect(ctl.body.length).toBeGreaterThan(3);
    const after = await api()
      .get(org('A', '/policy-templates'))
      .set(await auth('aCiso'));
    expect(after.body.find((x: { code: string }) => x.code === 'POL-09').policyId).toBe(policyId);
    // Código repetido e permissões.
    await api()
      .post(org('A', '/policies/from-template'))
      .set(await auth('aCiso'))
      .send({ templateId: t.id, code: 'T-AUP' })
      .expect(409);
    await api()
      .post(org('A', '/policies/from-template'))
      .set(await auth('aOwner'))
      .send({ templateId: t.id, code: 'T-AUP2' })
      .expect(403);
  });

  it('com IA ativa, o worker gera a versão 1.0 em rascunho com o prompt do template e o perfil da entidade', async () => {
    await api()
      .put('/api/v1/platform/ai')
      .set(await auth('super'))
      .send({
        enabled: true,
        apiKey: 'sk-or-v1-templates-0123456789abcdef',
        model: 'anthropic/claude-sonnet-4.5',
      })
      .expect(200);
    await api()
      .put(org('A', '/profile'))
      .set(await auth('aCiso'))
      .send({
        profileDescription:
          'PME com 85 colaboradores, faturação de 12 M€, 40 sistemas, AWS e Microsoft 365, backups diários em cloud.',
      })
      .expect(200);
    const t = (
      await api()
        .get(org('A', '/policy-templates'))
        .set(await auth('aCiso'))
    ).body.find((x: { code: string }) => x.code === 'POL-36');
    const res = await api()
      .post(org('A', '/policies/from-template'))
      .set(await auth('aCiso'))
      .send({ templateId: t.id, code: 'T-DRP', generate: true, instructions: 'Dar ênfase ao RTO de 4 horas' })
      .expect(201);
    expect(res.body.aiAvailable).toBe(true);
    expect(res.body.request.status).toBe('QUEUED');
    expect(await asSystem((db) => processAiRequests(db, mockFetch))).toEqual({ completed: 1, failed: 0 });
    const sent = calls
      .at(-1)!
      .body.messages.map((m) => m.content)
      .join('\n');
    expect(sent).toContain('Política de Recuperação de Desastres');
    expect(sent).toContain('85 colaboradores');
    expect(sent).toContain('Tipo de entidade: SUBSIDIARY'); // ficha estruturada
    expect(sent).toContain('RTO de 4 horas');
    expect(sent).toContain('[ISO27001_2022] A.8.13');
    expect(sent).not.toContain('{{');
    // Só os requisitos dos referenciais em âmbito da entidade e as regras de proporcionalidade/âmbito.
    const inScope = (
      await asSystem((db) =>
        db.query<{ code: string }>(
          `SELECT f.code FROM organization_frameworks o JOIN frameworks f ON f.id = o.framework_id WHERE o.organization_id = $1`,
          [ids.org.A],
        ),
      )
    ).rows.map((x) => x.code);
    for (const fw of ['NIS2', 'DORA', 'QNRCS', 'SOC2_TSC_2017', 'GDPR', 'ISO27001_2022'])
      if (!inScope.includes(fw) && !(fw === 'ISO27001_2022' && inScope.length === 0))
        expect(sent).not.toContain(`[${fw}] `);
    expect(sent).toContain('REGRAS DE REDAÇÃO');
    const pol = await api()
      .get(org('A', `/policies/${res.body.policyId}`))
      .set(await auth('aCiso'))
      .expect(200);
    expect(pol.body.versions).toHaveLength(1);
    expect(pol.body.versions[0]).toMatchObject({ versionNumber: '1.0', status: 'DRAFT' });
    expect(pol.body.versions[0].contentMarkdown).toContain('Proteger a informação');
    expect(pol.body.versions[0].changeSummary).toContain('Gerado com IA');
    const n = await asSystem((db) =>
      db.query(`SELECT 1 FROM notifications WHERE link = $1 AND category = 'REPORT_READY'`, [
        `/policies?id=${res.body.policyId}`,
      ]),
    );
    expect(n.rowCount).toBe(1);
  });
});

describe('Templates de políticas: importação de ficheiros', () => {
  const upload = async (user: UserKey, file: Buffer, name: string, code: string) =>
    api()
      .post(org('A', '/policies/import'))
      .set(await auth(user))
      .field('code', code)
      .field('title', `Importada ${code}`)
      .attach('file', file, name);

  it('importa Markdown, DOCX e PDF como rascunho 1.0', async () => {
    const md = await upload(
      'aCiso',
      Buffer.from('# Política em Markdown\n\nTexto da política com mais de dez caracteres.'),
      'p.md',
      'T-MD',
    ).then((r) => (expect(r.status).toBe(201), r));
    const dx = await upload(
      'aCiso',
      await docx('Texto de uma política em Word com conteúdo suficiente.'),
      'p.docx',
      'T-DOCX',
    );
    expect(dx.status).toBe(201);
    const pd = await upload(
      'aCiso',
      await pdf('Texto de uma política em PDF com conteúdo suficiente.'),
      'p.pdf',
      'T-PDF',
    );
    expect(pd.status).toBe(201);
    for (const [r, needle] of [
      [md, 'Política em Markdown'],
      [dx, 'Texto de uma política em Word'],
      [pd, 'Texto de uma política em PDF'],
    ] as const) {
      const p = await api()
        .get(org('A', `/policies/${r.body.policyId}`))
        .set(await auth('aCiso'))
        .expect(200);
      expect(p.body.source).toBe('UPLOAD');
      expect(p.body.versions[0].status).toBe('DRAFT');
      expect(p.body.versions[0].contentMarkdown).toContain(needle);
      expect(p.body.versions[0].changeSummary).toContain('Importado de');
    }
  });

  it('recusa formatos inválidos, conteúdo que não corresponde à extensão e utilizadores sem permissão', async () => {
    expect(
      (await upload('aCiso', Buffer.from('texto simples com bastantes caracteres'), 'p.txt', 'T-TXT')).status,
    ).toBe(415);
    expect((await upload('aCiso', Buffer.from('não sou um pdf de todo'), 'p.pdf', 'T-FAKE')).status).toBe(
      415,
    );
    expect(
      (
        await upload(
          'aOwner',
          Buffer.from('# Política\n\nTexto com mais de dez caracteres.'),
          'p.md',
          'T-NOPE',
        )
      ).status,
    ).toBe(403);
    const none = await api()
      .post(org('A', '/policies/import'))
      .set(await auth('aCiso'))
      .field('code', 'T-NF')
      .field('title', 'Sem ficheiro');
    expect(none.status).toBe(400);
  });
});

describe('Políticas ↔ controlos ↔ evidências', () => {
  it('a ligação é editável, auditada e visível no controlo (incluindo políticas de grupo herdadas)', async () => {
    const ctl = await asSystem((db) =>
      db.query(
        `SELECT fc.id FROM framework_controls fc JOIN frameworks f ON f.id = fc.framework_id WHERE f.code = 'ISO27001_2022' AND fc.control_code = 'A.5.15'`,
      ),
    );
    const controlId = ctl.rows[0].id as string;
    const pol = await api()
      .post(org('A', '/policies'))
      .set(await auth('aCiso'))
      .send({ code: 'T-LINK', title: 'Política com ligações' })
      .expect(201);
    await api()
      .put(org('A', `/policies/${pol.body.id}/controls`))
      .set(await auth('aOwner'))
      .send({ controlIds: [controlId] })
      .expect(403);
    await api()
      .put(org('A', `/policies/${pol.body.id}/controls`))
      .set(await auth('aCiso'))
      .send({ controlIds: ['00000000-0000-4000-8000-000000000000'] })
      .expect(409);
    const put = await api()
      .put(org('A', `/policies/${pol.body.id}/controls`))
      .set(await auth('aCiso'))
      .send({ controlIds: [controlId] })
      .expect(200);
    expect(put.body).toEqual([
      expect.objectContaining({ controlCode: 'A.5.15', frameworkCode: 'ISO27001_2022' }),
    ]);

    const g = await api()
      .post(org('H', '/policies'))
      .set(await auth('hAdmin'))
      .send({ code: 'T-GRP', title: 'Política de grupo ligada', scope: 'MANDATORY_GROUP' })
      .expect(201);
    await api()
      .put(org('H', `/policies/${g.body.id}/controls`))
      .set(await auth('hAdmin'))
      .send({ controlIds: [controlId] })
      .expect(200);

    const links = await api()
      .get(org('A', `/controls/${controlId}/links`))
      .set(await auth('aCiso'))
      .expect(200);
    const codes = links.body.policies.map(
      (p: { code: string; inherited: boolean }) => `${p.code}:${p.inherited}`,
    );
    expect(codes).toEqual(expect.arrayContaining(['T-LINK:false', 'T-GRP:true']));
    expect(links.body.evidences).toEqual([]);
    await api()
      .get(org('A', `/controls/${controlId}/links`))
      .set(await auth('bCiso'))
      .expect(403);
  });
});

describe('Eliminar políticas', () => {
  it('elimina rascunhos; recusa políticas com versões aprovadas e utilizadores sem permissão', async () => {
    const mk = async (code: string) =>
      (
        await api()
          .post(org('A', '/policies'))
          .set(await auth('aCiso'))
          .send({
            code,
            title: `Política ${code}`,
            scope: 'LOCAL',
            contentMarkdown: '# Política\n\nTexto de teste.',
          })
          .expect(201)
      ).body.id as string;
    const draft = await mk('DEL-1');
    await api()
      .delete(org('A', `/policies/${draft}`))
      .set(await auth('aOwner'))
      .expect(403);
    await api()
      .delete(org('A', `/policies/${draft}`))
      .set(await auth('aCiso'))
      .expect(200);
    await api()
      .get(org('A', `/policies/${draft}`))
      .set(await auth('aCiso'))
      .expect(404);

    const locked = await mk('DEL-2');
    const detail = await api()
      .get(org('A', `/policies/${locked}`))
      .set(await auth('aCiso'));
    const vid = detail.body.versions[0].id;
    await api()
      .post(org('A', `/policy-versions/${vid}/submit`))
      .set(await auth('aCiso'))
      .expect(201);
    await api()
      .post(org('A', `/policy-versions/${vid}/approve`))
      .set(await auth('aCiso'))
      .expect(201);
    const res = await api()
      .delete(org('A', `/policies/${locked}`))
      .set(await auth('aCiso'))
      .expect(409);
    expect(res.body.message).toMatch(/aprovad/);
  });
});
