import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { Action, MeResponse, PermissionsResponse } from '../lib/types';
import { useSession, useTenant } from '../stores/session';

export function useMe() {
  const authed = useSession((s) => s.status === 'authenticated');
  return useQuery({
    queryKey: ['me'],
    queryFn: () => api<MeResponse>('/me', { tenant: false }),
    enabled: authed,
    staleTime: 60_000,
  });
}

/** Papéis e permissões efetivas na organização ativa (GET /me/permissions). */
export function usePermissions() {
  const orgId = useTenant((s) => s.activeOrgId);
  const authed = useSession((s) => s.status === 'authenticated');
  return useQuery({
    queryKey: ['permissions', orgId],
    queryFn: () => api<PermissionsResponse>('/me/permissions'),
    enabled: authed && !!orgId,
    staleTime: 60_000,
  });
}

/** Hook de permissões para a UI: oculta o que o papel não vê e assinala o que é só leitura. */
export function usePermission(action: Action | undefined) {
  const { data } = usePermissions();
  if (!action) return { read: true, write: true, loading: false };
  const p = data?.permissions[action];
  return { read: !!p?.read, write: !!p?.write, loading: !data };
}

/** Organização ativa resolvida a partir da lista de organizações acessíveis. */
export function useActiveOrg() {
  const { data: me } = useMe();
  const activeOrgId = useTenant((s) => s.activeOrgId);
  return me?.organizations.find((o) => o.id === activeOrgId);
}
