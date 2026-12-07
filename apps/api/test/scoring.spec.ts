import { describe, expect, it } from 'vitest';
import { loadCatalog, validateCatalog, type Catalog } from '../src/db/catalog';
import {
  controlsToInstantiate,
  effectiveStatus,
  performanceLevel,
  scoreFramework,
  type CatalogControl,
  type CatalogFramework,
  type ControlStatus,
  type OrgControlState,
} from '../src/modules/frameworks/scoring';

const ctl = (id: string, domain: string, over: Partial<CatalogControl> = {}): CatalogControl => ({
  id,
  code: id,
  title: id,
  description: id,
  domain,
  parentId: domain,
  tscCategory: null,
  weight: 50,
  sortOrder: 0,
  own: false,
  ...over,
});
const group = (code: string): CatalogControl => ({ ...ctl(code, code), parentId: null });

const pivot: CatalogFramework = {
  id: 'iso',
  code: 'ISO',
  name: 'ISO',
  shortName: 'ISO',
  version: '1',
  type: 'STANDARD',
  isPivot: true,
  description: null,
  groups: [group('G1'), group('G2')],
  requirements: [
    ctl('i1', 'G1', { own: true }),
    ctl('i2', 'G1', { own: true }),
    ctl('i3', 'G2', { own: true }),
  ],
  mappings: new Map(),
  mappingVersion: null,
};

const reg: CatalogFramework = {
  ...pivot,
  id: 'reg',
  code: 'REG',
  isPivot: false,
  groups: [group('R')],
  requirements: [ctl('r1', 'R', { weight: 80 }), ctl('r2', 'R', { weight: 20, own: true })],
  mappings: new Map([
    [
      'r1',
      [
        { targetId: 'i1', strength: 'FULL' as const },
        { targetId: 'i2', strength: 'PARTIAL' as const },
      ],
    ],
    ['r2', [{ targetId: 'i3', strength: 'RELATED' as const }]],
  ]),
  mappingVersion: '1.0',
};

function state(
  entries: Record<string, [ControlStatus, { evidence?: boolean; applicable?: boolean }?]>,
): Map<string, OrgControlState> {
  return new Map(
    Object.entries(entries).map(([controlId, [status, o = {}]]) => [
      controlId,
      {
        id: `oc-${controlId}`,
        controlId,
        status,
        isApplicable: o.applicable ?? true,
        hasValidEvidence: o.evidence ?? true,
        ownerUserId: null,
        dueDate: null,
        scopeOrigin: 'LOCAL',
        justification: null,
      },
    ]),
  );
}

describe('motor de cumprimento (secção 4.1)', () => {
  it('pontuação por estado e degradação de IMPLEMENTED sem evidência válida', () => {
    expect(effectiveStatus(undefined)).toBe('NOT_STARTED');
    expect(effectiveStatus({ status: 'IMPLEMENTED', hasValidEvidence: true })).toBe('IMPLEMENTED');
    expect(effectiveStatus({ status: 'IMPLEMENTED', hasValidEvidence: false })).toBe('NEEDS_REVIEW');
  });

  it('pivô: média dos domínios; controlos não aplicáveis saem do denominador', () => {
    const s = scoreFramework(
      pivot,
      state({ i1: ['IMPLEMENTED'], i2: ['NOT_STARTED', { applicable: false }], i3: ['IN_PROGRESS'] }),
    );
    // G1 = 100 (i2 excluído), G2 = 25 -> (100 + 25) / 2
    expect(s.domains.map((d) => d.score)).toEqual([100, 25]);
    expect(s.score).toBe(62.5);
    expect(s.counts).toMatchObject({ IMPLEMENTED: 1, IN_PROGRESS: 1, NOT_APPLICABLE: 1, total: 3 });
  });

  it('referencial mapeado: Σ(StatusScore × peso) / Σ peso, com o controlo próprio a peso 1.0', () => {
    const s = scoreFramework(
      reg,
      state({ i1: ['IMPLEMENTED'], i2: ['IN_PROGRESS'], i3: ['IMPLEMENTED'], r2: ['NOT_STARTED'] }),
    );
    const [r1, r2] = s.domains[0]!.requirements;
    // r1 = (100×1 + 25×0.5) / 1.5 = 75
    expect(r1!.score).toBe(75);
    // r2 = (100×0.25 + 0×1) / 1.25 = 20
    expect(r2!.score).toBe(20);
    // Domínio ponderado por regulatory_weight: (75×80 + 20×20) / 100 = 64
    expect(s.score).toBe(64);
  });

  it('IMPLEMENTED sem evidência conta 50% e requisitos sem termos aplicáveis ficam fora', () => {
    const s = scoreFramework(
      reg,
      state({ i1: ['IMPLEMENTED', { evidence: false }], i2: ['NOT_STARTED', { applicable: false }] }),
    );
    const [r1] = s.domains[0]!.requirements;
    expect(r1!.score).toBe(50);
    const none = scoreFramework(
      pivot,
      state({ i1: ['IMPLEMENTED', { applicable: false }], i2: ['IMPLEMENTED', { applicable: false }] }),
    );
    expect(none.domains[0]!.score).toBeNull();
    expect(none.score).toBe(0); // só G2 (i3 sem estado = NOT_STARTED)
  });

  it('instanciação: controlos próprios + alvos ISO; SOC 2 filtrado por categoria', () => {
    expect(controlsToInstantiate(reg).sort()).toEqual(['i1', 'i2', 'i3', 'r2']);
    expect(controlsToInstantiate(pivot).sort()).toEqual(['i1', 'i2', 'i3']);
    const soc2: CatalogFramework = {
      ...reg,
      code: 'SOC2_TSC_2017',
      requirements: [
        ctl('c1', 'R', { tscCategory: 'SECURITY', own: true }),
        ctl('p1', 'R', { tscCategory: 'PRIVACY', own: true }),
      ],
      mappings: new Map(),
    };
    expect(controlsToInstantiate(soc2, null)).toEqual(['c1']);
    expect(controlsToInstantiate(soc2, ['PRIVACY']).sort()).toEqual(['c1', 'p1']);
  });

  it('níveis de desempenho da secção 5.1', () => {
    expect([100, 80, 79.9, 60, 40, 20, 19.9, 0].map(performanceLevel)).toEqual([5, 5, 4, 4, 3, 2, 1, 1]);
    expect(performanceLevel(null)).toBeNull();
  });
});

