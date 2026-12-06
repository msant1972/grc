import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@radix-ui/react-tooltip';
import { useEffect } from 'react';
import { RouterProvider } from 'react-router';
import { Spinner } from './components/ui/misc';
import { LoginPage } from './features/auth/LoginPage';
import { ApiError, refreshSession } from './lib/api';
import { router } from './router';
import { useSession } from './stores/session';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  const status = useSession((s) => s.status);

  // Arranque: tenta recuperar a sessão a partir do cookie de refresh (o access token não sobrevive a um reload).
  useEffect(() => {
    void refreshSession().then((ok) => {
      if (!ok) useSession.getState().clear();
    });
  }, []);

  // Ao terminar a sessão, limpa os dados em cache de outro utilizador.
  useEffect(() => {
    if (status === 'anonymous') queryClient.clear();
  }, [status]);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        {status === 'checking' && (
          <div className="flex h-full items-center justify-center">
            <Spinner className="size-6" />
          </div>
        )}
        {status === 'anonymous' && <LoginPage />}
        {status === 'authenticated' && <RouterProvider router={router} />}
      </TooltipProvider>
    </QueryClientProvider>
  );
}
