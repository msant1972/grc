import * as Menu from '@radix-ui/react-dropdown-menu';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, Check, LogOut, Monitor, Moon, Search, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CommandPalette } from '../components/CommandPalette';
import { ContextBadge, OrgSwitcher } from '../components/OrgSwitcher';
import { Kbd, Tooltip } from '../components/ui/misc';
import { useMe, usePermissions } from '../hooks/useMe';
import { useTheme } from '../hooks/useTheme';
import { logout } from '../lib/api';
import { ROLE_LABELS, type UiTheme } from '../lib/types';
import { cn } from '../lib/utils';

/** Topbar global fixa de 56px (secção 5.3). */
export function Topbar() {
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface px-4">
      <OrgSwitcher />
      <ContextBadge />
      <div className="flex-1" />
      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        className="hidden h-9 w-64 items-center gap-2 rounded-md border border-border bg-canvas px-3 text-sm text-fg-muted hover:bg-muted md:flex"
      >
        <Search className="size-4" aria-hidden />
        <span className="flex-1 text-left">Pesquisar…</span>
        <Kbd>Ctrl K</Kbd>
      </button>
      <Tooltip content="Notificações — disponíveis com o módulo de reporting (Fase 7)">
        <span>
          <button type="button" disabled className="flex size-9 items-center justify-center rounded-md text-fg-muted opacity-60" aria-label="Notificações">
            <Bell className="size-4.5" />
          </button>
        </span>
      </Tooltip>
      <UserMenu />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </header>
  );
}

const THEMES: { value: UiTheme; label: string; icon: typeof Sun }[] = [
  { value: 'LIGHT', label: 'Claro (executivo)', icon: Sun },
  { value: 'DARK', label: 'Escuro (SOC / sala de crise)', icon: Moon },
  { value: 'SYSTEM', label: 'Seguir o sistema', icon: Monitor },
];

function UserMenu() {
  const { data: me } = useMe();
  const { data: perms } = usePermissions();
  const { theme, setTheme } = useTheme();
  const qc = useQueryClient();
  const user = me?.user;
  const initials = (user?.fullName ?? '?')
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <button type="button" className="flex items-center gap-2 rounded-md py-1 pr-2 pl-1 hover:bg-muted" aria-label="Menu do utilizador">
          <span className="flex size-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-white">{initials}</span>
          <span className="hidden text-left leading-tight xl:block">
            <span className="block text-sm font-medium text-fg">{user?.fullName}</span>
            <span className="block text-xs text-fg-muted">{perms?.roles[0] ? ROLE_LABELS[perms.roles[0]] : user?.isSuperAdmin ? 'Administrador da Plataforma' : ''}</span>
          </span>
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={6} className="z-50 w-72 rounded-lg border border-border bg-surface p-1.5 shadow-xl">
          <div className="px-2.5 py-2">
            <div className="text-sm font-medium text-fg">{user?.fullName}</div>
            <div className="text-xs text-fg-muted">{user?.email}</div>
            {!!perms?.roles.length && (
              <div className="mt-2 flex flex-wrap gap-1">
                {perms.roles.map((r) => (
                  <span key={r} className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-fg-secondary">
                    {ROLE_LABELS[r]}
                  </span>
                ))}
              </div>
            )}
          </div>
          <Menu.Separator className="my-1 h-px bg-border" />
          <Menu.Label className="px-2.5 py-1 text-xs font-medium text-fg-muted">Aparência</Menu.Label>
          {THEMES.map((t) => (
            <Menu.Item
              key={t.value}
              onSelect={() => setTheme(t.value)}
              className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-fg outline-none data-highlighted:bg-muted"
            >
              <t.icon className="size-4 text-fg-muted" />
              <span className="flex-1">{t.label}</span>
              {theme === t.value && <Check className="size-4 text-primary" />}
            </Menu.Item>
          ))}
          <Menu.Separator className="my-1 h-px bg-border" />
          <Menu.Item
            onSelect={() => {
              void logout().then(() => qc.clear());
            }}
            className={cn('flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-critical outline-none data-highlighted:bg-critical-soft')}
          >
            <LogOut className="size-4" />
            Terminar sessão
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
