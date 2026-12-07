/**
 * Verificações passivas internas (secção 4.12): sem tráfego intrusivo — consultas DNS, um handshake TLS e um pedido
 * HTTP GET à página inicial, como faria um browser. Nada de varrimento de portas nem de testes de exploração.
 *
 * As dependências de rede são injetáveis (testes unitários sem rede).
 */
import { promises as dnsp } from 'node:dns';
import { connect, type PeerCertificate } from 'node:tls';
import type { Factor, Severity } from './rating';

export interface CheckFinding {
  factor: Factor;
  severity: Severity;
  checkCode: string;
  fingerprint?: string;
  title: string;
  recommendation: string;
  controlCode: string;
  details?: Record<string, unknown>;
}

export interface TlsInfo {
  authorized: boolean;
  authorizationError: string | null;
  protocol: string | null;
  validTo: string | null;
  subjectAltNames: string | null;
}

export interface HttpInfo {
  status: number;
  headers: Record<string, string>;
  setCookies: string[];
  location: string | null;
}

export interface NetDeps {
  resolveTxt(host: string): Promise<string[][]>;
  resolveCname(host: string): Promise<string[]>;
  resolveAny(host: string): Promise<boolean>;
  tls(host: string, opts?: { maxVersion?: 'TLSv1.1' }): Promise<TlsInfo>;
  http(url: string): Promise<HttpInfo>;
}

const TIMEOUT_MS = 8000;

function notFound(err: unknown) {
  const code = (err as { code?: string }).code;
  return code === 'ENOTFOUND' || code === 'ENODATA' || code === 'ESERVFAIL' || code === 'NXDOMAIN';
}

/** Dependências reais (node:dns, node:tls, fetch) com tempos máximos curtos. */
export const realDeps: NetDeps = {
  async resolveTxt(host) {
    try {
      return await dnsp.resolveTxt(host);
    } catch (err) {
      if (notFound(err)) return [];
      throw err;
    }
  },
  async resolveCname(host) {
    try {
      return await dnsp.resolveCname(host);
    } catch (err) {
      if (notFound(err)) return [];
      throw err;
    }
  },
  async resolveAny(host) {
    try {
      await dnsp.lookup(host);
      return true;
    } catch {
      return false;
    }
  },
  tls(host, opts) {
    return new Promise((resolve, reject) => {
      const sock = connect({
        host,
        port: 443,
        servername: host,
        rejectUnauthorized: false,
        timeout: TIMEOUT_MS,
        ...(opts?.maxVersion ? { maxVersion: opts.maxVersion, minVersion: 'TLSv1' as const } : {}),
      });
      const done = (fn: () => void) => {
        sock.removeAllListeners();
        sock.destroy();
        fn();
      };
      sock.once('secureConnect', () => {
        const cert: PeerCertificate = sock.getPeerCertificate();
        const info: TlsInfo = {
          authorized: sock.authorized,
          authorizationError: sock.authorizationError ? String(sock.authorizationError) : null,
          protocol: sock.getProtocol(),
          validTo: cert?.valid_to ? new Date(cert.valid_to).toISOString() : null,
          subjectAltNames: cert?.subjectaltname ?? null,
        };
        done(() => resolve(info));
      });
      sock.once('timeout', () => done(() => reject(new Error('Tempo esgotado na ligação TLS'))));
      sock.once('error', (err) => done(() => reject(err)));
    });
  },
  async http(url) {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'user-agent': 'vciso-passive-check/1.0' },
    });
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
    await res.body?.cancel().catch(() => {});
    return {
      status: res.status,
      headers,
      setCookies: res.headers.getSetCookie?.() ?? [],
      location: res.headers.get('location'),
    };
  },
};

/** Nome do registo TXT de prova de controlo do domínio e valor esperado. */
export function challengeRecord(host: string, token: string) {
  return { name: `_vciso-challenge.${host}`, value: `vciso-verify=${token}` };
}

