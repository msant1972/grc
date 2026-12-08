const BASE_URL = 'https://openrouter.ai/api/v1';

export const REASONING_EFFORTS = ['minimal', 'low', 'medium', 'high'] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

export interface LlmSettings {
  model: string;
  reasoningEnabled: boolean;
  reasoningEffort: ReasoningEffort;
  maxOutputTokens: number;
  temperature: number | null;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatResult {
  content: string;
  model: string;
  promptTokens: number | null;
  completionTokens: number | null;
  costUsd: number | null;
  truncated: boolean;
  provider: string | null;
  reasoning: string | null;
  reasoningTokens: number | null;
  finishReason: string | null;
  latencyMs: number;
  httpStatus: number;
}

export interface ChatOptions {
  apiKey: string;
  settings: LlmSettings;
  messages: ChatMessage[];
  json?: boolean;
  timeoutMs?: number;
  referer?: string;
  fetchImpl?: typeof fetch;
}

export class OpenRouterError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly latencyMs?: number,
  ) {
    super(message);
  }
}

function headers(apiKey: string | null, referer?: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    'HTTP-Referer': referer ?? 'https://grc.graus.pt',
    'X-Title': 'vCISO GRC',
  };
}

function friendly(status: number, detail: string): string {
  if (status === 401 || status === 403) return 'Chave de API do OpenRouter inválida ou sem permissões.';
  if (status === 402) return 'Saldo insuficiente na conta OpenRouter.';
  if (status === 404) return 'Modelo não encontrado ou indisponível no OpenRouter.';
  if (status === 429) return 'Limite de pedidos do OpenRouter excedido. Tente mais tarde.';
  if (status >= 500) return `O OpenRouter ou o fornecedor do modelo falhou (${status}).`;
  return `Pedido recusado pelo OpenRouter (${status}): ${detail.slice(0, 300)}`;
}

/** Corpo do pedido (exportado para os testes). O thinking desligado envia reasoning.enabled=false. */
export function buildBody(o: ChatOptions, withJson: boolean) {
  const s = o.settings;
  return {
    model: s.model,
    messages: o.messages,
    max_tokens: s.maxOutputTokens,
    ...(s.temperature !== null ? { temperature: s.temperature } : {}),
    reasoning: s.reasoningEnabled ? { effort: s.reasoningEffort } : { enabled: false },
    usage: { include: true },
    ...(withJson ? { response_format: { type: 'json_object' } } : {}),
  };
}

/** Chat completion no OpenRouter. Sem estado: a chave e as definições vêm de quem chama. */
export async function chat(o: ChatOptions): Promise<ChatResult> {
  const t0 = Date.now();
  try {
    return await chatOnce(o, t0);
  } catch (err) {
    if (err instanceof OpenRouterError && err.latencyMs === undefined)
      throw new OpenRouterError(err.message, err.status, Date.now() - t0);
    throw err;
  }
}

async function chatOnce(o: ChatOptions, t0: number): Promise<ChatResult> {
  const f = o.fetchImpl ?? fetch;
  const attempt = async (withJson: boolean) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? 300_000);
    try {
      return await f(`${BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: headers(o.apiKey, o.referer),
        body: JSON.stringify(buildBody(o, withJson)),
        signal: ctl.signal,
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError')
        throw new OpenRouterError('O pedido ao LLM excedeu o tempo limite.');
      throw new OpenRouterError(`Falha de ligação ao OpenRouter: ${(err as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
  };

  let res = await attempt(!!o.json);
  // Alguns modelos não suportam response_format: repete sem ele.
  if (res.status === 400 && o.json) res = await attempt(false);
  const text = await res.text();
  if (!res.ok) throw new OpenRouterError(friendly(res.status, text), res.status);

  let data: {
    model?: string;
    error?: { message?: string };
    provider?: string;
    choices?: { message?: { content?: string | null; reasoning?: string | null }; finish_reason?: string }[];
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      cost?: number;
      completion_tokens_details?: { reasoning_tokens?: number };
    };
  };
  try {
    data = JSON.parse(text);
  } catch {
    throw new OpenRouterError('Resposta inválida do OpenRouter.');
  }
  if (data.error) throw new OpenRouterError(data.error.message ?? 'Erro do fornecedor do modelo.');
  const choice = data.choices?.[0];
  const content = choice?.message?.content ?? '';
  if (!content.trim())
    throw new OpenRouterError(
      choice?.finish_reason === 'length'
        ? 'O modelo esgotou o máximo de tokens antes de responder. Aumente o limite ou reduza o esforço.'
        : 'O modelo não devolveu conteúdo.',
    );
  return {
    content,
    model: data.model ?? o.settings.model,
    promptTokens: data.usage?.prompt_tokens ?? null,
    completionTokens: data.usage?.completion_tokens ?? null,
    costUsd: data.usage?.cost ?? null,
    truncated: choice?.finish_reason === 'length',
    provider: data.provider ?? null,
    reasoning: choice?.message?.reasoning?.trim() ? choice.message.reasoning : null,
    reasoningTokens: data.usage?.completion_tokens_details?.reasoning_tokens ?? null,
    finishReason: choice?.finish_reason ?? null,
    latencyMs: Date.now() - t0,
    httpStatus: res.status,
  };
}

export interface ModelInfo {
  id: string;
  name: string;
  contextLength: number | null;
  promptPerMillion: number | null;
  completionPerMillion: number | null;
  supportsReasoning: boolean;
}

/** Lista pública de modelos (não precisa de chave). */
export async function listModels(fetchImpl: typeof fetch = fetch): Promise<ModelInfo[]> {
  const res = await fetchImpl(`${BASE_URL}/models`, { headers: headers(null) });
  if (!res.ok) throw new OpenRouterError(friendly(res.status, ''), res.status);
  const data = (await res.json()) as {
    data?: {
      id: string;
      name?: string;
      context_length?: number;
      pricing?: { prompt?: string; completion?: string };
      supported_parameters?: string[];
    }[];
  };
  const perM = (v?: string) => (v !== undefined && Number.isFinite(Number(v)) ? Number(v) * 1_000_000 : null);
  return (data.data ?? [])
    .map((m) => ({
      id: m.id,
      name: m.name ?? m.id,
      contextLength: m.context_length ?? null,
      promptPerMillion: perM(m.pricing?.prompt),
      completionPerMillion: perM(m.pricing?.completion),
      supportsReasoning: !!m.supported_parameters?.includes('reasoning'),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}
