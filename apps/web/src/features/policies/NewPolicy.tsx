import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookText, FilePlus2, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input, Select } from '../../components/ui/input';
import { ErrorText, Spinner } from '../../components/ui/misc';
import { uploadForm } from '../../lib/api';
import { orgApi } from '../../lib/org-api';

type Scope = 'MANDATORY_GROUP' | 'RECOMMENDED_GROUP' | 'LOCAL';
export type NewMode = 'choose' | 'template' | 'upload' | 'blank';

const SCOPE_LABEL: Record<Scope, string> = {
  LOCAL: 'Local',
  RECOMMENDED_GROUP: 'Grupo (recomendada)',
  MANDATORY_GROUP: 'Grupo (obrigatória)',
};

interface TemplateRow {
  id: string;
  code: string;
  domain: string;
  name: string;
  scopeDescription: string;
  coveredControls: string[];
  suggestedScope: Scope;
  policyId: string | null;
}

/** Primeiro passo de «Nova política»: a partir de um template, de um ficheiro ou em branco. */
export function NewPolicyChooser({ onPick, onClose }: { onPick: (m: NewMode) => void; onClose: () => void }) {
  const options = [
    {
      mode: 'template' as const,
      icon: BookText,
      title: 'A partir de um template',
      text: 'Escolha uma das políticas do catálogo; a IA gera o rascunho adaptado à entidade.',
    },
    {
      mode: 'upload' as const,
      icon: Upload,
      title: 'Carregar um ficheiro',
      text: 'Importe uma política já escrita (Markdown, Word ou PDF) como rascunho.',
    },
    { mode: 'blank' as const, icon: FilePlus2, title: 'Em branco', text: 'Escreva a política de raiz.' },
  ];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Nova política" description="Como quer criar a política?">
        <div className="space-y-2">
          {options.map((o) => (
            <button
              key={o.mode}
              type="button"
              onClick={() => onPick(o.mode)}
              className="flex w-full items-start gap-3 rounded-md border border-border p-3 text-left hover:border-primary hover:bg-muted/40"
            >
              <o.icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
              <span>
                <span className="block text-sm font-medium text-fg">{o.title}</span>
                <span className="block text-xs text-fg-secondary">{o.text}</span>
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Lista de templates por domínio; cria a política e, opcionalmente, pede à IA o rascunho adaptado à entidade. */
export function TemplateDialog({
  orgId,
  groupAuthor,
  onClose,
  onCreated,
}: {
  orgId: string;
  groupAuthor: boolean;
  onClose: () => void;
  onCreated: (policyId: string) => void;
}) {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ['policy-templates', orgId],
    queryFn: () => orgApi<TemplateRow[]>(`/organizations/${orgId}/policy-templates`),
  });
  const ai = useQuery({
    queryKey: ['ai-status', orgId],
    queryFn: () => orgApi<{ enabled: boolean }>(`/organizations/${orgId}/ai/status`),
  });
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<TemplateRow | null>(null);
  const [code, setCode] = useState('');
  const [scope, setScope] = useState<Scope>('LOCAL');
  const [generate, setGenerate] = useState(true);
  const [instructions, setInstructions] = useState('');

  const groups = useMemo(() => {
    const term = q.trim().toLowerCase();
    const rows = (list.data ?? []).filter(
      (t) =>
        !term ||
        t.name.toLowerCase().includes(term) ||
        t.code.toLowerCase().includes(term) ||
        t.domain.toLowerCase().includes(term),
    );
    const m = new Map<string, TemplateRow[]>();
    for (const r of rows) m.set(r.domain, [...(m.get(r.domain) ?? []), r]);
    return [...m.entries()];
  }, [list.data, q]);

  const pick = (t: TemplateRow) => {
    setSel(t);
    setCode(t.code);
    setScope(groupAuthor ? t.suggestedScope : 'LOCAL');
  };
  const create = useMutation({
    mutationFn: () =>
      orgApi<{ policyId: string }>(`/organizations/${orgId}/policies/from-template`, {
        method: 'POST',
        body: {
          templateId: sel!.id,
          code,
          scope,
          generate: generate && !!ai.data?.enabled,
          instructions: instructions || undefined,
        },
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['policies', orgId] });
      onClose();
      onCreated(r.policyId);
    },
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Nova política a partir de um template" className="w-[min(94vw,50rem)]">
        <div className="space-y-4">
          <Input
            aria-label="Pesquisar templates"
            placeholder="Pesquisar template, domínio ou código…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="max-h-72 overflow-y-auto rounded-md border border-border">
            {list.isLoading && <Spinner className="mx-auto my-6 block" />}
            {groups.map(([domain, rows]) => (
              <div key={domain}>
                <div className="sticky top-0 bg-muted px-3 py-1 text-xs font-semibold text-fg-secondary">
                  {domain}
                </div>
                {rows.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => pick(t)}
                    className={`flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-muted/40 ${sel?.id === t.id ? 'bg-primary/10' : ''}`}
                  >
                    <span className="w-14 shrink-0 font-mono text-xs text-fg-muted">{t.code}</span>
                    <span className="flex-1">
                      <span className="font-medium text-fg">{t.name}</span>
                      <span className="block text-xs text-fg-secondary">{t.scopeDescription}</span>
                    </span>
                    {t.policyId && <Badge tone="success">Já criada</Badge>}
                  </button>
                ))}
              </div>
            ))}
          </div>
          {sel && (
            <div className="space-y-3 rounded-md border border-border p-3">
              <div className="text-sm font-medium text-fg">{sel.name}</div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Código da política" htmlFor="tpl-code">
                  <Input
                    id="tpl-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    required
                    minLength={2}
                  />
                </Field>
                <Field label="Âmbito" htmlFor="tpl-scope">
                  <Select
                    id="tpl-scope"
                    value={scope}
                    disabled={!groupAuthor}
                    onChange={(e) => setScope(e.target.value as Scope)}
                  >
                    {(groupAuthor ? (Object.keys(SCOPE_LABEL) as Scope[]) : (['LOCAL'] as Scope[])).map(
                      (s) => (
                        <option key={s} value={s}>
                          {SCOPE_LABEL[s]}
                        </option>
                      ),
                    )}
                  </Select>
                </Field>
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-[var(--color-primary)]"
                  checked={generate && !!ai.data?.enabled}
                  disabled={!ai.data?.enabled}
                  onChange={(e) => setGenerate(e.target.checked)}
                />
                <span>
                  Gerar o rascunho com IA, adaptado ao perfil da entidade
                  {!ai.data?.enabled && (
                    <span className="block text-xs text-fg-muted">
                      A IA não está ativa: a política é criada sem texto.
                    </span>
                  )}
                </span>
              </label>
              {generate && ai.data?.enabled && (
                <Field label="Instruções adicionais (opcional)" htmlFor="tpl-instr">
                  <Input
                    id="tpl-instr"
                    maxLength={4000}
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                  />
                </Field>
              )}
            </div>
          )}
          <ErrorText>{create.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              disabled={!sel || code.trim().length < 2}
              loading={create.isPending}
              onClick={() => create.mutate()}
            >
              Criar política
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Importação de uma política já escrita (MD, DOCX ou PDF) como rascunho da versão 1.0. */
export function UploadDialog({
  orgId,
  groupAuthor,
  onClose,
  onCreated,
}: {
  orgId: string;
  groupAuthor: boolean;
  onClose: () => void;
  onCreated: (policyId: string) => void;
}) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({
    code: '',
    title: '',
    scope: (groupAuthor ? 'MANDATORY_GROUP' : 'LOCAL') as Scope,
    reviewCycleMonths: 12,
  });
  const m = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.set('code', f.code);
      form.set('title', f.title);
      form.set('scope', f.scope);
      form.set('reviewCycleMonths', String(f.reviewCycleMonths));
      form.set('file', file!);
      return uploadForm<{ policyId: string }>(`/organizations/${orgId}/policies/import`, form);
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['policies', orgId] });
      onClose();
      onCreated(r.policyId);
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Carregar política"
        description="Markdown, Word (.docx) ou PDF, até 10 MB. É criada como rascunho; reveja a formatação (os PDF só preservam o texto)."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Ficheiro" htmlFor="up-file">
            <Input
              id="up-file"
              type="file"
              accept=".md,.docx,.pdf"
              required
              onChange={(e) => {
                const x = e.target.files?.[0] ?? null;
                setFile(x);
                if (x && !f.title) setF({ ...f, title: x.name.replace(/\.[^.]+$/, '') });
              }}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Código" htmlFor="up-code">
              <Input
                id="up-code"
                value={f.code}
                onChange={(e) => setF({ ...f, code: e.target.value })}
                required
                minLength={2}
              />
            </Field>
            <Field label="Âmbito" htmlFor="up-scope">
              <Select
                id="up-scope"
                value={f.scope}
                disabled={!groupAuthor}
                onChange={(e) => setF({ ...f, scope: e.target.value as Scope })}
              >
                {(groupAuthor ? (Object.keys(SCOPE_LABEL) as Scope[]) : (['LOCAL'] as Scope[])).map((s) => (
                  <option key={s} value={s}>
                    {SCOPE_LABEL[s]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Título" htmlFor="up-title">
            <Input
              id="up-title"
              value={f.title}
              onChange={(e) => setF({ ...f, title: e.target.value })}
              required
              minLength={3}
            />
          </Field>
          <ErrorText>{m.error?.message}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={m.isPending} disabled={!file}>
              Importar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