export async function verifyOwnership(
  host: string,
  token: string,
  deps: NetDeps = realDeps,
): Promise<boolean> {
  const { name, value } = challengeRecord(host, token);
  const records = await deps.resolveTxt(name);
  return records.some((parts) => parts.join('') === value);
}

/** Domínios de serviços onde um CNAME pendente permite tomar o subdomínio (lista indicativa). */
const TAKEOVER_SUFFIXES = [
  '.azurewebsites.net',
  '.cloudapp.net',
  '.trafficmanager.net',
  '.blob.core.windows.net',
  '.s3.amazonaws.com',
  '.herokuapp.com',
  '.github.io',
  '.netlify.app',
  '.pantheonsite.io',
  '.ghost.io',
  '.surge.sh',
];

export function hostOf(assetType: string, value: string): string | null {
  if (assetType === 'IP') return null;
  if (assetType === 'WEB_APP') {
    try {
      return new URL(value.includes('://') ? value : `https://${value}`).hostname.toLowerCase();
    } catch {
      return null;
    }
  }
  return value.toLowerCase().replace(/\.$/, '');
}

const DAY = 86_400_000;

/** Verificações DNS de correio (SPF, DMARC) — só para domínios (o apex). */
export async function dnsChecks(host: string, deps: NetDeps): Promise<CheckFinding[]> {
  const out: CheckFinding[] = [];
  const txt = (await deps.resolveTxt(host)).map((p) => p.join(''));
  const spf = txt.filter((t) => /^v=spf1\b/i.test(t));
  if (!spf.length)
    out.push({
      factor: 'DNS',
      severity: 'MEDIUM',
      checkCode: 'SPF_MISSING',
      title: `Sem registo SPF em ${host}`,
      recommendation:
        'Publique um registo TXT "v=spf1 … -all" com os servidores autorizados a enviar correio.',
      controlCode: 'A.5.14',
    });
  else if (spf.some((s) => /\+all\b/i.test(s)))
    out.push({
      factor: 'DNS',
      severity: 'HIGH',
      checkCode: 'SPF_PERMISSIVE',
      title: `Registo SPF permite qualquer remetente (+all) em ${host}`,
      recommendation: 'Substitua "+all" por "-all" (ou "~all" durante a transição).',
      controlCode: 'A.5.14',
      details: { spf: spf[0] },
    });
  const dmarc = (await deps.resolveTxt(`_dmarc.${host}`))
    .map((p) => p.join(''))
    .find((t) => /^v=DMARC1/i.test(t));
  if (!dmarc)
    out.push({
      factor: 'DNS',
      severity: 'MEDIUM',
      checkCode: 'DMARC_MISSING',
      title: `Sem política DMARC em ${host}`,
      recommendation: 'Publique _dmarc com "v=DMARC1; p=quarantine" (ou reject) e endereço de relatórios.',
      controlCode: 'A.5.14',
    });
  else if (/;\s*p=none/i.test(dmarc))
    out.push({
      factor: 'DNS',
      severity: 'LOW',
      checkCode: 'DMARC_POLICY_NONE',
      title: `Política DMARC apenas em monitorização (p=none) em ${host}`,
      recommendation: 'Depois de analisar os relatórios, passe a política para quarantine ou reject.',
      controlCode: 'A.5.14',
      details: { dmarc },
    });
  return out;
}

/** Subdomínio com CNAME para um serviço de alojamento cujo destino já não existe. */
export async function takeoverCheck(host: string, deps: NetDeps): Promise<CheckFinding[]> {
  const cname = (await deps.resolveCname(host))[0];
  if (!cname) return [];
  const target = cname.toLowerCase().replace(/\.$/, '');
  if (!TAKEOVER_SUFFIXES.some((s) => target.endsWith(s))) return [];
  if (await deps.resolveAny(target)) return [];
  return [
    {
      factor: 'DNS',
      severity: 'HIGH',
      checkCode: 'SUBDOMAIN_TAKEOVER',
      title: `Possível tomada do subdomínio ${host} (CNAME pendente para ${target})`,
      recommendation: 'Remova o registo CNAME ou volte a criar o recurso no fornecedor de alojamento.',
      controlCode: 'A.8.9',
      details: { cname: target },
    },
  ];
}

