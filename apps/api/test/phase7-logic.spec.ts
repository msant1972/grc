import { describe, expect, it } from 'vitest';
import {
  dnsChecks,
  httpChecks,
  scanAsset,
  takeoverCheck,
  tlsChecks,
  verifyOwnership,
  type HttpInfo,
  type NetDeps,
} from '../src/modules/exposure/passive-checks';
import { computeRating, gradeOf, type OpenFinding } from '../src/modules/exposure/rating';
import {
  crossCoverage,
  delta,
  kpiStatus,
  nextRunAt,
  postureScore,
  weightedCompliance,
} from '../src/modules/reporting/indicators';
import type { CatalogFramework } from '../src/modules/frameworks/scoring';
import {
  downtimeFromBia,
  fineCaps,
  mulberry32,
  quantile,
  ransomwareSusceptibility,
  samplePert,
  simulate,
} from '../src/modules/risks/quant';

const f = (id: string, factor: OpenFinding['factor'], severity: OpenFinding['severity']): OpenFinding => ({
  id,
  factor,
  severity,
  title: id,
});

describe('Rating de segurança externa (4.12)', () => {
  it('fronteiras das notas A–E', () => {
    expect([850, 700, 699, 600, 599, 400, 399, 200, 199, 0].map(gradeOf)).toEqual([
      'A',
      'A',
      'B',
      'B',
      'C',
      'C',
      'D',
      'D',
      'E',
      'E',
    ]);
  });

  it('penaliza por severidade, renormaliza os pesos dos fatores avaliados e lista os 5 piores problemas', () => {
    const r = computeRating(
      [
        f('c', 'SSL_TLS', 'CRITICAL'),
        f('h', 'WEB_APP', 'HIGH'),
        f('m', 'DNS', 'MEDIUM'),
        f('l', 'DNS', 'LOW'),
        f('i', 'DNS', 'INFORMATIONAL'),
      ],
      ['DNS', 'SSL_TLS', 'WEB_APP'],
    );
    const by = Object.fromEntries(r.factors.map((x) => [x.factor, x.score]));
    expect(by).toEqual({ DARK_WEB: null, DNS: 820, SSL_TLS: 700, NETWORK: null, WEB_APP: 775 });
    // (775×0.25 + 700×0.20 + 820×0.15) / 0.60
    expect(r.score).toBe(Math.round((775 * 0.25 + 700 * 0.2 + 820 * 0.15) / 0.6));
    expect(r.grade).toBe('A');
    expect(r.topIssues.map((t) => t.id)).toEqual(['c', 'h', 'm', 'l']);
    expect(r.bySeverity).toEqual({ CRITICAL: 1, HIGH: 1, MEDIUM: 1, LOW: 1, INFORMATIONAL: 1 });
  });

  it('sem fatores avaliados não há rating; o mínimo por fator é 0', () => {
    expect(computeRating([]).score).toBeNull();
    const r = computeRating(Array.from({ length: 7 }, (_, i) => f(String(i), 'NETWORK', 'CRITICAL')));
    expect(r.factors.find((x) => x.factor === 'NETWORK')!.score).toBe(0);
    expect(r.grade).toBe('E');
  });
});

