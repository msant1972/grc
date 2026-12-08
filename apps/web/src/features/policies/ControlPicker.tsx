import { useQueries, useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Input, Select } from '../../components/ui/input';
import { Spinner } from '../../components/ui/misc';
import { api } from '../../lib/api';

interface FrameworkInfo {
  code: string;
  shortName: string;
  name: string;
}
interface Group {
  code: string;
  title: string;
  requirements: { id: string; code: string; title: string }[];
}

/** Seletor de requisitos (controlos do catálogo) por referencial, com pesquisa e resumo da seleção. */
export function ControlPicker({
  selected,
  onChange,
}: {
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const fws = useQuery({
    queryKey: ['fw-catalog'],
    queryFn: () => api<FrameworkInfo[]>('/frameworks', { tenant: false }),
    staleTime: 10 * 60_000,
  });
  const lists = useQueries({
    queries: (fws.data ?? []).map((f) => ({
      queryKey: ['fw-controls', f.code],
      queryFn: () => api<Group[]>(`/frameworks/${f.code}/controls`, { tenant: false }),
      staleTime: 10 * 60_000,
    })),
  });
  const [active, setActive] = useState('');
  const [q, setQ] = useState('');

  const index = useMemo(() => {
    const m = new Map<string, { fw: string; code: string; title: string }>();
    (fws.data ?? []).forEach((f, i) => {
      for (const g of lists[i]?.data ?? [])
        for (const r of g.requirements) m.set(r.id, { fw: f.shortName, code: r.code, title: r.title });
    });
    return m;
  }, [fws.data, lists]);

  const current = active || fws.data?.[0]?.code || '';
  const idx = (fws.data ?? []).findIndex((f) => f.code === current);
  const groups = lists[idx]?.data ?? [];
  const term = q.trim().toLowerCase();
  const sel = new Set(selected);
  const toggle = (id: string) => onChange(sel.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  const byFw = new Map<string, { id: string; code: string }[]>();
  for (const id of selected) {
    const c = index.get(id);
    if (!c) continue;
    byFw.set(c.fw, [...(byFw.get(c.fw) ?? []), { id, code: c.code }]);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5" aria-label="Controlos selecionados">
        {selected.length === 0 && <span className="text-xs text-fg-muted">Nenhum controlo selecionado.</span>}
        {[...byFw.entries()].map(([fw, items]) => (
          <div
            key={fw}
            className="flex flex-wrap items-center gap-1 rounded-md bg-muted/60 px-2 py-1 text-xs"
          >
            <strong>{fw}</strong>
            {items.map((i) => (
              <button
                key={i.id}
                type="button"
                onClick={() => toggle(i.id)}
                className="inline-flex items-center gap-0.5 rounded bg-surface px-1.5 py-0.5 font-mono hover:bg-danger-soft"
                title="Remover"
              >
                {i.code} <X className="size-3" aria-hidden />
              </button>
            ))}
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        <Select
          aria-label="Referencial"
          value={current}
          onChange={(e) => setActive(e.target.value)}
          className="max-w-56"
        >
          {(fws.data ?? []).map((f) => (
            <option key={f.code} value={f.code}>
              {f.shortName}
            </option>
          ))}
        </Select>
        <Input
          aria-label="Pesquisar controlos"
          placeholder="Pesquisar código ou título…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <div className="max-h-64 overflow-y-auto rounded-md border border-border">
        {(fws.isLoading || lists[idx]?.isLoading) && <Spinner className="mx-auto my-6 block" />}
        {groups.map((g) => {
          const reqs = g.requirements.filter(
            (r) => !term || r.code.toLowerCase().includes(term) || r.title.toLowerCase().includes(term),
          );
          if (!reqs.length) return null;
          return (
            <div key={g.code}>
              <div className="sticky top-0 bg-muted px-3 py-1 text-xs font-semibold text-fg-secondary">
                {g.code} · {g.title}
              </div>
              {reqs.map((r) => (
                <label
                  key={r.id}
                  className="flex cursor-pointer items-start gap-2 px-3 py-1.5 text-sm hover:bg-muted/40"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-[var(--color-primary)]"
                    checked={sel.has(r.id)}
                    onChange={() => toggle(r.id)}
                  />
                  <span>
                    <span className="font-mono text-xs">{r.code}</span> {r.title}
                  </span>
                </label>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
