import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { platformAiSettings } from '../../db/generated/schema';
import { AI_KEY_AAD } from '../../jobs/ai-requests';
import { MfaCrypto } from '../auth/mfa-crypto';
import type { UpdateAiSettingsSchema } from './ai.schemas';
import {
  chat,
  listModels,
  OpenRouterError,
  type ChatMessage,
  type ChatResult,
  type LlmSettings,
  type ModelInfo,
} from './openrouter';

export const AI_CRYPTO = Symbol('AI_CRYPTO');
export const AI_FETCH = Symbol('AI_FETCH');

/** Configuração global do LLM (OpenRouter). A chave nunca sai daqui em claro. */
@Injectable()
export class AiSettingsService {
  private models: { at: number; list: ModelInfo[] } | null = null;

  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    @Inject(AI_CRYPTO) private readonly crypto: MfaCrypto,
    @Inject(AI_FETCH) private readonly fetchImpl: typeof fetch,
  ) {}

  private async row() {
    const [r] = await this.ctx.db.select().from(platformAiSettings).where(eq(platformAiSettings.id, 1));
    return r!;
  }

  private view(r: typeof platformAiSettings.$inferSelect) {
    return {
      enabled: r.enabled,
      hasKey: !!r.apiKeyEnc,
      apiKeyLast4: r.apiKeyLast4,
      model: r.model,
      reasoningEnabled: r.reasoningEnabled,
      reasoningEffort: r.reasoningEffort,
      maxOutputTokens: r.maxOutputTokens,
      temperature: r.temperature === null ? null : Number(r.temperature),
      updatedAt: r.updatedAt,
    };
  }

  async get() {
    return this.view(await this.row());
  }

  async update(input: z.infer<typeof UpdateAiSettingsSchema>) {
    const before = await this.row();
    const patch: Partial<typeof platformAiSettings.$inferInsert> = {
      updatedBy: this.ctx.user.id,
      updatedAt: new Date().toISOString(),
    };
    if (input.enabled !== undefined) patch.enabled = input.enabled;
    if (input.model !== undefined) patch.model = input.model;
    if (input.reasoningEnabled !== undefined) patch.reasoningEnabled = input.reasoningEnabled;
    if (input.reasoningEffort !== undefined) patch.reasoningEffort = input.reasoningEffort;
    if (input.maxOutputTokens !== undefined) patch.maxOutputTokens = input.maxOutputTokens;
    if (input.temperature !== undefined)
      patch.temperature = input.temperature === null ? null : String(input.temperature);
    if (input.apiKey === null) {
      patch.apiKeyEnc = null;
      patch.apiKeyLast4 = null;
    } else if (input.apiKey !== undefined) {
      patch.apiKeyEnc = this.crypto.encrypt(input.apiKey, AI_KEY_AAD);
      patch.apiKeyLast4 = input.apiKey.slice(-4);
    }
    const hasKey = patch.apiKeyEnc !== undefined ? !!patch.apiKeyEnc : !!before.apiKeyEnc;
    const model = patch.model ?? before.model;
    const enabled = patch.enabled ?? before.enabled;
    if (enabled && (!hasKey || !model))
      throw new BadRequestException('Para ativar a IA é preciso indicar a chave de API e o modelo.');
    if (!hasKey && patch.enabled === undefined) patch.enabled = false;
    const [after] = await this.ctx.db
      .update(platformAiSettings)
      .set(patch)
      .where(eq(platformAiSettings.id, 1))
      .returning();
    await this.audit.record({
      action: 'AI_SETTINGS_UPDATE',
      entityType: 'platform_ai_settings',
      entityId: '1',
      before: { ...this.view(before) },
      after: { ...this.view(after!), apiKeyChanged: input.apiKey !== undefined },
    });
    return this.view(after!);
  }

  /** Lista de modelos do OpenRouter, com cache de 1 hora. */
  async listModels(): Promise<ModelInfo[]> {
    if (this.models && Date.now() - this.models.at < 3_600_000) return this.models.list;
    try {
      const list = await listModels(this.fetchImpl);
      this.models = { at: Date.now(), list };
      return list;
    } catch (err) {
      throw new ConflictException(err instanceof Error ? err.message : 'Não foi possível obter os modelos');
    }
  }

  private async writeLog(
    settings: LlmSettings,
    messages: ChatMessage[],
    res?: ChatResult,
    err?: OpenRouterError,
  ) {
    const e = {
      settings,
      messages,
      kind: 'TEST' as const,
      aiRequestId: null,
      organizationId: null,
      policyCode: null,
      templateCode: null,
      requestedBy: this.ctx.user.id,
    };
    await this.ctx.db.execute(sql`
      INSERT INTO ai_call_logs (kind, requested_by, requested_by_email, provider, model_requested, model_used,
        reasoning_enabled, reasoning_effort, prompt_tokens, completion_tokens, reasoning_tokens, cost_usd, latency_ms,
        status, http_status, error, finish_reason, request_messages, response_text, reasoning_text)
      VALUES ('TEST', ${e.requestedBy}, ${this.ctx.user.email}, ${res?.provider ?? null}, ${settings.model},
        ${res?.model ?? null}, ${settings.reasoningEnabled},
        ${settings.reasoningEnabled ? settings.reasoningEffort : null}, ${res?.promptTokens ?? null},
        ${res?.completionTokens ?? null}, ${res?.reasoningTokens ?? null}, ${res?.costUsd ?? null},
        ${res?.latencyMs ?? err?.latencyMs ?? null}, ${res ? 'OK' : 'ERROR'}, ${res?.httpStatus ?? err?.status ?? null},
        ${err?.message.slice(0, 2000) ?? null}, ${res?.finishReason ?? null}, ${JSON.stringify(messages)}::jsonb,
        ${res?.content ?? null}, ${res?.reasoning ?? null})`);
  }

  /** Chamada curta com a configuração guardada (ou o modelo atual) para validar chave e modelo. */
  async test() {
    const r = await this.row();
    if (!r.apiKeyEnc || !r.model)
      throw new BadRequestException('Indique e guarde a chave de API e o modelo antes de testar.');
    const settings: LlmSettings = {
      model: r.model,
      reasoningEnabled: r.reasoningEnabled,
      reasoningEffort: r.reasoningEffort as LlmSettings['reasoningEffort'],
      maxOutputTokens: Math.min(r.maxOutputTokens, 1024),
      temperature: null,
    };
    const messages: ChatMessage[] = [{ role: 'user', content: 'Responde apenas com a palavra OK.' }];
    const t0 = Date.now();
    try {
      const res = await chat({
        apiKey: this.crypto.decrypt(r.apiKeyEnc, AI_KEY_AAD),
        settings,
        messages,
        timeoutMs: 30_000,
        fetchImpl: this.fetchImpl,
      });
      await this.writeLog(settings, messages, res);
      await this.audit.record({
        action: 'AI_SETTINGS_TEST',
        entityType: 'platform_ai_settings',
        entityId: '1',
      });
      return {
        ok: true,
        model: res.model,
        latencyMs: Date.now() - t0,
        promptTokens: res.promptTokens,
        completionTokens: res.completionTokens,
        reply: res.content.slice(0, 200),
      };
    } catch (err) {
      if (err instanceof OpenRouterError) await this.writeLog(settings, messages, undefined, err);
      if (err instanceof OpenRouterError)
        return { ok: false, error: err.message, latencyMs: Date.now() - t0 };
      throw err;
    }
  }
}