export async function tlsChecks(host: string, deps: NetDeps, now = Date.now()): Promise<CheckFinding[]> {
  const out: CheckFinding[] = [];
  let info: TlsInfo;
  try {
    info = await deps.tls(host);
  } catch (err) {
    return [
      {
        factor: 'SSL_TLS',
        severity: 'INFORMATIONAL',
        checkCode: 'TLS_UNREACHABLE',
        title: `Sem serviço HTTPS acessível em ${host}`,
        recommendation:
          'Confirme se o ativo deve expor HTTPS; se não, remova-o do inventário ou marque-o inativo.',
        controlCode: 'A.8.24',
        details: { error: (err as Error).message },
      },
    ];
  }
  const validTo = info.validTo ? Date.parse(info.validTo) : NaN;
  if (!Number.isNaN(validTo) && validTo < now)
    out.push({
      factor: 'SSL_TLS',
      severity: 'CRITICAL',
      checkCode: 'TLS_CERT_EXPIRED',
      title: `Certificado TLS expirado em ${host}`,
      recommendation: 'Renove o certificado e automatize a renovação (ex.: ACME).',
      controlCode: 'A.8.24',
      details: { validTo: info.validTo },
    });
  else if (!Number.isNaN(validTo) && validTo - now < 15 * DAY)
    out.push({
      factor: 'SSL_TLS',
      severity: 'MEDIUM',
      checkCode: 'TLS_CERT_EXPIRING',
      title: `Certificado TLS expira em menos de 15 dias em ${host}`,
      recommendation: 'Renove o certificado antes do fim da validade.',
      controlCode: 'A.8.24',
      details: { validTo: info.validTo },
    });
  if (!info.authorized && info.authorizationError && info.authorizationError !== 'CERT_HAS_EXPIRED')
    out.push({
      factor: 'SSL_TLS',
      severity: 'HIGH',
      checkCode: 'TLS_CERT_UNTRUSTED',
      title: `Certificado TLS não confiável em ${host} (${info.authorizationError})`,
      recommendation:
        'Use um certificado de uma autoridade reconhecida, com a cadeia intermédia completa e o nome correto.',
      controlCode: 'A.8.24',
      details: { error: info.authorizationError },
    });
  try {
    const legacy = await deps.tls(host, { maxVersion: 'TLSv1.1' });
    if (legacy.protocol === 'TLSv1' || legacy.protocol === 'TLSv1.1')
      out.push({
        factor: 'SSL_TLS',
        severity: 'MEDIUM',
        checkCode: 'TLS_LEGACY_PROTOCOL',
        title: `${host} aceita protocolos obsoletos (${legacy.protocol})`,
        recommendation: 'Desative TLS 1.0 e 1.1; mantenha apenas TLS 1.2 e 1.3.',
        controlCode: 'A.8.24',
      });
  } catch {
    // Rejeitar TLS ≤ 1.1 é o comportamento esperado.
  }
  return out;
}

