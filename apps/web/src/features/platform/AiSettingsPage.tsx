import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Sparkles, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Field, Input, Select } from '../../components/ui/input';
import { ErrorText, Spinner } from '../../components/ui/misc';
import { api } from '../../lib/api';
import { Tabs } from '../../components/ui/tabs';
import { PageHeader } from '../placeholder/ComingSoon';
import { AiCostsTab } from './AiCostsTab';
import { AiLogsTab } from './AiLogsTab';

interface AiSettings {
  enabled: boolean;
  hasKey: boolean;
  apiKeyLast4: string | null;
  model: string | null;
  reasoningEnabled: boolean;
  reasoningEffort: 'minimal' | 'low' | 'medium' | 'high';
  maxOutputTokens: number;
  temperature: number | null;
}
interface ModelInfo {
  id: string;
  name: string;
  contextLength: number | null;
  promptPerMillion: number | null;
  completionPerMillion: number | null;
  supportsReasoning: boolean;
}
type TestResult =
  | {
      ok: true;
      model: string;
      latencyMs: number;
      promptTokens: number | null;
      completionTokens: number | null;
    }
  | { ok: false; error: string };

const EFFORTS = [
  ['minimal', 'Mínimo'],
  ['low', 'Baixo'],
  ['medium', 'Médio'],
  ['high', 'Alto'],
] as const;

const usd = (v: number | null) => (v === null ? '—' : `$${v < 1 ? v.toFixed(2) : v.toFixed(1)}`);

