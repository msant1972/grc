import { describe, expect, it } from 'vitest';
import { detectFileType } from '../src/common/storage/file-type';
import { csvCell } from '../src/common/util/csv';
import {
  expectedPeriods,
  programmeCoverage,
  recommendedSample,
  suggestResult,
  validateResult,
  windowCoverage,
} from '../src/modules/audits/audit-logic';
import { statusFor } from '../src/modules/evidence/evidence.service';

const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0, 0, 0]);
const EXE = Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'latin1');

describe('validação por magic bytes', () => {
  it('aceita formatos permitidos cuja assinatura coincide com a extensão', () => {
    expect(detectFileType(PDF, 'politica.pdf')).toEqual({ ext: 'pdf', mime: 'application/pdf' });
    expect(detectFileType(PNG, 'ecrã.PNG')?.mime).toBe('image/png');
    expect(detectFileType(ZIP, 'relatorio.xlsx')?.ext).toBe('xlsx');
    expect(detectFileType(Buffer.from('a;b\n1;2\n'), 'dados.csv')?.ext).toBe('csv');
    expect(detectFileType(Buffer.from('{"ok":true}'), 'scan.json')?.mime).toBe('application/json');
  });

  it('recusa extensão que não corresponde ao conteúdo, executáveis e conteúdo ativo', () => {
    expect(detectFileType(PNG, 'falso.pdf')).toBeNull();
    expect(detectFileType(PDF, 'falso.png')).toBeNull();
    expect(detectFileType(EXE, 'setup.exe')).toBeNull();
    expect(detectFileType(EXE, 'setup.txt')).toBeNull(); // binário disfarçado de texto
    expect(detectFileType(Buffer.from('<html><script>alert(1)</script>'), 'nota.txt')).toBeNull();
    expect(detectFileType(Buffer.from('<svg onload=x>'), 'img.xml')).toBeNull();
    expect(detectFileType(Buffer.from('{inválido'), 'x.json')).toBeNull();
    expect(detectFileType(Buffer.alloc(0), 'vazio.txt')).toBeNull();
    expect(detectFileType(PDF, 'sem-extensao')).toBeNull();
  });
});

describe('estado das evidências pela validade', () => {
  it('VALID, EXPIRING_SOON (≤ 15 dias) e EXPIRED', () => {
    expect(statusFor(null, '2026-06-01')).toBe('VALID');
    expect(statusFor('2026-07-01', '2026-06-01')).toBe('VALID');
    expect(statusFor('2026-06-16', '2026-06-01')).toBe('EXPIRING_SOON');
    expect(statusFor('2026-06-01', '2026-06-01')).toBe('EXPIRING_SOON');
    expect(statusFor('2026-05-31', '2026-06-01')).toBe('EXPIRED');
  });
});

describe('janelas SOC 2 Type II', () => {
  it('períodos esperados por frequência, recortados à janela', () => {
    const m = expectedPeriods('MONTHLY', '2026-01-15', '2026-06-30');
    expect(m.map((p) => p.label)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06']);
    expect(m[0]).toMatchObject({ start: '2026-01-15', end: '2026-01-31' });
    const q = expectedPeriods('QUARTERLY', '2025-11-01', '2026-10-31');
    expect(q.map((p) => p.label)).toEqual(['2025-T4', '2026-T1', '2026-T2', '2026-T3', '2026-T4']);
    expect(q.at(-1)).toMatchObject({ start: '2026-10-01', end: '2026-10-31' });
    expect(expectedPeriods('ANNUAL', '2025-07-01', '2026-06-30').map((p) => p.label)).toEqual([
      '2025',
      '2026',
    ]);
    // 5 de janeiro de 2026 é segunda-feira: duas semanas completas
    const w = expectedPeriods('WEEKLY', '2026-01-05', '2026-01-18');
    expect(w.map((p) => p.label)).toEqual(['2026-S02', '2026-S03']);
    // dias úteis
    expect(expectedPeriods('DAILY', '2026-01-05', '2026-01-11')).toHaveLength(5);
    expect(expectedPeriods('AD_HOC', '2026-01-01', '2026-03-31')).toHaveLength(1);
    expect(expectedPeriods(null, '2026-01-01', '2026-03-31')).toHaveLength(1);
    expect(expectedPeriods('MONTHLY', '2026-03-01', '2026-01-01')).toEqual([]);
  });

  it('cobertura: períodos sem evidência são lacunas', () => {
    const periods = expectedPeriods('MONTHLY', '2026-01-01', '2026-04-30');
    const c = windowCoverage(periods, ['2026-01-10', '2026-03-31', '2026-03-02', '2025-12-31']);
    expect(c).toMatchObject({ expected: 4, covered: 2, ratio: 0.5 });
    expect(c.missing.map((p) => p.label)).toEqual(['2026-02', '2026-04']);
  });
});

describe('amostragem e resultados dos testes', () => {
  it('dimensão recomendada por frequência, limitada pela população', () => {
    expect(recommendedSample('ANNUAL')).toEqual({ min: 1, max: 1 });
    expect(recommendedSample('QUARTERLY')).toEqual({ min: 2, max: 2 });
    expect(recommendedSample('DAILY')).toEqual({ min: 20, max: 40 });
    expect(recommendedSample('MONTHLY', 3)).toEqual({ min: 2, max: 3 });
    expect(recommendedSample('AD_HOC', 120)).toEqual({ min: 12, max: 25 });
    expect(recommendedSample('AD_HOC', 4)).toEqual({ min: 4, max: 4 });
  });

  it('resultado sugerido e coerência com as exceções', () => {
    expect(suggestResult('OPERATING_EFFECTIVENESS', 25, 0)).toBe('PASSED');
    expect(suggestResult('OPERATING_EFFECTIVENESS', 25, 1)).toBe('PASSED_WITH_EXCEPTIONS');
    expect(suggestResult('OPERATING_EFFECTIVENESS', 5, 1)).toBe('FAILED');
    expect(suggestResult('OPERATING_EFFECTIVENESS', 25, 2)).toBe('FAILED');
    expect(suggestResult('DESIGN', 1, 1)).toBe('FAILED');
    expect(validateResult('PASSED', 1)).toMatch(/exceções/);
    expect(validateResult('PASSED_WITH_EXCEPTIONS', 0)).toMatch(/Sem exceções/);
    expect(validateResult('FAILED', 3)).toBeNull();
  });
});

describe('programa de auditoria interna', () => {
  it('cobertura no ciclo e controlos em falta (nunca testados primeiro)', () => {
    const r = programmeCoverage(
      [
        { id: '1', code: 'A.5.1', title: 'a', lastTestedAt: '2026-05-01T10:00:00Z' },
        { id: '2', code: 'A.5.2', title: 'b', lastTestedAt: '2022-01-01T10:00:00Z' },
        { id: '3', code: 'A.5.10', title: 'c', lastTestedAt: null },
        { id: '4', code: 'A.5.3', title: 'd', lastTestedAt: null },
      ],
      36,
      '2026-06-30',
    );
    expect(r).toMatchObject({ since: '2023-06-30', total: 4, covered: 1, ratio: 0.25, neverTested: 2 });
    expect(r.uncovered.map((c) => c.code)).toEqual(['A.5.3', 'A.5.10', 'A.5.2']);
  });
});

describe('CSV', () => {
  it('neutraliza fórmulas e escapa separadores', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(['x', 'y'])).toBe('"x; y"');
  });
});
