import * as Popover from '@radix-ui/react-popover';
import { useQueryClient } from '@tanstack/react-query';
import { Boxes, Building, Building2, Check, ChevronsUpDown, Network, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useMe, usePermissions } from '../hooks/useMe';
import { NIS2_LABELS, ORG_TYPE_LABELS, type AccessibleOrg } from '../lib/types';
import { cn } from '../lib/utils';
import { useTenant } from '../stores/session';
import { Badge } from './ui/badge';

export function orgIcon(type: AccessibleOrg['orgType']) {
  if (type === 'HOLDING') return Building2;
  if (type === 'SUB_HOLDING') return Network;
  if (type === 'BUSINESS_UNIT') return Boxes;
  return Building;
}

const depth = (o: AccessibleOrg) => o.path.split('.').length;

/** Seletor hierárquico de entidade (secção 5.3): pesquisa rápida e árvore indentada. */
export function OrgSwitcher() {
  const { data: me } = useMe();
  const activeOrgId = useTenant((s) => s.activeOrgId);
  const setActiveOrg = useTenant((s) => s.setActiveOrg);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  const orgs = me?.organizations ?? [];
  const minDepth = Math.min(...orgs.map(depth));
  const active = orgs.find((o) => o.id === activeOrgId);
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return term ? orgs.filter((o) => o.name.toLowerCase().includes(term)) : orgs;
  }, [orgs, q]);

  if (!orgs.length) return null;
  const ActiveIcon = active ? orgIcon(active.orgType) : Building2;

  return (
    <Popover.Root
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) setQ('');
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          className="flex h-9 max-w-72 min-w-0 items-center gap-2 rounded-md border border-border bg-surface px-2.5 text-sm hover:bg-muted"
          aria-label="Selecionar entidade"
        >
          <ActiveIcon className="size-4 shrink-0 text-primary" aria-hidden />
          <span className="truncate font-medium text-fg">{active?.name ?? 'Selecionar entidade'}</span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-fg-muted" aria-hidden />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="z-50 w-80 overflow-hidden rounded-lg border border-border bg-surface shadow-xl"
        >
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search className="size-4 text-fg-muted" aria-hidden />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Pesquisar entidade…"
              className="h-10 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-muted"
            />
          </div>
          <ul className="max-h-80 overflow-y-auto py-1" role="listbox">
            {filtered.map((o) => {
              const Icon = orgIcon(o.orgType);
              const indent = q ? 0 : depth(o) - minDepth;
              return (
                <li key={o.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={o.id === activeOrgId}
                    onClick={() => {
                      setActiveOrg(o.id);
                      setOpen(false);
                      void qc.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
                    }}
                    className={cn('flex w-full items-center gap-2 py-2 pr-3 text-left text-sm hover:bg-muted', o.id === activeOrgId && 'bg-primary-soft')}
                    style={{ paddingLeft: 12 + indent * 16 }}
                  >
                    <Icon className={cn('size-4 shrink-0', o.orgType === 'HOLDING' ? 'text-primary' : 'text-fg-muted')} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-fg">{o.name}</span>
                      <span className="block text-xs text-fg-muted">
                        {ORG_TYPE_LABELS[o.orgType]}
                        {o.nis2Classification && ` · NIS2: ${NIS2_LABELS[o.nis2Classification]}`}
                      </span>
                    </span>
                    {o.id === activeOrgId && <Check className="size-4 text-primary" aria-hidden />}
                  </button>
                </li>
              );
            })}
            {!filtered.length && <li className="px-3 py-6 text-center text-sm text-fg-muted">Nenhuma entidade encontrada.</li>}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Barra de contexto: vista consolidada de grupo vs. contexto local (secção 5.3). */
export function ContextBadge() {
  const { data: me } = useMe();
  const { data: perms } = usePermissions();
  const activeOrgId = useTenant((s) => s.activeOrgId);
  const orgs = me?.organizations ?? [];
  const active = orgs.find((o) => o.id === activeOrgId);
  if (!active || !perms) return null;

  const subtree = orgs.filter((o) => o.path === active.path || o.path.startsWith(`${active.path}.`));
  if (perms.subtreeRoles.length > 0 && subtree.length > 1) {
    return (
      <Badge tone="primary" className="hidden lg:inline-flex">
        Vista Consolidada de Grupo ({subtree.length} Entidades)
      </Badge>
    );
  }
  return (
    <Badge tone="neutral" className="hidden max-w-80 truncate lg:inline-flex">
      Contexto Local: {active.name}
      {active.nis2Classification && ` [NIS2: ${NIS2_LABELS[active.nis2Classification]}]`}
    </Badge>
  );
}
