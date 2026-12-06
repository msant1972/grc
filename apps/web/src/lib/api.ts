import { useSession, useTenant } from '../stores/session';
import type { SessionUser } from './types';
import { readCookie } from './utils';

const BASE = '/api/v1';
const ORG_IN_URL = /^\/organizations\/[0-9a-f-]{36}(\/|\?|$)/i;

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Envia X-Organization-Id da organização ativa (por omissão: true). */
  tenant?: boolean;
  /** Pedido sem Authorization (login, MFA). */
  anonymous?: boolean;
  /** Um 401 é a resposta final (ex.: código de step-up errado), sem refresh nem repetição. */
  noAuthRetry?: boolean;
}

let refreshing: Promise<boolean> | null = null;

/**
 * Step-up MFA (secção 3.5): ações sensíveis devolvem 401 com code MFA_STEP_UP_REQUIRED. O diálogo global
 * (StepUpDialog) regista aqui o pedido do código; o pedido original é repetido com o novo access token.
 */
type StepUpHandler = () => Promise<boolean>;
let stepUpHandler: StepUpHandler | null = null;
export function setStepUpHandler(h: StepUpHandler | null) {
  stepUpHandler = h;
}

/** URL relativo da API com o token atual, para descarregar ficheiros (CSV, JSON) sem passar pelo parser JSON. */
export async function download(path: string, filename: string): Promise<void> {
  const go = () =>
    fetch(`${BASE}${path}`, {
      headers: { authorization: `Bearer ${useSession.getState().accessToken ?? ''}` },
      credentials: 'same-origin',
    });
  let res = await go();
  if (res.status === 401 && (await refreshSession())) res = await go();
  if (!res.ok) throw new ApiError(res.status, `Erro ${res.status} ao descarregar`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Envio multipart (carregamento de ficheiros); a rota inclui a organização no caminho. */
export async function uploadForm<T>(path: string, form: FormData): Promise<T> {
  const go = () =>
    fetch(`${BASE}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${useSession.getState().accessToken ?? ''}` },
      credentials: 'same-origin',
      body: form,
    });
  let res = await go();
  if (res.status === 401 && (await refreshSession())) res = await go();
  const text = await res.text();
  const body = text ? (JSON.parse(text) as unknown) : undefined;
  if (!res.ok) {
    const b = body as { message?: string | string[] } | undefined;
    const msg = Array.isArray(b?.message) ? b.message.join(', ') : (b?.message ?? `Erro ${res.status}`);
    throw new ApiError(
      res.status,
      res.status === 413 ? 'O ficheiro excede o tamanho máximo (50 MB)' : msg,
      body,
    );
  }
  return body as T;
}

/** Renova o access token a partir do cookie HttpOnly (com CSRF double-submit). Uma só tentativa em voo. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const csrf = readCookie('vciso_csrf');
      if (!csrf) return false;
      const res = await fetch(`${BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'x-csrf-token': csrf },
      });
      if (!res.ok) return false;
      const body = (await res.json()) as { accessToken: string; user: SessionUser };
      useSession.getState().setSession(body.accessToken, body.user);
      return true;
    } catch {
      return false;
    } finally {
      queueMicrotask(() => (refreshing = null));
    }
  })();
  return refreshing;
}

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const doFetch = () => {
    const headers: Record<string, string> = {};
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    const token = useSession.getState().accessToken;
    if (!opts.anonymous && token) headers.authorization = `Bearer ${token}`;
    // Rotas /organizations/:orgId já definem a organização no URL: o cabeçalho seria redundante e, durante a troca
    // de entidade, uma query antiga (URL da entidade anterior) chegaria com o cabeçalho da nova -> 400 no TenantGuard.
    const org = useTenant.getState().activeOrgId;
    if (opts.tenant !== false && org && !ORG_IN_URL.test(path)) headers['x-organization-id'] = org;
    return fetch(`${BASE}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      credentials: 'same-origin',
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  };

  const needsStepUp = async (r: Response) =>
    r.status === 401 &&
    (
      (await r
        .clone()
        .json()
        .catch(() => undefined)) as { code?: string } | undefined
    )?.code === 'MFA_STEP_UP_REQUIRED';

  let res = await doFetch();
  if (res.status === 401 && !opts.anonymous && !opts.noAuthRetry && !(await needsStepUp(res))) {
    if (await refreshSession()) res = await doFetch();
    else useSession.getState().clear();
  }
  // Não é uma sessão expirada: pede o código TOTP e repete (o refresh não renova a verificação MFA).
  if (
    !opts.anonymous &&
    !opts.noAuthRetry &&
    stepUpHandler &&
    (await needsStepUp(res)) &&
    (await stepUpHandler())
  )
    res = await doFetch();
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const body = text ? (JSON.parse(text) as unknown) : undefined;
  if (!res.ok) {
    const b = body as
      { message?: string | string[]; issues?: { path: string; message: string }[] } | undefined;
    const base = Array.isArray(b?.message) ? b.message.join(', ') : (b?.message ?? `Erro ${res.status}`);
    const details = b?.issues?.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join('; ');
    throw new ApiError(res.status, details ? `${base} — ${details}` : base, body);
  }
  return body as T;
}

export async function logout(): Promise<void> {
  const csrf = readCookie('vciso_csrf');
  await fetch(`${BASE}/auth/logout`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: csrf ? { 'x-csrf-token': csrf } : {},
  }).catch(() => undefined);
  useSession.getState().clear();
}
