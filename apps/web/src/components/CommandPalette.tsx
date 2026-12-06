import * as D from '@radix-ui/react-dialog';
import { useQueryClient } from '@tanstack/react-query';
import { CornerDownLeft, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMe, usePermissions } from '../hooks/useMe';
import { ORG_TYPE_LABELS } from '../lib/types';
import { cn } from '../lib/utils';
import { ALL_NAV_ITEMS } from '../layouts/nav';
import { itemAccess } from '../layouts/Sidebar';
import { useTenant } from '../stores/session';
import { orgIcon } from './OrgSwitcher';

interface Entry {
  id: string;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

/**
 * Pesquisa global (Cmd+K / Ctrl+K, secção 5.3). Nesta fase salta para ecrãs e entidades;
 * controlos, artigos, riscos e políticas entram no índice quando os módulos existirem.
 */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: perms } = usePermissions();
  const setActiveOrg = useTenant((s) => s.setActiveOrg);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);

  const entries = useMemo<Entry[]>(() => {
    const pages: Entry[] = ALL_NAV_ITEMS.filter((i) => itemAccess(i, perms) !== 'hidden').map((i) => ({
      id: `page:${i.to}`,
      label: i.label,
      hint: 'Ecrã',
      icon: i.icon,
      run: () => navigate(i.to),
    }));
    const orgs: Entry[] = (me?.organizations ?? []).map((o) => ({
      id: `org:${o.id}`,
      label: o.name,
      hint: `Mudar para · ${ORG_TYPE_LABELS[o.orgType]}`,
      icon: orgIcon(o.orgType),
      run: () => {
        setActiveOrg(o.id);
        void qc.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
      },
    }));
    const term = q.trim().toLowerCase();
    const all = [...pages, ...orgs];
    return term ? all.filter((e) => e.label.toLowerCase().includes(term)) : all;
  }, [me, perms, q, navigate, setActiveOrg, qc]);

  useEffect(() => setSel(0), [q, open]);

  const choose = (e: Entry | undefined) => {
    if (!e) return;
    e.run();
    onOpenChange(false);
    setQ('');
  };

  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-slate-950/50" />
        <D.Content className="fixed top-[15vh] left-1/2 z-50 w-[min(92vw,36rem)] -translate-x-1/2 overflow-hidden rounded-lg border border-border bg-surface shadow-2xl">
          <D.Title className="sr-only">Pesquisa global</D.Title>
          <D.Description className="sr-only">Pesquisar ecrãs e entidades</D.Description>
          <div className="flex items-center gap-2 border-b border-border px-4">
            <Search className="size-4 text-fg-muted" aria-hidden />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSel((s) => Math.min(s + 1, entries.length - 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSel((s) => Math.max(s - 1, 0));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  choose(entries[sel]);
                }
              }}
              placeholder="Saltar para um ecrã ou entidade…"
              className="h-12 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-muted"
            />
          </div>
          <ul className="max-h-96 overflow-y-auto p-1.5" role="listbox">
            {entries.map((e, i) => {
              const Icon = e.icon;
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={i === sel}
                    onMouseEnter={() => setSel(i)}
                    onClick={() => choose(e)}
                    className={cn('flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm', i === sel ? 'bg-primary-soft' : 'hover:bg-muted')}
                  >
                    <Icon className="size-4 text-fg-muted" />
                    <span className="flex-1 truncate text-fg">{e.label}</span>
                    <span className="text-xs text-fg-muted">{e.hint}</span>
                    {i === sel && <CornerDownLeft className="size-3.5 text-fg-muted" />}
                  </button>
                </li>
              );
            })}
            {!entries.length && <li className="px-3 py-8 text-center text-sm text-fg-muted">Sem resultados.</li>}
          </ul>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
