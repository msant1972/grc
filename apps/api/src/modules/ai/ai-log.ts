import type { ClientBase } from 'pg';
import type { ChatMessage, ChatResult, LlmSettings } from './openrouter';

export interface AiCallLogEntry {
  aiRequestId: string | null;
  kind: 'POLICY_ANALYSIS' | 'POLICY_DRAFT' | 'TEST';
  organizationId: string | null;
  policyCode: string | null;
  templateCode: string | null;
  requestedBy: string | null;
  settings: LlmSettings;
  messages: ChatMessage[];
  result?: ChatResult;
  error?: { message: string; status?: number; latencyMs?: number };
}

export const LOG_COLUMNS = `ai_request_id, kind, organization_id, organization_name, holding_id, holding_name, policy_code,
  template_code, requested_by, requested_by_email, provider, model_requested, model_used, reasoning_enabled,
  reasoning_effort, prompt_tokens, completion_tokens, reasoning_tokens, cost_usd, latency_ms, status, http_status, error,
  finish_reason, request_messages, response_text, reasoning_text`;

/** Regista uma chamada ao LLM (sucesso ou falha). Corre como vciso_system: o nome da empresa e da Holding vêm daqui. */
export async function logAiCall(db: ClientBase, e: AiCallLogEntry): Promise<void> {
  const org = e.organizationId
    ? (
        await db.query<{ name: string; holding_id: string | null; holding_name: string | null }>(
          `SELECT o.name, h.id AS holding_id, h.name AS holding_name
             FROM organizations o LEFT JOIN organizations h ON h.parent_id IS NULL AND o.path <@ h.path
            WHERE o.id = $1`,
          [e.organizationId],
        )
      ).rows[0]
    : undefined;
  const user = e.requestedBy
    ? (await db.query<{ email: string }>('SELECT email FROM users WHERE id = $1', [e.requestedBy])).rows[0]
    : undefined;
  const r = e.result;
  await db.query(
    `INSERT INTO ai_call_logs (${LOG_COLUMNS})
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27)`,
    [
      e.aiRequestId,
      e.kind,
      e.organizationId,
      org?.name ?? null,
      org?.holding_id ?? null,
      org?.holding_name ?? null,
      e.policyCode,
      e.templateCode,
      e.requestedBy,
      user?.email ?? null,
      r?.provider ?? null,
      e.settings.model,
      r?.model ?? null,
      e.settings.reasoningEnabled,
      e.settings.reasoningEnabled ? e.settings.reasoningEffort : null,
      r?.promptTokens ?? null,
      r?.completionTokens ?? null,
      r?.reasoningTokens ?? null,
      r?.costUsd ?? null,
      r?.latencyMs ?? e.error?.latencyMs ?? null,
      r ? 'OK' : 'ERROR',
      r?.httpStatus ?? e.error?.status ?? null,
      e.error?.message.slice(0, 2000) ?? null,
      r?.finishReason ?? null,
      JSON.stringify(e.messages),
      r?.content ?? null,
      r?.reasoning ?? null,
    ],
  );
}