describe('Quantificação financeira (4.3)', () => {
  it('PERT determinístico, dentro dos limites e com média próxima de (a + 4m + b)/6', () => {
    const rand = mulberry32(42);
    const xs = Array.from({ length: 20000 }, () => samplePert({ min: 10, likely: 20, max: 60 }, rand));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...xs)).toBeLessThanOrEqual(60);
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(Math.abs(mean - (10 + 80 + 60) / 6)).toBeLessThan(0.3);
    expect(samplePert({ min: 5, likely: 5, max: 5 }, rand)).toBe(5);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
  });

  it('dias da BIA: mín. = RTO, prov. = MTPD, máx. = 2 × MTPD', () => {
    expect(downtimeFromBia(12, 48)).toEqual({ min: 0.5, likely: 2, max: 4 });
    expect(downtimeFromBia(null, null)).toBeNull();
  });

  it('tetos de coimas NIS2/RGPD: o maior entre o fixo e a % do volume de negócios', () => {
    expect(fineCaps(100e6, 'ESSENTIAL', false)).toEqual([
      { regime: 'NIS2', capEur: 10e6, basis: expect.any(String) },
    ]);
    expect(fineCaps(1e9, 'IMPORTANT', true).map((c) => c.capEur)).toEqual([14e6, 40e6]);
    expect(fineCaps(1e9, null, false)).toEqual([]);
  });

  it('simulação: componentes, percentis ordenados, reprodutível pela semente', () => {
    const a = {
      annualTurnoverEur: 36_500_000,
      revenueDependencyPct: 50,
      downtimeDays: { min: 1, likely: 3, max: 6 },
      responseCostEur: { min: 20_000, likely: 50_000, max: 150_000 },
      reputationalLossEur: { min: 0, likely: 100_000, max: 400_000 },
      nis2Classification: 'ESSENTIAL',
      personalData: true,
    };
    const r = simulate(a, 7);
    expect(r.dailyRevenueLoss).toBe(50_000);
    expect(r.lossLikely).toBe(150_000 + 50_000 + 100_000);
    expect(r.lossMin).toBe(50_000 + 20_000);
    expect(r.lossMax).toBe(300_000 + 150_000 + 400_000);
    expect(r.p10).toBeLessThan(r.p50);
    expect(r.p50).toBeLessThan(r.p90);
    expect(r.p10).toBeGreaterThanOrEqual(r.lossMin);
    expect(r.p90).toBeLessThanOrEqual(r.lossMax);
    expect(r.fineCap).toBe(20e6); // RGPD > NIS2 (10 M€): teto, não somado
    expect(r.histogram.reduce((s, h) => s + h.count, 0)).toBe(10_000);
    expect(simulate(a, 7)).toEqual(r);
    expect(simulate(a, 8).p50).not.toBe(r.p50);
  });

  it('índice de ransomware: lacunas ponderadas + problemas externos, com o contributo de cada controlo', () => {
    const none = ransomwareSusceptibility({ controls: {}, openCritical: 0, openHigh: 0 });
    expect(none.index).toBe(85);
    const all = ransomwareSusceptibility({
      controls: Object.fromEntries(
        ['A.8.13', 'A.8.5', 'A.8.8', 'A.8.7', 'A.8.22', 'A.8.2', 'A.6.3'].map((c) => [c, 'IMPLEMENTED']),
      ),
      openCritical: 2,
      openHigh: 0,
    });
    expect(all.index).toBe(15);
    const one = ransomwareSusceptibility({
      controls: { 'A.8.13': 'IMPLEMENTED' },
      openCritical: 0,
      openHigh: 0,
    });
    expect(one.index).toBeCloseTo(85 - 85 * 0.22, 1);
    expect(none.contributors[0]!.code).toBe('A.8.13');
    // Não aplicável sai do cálculo (o peso redistribui-se).
    const na = ransomwareSusceptibility({
      controls: { 'A.8.22': 'NOT_APPLICABLE' },
      openCritical: 0,
      openHigh: 0,
    });
    expect(na.contributors.some((c) => c.code === 'A.8.22')).toBe(false);
    expect(na.index).toBe(85);
  });
});