describe('catálogo normativo (db/catalog)', () => {
  const catalog = loadCatalog();
  const fw = (code: string) => catalog.frameworks.find((f) => f.framework.code === code)!;

  it('ISO/IEC 27001:2022 é o pivô com os 93 controlos do Anexo A (37/8/14/34) e as cláusulas 4–10', () => {
    const iso = fw('ISO27001_2022');
    expect(iso.framework.isPivot).toBe(true);
    const count = (g: string) => iso.controls.filter((c) => c.group === g).length;
    expect([count('A.5'), count('A.6'), count('A.7'), count('A.8')]).toEqual([37, 8, 14, 34]);
    expect(iso.controls.filter((c) => c.code.startsWith('A.')).length).toBe(93);
    expect(iso.groups.filter((g) => g.code.startsWith('CL')).map((g) => g.code)).toEqual([
      'CL4',
      'CL5',
      'CL6',
      'CL7',
      'CL8',
      'CL9',
      'CL10',
    ]);
  });

  it('NIS2 cobre o Art. 20.º, as alíneas a) a j) do Art. 21.º, n.º 2, e os prazos do Art. 23.º', () => {
    const codes = fw('NIS2').controls.map((c) => c.code);
    for (const l of 'ABCDEFGHIJ') expect(codes).toContain(`ART21.2.${l}`);
    expect(codes).toEqual(
      expect.arrayContaining(['ART20.1', 'ART20.2', 'ART23.4.A', 'ART23.4.B', 'ART23.4.D']),
    );
  });

  it('SOC 2 tem os 33 critérios comuns e as categorias adicionais', () => {
    const soc2 = fw('SOC2_TSC_2017');
    expect(soc2.controls.filter((c) => c.code.startsWith('CC')).length).toBe(33);
    expect(soc2.controls.filter((c) => /^P\d/.test(c.code)).length).toBe(18);
    expect(soc2.groups.every((g) => g.tscCategory)).toBe(true);
  });

  it('NIS2, SOC 2, RGPD, QNRCS e DORA têm um ficheiro de mapeamento para o pivô', () => {
    expect(catalog.mappings.map((m) => `${m.source}->${m.target}`).sort()).toEqual([
      'DORA->ISO27001_2022',
      'GDPR->ISO27001_2022',
      'NIS2->ISO27001_2022',
      'QNRCS->ISO27001_2022',
      'SOC2_TSC_2017->ISO27001_2022',
    ]);
  });

  it('QNRCS tem 6 objetivos, 22 categorias e 107 controlos (Anexo I)', () => {
    const q = fw('QNRCS');
    expect(q.groups.length).toBe(22);
    expect(q.controls.length).toBe(107);
    expect(new Set(q.groups.map((g) => g.code.slice(0, 2)))).toEqual(
      new Set(['GR', 'ID', 'PR', 'DE', 'RS', 'RC']),
    );
    for (const c of q.controls) expect(c.code).toMatch(/^(GR|ID|PR|DE|RS|RC)\.[A-Z]{2}-\d+$/);
  });

  it('as medidas mínimas do QNRCS (Anexo III) têm 43 Básico, 59 Substancial e 51 Elevado', () => {
    const m = catalog.measures.find((x) => x.framework === 'QNRCS')!;
    const n = (l: string) => m.measures.filter((x) => x.level === l).length;
    expect([n('BASICO'), n('SUBSTANCIAL'), n('ELEVADO')]).toEqual([43, 59, 51]);
  });

  it('DORA cobre governação, incidentes, testes, terceiros e as cláusulas do art. 30.º', () => {
    const codes = fw('DORA').controls.map((c) => c.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'ART5.2',
        'ART6.1',
        'ART17.1',
        'ART19.1',
        'ART24.1',
        'ART26.1',
        'ART28.3',
        'ART30.1',
        'ART30.2',
      ]),
    );
    expect(fw('DORA').framework.type).toBe('REGULATION');
  });

  it('a validação rejeita mapeamentos para códigos inexistentes ou para um destino que não é o pivô', () => {
    const bad: Catalog = structuredClone(catalog);
    bad.mappings[0]!.mappings[0]!.targets = { 'A.9.99': 'FULL' };
    expect(() => validateCatalog(bad)).toThrow(/A\.9\.99/);
    const notPivot: Catalog = structuredClone(catalog);
    notPivot.mappings[0]!.target = 'GDPR';
    expect(() => validateCatalog(notPivot)).toThrow(/pivô/);
  });
});
