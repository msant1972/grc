import * as Popover from '@radix-ui/react-popover';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useMe } from '../hooks/useMe';
import { api } from '../lib/api';
import { cn } from '../lib/utils';
import { useSession, useTenant } from '../stores/session';

interface Notification {
  id: string;
  category: string;
  title: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
  organizationId: string | null;
}

const CATEGORY_LABELS: Record<string, string> = {
  REPORT_READY: 'Relatório',
  SECURITY: 'Segurança',
  INCIDENT: 'Incidente',
  DEADLINE: 'Prazo',
  APPROVAL: 'Aprovação',
  EVIDENCE_EXPIRY: 'Evidência',
  ASSIGNMENT: 'Atribuição',
};

const ago = (iso: string) => {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (m < 1) return 'agora';
  if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `há ${h} h`;
  return new Date(iso).toLocaleDateString('pt-PT');
};

/** Sino de notificações (in-app): relatórios prontos, alertas de segurança, prazos. */
export function NotificationsBell() {
  const authed = useSession((s) => s.status === 'authenticated');
  const { data: me } = useMe();
  const setActiveOrg = useTenant((s) => s.setActiveOrg);
  const activeOrgId = useTenant((s) => s.activeOrgId);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{ unread: number; items: Notification[] }>('/me/notifications', { tenant: false }),
    enabled: authed,
    refetchInterval: 60_000,
  });
  const read = useMutation({
    mutationFn: (id: string) => api(`/me/notifications/${id}/read`, { method: 'PATCH', tenant: false }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const readAll = useMutation({
    mutationFn: () => api('/me/notifications/read-all', { method: 'PATCH', tenant: false }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const unread = q.data?.unread ?? 0;
  const orgName = (id: string | null) => me?.organizations.find((o) => o.id === id)?.name;

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="relative flex size-9 items-center justify-center rounded-md text-fg-secondary hover:bg-muted hover:text-fg"
          aria-label={unread ? `Notificações (${unread} por ler)` : 'Notificações'}
        >
          <Bell className="size-4.5" />
          {unread > 0 && (
            <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-critical px-1 text-[10px] font-semibold text-white">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          className="z-50 w-96 rounded-lg border border-border bg-surface shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <span className="text-sm font-semibold text-fg">Notificações</span>
            {unread > 0 && (
              <button
                type="button"
                className="flex items-center gap-1 text-xs text-primary hover:underline"
                onClick={() => readAll.mutate()}
              >
                <CheckCheck className="size-3.5" /> Marcar todas como lidas
              </button>
            )}
          </div>
          <ul className="max-h-96 divide-y divide-border overflow-y-auto">
            {q.data?.items.map((n) => (
              <li key={n.id}>
                <Popover.Close asChild>
                  <button
                    type="button"
                    className={cn(
                      'flex w-full gap-3 px-4 py-2.5 text-left hover:bg-muted',
                      !n.readAt && 'bg-primary-soft/60',
                    )}
                    onClick={() => {
                      if (!n.readAt) read.mutate(n.id);
                      if (
                        n.organizationId &&
                        n.organizationId !== activeOrgId &&
                        me?.organizations.some((o) => o.id === n.organizationId)
                      )
                        setActiveOrg(n.organizationId);
                      if (n.link) void navigate(n.link);
                    }}
                  >
                    <span
                      className={cn(
                        'mt-1.5 size-2 shrink-0 rounded-full',
                        n.readAt ? 'bg-transparent' : 'bg-primary',
                      )}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm text-fg">{n.title}</span>
                      <span className="block text-xs text-fg-muted">
                        {CATEGORY_LABELS[n.category] ?? n.category}
                        {orgName(n.organizationId) && ` · ${orgName(n.organizationId)}`} · {ago(n.createdAt)}
                      </span>
                    </span>
                  </button>
                </Popover.Close>
              </li>
            ))}
            {!q.data?.items.length && (
              <li className="px-4 py-8 text-center text-sm text-fg-muted">Sem notificações.</li>
            )}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
