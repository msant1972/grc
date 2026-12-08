import 'reflect-metadata';
import { DiscoveryModule } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { processAiRequests } from '../src/jobs/ai-requests';
import { AI_FETCH } from '../src/modules/ai/ai-settings.service';
import { buildBody, type LlmSettings } from '../src/modules/ai/openrouter';
import { parseAnalysis } from '../src/modules/ai/prompts';
import { tokenFor } from './support/app';
import { asSystem, fixtureIds, type FixtureIds } from './support/db';
import type { UserKey } from './support/fixtures';

const API_KEY = 'sk-or-v1-testkey-0123456789abcdef';
const calls: { url: string; body: Record<string, unknown> | null; auth: string | null }[] = [];

const ANALYSIS = {
  summary: 'Cobertura parcial.',
  score: 62,
  coveredRequirements: ['A.5.1'],
  gaps: [
    {
      requirementCode: 'A.5.2',
      issue: 'Papéis em falta',
      recommendation: 'Definir papéis',
      severity: 'HIGH',
    },
  ],
  inconsistencies: ['Âmbito contraditório'],
  suggestedText: '## Papéis\nDefinir responsáveis.',
};

const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
  const headers = (init?.headers ?? {}) as Record<string, string>;
  calls.push({ url: u, body, auth: headers.Authorization ?? null });
  if (u.endsWith('/models'))
    return new Response(
      JSON.stringify({
        data: [
          {
            id: 'anthropic/claude-sonnet-4.5',
            name: 'Claude Sonnet',
            context_length: 200000,
            pricing: { prompt: '0.000003', completion: '0.000015' },
            supported_parameters: ['reasoning', 'max_tokens'],
          },
          { id: 'x/simple', name: 'Simple', pricing: {}, supported_parameters: [] },
        ],
      }),
    );
  const json = !!body?.response_format;
  const draft = JSON.stringify(body?.messages).includes('politica_existente');
  const content = json
    ? JSON.stringify(ANALYSIS)
    : draft
      ? '```markdown\n# Política de teste\n\n## 1. Objetivo\nProteger a informação da organização.\n```'
      : 'OK';
  return new Response(
    JSON.stringify({
      model: 'anthropic/claude-sonnet-4.5',
      provider: 'Anthropic',
      choices: [{ message: { content, reasoning: 'Raciocínio de teste.' }, finish_reason: 'stop' }],
      usage: {
        prompt_tokens: 1200,
        completion_tokens: 800,
        cost: 0.0123,
        completion_tokens_details: { reasoning_tokens: 300 },
      },
    }),
  );
}) as unknown as typeof fetch;

let app: NestExpressApplication;
let ids: FixtureIds;
let policyId: string;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule, DiscoveryModule] })
    .overrideProvider(AI_FETCH)
    .useValue(mockFetch)
    .compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  configureApp(app);
  await app.init();
  ids = await fixtureIds();
  await asSystem((db) =>
    db.query(
      `UPDATE platform_ai_settings SET enabled = false, api_key_enc = NULL, api_key_last4 = NULL, model = NULL WHERE id = 1`,
    ),
  );
});
afterAll(async () => {
  await asSystem(async (db) => {
    await db.query(`DELETE FROM policies WHERE organization_id = $1 AND code LIKE 'AI-%'`, [ids.org.A]);
    await db.query(
      `UPDATE platform_ai_settings SET enabled = false, api_key_enc = NULL, api_key_last4 = NULL, model = NULL,
         reasoning_enabled = false, reasoning_effort = 'medium', max_output_tokens = 8000, temperature = NULL WHERE id = 1`,
    );
  });
  await app?.close();
});

const auth = async (user: UserKey) => ({ authorization: `Bearer ${await tokenFor(app, user)}` });
const api = () => request(app.getHttpServer());
const org = (path: string) => `/api/v1/organizations/${ids.org.A}${path}`;
const runWorker = () => asSystem((db) => processAiRequests(db, mockFetch));