describe('Indicadores (4.10/6.4)', () => {
  it('postura: pesos 50/30/20 e renormalização sem rating', () => {
    expect(postureScore(80, 850, 0)).toBe(Math.round(((0.5 * 80 + 0.3 * 100 + 0.2 * 100) / 10) * 10) / 10);
    expect(postureScore(80, null, 20)).toBe(Math.round(((0.5 * 80 + 0.2 * 80) / 0.7 / 10) * 10) / 10);
    expect(postureScore(null, 700, 0)).toBeNull();
  });

  it('cumprimento ponderado, semáforo de KPI e variação', () => {
    expect(
      weightedCompliance([
        { score: 100, weight: 1 },
        { score: 0, weight: 3 },
        { score: null, weight: 9 },
      ]),
    ).toBe(25);
    expect(weightedCompliance([])).toBeNull();
    expect(kpiStatus(85, 80, 40, true)).toBe('GREEN');
    expect(kpiStatus(50, 80, 40, true)).toBe('AMBER');
    expect(kpiStatus(40, 80, 40, true)).toBe('RED');
    expect(kpiStatus(0, 0, 5, false)).toBe('GREEN');
    expect(kpiStatus(6, 0, 5, false)).toBe('RED');
    expect(kpiStatus(null, 0, 5, false)).toBe('NONE');
    expect(delta(78.44, 74.2)).toBe(4.2);
    expect(delta(1, null)).toBeNull();
  });

  it('cobertura F1 → F2 só conta mapeamentos FULL/PARTIAL para controlos implementados no âmbito de F1', () => {
    const iso = { id: 'iso', isPivot: true, mappings: new Map() } as unknown as CatalogFramework;
    const soc = {
      id: 'soc',
      isPivot: false,
      mappings: new Map([
        ['r1', [{ targetId: 'c1', strength: 'FULL' }]],
        ['r2', [{ targetId: 'c2', strength: 'RELATED' }]],
        ['r3', [{ targetId: 'c3', strength: 'PARTIAL' }]],
      ]),
    } as unknown as CatalogFramework;
    const reqs = [
      { id: 'r1', own: false },
      { id: 'r2', own: false },
      { id: 'r3', own: false },
      { id: 'r4', own: true },
    ];
    expect(crossCoverage(iso, soc, reqs, new Set(['c1', 'c2', 'c3']), new Set(['c1', 'c2']))).toBe(25);
    expect(crossCoverage(iso, soc, reqs, new Set(['c1', 'c2', 'c3']), new Set(['c1', 'c3']))).toBe(50);
    // Requisito próprio só conta na diagonal.
    expect(crossCoverage(soc, soc, reqs, new Set(['c1']), new Set(['c1', 'r4']))).toBe(50);
    expect(
      crossCoverage(
        soc,
        iso,
        [
          { id: 'c1', own: true },
          { id: 'c9', own: true },
        ],
        new Set(['c1']),
        new Set(['c1', 'c9']),
      ),
    ).toBe(50);
  });

  it('próxima execução de relatórios agendados', () => {
    const from = new Date('2026-12-07T10:00:00Z'); // segunda-feira
    expect(nextRunAt('WEEKLY', from).toISOString()).toBe('2026-12-14T06:00:00.000Z');
    expect(nextRunAt('MONTHLY', from).toISOString()).toBe('2027-01-01T06:00:00.000Z');
    expect(nextRunAt('QUARTERLY', new Date('2026-11-15T00:00:00Z')).toISOString()).toBe(
      '2027-01-01T06:00:00.000Z',
    );
    expect(nextRunAt('ANNUAL', from).toISOString()).toBe('2027-01-01T06:00:00.000Z');
  });
});

