import type { ClientBase } from 'pg';
import { loadConfig } from '../config';
import { MfaCrypto } from '../modules/auth/mfa-crypto';
import { logAiCall } from '../modules/ai/ai-log';
import { chat, OpenRouterError, type ChatResult, type LlmSettings } from '../modules/ai/openrouter';
import {
  buildAnalysisMessages,
  buildDraftMessages,
  cleanMarkdown,
  parseAnalysis,
  fichaText,
  type OrgFacts,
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
  template_id: string | null;
  auto_apply: boolean;
  requested_by: string | null;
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
  const org = await db.query<OrgFacts & { name: string; profile_description: string | null }>(
    `SELECT name, sector, org_type AS "orgType", employees, annual_turnover_eur, balance_sheet_eur, nis2_classification,
            dora_entity_type, regulatory_profile, qnrcs_level, profile_description
       FROM organizations WHERE id = $1`,
    [r.organization_id],
  );
  const tpl = r.template_id
    ? (
        await db.query<{ generation_prompt: string }>(
          'SELECT generation_prompt FROM policy_templates WHERE id = $1',
          [r.template_id],
        )
      ).rows[0]
    : undefined;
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
  // Referenciais em âmbito: os pedidos com template só usam os controlos do template desses referenciais (sem
  // referenciais adotados, só os da ISO 27001, como boa prática).
  const inScope = await db.query<{ code: string; name: string }>(
    `SELECT f.code, f.name FROM organization_frameworks ofw JOIN frameworks f ON f.id = ofw.framework_id
      WHERE ofw.organization_id = $1 ORDER BY f.code`,
    [r.organization_id],
  );
  const scopeCodes = inScope.rows.length ? inScope.rows.map((x) => x.code) : ['ISO27001_2022'];
  const reqs = await db.query<RequirementRef>(
    `SELECT f.code AS framework, fc.control_code AS code, fc.title, left(fc.description, 280) AS description
       FROM framework_controls fc JOIN frameworks f ON f.id = fc.framework_id
      WHERE (CASE WHEN $3::uuid IS NOT NULL
                  THEN fc.id IN (SELECT control_id FROM policy_template_controls WHERE template_id = $3)
                       AND f.code = ANY ($4::text[])
              WHEN $2::text[] IS NOT NULL THEN f.code = ANY ($2::text[])
              ELSE f.id IN (SELECT framework_id FROM organization_frameworks WHERE organization_id = $1) END)
      ORDER BY f.code, fc.sort_order LIMIT ${MAX_REQUIREMENTS}`,
    [r.organization_id, codes, r.template_id, scopeCodes],
  );
  return {
    organizationName: org.rows[0]?.name ?? '',
    sector: org.rows[0]?.sector ?? null,
    policy: pol.rows[0],
    content: ver.rows[0]?.content_markdown ?? null,
    requirements: reqs.rows,
    instructions: r.input.instructions ?? null,
    templatePrompt: tpl?.generation_prompt ?? null,
    ficha: org.rows[0] ? fichaText(org.rows[0]) : '',
    profile: org.rows[0]?.profile_description ?? null,
    employees: org.rows[0]?.employees ?? null,
    frameworksInScope: inScope.rows.map((x) => x.name),
  };
}

/** Geração a partir de template: cria a versão 1.0 em rascunho (se a política ainda não tem versões) e avisa o requerente. */
async function applyDraft(db: ClientBase, r: Req, markdown: string, model: string) {
  if (markdown.trim().length < 10) throw new Error('O modelo devolveu um texto demasiado curto.');
  const has = await db.query('SELECT 1 FROM policy_versions WHERE policy_id = $1 LIMIT 1', [r.policy_id]);
  if (has.rowCount) return;
  const v = await db.query<{ id: string }>(
    `INSERT INTO policy_versions (organization_id, policy_id, version_number, content_markdown, status, change_summary, created_by)
     VALUES ($1, $2, '1.0', $3, 'DRAFT', $4, $5) RETURNING id`,
    [
      r.organization_id,
      r.policy_id,
      markdown,
      `Gerado com IA (${model}) a partir do template; requer revisão humana`,
      r.requested_by,
    ],
  );
  await db.query('UPDATE ai_requests SET applied_version_id = $2 WHERE id = $1', [r.id, v.rows[0]!.id]);
  if (r.requested_by) {
    const p = await db.query<{ code: string; title: string }>(
      'SELECT code, title FROM policies WHERE id = $1',
      [r.policy_id],
    );
    await db.query(
      `INSERT INTO notifications (user_id, organization_id, category, title, link)
       VALUES ($1, $2, 'REPORT_READY', left($3, 255), $4)`,
      [
        r.requested_by,
        r.organization_id,
        `Rascunho gerado com IA: ${p.rows[0]?.code ?? ''} ${p.rows[0]?.title ?? ''}`.trim(),
        `/policies?id=${r.policy_id}`,
      ],
    );
  }
}