export async function httpChecks(host: string, deps: NetDeps): Promise<CheckFinding[]> {
  const out: CheckFinding[] = [];
  try {
    const plain = await deps.http(`http://${host}/`);
    const redirectsToHttps =
      plain.status >= 300 && plain.status < 400 && /^https:\/\//i.test(plain.location ?? '');
    if (!redirectsToHttps)
      out.push({
        factor: 'SSL_TLS',
        severity: 'MEDIUM',
        checkCode: 'HTTP_NO_HTTPS_REDIRECT',
        title: `${host} serve conteúdo em HTTP sem redirecionar para HTTPS`,
        recommendation: 'Redirecione todo o tráfego HTTP para HTTPS (301) e ative o HSTS.',
        controlCode: 'A.8.24',
        details: { status: plain.status },
      });
  } catch {
    // Porta 80 fechada: não é um problema.
  }

  let res: HttpInfo;
  try {
    res = await deps.http(`https://${host}/`);
  } catch {
    return out;
  }
  const h = res.headers;
  const missing = (
    code: string,
    title: string,
    recommendation: string,
    severity: Severity,
    factor: Factor = 'WEB_APP',
    controlCode = 'A.8.26',
  ) =>
    out.push({
      factor,
      severity,
      checkCode: code,
      title: `${title} em ${host}`,
      recommendation,
      controlCode,
    });
  if (!h['strict-transport-security'])
    missing(
      'HSTS_MISSING',
      'Cabeçalho HSTS em falta',
      'Envie "Strict-Transport-Security: max-age=31536000; includeSubDomains".',
      'MEDIUM',
      'SSL_TLS',
      'A.8.24',
    );
  if (!h['content-security-policy'])
    missing(
      'CSP_MISSING',
      'Política de segurança de conteúdos (CSP) em falta',
      'Defina uma Content-Security-Policy restritiva.',
      'LOW',
    );
  if (!h['x-frame-options'] && !/frame-ancestors/i.test(h['content-security-policy'] ?? ''))
    missing(
      'CLICKJACKING_PROTECTION_MISSING',
      'Proteção contra clickjacking em falta',
      'Use "frame-ancestors" na CSP ou "X-Frame-Options: DENY".',
      'LOW',
    );
  if ((h['x-content-type-options'] ?? '').toLowerCase() !== 'nosniff')
    missing(
      'NOSNIFF_MISSING',
      'Cabeçalho X-Content-Type-Options em falta',
      'Envie "X-Content-Type-Options: nosniff".',
      'LOW',
    );
  if (/\d/.test(h['server'] ?? ''))
    out.push({
      factor: 'WEB_APP',
      severity: 'LOW',
      checkCode: 'SERVER_VERSION_EXPOSED',
      title: `Versão do servidor exposta em ${host} (${h['server']})`,
      recommendation: 'Oculte a versão do software no cabeçalho Server.',
      controlCode: 'A.8.9',
      details: { server: h['server'] },
    });
  if (h['x-powered-by'])
    out.push({
      factor: 'WEB_APP',
      severity: 'LOW',
      checkCode: 'X_POWERED_BY_EXPOSED',
      title: `Tecnologia exposta no cabeçalho X-Powered-By em ${host}`,
      recommendation: 'Remova o cabeçalho X-Powered-By.',
      controlCode: 'A.8.9',
      details: { poweredBy: h['x-powered-by'] },
    });
  for (const c of res.setCookies) {
    const name = c.split('=')[0]?.trim() ?? '';
    const attrs = c.toLowerCase();
    if (!attrs.includes('; secure') || !attrs.includes('httponly'))
      out.push({
        factor: 'WEB_APP',
        severity: 'MEDIUM',
        checkCode: 'COOKIE_INSECURE',
        fingerprint: name.slice(0, 200),
        title: `Cookie "${name}" sem Secure/HttpOnly em ${host}`,
        recommendation: 'Marque os cookies de sessão com Secure, HttpOnly e SameSite.',
        controlCode: 'A.8.26',
      });
  }
  return out;
}

/** Todas as verificações aplicáveis a um ativo. IPs: nenhuma (a rede só chega por conectores autorizados). */
export async function scanAsset(
  asset: { assetType: string; value: string },
  deps: NetDeps = realDeps,
): Promise<CheckFinding[]> {
  const host = hostOf(asset.assetType, asset.value);
  if (!host) return [];
  const out: CheckFinding[] = [];
  if (asset.assetType === 'DOMAIN') out.push(...(await dnsChecks(host, deps)));
  if (asset.assetType === 'SUBDOMAIN') out.push(...(await takeoverCheck(host, deps)));
  out.push(...(await tlsChecks(host, deps)));
  out.push(...(await httpChecks(host, deps)));
  return out;
}
