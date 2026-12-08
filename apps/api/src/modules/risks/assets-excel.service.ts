import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { assets, businessProcesses, organizations, risks as risksTable } from '../../db/generated/schema';
import { FrameworksService } from '../frameworks/frameworks.service';
import { canManage } from '../rbac/permissions';
import { assetCriticality } from './risk-math';
import { AssetSchema } from './risks.schemas';

/** Tipos de ativo e as etiquetas em português usadas na folha (a importação aceita as duas formas). */
export const ASSET_TYPE_LABELS: Record<string, string> = {
  HARDWARE: 'Hardware',
  SOFTWARE: 'Software',
  DATA: 'Dados',
  SERVICE: 'Serviço',
  PEOPLE: 'Pessoas',
  FACILITY: 'Instalações',
  NETWORK: 'Rede',
  CLOUD: 'Cloud',
};
const CRITICALITY_LABELS = ['', 'Muito baixa', 'Baixa', 'Média', 'Alta', 'Muito alta'];

const HEADERS = [
  'Nome',
  'Tipo',
  'Processo de negócio',
  'Confidencialidade (1-5)',
  'Integridade (1-5)',
  'Disponibilidade (1-5)',
  'Responsável (email)',
  'Criticidade',
  'Riscos',
] as const;
/** Colunas que a importação lê (as restantes são calculadas e ignoradas). */
const IMPORT_COLUMNS = 7;
export const MAX_IMPORT_ROWS = 2000;

export interface ImportRowError {
  row: number;
  message: string;
}
export interface ImportResult {
  applied: boolean;
  created: number;
  updated: number;
  unchanged: number;
  errors: ImportRowError[];
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase();

/** Texto de uma célula, qualquer que seja o tipo guardado pelo Excel (texto rico, hiperligação, fórmula). */
function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v == null) return '';
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('').trim();
    if ('text' in v) return String(v.text).trim();
    if ('result' in v) return v.result == null ? '' : String(v.result).trim();
    if (v instanceof Date) return v.toISOString();
  }
  return String(v).trim();
}