/** Pedidos QUEUED que ficaram presos em RUNNING (worker reiniciado a meio) voltam à fila. */
export async function requeueStaleAi(db: ClientBase): Promise<number> {
  const { rowCount } = await db.query(
    `UPDATE ai_requests SET status = 'QUEUED', started_at = NULL
      WHERE status = 'RUNNING' AND started_at < now() - interval '10 minutes'`,
  );
  return rowCount ?? 0;
}

/** Retenção: o conteúdo (prompt, resposta, raciocínio) dos logs de IA é apagado ao fim de 12 meses; os custos ficam. */
export async function purgeAiLogContent(db: ClientBase): Promise<number> {
  const { rowCount } = await db.query(
    `UPDATE ai_call_logs SET request_messages = NULL, response_text = NULL, reasoning_text = NULL
      WHERE created_at < now() - interval '12 months'
        AND (request_messages IS NOT NULL OR response_text IS NOT NULL OR reasoning_text IS NOT NULL)`,
  );
  return rowCount ?? 0;
}

/** Processa a fila de pedidos de IA (análise e geração de políticas). As chamadas ao LLM só correm aqui. */
export async function processAiRequests(
  db: ClientBase,
  fetchImpl?: typeof fetch,
): Promise<{ completed: number; failed: number }> {
  await requeueStaleAi(db);
  await purgeAiLogContent(db).catch((e) => console.error('[worker] retenção dos logs de IA:', e));
  let completed = 0;
  let failed = 0;
  for (;;) {
    const { rows } = await db.query<Req>(
      `UPDATE ai_requests SET status = 'RUNNING', started_at = now()
        WHERE id = (SELECT id FROM ai_requests WHERE status = 'QUEUED' ORDER BY created_at
                     FOR UPDATE SKIP LOCKED LIMIT 1)
        RETURNING id, organization_id, kind, policy_id, policy_version_id, template_id, auto_apply, requested_by, input`,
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
      const messages = analysis ? buildAnalysisMessages(ctx) : buildDraftMessages(ctx);
      const logBase = {
        aiRequestId: r.id,
        kind: r.kind,
        organizationId: r.organization_id,
        policyCode: ctx.policy.code,
        templateCode: r.template_id
          ? ((
              await db.query<{ code: string }>('SELECT code FROM policy_templates WHERE id = $1', [
                r.template_id,
              ])
            ).rows[0]?.code ?? null)
          : null,
        requestedBy: r.requested_by,
        settings,
        messages,
      };
      let res: ChatResult;
      try {
        res = await chat({
          apiKey,
          settings,
          messages,
          json: analysis,
          referer: loadConfig().APP_ORIGIN,
          fetchImpl,
        });
      } catch (err) {
        await logAiCall(db, {
          ...logBase,
          error: {
            message: err instanceof Error ? err.message : String(err),
            status: err instanceof OpenRouterError ? err.status : undefined,
            latencyMs: err instanceof OpenRouterError ? err.latencyMs : undefined,
          },
        }).catch((e) => console.error('[worker] falha ao registar a chamada de IA:', e));
        throw err;
      }
      await logAiCall(db, { ...logBase, result: res }).catch((e) =>
        console.error('[worker] falha ao registar a chamada de IA:', e),
      );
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
      if (r.auto_apply && !analysis) await applyDraft(db, r, markdown, res.model);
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
