import { create } from 'zustand';
import type { SessionUser } from '../lib/types';

interface SessionState {
  /** Access token apenas em memória (nunca em localStorage — secção 10). */
  accessToken: string | null;
  user: SessionUser | null;
  /** 'checking' até à primeira tentativa de refresh no arranque. */
  status: 'checking' | 'authenticated' | 'anonymous';
  setSession: (token: string, user?: SessionUser) => void;
  clear: () => void;
}

export const useSession = create<SessionState>((set) => ({
  accessToken: null,
  user: null,
  status: 'checking',
  setSession: (accessToken, user) => set((s) => ({ accessToken, user: user ?? s.user, status: 'authenticated' })),
  clear: () => set({ accessToken: null, user: null, status: 'anonymous' }),
}));

const ORG_KEY = 'vciso.activeOrgId';

interface TenantState {
  /** Organização ativa (não é segredo: guardada para manter o contexto entre visitas). */
  activeOrgId: string | null;
  setActiveOrg: (id: string | null) => void;
}

export const useTenant = create<TenantState>((set) => ({
  activeOrgId: localStorage.getItem(ORG_KEY),
  setActiveOrg: (id) => {
    if (id) localStorage.setItem(ORG_KEY, id);
    else localStorage.removeItem(ORG_KEY);
    set({ activeOrgId: id });
  },
}));

const SIDEBAR_KEY = 'vciso.sidebarCollapsed';

interface UiState {
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
}

export const useUi = create<UiState>((set) => ({
  sidebarCollapsed: localStorage.getItem(SIDEBAR_KEY) === '1',
  toggleSidebar: () =>
    set((s) => {
      localStorage.setItem(SIDEBAR_KEY, s.sidebarCollapsed ? '0' : '1');
      return { sidebarCollapsed: !s.sidebarCollapsed };
    }),
}));
