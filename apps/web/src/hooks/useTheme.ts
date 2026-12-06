import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '../lib/api';
import type { MeResponse, UiTheme } from '../lib/types';
import { useMe } from './useMe';

const LOCAL_KEY = 'vciso.theme';

function apply(theme: UiTheme) {
  const dark = theme === 'DARK' || (theme === 'SYSTEM' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

/** Aplica o tema guardado (cache local para evitar o "flash" antes de /me responder). */
export function initTheme() {
  apply((localStorage.getItem(LOCAL_KEY) as UiTheme | null) ?? 'SYSTEM');
}

export function useTheme() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const theme: UiTheme = me?.user.uiTheme ?? (localStorage.getItem(LOCAL_KEY) as UiTheme | null) ?? 'SYSTEM';

  useEffect(() => {
    apply(theme);
    localStorage.setItem(LOCAL_KEY, theme);
    if (theme !== 'SYSTEM') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => apply('SYSTEM');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme]);

  const mutation = useMutation({
    mutationFn: (uiTheme: UiTheme) => api<{ uiTheme: UiTheme }>('/me/preferences', { method: 'PATCH', body: { uiTheme }, tenant: false }),
    onMutate: (uiTheme) => {
      qc.setQueryData<MeResponse>(['me'], (old) => (old ? { ...old, user: { ...old.user, uiTheme } } : old));
    },
  });

  return { theme, setTheme: mutation.mutate };
}
