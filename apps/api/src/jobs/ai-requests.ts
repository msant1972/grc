import type { ClientBase } from 'pg';
import { loadConfig } from '../config';
import { MfaCrypto } from '../modules/auth/mfa-crypto';
import { chat, type LlmSettings } from '../modules/ai/openrouter';
import {
  buildAnalysisMessages,
  buildDraftMessages,
  cleanMarkdown,
  parseAnalysis,
  type PolicyPromptContext,
  type RequirementRef,
} from '../modules/ai/prompts';

export const AI_KEY_AAD = 'platform-ai';
const MAX_REQUIREMENTS = 400;

interface Req {
  id: string;
  organization_id: string;
  kind: 'POLICY_ANALYSIS' | 'POLICY_DRAFT';
  policy_id: string;
  policy_version_id: string | null;
  input: { frameworkCodes?: string[]; instructions?: string };
}

interface SettingsRow {
  enabled: boolean;
  api_key_enc: Buffer | null;
  model: string | null;
  reasoning_enabled: boolean;
  reasoning_effort: LlmSettings['reasoningEffort'];
  max_output_tokens: number;
  temperature: string | null;
}

async function buildContext(db: ClientBase, r: Req): Promise<PolicyPromptContext> {
  const org = await db.query<{ name: string; sector: string | null }>(
    'SELECT name, sector FROM organizations WHERE id = $1',
    [r.organization_id],
  );
  const pol = await db.query<{ code: string; title: string; scope: string }>(
    'SELECT code, title, scope FROM policies WHERE id = $1 AND organization_id = $2',
    [r.policy_id, r.organization_id],
  );
  if (!pol.rows[0]) throw new Error('Política não encontrada');
  const ver = await db.query<{ content_markdown: string }>(
    r.policy_version_id
      ? 'SELECT content_markdown FROM policy_versions WHERE id = $1'
      : `SELECT content_markdown FROM policy_versions WHERE policy_id = $1
          ORDER BY (status = 'DRAFT') DESC, string_to_array(version_number, '.')::int[] DESC LIMIT 1`,
    [r.policy_version_id ?? r.policy_id],
  );
  const codes = r.input.frameworkCodes?.length ? r.input.frameworkCodes : null;
  const reqs = await db.query<RequirementRef>(
    `SELECT f.code AS framework, fc.control_code AS code, fc.title, left(fc.description, 280) AS description
       FROM framework_controls fc JOIN frameworks f ON f.id = fc.framework_id
      WHERE (CASE WHEN $2::text[] IS NOT NULL THEN f.code = ANY ($2::text[])
              ELSE f.id IN (SELECT framework_id FROM organization_frameworks WHERE organization_id = $1) END)
      ORDER BY f.code, fc.sort_order LIMIT ${MAX_REQUIREMENTS}`,
    [r.organization_id, codes],
  );
  return {
    organizationName: org.rows[0]?.name ?? '',
    sector: org.rows[0]?.sector ?? null,
    policy: pol.rows[0],
    content: ver.rows[0]?.content_markdown ?? null,
    requirements: reqs.rows,
    instructions: r.input.instructions ?? null,
  };
}

/** Pedidos QUEUED que ficaram presos em RUNNING (worker reiniciado a meio) voltam à fila. */
export async function requeueStaleAi(db: ClientBase): Promise<number> {
  const { rowCount } = await db.query(
    `UPDATE ai_requests SET status = 'QUEUED', started_at = NULL
      WHERE status = 'RUNNING' AND started_at < now() - interval '10 minutes'`,
  );
  return rowCount ?? 0;
}

/** Processa a fila de pedidos de IA (análise e geração de políticas). As chamadas ao LLM só correm aqui. */
export async function processAiRequests(
  db: ClientBase,
  fetchImpl?: typeof fetch,
): Promise<{ completed: number; failed: number }> {
  await requeueStaleAi(db);
  let completed = 0;
  let failed = 0;
  for (;;) {
    const { rows } = await db.query<Req>(
      `UPDATE ai_requests SET status = 'RUNNING', started_at = now()
        WHERE id = (SELECT id FROM ai_requests WHERE status = 'QUEUED' ORDER BY created_at
                     FOR UPDATE SKIP LOCKED LIMIT 1)
        RETURNING id, organization_id, kind, policy_id, policy_version_id, input`,
    );
    const r = rows[0];
    if (!r) break;
    try {
      const s = (await db.query<SettingsRow>('SELECT * FROM platform_ai_settings WHERE id = 1')).rows[0];
      if (!s?.enabled || !s.api_key_enc || !s.model)
        throw new Error('A integração de IA não está configurada.');
      const apiKey = new MfaCrypto(loadConfig().MFA_KEY_FILE).decrypt(s.api_key_enc, AI_KEY_AAD);
      const settings: LlmSettings = {
        model: s.model,
        reasoningEnabled: s.reasoning_enabled,
        reasoningEffort: s.reasoning_effort,
        maxOutputTokens: s.max_output_tokens,
        temperature: s.temperature === null ? null : Number(s.temperature),
      };
      const ctx = await buildContext(db, r);
      const analysis = r.kind === 'POLICY_ANALYSIS';
      const res = await chat({
        apiKey,
        settings,
        messages: analysis ? buildAnalysisMessages(ctx) : buildDraftMessages(ctx),
        json: analysis,
        referer: loadConfig().APP_ORIGIN,
        fetchImpl,
      });
      let json: unknown = null;
      let markdown: string;
      if (analysis) {
        const parsed = parseAnalysis(res.content);
        json = parsed;
        markdown = parsed ? (parsed.suggestedText ?? '') : res.content; // texto em bruto se o JSON falhar
      } else {
        markdown = cleanMarkdown(res.content);
        if (res.truncated)
          markdown += '\n\n[A COMPLETAR: o texto foi cortado pelo limite de tokens do modelo]';
      }
      await db.query(
        `UPDATE ai_requests SET status = 'DONE', result_markdown = $2, result_json = $3, model = $4,
                reasoning_effort = $5, prompt_tokens = $6, completion_tokens = $7, cost_usd = $8,
                error = NULL, finished_at = now() WHERE id = $1`,
        [
          r.id,
          markdown,
          json === null ? null : JSON.stringify(json),
          res.model,
          settings.reasoningEnabled ? settings.reasoningEffort : null,
          res.promptTokens,
          res.completionTokens,
          res.costUsd,
        ],
      );
      completed++;
    } catch (err) {
      failed++;
      console.error(`[worker] pedido de IA ${r.id} falhou:`, err);
      await db.query(
        `UPDATE ai_requests SET status = 'FAILED', error = $2, finished_at = now() WHERE id = $1`,
        [r.id, (err instanceof Error ? err.message : String(err)).slice(0, 2000)],
      );
    }
  }
  return { completed, failed };
}
