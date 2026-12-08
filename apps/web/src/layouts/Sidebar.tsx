import { BookText, Building2, Eye, Sparkles, PanelLeftClose, PanelLeftOpen, ShieldCheck } from 'lucide-react';
import { NavLink } from 'react-router';
import { Tooltip } from '../components/ui/misc';
import { useMe, usePermissions } from '../hooks/useMe';
import type { PermissionsResponse } from '../lib/types';
import { cn } from '../lib/utils';
import { useUi } from '../stores/session';
import { NAV, type NavItem } from './nav';

/** Visibilidade de um item: oculto sem leitura; "só leitura" quando nenhuma ação dá escrita. */
export function itemAccess(
  item: NavItem,
  perms: PermissionsResponse | undefined,
): 'hidden' | 'read' | 'write' {
  if (!item.actions) return 'write';
  if (!perms) return 'hidden';
  const p = item.actions.map((a) => perms.permissions[a]);
  if (p.some((x) => x?.write)) return 'write';
  if (p.some((x) => x?.read)) return 'read';
  return 'hidden';
}

export function Sidebar() {
  const collapsed = useUi((s) => s.sidebarCollapsed);
  const toggle = useUi((s) => s.toggleSidebar);
  const { data: perms } = usePermissions();
  const { data: me } = useMe();
  const hasOrg = !!me?.organizations.length;
  const platformItem: NavItem = {
    label: 'Holdings',
    to: '/platform',
    icon: Building2,
    phase: 2,
    description: 'Administração da plataforma.',
  };

  const aiItem: NavItem = {
    label: 'AI',
    to: '/platform/ai',
    icon: Sparkles,
    phase: 2,
    description: 'Integração com LLM (OpenRouter).',
  };

  const templatesItem: NavItem = {
    label: 'Templates de Políticas',
    to: '/platform/policy-templates',
    icon: BookText,
    phase: 2,
    description: 'Catálogo global de templates de políticas.',
  };

  return (
    <aside
      className={cn(
        'flex h-full shrink-0 flex-col bg-sidebar text-sidebar-fg transition-[width] duration-200',
        collapsed ? 'w-16' : 'w-60',
      )}
      aria-label="Navegação principal"
    >
      <div
        className={cn(
          'flex h-14 items-center gap-2.5 border-b border-white/5',
          collapsed ? 'justify-center' : 'px-4',
        )}
      >
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-indicator">
          <ShieldCheck className="size-4.5 text-white" aria-hidden />
        </div>
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <div className="text-sm font-semibold">vCISO GRC</div>
            <div className="truncate text-[11px] text-sidebar-muted">ISO 27001 · NIS2 · RGPD</div>
          </div>
        )}
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-2 py-4">
        {me?.user.isSuperAdmin && (
          <div>
            {!collapsed && (
              <div className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-sidebar-muted uppercase">
                Plataforma
              </div>
            )}
            <SidebarLink item={platformItem} readOnly={false} collapsed={collapsed} />
            <SidebarLink item={templatesItem} readOnly={false} collapsed={collapsed} />
            <SidebarLink item={aiItem} readOnly={false} collapsed={collapsed} />
          </div>
        )}
        {hasOrg &&
          NAV.map((section) => {
            const items = section.items
              .map((i) => ({ item: i, access: itemAccess(i, perms) }))
              .filter((x) => x.access !== 'hidden');
            if (!items.length) return null;
            return (
              <div key={section.title}>
                {!collapsed && (
                  <div className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-sidebar-muted uppercase">
                    {section.title}
                  </div>
                )}
                <ul className="space-y-0.5">
                  {items.map(({ item, access }) => (
                    <li key={item.to}>
                      <SidebarLink item={item} readOnly={access === 'read'} collapsed={collapsed} />
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
      </nav>

      <button
        type="button"
        onClick={toggle}
        className={cn(
          'flex h-11 items-center gap-2 border-t border-white/5 text-sm text-sidebar-muted hover:text-sidebar-fg',
          collapsed ? 'justify-center' : 'px-5',
        )}
        aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
      >
        {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
        {!collapsed && 'Recolher'}
      </button>
    </aside>
  );
}

function SidebarLink({
  item,
  readOnly,
  collapsed,
}: {
  item: NavItem;
  readOnly: boolean;
  collapsed: boolean;
}) {
  const Icon = item.icon;
  const link = (
    <NavLink
      to={item.to}
      end={item.to === '/' || item.to === '/platform'}
      className={({ isActive }) =>
        cn(
          'relative flex h-9 items-center gap-3 rounded-md text-sm transition-colors',
          collapsed ? 'justify-center' : 'px-3',
          isActive ? 'bg-sidebar-active text-white' : 'text-sidebar-fg/80 hover:bg-white/5 hover:text-white',
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <span
              className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r bg-sidebar-indicator"
              aria-hidden
            />
          )}
          <Icon className="size-4 shrink-0" aria-hidden />
          {!collapsed && (
            <span className="truncate" title={item.label}>
              {item.label}
            </span>
          )}
          {!collapsed && readOnly && (
            <Eye className="ml-auto size-3.5 shrink-0 text-sidebar-muted" aria-label="Só leitura" />
          )}
        </>
      )}
    </NavLink>
  );
  if (!collapsed) return link;
  return (
    <Tooltip side="right" content={readOnly ? `${item.label} (só leitura)` : item.label}>
      {link}
    </Tooltip>
  );
}