/** Exportação e importação do inventário de ativos em Excel (.xlsx). */
@Injectable()
export class AssetsExcelService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    private readonly frameworks: FrameworksService,
  ) {}

  private async lookups(orgId: string) {
    const processes = await this.ctx.db
      .select({ id: businessProcesses.id, name: businessProcesses.name })
      .from(businessProcesses)
      .where(eq(businessProcesses.organizationId, orgId))
      .orderBy(asc(businessProcesses.name));
    const owners = await this.frameworks.assignableOwners(orgId);
    return { processes, owners };
  }

  async export(orgId: string): Promise<{ filename: string; body: Buffer }> {
    const [org] = await this.ctx.db
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    const { processes, owners } = await this.lookups(orgId);
    const procName = new Map(processes.map((p) => [p.id, p.name]));
    const ownerEmail = new Map(owners.map((o) => [o.id, o.email]));
    const rows = await this.ctx.db
      .select()
      .from(assets)
      .where(eq(assets.organizationId, orgId))
      .orderBy(asc(assets.name));
    const riskCounts = await this.ctx.db
      .select({ assetId: risksTable.assetId, n: sql<number>`count(*)::int` })
      .from(risksTable)
      .where(and(eq(risksTable.organizationId, orgId), isNotNull(risksTable.assetId)))
      .groupBy(risksTable.assetId);
    const risks = new Map(riskCounts.map((r) => [r.assetId!, r.n]));

    const wb = new ExcelJS.Workbook();
    wb.creator = 'vCISO';
    wb.created = new Date();
    const ws = wb.addWorksheet('Ativos', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = [
      { width: 40 },
      { width: 16 },
      { width: 32 },
      { width: 14 },
      { width: 14 },
      { width: 14 },
      { width: 34 },
      { width: 14 },
      { width: 9 },
    ];
    ws.addRow([...HEADERS]);
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
    header.alignment = { vertical: 'middle', wrapText: true };
    header.height = 32;
    for (const c of [8, 9]) {
      header.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6B7280' } };
    }
    for (const a of rows) {
      const crit = assetCriticality(a.confidentiality, a.integrity, a.availability);
      ws.addRow([
        a.name,
        ASSET_TYPE_LABELS[a.assetType] ?? a.assetType,
        a.businessProcessId ? (procName.get(a.businessProcessId) ?? '') : '',
        a.confidentiality,
        a.integrity,
        a.availability,
        a.ownerUserId ? (ownerEmail.get(a.ownerUserId) ?? '') : '',
        `${crit} · ${CRITICALITY_LABELS[crit]}`,
        risks.get(a.id) ?? 0,
      ]);
    }

    // Folha de listas para as validações (tipos, processos e responsáveis válidos nesta entidade).
    const lists = wb.addWorksheet('Listas');
    lists.columns = [{ width: 16 }, { width: 36 }, { width: 36 }];
    lists.addRow(['Tipos', 'Processos de negócio', 'Responsáveis (email)']).font = { bold: true };
    const types = Object.values(ASSET_TYPE_LABELS);
    const n = Math.max(types.length, processes.length, owners.length);
    for (let i = 0; i < n; i++) lists.addRow([types[i] ?? null, processes[i]?.name ?? null, owners[i]?.email ?? null]);

    const last = Math.max(rows.length + 1, 500);
    const listRef = (col: string, count: number) => `Listas!$${col}$2:$${col}$${Math.max(count, 1) + 1}`;
    for (let r = 2; r <= last; r++) {
      ws.getCell(r, 2).dataValidation = {
        type: 'list',
        allowBlank: false,
        formulae: [listRef('A', types.length)],
        showErrorMessage: true,
        errorTitle: 'Tipo inválido',
        error: 'Escolha um tipo da lista.',
      };
      if (processes.length)
        ws.getCell(r, 3).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [listRef('B', processes.length)],
        };
      for (const c of [4, 5, 6])
        ws.getCell(r, c).dataValidation = {
          type: 'whole',
          operator: 'between',
          allowBlank: false,
          formulae: [1, 5],
          showErrorMessage: true,
          errorTitle: 'Valor inválido',
          error: 'Use um número inteiro de 1 a 5.',
        };
      if (owners.length)
        ws.getCell(r, 7).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [listRef('C', owners.length)],
        };
    }

    const body = Buffer.from(await wb.xlsx.writeBuffer());
    const slug = norm(org?.name ?? 'entidade')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const date = new Date().toISOString().slice(0, 10);
    await this.audit.record({
      action: 'ASSET_EXPORT',
      entityType: 'asset',
      entityId: orgId,
      organizationId: orgId,
      after: { count: rows.length },
    });
    return { filename: `ativos-${slug || 'entidade'}-${date}.xlsx`, body };
  }

  /**
   * Importa a folha «Ativos»: cria os ativos novos e atualiza os existentes com o mesmo nome (sem distinguir
   * maiúsculas nem acentos). Valida todas as linhas primeiro: se alguma tiver erros, não aplica nenhuma.
   */
  async import(orgId: string, file: { buffer: Buffer; originalname: string } | undefined): Promise<ImportResult> {
    if (!canManage(this.ctx.tenant.roles, 'risks.edit'))
      throw new ForbiddenException('Sem permissão para esta ação');
    if (!file?.buffer?.length) throw new BadRequestException('Envie um ficheiro Excel (.xlsx)');
    if (!/\.xlsx$/i.test(file.originalname) || file.buffer.subarray(0, 2).toString('latin1') !== 'PK')
      throw new BadRequestException('O ficheiro tem de ser um Excel .xlsx');

    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(file.buffer as unknown as ArrayBuffer);
    } catch {
      throw new BadRequestException('Não foi possível ler o ficheiro Excel');
    }
    const ws = wb.getWorksheet('Ativos') ?? wb.worksheets[0];
    if (!ws) throw new BadRequestException('O ficheiro não tem folhas');
    const head = Array.from({ length: IMPORT_COLUMNS }, (_, i) => norm(cellText(ws.getRow(1).getCell(i + 1))));
    if (head[0] !== 'nome' || !head[1]?.startsWith('tipo'))
      throw new BadRequestException(
        'Cabeçalho inválido: use o modelo exportado (colunas Nome, Tipo, Processo de negócio, C, I, D, Responsável)',
      );

    const { processes, owners } = await this.lookups(orgId);
    const procByName = new Map(processes.map((p) => [norm(p.name), p.id]));
    const ownerByEmail = new Map(owners.map((o) => [o.email.toLowerCase(), o.id]));
    const typeByText = new Map<string, string>();
    for (const [code, label] of Object.entries(ASSET_TYPE_LABELS)) {
      typeByText.set(norm(code), code);
      typeByText.set(norm(label), code);
    }
    const existing = await this.ctx.db.select().from(assets).where(eq(assets.organizationId, orgId));
    const byName = new Map(existing.map((a) => [norm(a.name), a]));

    const errors: ImportRowError[] = [];
    const parsed: { row: number; data: ReturnType<typeof AssetSchema.parse> }[] = [];
    const seen = new Map<string, number>();
    const level = (raw: string, label: string, row: number) => {
      if (raw === '') return 3;
      const n = Number(raw.replace(',', '.'));
      if (!Number.isInteger(n) || n < 1 || n > 5) {
        errors.push({ row, message: `${label} tem de ser um inteiro de 1 a 5 (recebido «${raw}»)` });
        return 3;
      }
      return n;
    };

    let dataRows = 0;
    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const cells = Array.from({ length: IMPORT_COLUMNS }, (_, i) => cellText(row.getCell(i + 1)));
      if (cells.every((c) => c === '')) continue;
      if (++dataRows > MAX_IMPORT_ROWS)
        throw new BadRequestException(`O ficheiro excede o máximo de ${MAX_IMPORT_ROWS} ativos`);
      const [name, typeRaw, procRaw, cRaw, iRaw, dRaw, ownerRaw] = cells as [
        string, string, string, string, string, string, string,
      ];
      const before = errors.length;
      if (name.length < 2 || name.length > 255)
        errors.push({ row: r, message: 'O nome é obrigatório (2 a 255 caracteres)' });
      const dup = seen.get(norm(name));
      if (name && dup) errors.push({ row: r, message: `Nome repetido (também na linha ${dup})` });
      else if (name) seen.set(norm(name), r);
      const assetType = typeByText.get(norm(typeRaw));
      if (!assetType)
        errors.push({
          row: r,
          message: typeRaw
            ? `Tipo desconhecido «${typeRaw}» (válidos: ${Object.values(ASSET_TYPE_LABELS).join(', ')})`
            : 'O tipo é obrigatório',
        });
      let businessProcessId: string | null = null;
      if (procRaw) {
        businessProcessId = procByName.get(norm(procRaw)) ?? null;
        if (!businessProcessId)
          errors.push({ row: r, message: `Processo de negócio inexistente nesta entidade: «${procRaw}»` });
      }
      let ownerUserId: string | null = null;
      if (ownerRaw) {
        ownerUserId = ownerByEmail.get(ownerRaw.toLowerCase()) ?? null;
        if (!ownerUserId)
          errors.push({
            row: r,
            message: `Responsável sem papel ativo na entidade: «${ownerRaw}»`,
          });
      }
      const confidentiality = level(cRaw, 'Confidencialidade', r);
      const integrity = level(iRaw, 'Integridade', r);
      const availability = level(dRaw, 'Disponibilidade', r);
      if (errors.length > before) continue;
      const v = AssetSchema.safeParse({
        name,
        assetType,
        businessProcessId,
        confidentiality,
        integrity,
        availability,
        ownerUserId,
      });
      if (!v.success) {
        errors.push({ row: r, message: v.error.issues.map((i) => i.message).join('; ') });
        continue;
      }
      parsed.push({ row: r, data: v.data });
    }
    if (!dataRows && !errors.length) throw new BadRequestException('A folha não tem ativos para importar');
    if (errors.length) return { applied: false, created: 0, updated: 0, unchanged: 0, errors };

    let created = 0;
    let updated = 0;
    let unchanged = 0;
    for (const { data } of parsed) {
      const values = {
        name: data.name,
        assetType: data.assetType,
        businessProcessId: data.businessProcessId ?? null,
        confidentiality: data.confidentiality,
        integrity: data.integrity,
        availability: data.availability,
        ownerUserId: data.ownerUserId ?? null,
      };
      const before = byName.get(norm(data.name));
      if (!before) {
        const [row] = await this.ctx.db
          .insert(assets)
          .values({ ...values, organizationId: orgId })
          .returning();
        await this.audit.record({
          action: 'ASSET_CREATED',
          entityType: 'asset',
          entityId: row!.id,
          organizationId: orgId,
          after: { ...row, source: 'excel' },
        });
        created++;
        continue;
      }
      const same = (Object.keys(values) as (keyof typeof values)[]).every((k) => before[k] === values[k]);
      if (same) {
        unchanged++;
        continue;
      }
      const [after] = await this.ctx.db
        .update(assets)
        .set(values)
        .where(and(eq(assets.id, before.id), eq(assets.organizationId, orgId)))
        .returning();
      await this.audit.record({
        action: 'ASSET_UPDATED',
        entityType: 'asset',
        entityId: before.id,
        organizationId: orgId,
        before,
        after: { ...after, source: 'excel' },
      });
      updated++;
    }
    return { applied: true, created, updated, unchanged, errors: [] };
  }
}