describe('AI: configuração da plataforma', () => {
  it('só o super-admin acede à configuração', async () => {
    await api()
      .get('/api/v1/platform/ai')
      .set(await auth('aAdmin'))
      .expect(403);
    await api()
      .get('/api/v1/platform/ai')
      .set(await auth('hAdmin'))
      .expect(403);
    const res = await api()
      .get('/api/v1/platform/ai')
      .set(await auth('super'))
      .expect(200);
    expect(res.body).toMatchObject({ enabled: false, hasKey: false, reasoningEffort: 'medium' });
  });

  it('não permite ativar sem chave e modelo, nem esforço inválido', async () => {
    const h = await auth('super');
    await api().put('/api/v1/platform/ai').set(h).send({ enabled: true }).expect(400);
    await api().put('/api/v1/platform/ai').set(h).send({ reasoningEffort: 'extreme' }).expect(400);
    await api().put('/api/v1/platform/ai').set(h).send({ model: 'sem-barra' }).expect(400);
  });

  it('guarda a chave cifrada e nunca a devolve nem a audita', async () => {
    const h = await auth('super');
    const res = await api()
      .put('/api/v1/platform/ai')
      .set(h)
      .send({
        enabled: true,
        apiKey: API_KEY,
        model: 'anthropic/claude-sonnet-4.5',
        reasoningEnabled: true,
        reasoningEffort: 'high',
        maxOutputTokens: 6000,
      })
      .expect(200);
    expect(res.body).toMatchObject({
      enabled: true,
      hasKey: true,
      apiKeyLast4: API_KEY.slice(-4),
      reasoningEffort: 'high',
    });
    expect(JSON.stringify(res.body)).not.toContain(API_KEY);
    expect(JSON.stringify((await api().get('/api/v1/platform/ai').set(h)).body)).not.toContain(API_KEY);
    const row = await asSystem((db) => db.query(`SELECT api_key_enc FROM platform_ai_settings WHERE id = 1`));
    expect((row.rows[0].api_key_enc as Buffer).includes(Buffer.from(API_KEY))).toBe(false);
    const audit = await asSystem((db) =>
      db.query(`SELECT payload_diff::text AS p FROM audit_logs WHERE action = 'AI_SETTINGS_UPDATE'`),
    );
    expect(audit.rows.length).toBeGreaterThan(0);
    for (const r of audit.rows) expect(r.p).not.toContain(API_KEY);
    // Omitir a chave mantém-na.
    const keep = await api().put('/api/v1/platform/ai').set(h).send({ maxOutputTokens: 7000 }).expect(200);
    expect(keep.body.hasKey).toBe(true);
  });

  it('lista os modelos (com indicação de raciocínio) e testa a ligação', async () => {
    const h = await auth('super');
    const models = await api().get('/api/v1/platform/ai/models').set(h).expect(200);
    expect(models.body[0]).toMatchObject({ id: 'anthropic/claude-sonnet-4.5', supportsReasoning: true });
    expect(models.body[0].promptPerMillion).toBeCloseTo(3);
    const t = await api().post('/api/v1/platform/ai/test').set(h).expect(200);
    expect(t.body).toMatchObject({ ok: true, reply: 'OK' });
    const call = calls.filter((c) => c.url.endsWith('/chat/completions')).at(-1)!;
    expect(call.auth).toBe(`Bearer ${API_KEY}`);
    expect(call.body).toMatchObject({ reasoning: { effort: 'high' }, max_tokens: 1024 });
  });

  it('thinking desligado envia reasoning.enabled=false', () => {
    const s: LlmSettings = {
      model: 'a/b',
      reasoningEnabled: false,
      reasoningEffort: 'low',
      maxOutputTokens: 1000,
      temperature: 0.2,
    };
    const b = buildBody({ apiKey: 'k', settings: s, messages: [] }, true);
    expect(b.reasoning).toEqual({ enabled: false });
    expect(b.temperature).toBe(0.2);
    expect(b.response_format).toEqual({ type: 'json_object' });
  });
});