/** Plataforma → AI: ligação a um LLM através do OpenRouter (análise e geração de políticas). */
function AiConfigTab() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['platform-ai'],
    queryFn: () => api<AiSettings>('/platform/ai', { tenant: false }),
  });
  const models = useQuery({
    queryKey: ['platform-ai-models'],
    queryFn: () => api<ModelInfo[]>('/platform/ai/models', { tenant: false }),
    staleTime: 3_600_000,
    retry: false,
  });
  const [f, setF] = useState<AiSettings | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [filter, setFilter] = useState('');
  const [test, setTest] = useState<TestResult | null>(null);
  useEffect(() => {
    if (q.data) setF(q.data);
  }, [q.data]);

  const model = useMemo(() => models.data?.find((m) => m.id === f?.model), [models.data, f?.model]);
  const shown = useMemo(() => {
    const t = filter.trim().toLowerCase();
    const all = models.data ?? [];
    const list = t
      ? all.filter((m) => m.id.toLowerCase().includes(t) || m.name.toLowerCase().includes(t))
      : all;
    return list.slice(0, 200);
  }, [models.data, filter]);

  const save = useMutation({
    mutationFn: (extra: { apiKey?: string | null } = {}) =>
      api<AiSettings>('/platform/ai', {
        method: 'PUT',
        tenant: false,
        body: {
          enabled: f!.enabled,
          model: f!.model ?? undefined,
          reasoningEnabled: f!.reasoningEnabled,
          reasoningEffort: f!.reasoningEffort,
          maxOutputTokens: f!.maxOutputTokens,
          temperature: f!.temperature,
          ...extra,
        },
      }),
    onSuccess: (data) => {
      setApiKey('');
      setTest(null);
      qc.setQueryData(['platform-ai'], data);
      setF(data);
    },
  });
  const run = useMutation({
    mutationFn: () => api<TestResult>('/platform/ai/test', { method: 'POST', tenant: false }),
    onSuccess: setTest,
  });

  const reasoningUnsupported = !!model && !model.supportsReasoning;
  return (
    <div className="space-y-6">
      {q.isLoading && <Spinner className="mx-auto my-10 block" />}
      <ErrorText>{q.error?.message}</ErrorText>
      {f && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="size-4 text-primary" aria-hidden /> OpenRouter
              <Badge tone={q.data?.enabled ? 'success' : 'neutral'}>
                {q.data?.enabled ? 'Ativo' : 'Inativo'}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardBody>
            <form
              className="max-w-2xl space-y-5"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate(apiKey ? { apiKey } : {});
              }}
            >
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--color-primary)]"
                  checked={f.enabled}
                  onChange={(e) => setF({ ...f, enabled: e.target.checked })}
                />
                Ativar a IA (disponível para todas as entidades)
              </label>

              <Field
                label="API Key do OpenRouter"
                htmlFor="ai-key"
                hint={
                  f.hasKey
                    ? `Chave guardada (cifrada), termina em ${f.apiKeyLast4}. Deixe em branco para a manter.`
                    : 'Crie a chave em openrouter.ai/keys. É guardada cifrada e nunca é mostrada.'
                }
              >
                <div className="flex gap-2">
                  <Input
                    id="ai-key"
                    type="password"
                    autoComplete="off"
                    placeholder={f.hasKey ? `•••• •••• ${f.apiKeyLast4}` : 'sk-or-v1-…'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                  />
                  {f.hasKey && (
                    <Button
                      type="button"
                      variant="secondary"
                      loading={save.isPending}
                      onClick={() => {
                        if (window.confirm('Remover a chave de API? A IA ficará desativada.'))
                          save.mutate({ apiKey: null });
                      }}
                    >
                      <Trash2 /> Remover
                    </Button>
                  )}
                </div>
              </Field>

              <Field
                label="Modelo"
                htmlFor="ai-model"
                hint={
                  models.isError
                    ? 'Não foi possível obter a lista do OpenRouter; escreva o identificador do modelo.'
                    : model
                      ? `${model.name} · contexto ${model.contextLength?.toLocaleString('pt-PT') ?? '—'} · ${usd(model.promptPerMillion)} / ${usd(model.completionPerMillion)} por milhão de tokens (entrada / saída)${model.supportsReasoning ? ' · suporta raciocínio' : ''}`
                      : 'Identificador no formato fornecedor/modelo.'
                }
              >
                <div className="space-y-2">
                  <Input
                    aria-label="Pesquisar modelos"
                    placeholder="Pesquisar (ex.: claude, gpt, gemini)…"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                  <Select
                    id="ai-model"
                    value={f.model ?? ''}
                    onChange={(e) => setF({ ...f, model: e.target.value || null })}
                  >
                    <option value="">— escolher —</option>
                    {f.model && !shown.some((m) => m.id === f.model) && (
                      <option value={f.model}>{f.model}</option>
                    )}
                    {shown.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id}
                        {m.supportsReasoning ? ' ⚙' : ''}
                      </option>
                    ))}
                  </Select>
                  {models.isError && (
                    <Input
                      aria-label="Identificador do modelo"
                      placeholder="anthropic/claude-sonnet-4.5"
                      value={f.model ?? ''}
                      onChange={(e) => setF({ ...f, model: e.target.value || null })}
                    />
                  )}
                </div>
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Thinking (raciocínio)"
                  htmlFor="ai-think"
                  hint={reasoningUnsupported ? 'Este modelo não declara suporte para raciocínio.' : undefined}
                >
                  <Select
                    id="ai-think"
                    value={f.reasoningEnabled ? 'on' : 'off'}
                    disabled={reasoningUnsupported}
                    onChange={(e) => setF({ ...f, reasoningEnabled: e.target.value === 'on' })}
                  >
                    <option value="off">Desligado</option>
                    <option value="on">Ligado</option>
                  </Select>
                </Field>
                <Field
                  label="Nível de esforço"
                  htmlFor="ai-effort"
                  hint="Mais esforço = melhor análise, mas mais lento e caro."
                >
                  <Select
                    id="ai-effort"
                    value={f.reasoningEffort}
                    disabled={!f.reasoningEnabled || reasoningUnsupported}
                    onChange={(e) =>
                      setF({ ...f, reasoningEffort: e.target.value as AiSettings['reasoningEffort'] })
                    }
                  >
                    {EFFORTS.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field
                  label="Máximo de tokens de saída"
                  htmlFor="ai-max"
                  hint="Inclui os tokens de raciocínio."
                >
                  <Input
                    id="ai-max"
                    type="number"
                    min={256}
                    max={128000}
                    value={f.maxOutputTokens}
                    onChange={(e) => setF({ ...f, maxOutputTokens: Number(e.target.value) })}
                  />
                </Field>
                <Field label="Temperatura (opcional)" htmlFor="ai-temp">
                  <Input
                    id="ai-temp"
                    type="number"
                    min={0}
                    max={2}
                    step={0.1}
                    value={f.temperature ?? ''}
                    onChange={(e) =>
                      setF({ ...f, temperature: e.target.value === '' ? null : Number(e.target.value) })
                    }
                  />
                </Field>
              </div>

              <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-xs text-fg-secondary">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                <span>
                  O texto das políticas e a lista de requisitos são enviados ao OpenRouter e ao fornecedor do
                  modelo escolhido. Os resultados são sugestões: qualquer texto gerado entra como rascunho e
                  exige revisão e aprovação humanas.
                </span>
              </div>

              <ErrorText>{save.error?.message ?? run.error?.message}</ErrorText>
              {test &&
                (test.ok ? (
                  <p className="flex items-center gap-2 text-sm text-success">
                    <CheckCircle2 className="size-4" aria-hidden /> Ligação OK: {test.model} ·{' '}
                    {test.latencyMs} ms · {test.promptTokens ?? '—'}/{test.completionTokens ?? '—'} tokens
                  </p>
                ) : (
                  <ErrorText>{test.error}</ErrorText>
                ))}
              <div className="flex gap-2">
                <Button type="submit" loading={save.isPending}>
                  Guardar
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  loading={run.isPending}
                  disabled={!q.data?.hasKey || !q.data.model}
                  onClick={() => run.mutate()}
                >
                  Testar ligação
                </Button>
              </div>
              <p className="text-xs text-fg-muted">«Testar ligação» usa a configuração já guardada.</p>
            </form>
          </CardBody>
        </Card>
      )}
    </div>
  );
}

type Tab = 'config' | 'logs' | 'costs';

/** Plataforma → AI: configuração do LLM (OpenRouter), registo das chamadas e resumo de custos. */
export function AiSettingsPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab: Tab = raw === 'logs' || raw === 'costs' ? raw : 'config';
  return (
    <div className="space-y-6">
      <PageHeader
        title="AI"
        subtitle="Ligação a um modelo de linguagem através do OpenRouter, usado para analisar e gerar políticas em todas as entidades."
      />
      <Tabs
        tabs={[
          { id: 'config', label: 'Configuração' },
          { id: 'logs', label: 'IA Logs' },
          { id: 'costs', label: 'Resumo Custos' },
        ]}
        active={tab}
        onChange={(id) => setParams(id === 'config' ? {} : { tab: id })}
      />
      {tab === 'config' && <AiConfigTab />}
      {tab === 'logs' && <AiLogsTab />}
      {tab === 'costs' && <AiCostsTab />}
    </div>
  );
}
