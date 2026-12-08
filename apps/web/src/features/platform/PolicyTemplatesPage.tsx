import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookText, Pencil, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { Field, Input, Select, Textarea } from '../../components/ui/input';
import { ErrorText, Spinner } from '../../components/ui/misc';
import { api } from '../../lib/api';
import { PageHeader } from '../placeholder/ComingSoon';
import { ControlPicker } from '../policies/ControlPicker';

interface TemplateRow {
  id: string;
  code: string;
  domain: string;
  domainOrder: number;
  name: string;
  scopeDescription: string;
  suggestedScope: Scope;
  isActive: boolean;
  controlCount: number;
}
type Scope = 'MANDATORY_GROUP' | 'RECOMMENDED_GROUP' | 'LOCAL';
interface TemplateFull extends Omit<TemplateRow, 'controlCount'> {
  coveredControls: string[];
  generationPrompt: string;
  reviewCycleMonths: number;
  controls: { id: string }[];
}

const SCOPE_LABEL: Record<Scope, string> = {
  LOCAL: 'Local',
  RECOMMENDED_GROUP: 'Grupo (recomendada)',
  MANDATORY_GROUP: 'Grupo (obrigatória)',
};

/** Plataforma → Templates de Políticas: catálogo global (nome, domínio, âmbito, controlos e prompt de IA). */
export function PolicyTemplatesPage() {
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['policy-templates-admin'],
    queryFn: () => api<TemplateRow[]>('/platform/policy-templates', { tenant: false }),
  });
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Templates de Políticas"
        subtitle="Catálogo global usado para criar políticas nas entidades. Edite o âmbito, os controlos abrangidos e o prompt de IA de cada template."
      />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BookText className="size-4 text-primary" aria-hidden /> {list.data?.length ?? 0} templates
          </CardTitle>
          <div className="relative w-64">
            <Search
              className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-fg-muted"
              aria-hidden
            />
            <Input
              aria-label="Pesquisar templates"
              className="pl-8"
              placeholder="Pesquisar…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </CardHeader>
        <CardBody className="p-0">
          {list.isLoading && <Spinner className="mx-auto my-10 block" />}
          <ErrorText>{list.error?.message}</ErrorText>
          {groups.map(([domain, rows]) => (
            <div key={domain}>
              <div className="border-y border-border bg-muted/50 px-5 py-2 text-xs font-semibold tracking-wide text-fg-secondary uppercase">
                {domain}
              </div>
              <ul>
                {rows.map((t) => (
                  <li
                    key={t.id}
                    className="flex items-center gap-3 border-b border-border px-5 py-2.5 last:border-0"
                  >
                    <span className="w-16 font-mono text-xs text-fg-muted">{t.code}</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-fg">{t.name}</div>
                      <div className="truncate text-xs text-fg-secondary">{t.scopeDescription}</div>
                    </div>
                    <Badge tone="neutral">{t.controlCount} controlos</Badge>
                    {!t.isActive && <Badge tone="warning">Inativo</Badge>}
                    <Button size="sm" variant="ghost" onClick={() => setEditing(t.id)}>
                      <Pencil /> Editar
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </CardBody>
      </Card>
      {editing && <EditDialog id={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function EditDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['policy-template', id],
    queryFn: () => api<TemplateFull>(`/platform/policy-templates/${id}`, { tenant: false }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Editar template de política" className="w-[min(94vw,52rem)]">
        {q.isLoading && <Spinner className="mx-auto my-8 block" />}
        <ErrorText>{q.error?.message}</ErrorText>
        {q.data && (
          <EditForm
            key={q.data.id}
            t={q.data}
            onClose={onClose}
            onSaved={() => {
              void qc.invalidateQueries({ queryKey: ['policy-templates-admin'] });
              void qc.invalidateQueries({ queryKey: ['policy-template', id] });
              onClose();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditForm({ t, onClose, onSaved }: { t: TemplateFull; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    name: t.name,
    domain: t.domain,
    scopeDescription: t.scopeDescription,
    coveredControls: t.coveredControls.join('\n'),
    suggestedScope: t.suggestedScope,
    reviewCycleMonths: t.reviewCycleMonths,
    isActive: t.isActive,
    generationPrompt: t.generationPrompt,
  });
  const [controls, setControls] = useState(t.controls.map((c) => c.id));
  const save = useMutation({
    mutationFn: async () => {
      await api(`/platform/policy-templates/${t.id}`, {
        method: 'PATCH',
        tenant: false,
        body: {
          ...f,
          reviewCycleMonths: Number(f.reviewCycleMonths),
          coveredControls: f.coveredControls
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
        },
      });
      await api(`/platform/policy-templates/${t.id}/controls`, {
        method: 'PUT',
        tenant: false,
        body: { controlIds: controls },
      });
    },
    onSuccess: onSaved,
  });
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome" htmlFor="tp-name">
          <Input
            id="tp-name"
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
            required
            minLength={3}
          />
        </Field>
        <Field label="Domínio" htmlFor="tp-domain">
          <Input
            id="tp-domain"
            value={f.domain}
            onChange={(e) => setF({ ...f, domain: e.target.value })}
            required
            minLength={3}
          />
        </Field>
        <Field label="Âmbito sugerido" htmlFor="tp-scope">
          <Select
            id="tp-scope"
            value={f.suggestedScope}
            onChange={(e) => setF({ ...f, suggestedScope: e.target.value as Scope })}
          >
            {(Object.keys(SCOPE_LABEL) as Scope[]).map((s) => (
              <option key={s} value={s}>
                {SCOPE_LABEL[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Ciclo de revisão (meses)" htmlFor="tp-cycle">
          <Input
            id="tp-cycle"
            type="number"
            min={1}
            max={60}
            value={f.reviewCycleMonths}
            onChange={(e) => setF({ ...f, reviewCycleMonths: Number(e.target.value) })}
          />
        </Field>
      </div>
      <Field label="Descrição do âmbito da política" htmlFor="tp-desc">
        <Textarea
          id="tp-desc"
          rows={3}
          value={f.scopeDescription}
          onChange={(e) => setF({ ...f, scopeDescription: e.target.value })}
          required
          minLength={10}
        />
      </Field>
      <Field label="Pontos a cobrir (um por linha)" htmlFor="tp-cov">
        <Textarea
          id="tp-cov"
          rows={5}
          value={f.coveredControls}
          onChange={(e) => setF({ ...f, coveredControls: e.target.value })}
        />
      </Field>
      <div>
        <div className="mb-1.5 text-sm font-medium text-fg">
          Controlos abrangidos, por referencial ({controls.length})
        </div>
        <ControlPicker selected={controls} onChange={setControls} />
      </div>
      <Field
        label="Prompt de IA"
        htmlFor="tp-prompt"
        hint="Variáveis: {{organizacao}}, {{ficha}} (dados estruturados), {{perfil}} (descrição da entidade), {{requisitos}} (controlos acima) e {{texto_existente}}."
      >
        <Textarea
          id="tp-prompt"
          rows={16}
          className="font-mono text-xs"
          value={f.generationPrompt}
          onChange={(e) => setF({ ...f, generationPrompt: e.target.value })}
          required
          minLength={50}
        />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-[var(--color-primary)]"
          checked={f.isActive}
          onChange={(e) => setF({ ...f, isActive: e.target.checked })}
        />
        Ativo (disponível para as entidades)
      </label>
      <ErrorText>{save.error?.message}</ErrorText>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancelar
        </Button>
        <Button type="submit" loading={save.isPending}>
          Guardar
        </Button>
      </div>
    </form>
  );
}