describe('AI: análise e geração de políticas', () => {
  it('sem IA ativa, o pedido é recusado (409)', async () => {
    await asSystem((db) => db.query(`UPDATE platform_ai_settings SET enabled = false WHERE id = 1`));
    const h = await auth('aCiso');
    const p = await api()
      .post(org('/policies'))
      .set(h)
      .send({ code: 'AI-001', title: 'Política de IA' })
      .expect(201);
    policyId = p.body.id;
    await api()
      .post(org(`/policies/${policyId}/ai/analyze`))
      .set(h)
      .send({})
      .expect(409);
    expect((await api().get(org('/ai/status')).set(h).expect(200)).body).toEqual({ enabled: false });
    await asSystem((db) => db.query(`UPDATE platform_ai_settings SET enabled = true WHERE id = 1`));
    expect((await api().get(org('/ai/status')).set(h).expect(200)).body).toEqual({ enabled: true });
  });

  it('quem não pode redigir a política não usa a IA', async () => {
    await api()
      .post(org(`/policies/${policyId}/ai/analyze`))
      .set(await auth('aOwner'))
      .send({})
      .expect(403);
    await api()
      .get(org(`/policies/${policyId}/ai/requests`))
      .set(await auth('aAuditor'))
      .expect(403);
  });

  it('análise: pedido em fila, worker processa e o resultado é validado', async () => {
    const h = await auth('aCiso');
    const q = await api()
      .post(org(`/policies/${policyId}/ai/analyze`))
      .set(h)
      .send({ frameworkCodes: ['ISO27001_2022'], instructions: 'Foco em acessos' })
      .expect(202);
    expect(q.body.status).toBe('QUEUED');
    // Pedido igual em curso => 409.
    await api()
      .post(org(`/policies/${policyId}/ai/analyze`))
      .set(h)
      .send({})
      .expect(409);
    expect(await runWorker()).toEqual({ completed: 1, failed: 0 });
    const r = await api()
      .get(org(`/policies/${policyId}/ai/requests/${q.body.id}`))
      .set(h)
      .expect(200);
    expect(r.body).toMatchObject({
      status: 'DONE',
      model: 'anthropic/claude-sonnet-4.5',
      reasoningEffort: 'high',
    });
    expect(r.body.resultJson.gaps[0]).toMatchObject({ requirementCode: 'A.5.2', severity: 'HIGH' });
    expect(Number(r.body.costUsd)).toBeCloseTo(0.0123);
    const sent = calls.filter((c) => c.url.endsWith('/chat/completions')).at(-1)!.body!;
    expect(sent.response_format).toEqual({ type: 'json_object' });
    expect(JSON.stringify(sent.messages)).toContain('Foco em acessos');
    expect(JSON.stringify(sent.messages)).toContain('[ISO27001_2022]');
    const list = await api()
      .get(org(`/policies/${policyId}/ai/requests`))
      .set(h)
      .expect(200);
    expect(list.body.length).toBe(1);
    expect(list.body[0].resultJson).toBeUndefined();
  });

  it('geração: o rascunho é aplicado como versão DRAFT (uma só vez)', async () => {
    const h = await auth('aCiso');
    const q = await api()
      .post(org(`/policies/${policyId}/ai/draft`))
      .set(h)
      .send({})
      .expect(202);
    await api()
      .post(org(`/policies/${policyId}/ai/requests/${q.body.id}/apply`))
      .set(h)
      .expect(409); // ainda em fila
    expect(await runWorker()).toEqual({ completed: 1, failed: 0 });
    const done = await api()
      .get(org(`/policies/${policyId}/ai/requests/${q.body.id}`))
      .set(h)
      .expect(200);
    expect(done.body.resultMarkdown.startsWith('# Política de teste')).toBe(true); // sem cerca ```
    const v = await api()
      .post(org(`/policies/${policyId}/ai/requests/${q.body.id}/apply`))
      .set(h)
      .expect(200);
    expect(v.body).toMatchObject({ status: 'DRAFT', versionNumber: '1.0' });
    expect(v.body.changeSummary).toContain('Gerado com IA');
    await api()
      .post(org(`/policies/${policyId}/ai/requests/${q.body.id}/apply`))
      .set(h)
      .expect(409);
    const audit = await asSystem((db) =>
      db.query(`SELECT action FROM audit_logs WHERE organization_id = $1 AND action LIKE 'AI\\_%'`, [
        ids.org.A,
      ]),
    );
    expect(audit.rows.map((r) => r.action)).toEqual(
      expect.arrayContaining(['AI_POLICY_ANALYSIS', 'AI_POLICY_DRAFT', 'AI_DRAFT_APPLIED']),
    );
  });

  it('com uma versão em revisão, o rascunho não é aplicado e a mensagem explica porquê', async () => {
    const h = await auth('aCiso');
    const [v] = (
      await asSystem((db) => db.query(`SELECT id FROM policy_versions WHERE policy_id = $1`, [policyId]))
    ).rows;
    await asSystem((db) => db.query(`UPDATE policy_versions SET status = 'IN_REVIEW' WHERE id = $1`, [v.id]));
    const q = await api()
      .post(org(`/policies/${policyId}/ai/draft`))
      .set(h)
      .send({})
      .expect(202);
    await runWorker();
    const res = await api()
      .post(org(`/policies/${policyId}/ai/requests/${q.body.id}/apply`))
      .set(h)
      .expect(409);
    expect(res.body.message).toContain('em revisão');
    await asSystem((db) => db.query(`UPDATE policy_versions SET status = 'DRAFT' WHERE id = $1`, [v.id]));
  });

  it('falhas do fornecedor ficam registadas no pedido', async () => {
    const h = await auth('aCiso');
    const failing = (async () => new Response('{}', { status: 402 })) as unknown as typeof fetch;
    const q = await api()
      .post(org(`/policies/${policyId}/ai/analyze`))
      .set(h)
      .send({})
      .expect(202);
    expect(await asSystem((db) => processAiRequests(db, failing))).toEqual({ completed: 0, failed: 1 });
    const r = await api()
      .get(org(`/policies/${policyId}/ai/requests/${q.body.id}`))
      .set(h)
      .expect(200);
    expect(r.body).toMatchObject({ status: 'FAILED' });
    expect(r.body.error).toContain('Saldo insuficiente');
  });

  it('o JSON da análise é tolerante a cercas e rejeita estruturas inválidas', () => {
    expect(parseAnalysis('```json\n' + JSON.stringify(ANALYSIS) + '\n```')?.score).toBe(62);
    expect(parseAnalysis('sem json')).toBeNull();
    expect(parseAnalysis('{"summary": 1}')).toBeNull();
  });

  it('outra subsidiária não vê os pedidos', async () => {
    await api()
      .get(org(`/policies/${policyId}/ai/requests`))
      .set(await auth('bCiso'))
      .expect(403);
  });
});

