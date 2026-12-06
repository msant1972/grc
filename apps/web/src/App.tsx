import { useEffect, useState } from 'react';

/** Página provisória: o shell da aplicação (Topbar, OrgSwitcher, Sidebar) chega na Fase 2. */
export function App() {
  const [apiStatus, setApiStatus] = useState('a verificar…');

  useEffect(() => {
    fetch('/api/v1/health')
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((b: { status: string }) => setApiStatus(b.status))
      .catch(() => setApiStatus('indisponível'));
  }, []);

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 32 }}>
      <h1>Plataforma GRC &amp; vCISO</h1>
      <p>Fase 1 — base de dados, multi-tenancy, RBAC e autenticação.</p>
      <p>
        Estado da API: <strong>{apiStatus}</strong>
      </p>
    </main>
  );
}