describe('Verificações passivas (rede simulada)', () => {
  const now = Date.parse('2026-12-07T00:00:00Z');
  const deps = (over: Partial<NetDeps> = {}): NetDeps => ({
    resolveTxt: async () => [],
    resolveCname: async () => [],
    resolveAny: async () => true,
    tls: async () => ({
      authorized: true,
      authorizationError: null,
      protocol: 'TLSv1.3',
      validTo: '2027-06-01T00:00:00Z',
      subjectAltNames: null,
    }),
    http: async (url): Promise<HttpInfo> =>
      url.startsWith('http://')
        ? { status: 301, headers: {}, setCookies: [], location: url.replace('http://', 'https://') }
        : {
            status: 200,
            headers: {
              'strict-transport-security': 'max-age=31536000',
              'content-security-policy': "default-src 'self'; frame-ancestors 'none'",
              'x-content-type-options': 'nosniff',
            },
            setCookies: ['sid=1; Path=/; Secure; HttpOnly'],
            location: null,
          },
    ...over,
  });

  it('prova de controlo pelo registo TXT', async () => {
    const d = deps({
      resolveTxt: async (h) => (h === '_vciso-challenge.exemplo.pt' ? [['vciso-verify=', 'abc']] : []),
    });
    expect(await verifyOwnership('exemplo.pt', 'abc', d)).toBe(true);
    expect(await verifyOwnership('exemplo.pt', 'xyz', d)).toBe(false);
  });

  it('SPF e DMARC em falta ou permissivos', async () => {
    expect((await dnsChecks('exemplo.pt', deps())).map((x) => x.checkCode)).toEqual([
      'SPF_MISSING',
      'DMARC_MISSING',
    ]);
    const d = deps({
      resolveTxt: async (h) =>
        h.startsWith('_dmarc') ? [['v=DMARC1; p=none']] : [['v=spf1 include:x +all']],
    });
    expect((await dnsChecks('exemplo.pt', d)).map((x) => x.checkCode)).toEqual([
      'SPF_PERMISSIVE',
      'DMARC_POLICY_NONE',
    ]);
  });

  it('CNAME pendente para serviço de alojamento', async () => {
    const d = deps({
      resolveCname: async () => ['app-antiga.azurewebsites.net'],
      resolveAny: async () => false,
    });
    expect((await takeoverCheck('app.exemplo.pt', d))[0]!.checkCode).toBe('SUBDOMAIN_TAKEOVER');
    expect(
      await takeoverCheck(
        'app.exemplo.pt',
        deps({ resolveCname: async () => ['app-antiga.azurewebsites.net'] }),
      ),
    ).toEqual([]);
  });

  it('certificado expirado é crítico; TLS 1.1 aceite é médio', async () => {
    const d = deps({
      tls: async (_h, o) => ({
        authorized: false,
        authorizationError: 'CERT_HAS_EXPIRED',
        protocol: o?.maxVersion ? 'TLSv1.1' : 'TLSv1.3',
        validTo: '2026-11-01T00:00:00Z',
        subjectAltNames: null,
      }),
    });
    const r = await tlsChecks('exemplo.pt', d, now);
    expect(r.map((x) => [x.checkCode, x.severity])).toEqual([
      ['TLS_CERT_EXPIRED', 'CRITICAL'],
      ['TLS_LEGACY_PROTOCOL', 'MEDIUM'],
    ]);
    expect(r[0]!.controlCode).toBe('A.8.24');
  });

  it('cabeçalhos e cookies inseguros', async () => {
    const d = deps({
      http: async (url): Promise<HttpInfo> =>
        url.startsWith('http://')
          ? { status: 200, headers: {}, setCookies: [], location: null }
          : {
              status: 200,
              headers: { server: 'nginx/1.18.0', 'x-powered-by': 'PHP/8.1' },
              setCookies: ['sid=1; Path=/'],
              location: null,
            },
    });
    expect((await httpChecks('exemplo.pt', d)).map((x) => x.checkCode).sort()).toEqual(
      [
        'CLICKJACKING_PROTECTION_MISSING',
        'COOKIE_INSECURE',
        'CSP_MISSING',
        'HSTS_MISSING',
        'HTTP_NO_HTTPS_REDIRECT',
        'NOSNIFF_MISSING',
        'SERVER_VERSION_EXPOSED',
        'X_POWERED_BY_EXPOSED',
      ].sort(),
    );
  });

  it('um domínio bem configurado não gera problemas; IPs não são verificados', async () => {
    const d = deps({
      resolveTxt: async (h) => (h.startsWith('_dmarc') ? [['v=DMARC1; p=reject']] : [['v=spf1 -all']]),
    });
    expect(await scanAsset({ assetType: 'DOMAIN', value: 'exemplo.pt' }, d)).toEqual([]);
    expect(await scanAsset({ assetType: 'IP', value: '192.0.2.1' }, d)).toEqual([]);
  });
});