describe('AI: logs das chamadas e resumo de custos', () => {
  type Log = Record<string, unknown>;
  const logs = async (q = '') =>
    (
      await api()
        .get(`/api/v1/platform/ai/logs${q}`)
        .set(await auth('super'))
        .expect(200)
    ).body as { items: Log[]; total: number };

  it('cada chamada do worker fica registada com prompt, resposta, raciocínio, provider, custo e empresa', async () => {
    await asSystem((db) => db.query('DELETE FROM ai_call_logs'));
    await asSystem((db) =>
      db.query(
        `UPDATE platform_ai_settings SET enabled = true, model = 'anthropic/claude-sonnet-4.5',
           reasoning_enabled = true, reasoning_effort = 'high' WHERE id = 1`,
      ),
    );
    const h = await auth('aCiso');
    const pol = await api()
      .post(org('/policies'))
      .set(h)
      .send({ code: 'AI-LOG', title: 'Política de logs', contentMarkdown: '# Política\n\nTexto de teste.' })
      .expect(201);
    await api()
      .post(org(`/policies/${pol.body.id}/ai/draft`))
      .set(h)
      .send({})
      .expect(202);
    await runWorker();
    const failing = (async () => new Response('{}', { status: 402 })) as unknown as typeof fetch;
    await api()
      .post(org(`/policies/${pol.body.id}/ai/analyze`))
      .set(h)
      .send({})
      .expect(202);
    await asSystem((db) => processAiRequests(db, failing));

    const list = await logs();
    expect(list.total).toBe(2);
    const detail = (
      await api()
        .get(`/api/v1/platform/ai/logs/${(list.items.find((l) => l.status === 'OK') as Log).id}`)
        .set(await auth('super'))
        .expect(200)
    ).body;
    expect(detail).toMatchObject({
      kind: 'POLICY_DRAFT',
      provider: 'Anthropic',
      modelUsed: 'anthropic/claude-sonnet-4.5',
      reasoningEnabled: true,
      reasoningEffort: 'high',
      reasoningTokens: 300,
      promptTokens: 1200,
      completionTokens: 800,
      costUsd: 0.0123,
      policyCode: 'AI-LOG',
      reasoningText: 'Raciocínio de teste.',
    });
    expect(detail.organizationName).toBeTruthy();
    expect(detail.latencyMs).toBeGreaterThanOrEqual(0);
    expect(detail.responseText).toContain('Política de teste');
    expect(JSON.stringify(detail.requestMessages)).toContain('politica_existente');
    const failed = list.items.find((l) => l.status === 'ERROR') as Log;
    expect(failed).toMatchObject({ kind: 'POLICY_ANALYSIS', httpStatus: 402 });
    expect(String(failed.error)).toContain('Saldo insuficiente');
    expect((await logs('?status=ERROR')).total).toBe(1);
    expect((await logs('?kind=TEST')).total).toBe(0);
  });

  it('o teste de ligação também fica registado', async () => {
    await api()
      .post('/api/v1/platform/ai/test')
      .set(await auth('super'))
      .expect(200);
    expect((await logs('?kind=TEST')).total).toBe(1);
  });

  it('só o super-admin lê logs e custos', async () => {
    for (const u of ['aAdmin', 'hAdmin', 'aCiso'] as const) {
      await api()
        .get('/api/v1/platform/ai/logs')
        .set(await auth(u))
        .expect(403);
      await api()
        .get('/api/v1/platform/ai/costs')
        .set(await auth(u))
        .expect(403);
    }
    await api()
      .get('/api/v1/platform/ai/costs?month=2026-13')
      .set(await auth('super'))
      .expect(400);
  });

  it('os totais, a distribuição por empresa e o histograma diário batem certo', async () => {
    await asSystem(async (db) => {
      await db.query('DELETE FROM ai_call_logs');
      const row = (when: string, cost: number, status: string, org: string | null, name: string | null) =>
        db.query(
          `INSERT INTO ai_call_logs (created_at, kind, organization_id, organization_name, status, cost_usd)
           VALUES (${when}, 'POLICY_DRAFT', $1, $2, $3, $4)`,
          [org, name, status, cost],
        );
      const m0 = `date_trunc('month', now() AT TIME ZONE 'Europe/Lisbon') AT TIME ZONE 'Europe/Lisbon'`;
      const y0 = `date_trunc('year', now() AT TIME ZONE 'Europe/Lisbon') AT TIME ZONE 'Europe/Lisbon'`;
      await row(`${m0} + interval '3 hours'`, 1.5, 'OK', ids.org.A, 'Empresa A');
      await row(`${m0} + interval '3 hours'`, 0.5, 'ERROR', ids.org.A, 'Empresa A');
      await row(`${m0} + interval '1 day 3 hours'`, 3, 'OK', ids.org.B, 'Empresa B');
      await row(`${m0} - interval '10 days'`, 2, 'OK', ids.org.A, 'Empresa A');
      await row(`${y0} + interval '3 hours'`, 4, 'OK', ids.org.A, 'Empresa A');
    });
    const res = (
      await api()
        .get('/api/v1/platform/ai/costs')
        .set(await auth('super'))
        .expect(200)
    ).body;
    const janNow = new Date().getMonth() === 0;
    const febNow = new Date().getMonth() === 1;
    expect(res.totals.currentMonth).toBeCloseTo(janNow ? 9 : 5);
    expect(res.totals.previousMonth).toBeCloseTo(janNow ? 2 : febNow ? 6 : 2);
    expect(res.totals.yearToDate).toBeGreaterThan(0);
    expect(res.byCompany.map((c: { name: string }) => c.name)).toContain('Empresa B');
    const b = res.byCompany.find((c: { name: string }) => c.name === 'Empresa B');
    expect(b).toMatchObject({ costUsd: 3, requests: 1 });
    const first = res.daily[0];
    expect(first.day).toMatch(/^\d{4}-\d{2}-01$/);
    expect(first.requests).toBe(janNow ? 3 : 2);
    expect(first.errors).toBe(1);
    expect(res.daily[1].requests).toBe(1);
    expect(res.daily.length).toBeGreaterThanOrEqual(28);
  });
});
