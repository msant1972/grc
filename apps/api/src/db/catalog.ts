import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ClientBase } from 'pg';
import { z } from 'zod';

/**
 * Catálogo normativo (secção 4.1): referenciais, requisitos e mapeamentos versionados para o pivô ISO 27001,
 * importados de ficheiros JSON em db/catalog (formato extensível para DORA, ISO 22301, ISO 27701, QNRCS...).
 *
 * Importação idempotente:
 *  - referenciais por `code`, requisitos por (referencial, código): atualizados no lugar, nunca apagados
 *    (os organization_controls dependem deles);
 *  - mapeamentos por versão: a versão do ficheiro fica ativa e as restantes do mesmo par origem→destino inativas;
 *  - own_control = pivô, requisito marcado no ficheiro ou requisito sem mapeamento ativo para o pivô.
 */
export const CATALOG_DIR = join(__dirname, '..', '..', 'db', 'catalog');

const STRENGTHS = ['FULL', 'PARTIAL', 'RELATED'] as const;
const TSC = ['SECURITY', 'AVAILABILITY', 'PROCESSING_INTEGRITY', 'CONFIDENTIALITY', 'PRIVACY'] as const;
const code = z.string().min(1).max(50);

export const FrameworkFile = z.strictObject({
  framework: z.strictObject({
    code,
    name: z.string().min(1).max(255),
    shortName: z.string().min(1).max(50),
    version: z.string().min(1).max(50),
    type: z.enum(['STANDARD', 'REGULATION', 'ATTESTATION']),
    isPivot: z.boolean(),
    description: z.string().optional(),
  }),
  groups: z
    .array(z.strictObject({ code, title: z.string().min(1).max(500), tscCategory: z.enum(TSC).optional() }))
    .min(1),
  controls: z
    .array(
      z.strictObject({
        code,
        group: code,
        title: z.string().min(1).max(500),
        description: z.string().min(1),
        weight: z.number().int().min(1).max(100).optional(),
        ownControl: z.boolean().optional(),
        tscCategory: z.enum(TSC).optional(),
      }),
    )
    .min(1),
});
export type FrameworkFile = z.infer<typeof FrameworkFile>;

export const MappingFile = z.strictObject({
  source: code,
  target: code,
  version: z.string().min(1).max(20),
  note: z.string().optional(),
  mappings: z.array(
    z.strictObject({
      source: code,
      targets: z.record(code, z.enum(STRENGTHS)),
      rationale: z.string().optional(),
    }),
  ),
});
export type MappingFile = z.infer<typeof MappingFile>;

/** Medidas mínimas por nível de conformidade (ex.: Anexo III do QNRCS). Níveis cumulativos. */
export const LEVELS = ['BASICO', 'SUBSTANCIAL', 'ELEVADO'] as const;
export const MeasuresFile = z.strictObject({
  framework: code,
  version: z.string().min(1).max(50),
  measures: z.array(
    z.strictObject({
      level: z.enum(LEVELS),
      control: code,
      measure: z.string().min(1),
      verification: z.string().min(1),
    }),
  ),
});
export type MeasuresFile = z.infer<typeof MeasuresFile>;

/** Medidas mínimas das entidades públicas relevantes (Anexo IV do QNRCS), por grupo (A acumula B). */
export const PublicMeasuresFile = z.strictObject({
  framework: code,
  version: z.string().min(1).max(50),
  measures: z.array(
    z.strictObject({
      group: z.enum(['A', 'B']),
      code: z.string().min(1).max(30),
      area: z.string().min(1),
      measure: z.string().min(1),
      verification: z.string().min(1),
    }),
  ),
});
export type PublicMeasuresFile = z.infer<typeof PublicMeasuresFile>;

/** Templates de políticas (catálogo global): conteúdo inicial; as edições do super-admin não são sobrescritas. */
export const PolicyTemplatesFile = z.strictObject({
  version: z.string().min(1).max(20),
  templates: z.array(
    z.strictObject({
      code: z.string().min(1).max(30),
      domain: z.string().min(1).max(200),
      domainOrder: z.number().int(),
      sortOrder: z.number().int(),
      name: z.string().min(1).max(255),
      scopeDescription: z.string().min(1),
      coveredControls: z.array(z.string().min(1)),
      suggestedScope: z.enum(['MANDATORY_GROUP', 'RECOMMENDED_GROUP', 'LOCAL']),
      reviewCycleMonths: z.number().int().min(1).max(60),
      prompt: z.string().min(50),
      controls: z.record(code, z.array(code)),
    }),
  ),
});
export type PolicyTemplatesFile = z.infer<typeof PolicyTemplatesFile>;

export interface Catalog {
  policyTemplates?: PolicyTemplatesFile[];
  frameworks: FrameworkFile[];
  mappings: MappingFile[];
  measures: MeasuresFile[];
  publicMeasures: PublicMeasuresFile[];
}

function readJsonDir<T>(dir: string, schema: z.ZodType<T>): T[] {
  let files: string[];
  try {
    files = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .sort();
  } catch {
    return [];
  }
  return files.map((f) => {
    const parsed = schema.safeParse(JSON.parse(readFileSync(join(dir, f), 'utf8')));
    if (!parsed.success) throw new Error(`Catálogo inválido em ${f}: ${z.prettifyError(parsed.error)}`);
    return parsed.data;
  });
}

export function loadCatalog(dir = CATALOG_DIR): Catalog {
  const catalog = {
    frameworks: readJsonDir(join(dir, 'frameworks'), FrameworkFile),
    mappings: readJsonDir(join(dir, 'mappings'), MappingFile),
    measures: readJsonDir(join(dir, 'measures'), MeasuresFile),
    publicMeasures: readJsonDir(join(dir, 'public-measures'), PublicMeasuresFile),
    policyTemplates: readJsonDir(join(dir, 'policy-templates'), PolicyTemplatesFile),
  };
  validateCatalog(catalog);
  return catalog;
}

/** Validação semântica: códigos únicos, grupos existentes, um único pivô, mapeamentos só para o pivô e para códigos existentes. */
export function validateCatalog(c: Catalog): void {
  const errors: string[] = [];
  const byCode = new Map<string, FrameworkFile>();
  for (const f of c.frameworks) {
    if (byCode.has(f.framework.code)) errors.push(`Referencial duplicado: ${f.framework.code}`);
    byCode.set(f.framework.code, f);
    const groups = new Set(f.groups.map((g) => g.code));
    const seen = new Set<string>();
    for (const g of f.groups) {
      if (seen.has(g.code)) errors.push(`${f.framework.code}: código duplicado ${g.code}`);
      seen.add(g.code);
    }
    for (const ctl of f.controls) {
      if (seen.has(ctl.code)) errors.push(`${f.framework.code}: código duplicado ${ctl.code}`);
      seen.add(ctl.code);
      if (!groups.has(ctl.group))
        errors.push(`${f.framework.code}/${ctl.code}: grupo inexistente ${ctl.group}`);
    }
  }
  const pivots = c.frameworks.filter((f) => f.framework.isPivot);
  if (pivots.length > 1)
    errors.push(`Só pode existir um referencial pivô (${pivots.map((p) => p.framework.code).join(', ')})`);

  for (const m of c.mappings) {
    const src = byCode.get(m.source);
    const tgt = byCode.get(m.target);
    if (!src) errors.push(`Mapeamento ${m.source}→${m.target}: origem inexistente`);
    if (!tgt) errors.push(`Mapeamento ${m.source}→${m.target}: destino inexistente`);
    else if (!tgt.framework.isPivot)
      errors.push(`Mapeamento ${m.source}→${m.target}: o destino tem de ser o pivô`);
    if (!src || !tgt) continue;
    const srcCodes = new Set(src.controls.map((x) => x.code));
    const tgtCodes = new Set(tgt.controls.map((x) => x.code));
    const sources = new Set<string>();
    for (const row of m.mappings) {
      if (sources.has(row.source)) errors.push(`${m.source}: requisito ${row.source} repetido no mapeamento`);
      sources.add(row.source);
      if (!srcCodes.has(row.source)) errors.push(`${m.source}: requisito inexistente ${row.source}`);
      for (const t of Object.keys(row.targets))
        if (!tgtCodes.has(t)) errors.push(`${m.source}/${row.source}: controlo pivô inexistente ${t}`);
    }
  }
  for (const m of c.measures) {
    const fw = byCode.get(m.framework);
    if (!fw) {
      errors.push(`Medidas: referencial inexistente ${m.framework}`);
      continue;
    }
    const codes = new Set(fw.controls.map((x) => x.code));
    const seen = new Set<string>();
    for (const row of m.measures) {
      if (!codes.has(row.control)) errors.push(`Medidas ${m.framework}: controlo inexistente ${row.control}`);
      const k = `${row.control}|${row.level}`;
      if (seen.has(k)) errors.push(`Medidas ${m.framework}: ${row.control} repetido no nível ${row.level}`);
      seen.add(k);
    }
  }
  for (const m of c.publicMeasures) {
    if (!byCode.has(m.framework)) errors.push(`Medidas públicas: referencial inexistente ${m.framework}`);
    const seen = new Set<string>();
    for (const row of m.measures) {
      const k = `${row.group}|${row.code}`;
      if (seen.has(k))
        errors.push(`Medidas públicas ${m.framework}: ${row.code} repetido no grupo ${row.group}`);
      seen.add(k);
    }
  }
  const tplCodes = new Set<string>();
  for (const file of c.policyTemplates ?? []) {
    for (const t of file.templates) {
      if (tplCodes.has(t.code)) errors.push(`Template de política duplicado: ${t.code}`);
      tplCodes.add(t.code);
      for (const [fwCode, list] of Object.entries(t.controls)) {
        const fw = byCode.get(fwCode);
        if (!fw) {
          errors.push(`Template ${t.code}: referencial inexistente ${fwCode}`);
          continue;
        }
        const known = new Set([...fw.controls.map((x) => x.code), ...fw.groups.map((g) => g.code)]);
        for (const ctl of list)
          if (!known.has(ctl)) errors.push(`Template ${t.code}: ${fwCode}/${ctl} inexistente`);
      }
    }
  }
  if (errors.length) throw new Error(`Catálogo inválido:\n - ${errors.join('\n - ')}`);
}

export interface ImportSummary {
  frameworks: number;
  controls: number;
  mappings: number;
  measures: number;
  publicMeasures: number;
  policyTemplates: number;
}

/** Importa o catálogo. Deve correr numa transação com privilégios de escrita no catálogo (vciso_system). */
export async function importCatalog(
  db: ClientBase,
  catalog: Catalog = loadCatalog(),
): Promise<ImportSummary> {
  const summary: ImportSummary = {
    frameworks: 0,
    controls: 0,
    mappings: 0,
    measures: 0,
    publicMeasures: 0,
    policyTemplates: 0,
  };
  const controlIds = new Map<string, string>(); // "FW|CODE" -> id

  // O índice único parcial só admite um pivô: retira-se primeiro a marca a quem a perdeu.
  const pivotCodes = catalog.frameworks.filter((f) => f.framework.isPivot).map((f) => f.framework.code);
  await db.query(`UPDATE frameworks SET is_pivot = false WHERE is_pivot AND NOT (code = ANY($1::text[]))`, [
    pivotCodes,
  ]);

  for (const file of catalog.frameworks) {
    const f = file.framework;
    const fw = await db.query<{ id: string }>(
      `INSERT INTO frameworks (code, name, short_name, version, framework_type, is_pivot, description)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, short_name = EXCLUDED.short_name, version = EXCLUDED.version,
         framework_type = EXCLUDED.framework_type, is_pivot = EXCLUDED.is_pivot, description = EXCLUDED.description
       RETURNING id`,
      [f.code, f.name, f.shortName, f.version, f.type, f.isPivot, f.description ?? null],
    );
    const frameworkId = fw.rows[0]!.id;
    summary.frameworks++;

    const groupTsc = new Map(file.groups.map((g) => [g.code, g.tscCategory ?? null]));
    let order = 0;
    for (const g of file.groups) {
      const r = await upsertControl(db, frameworkId, {
        code: g.code,
        parentId: null,
        domain: g.code,
        title: g.title,
        description: g.title,
        tsc: g.tscCategory ?? null,
        weight: 50,
        sortOrder: order++,
        own: false,
      });
      controlIds.set(`${f.code}|${g.code}`, r);
    }
    for (const ctl of file.controls) {
      const r = await upsertControl(db, frameworkId, {
        code: ctl.code,
        parentId: controlIds.get(`${f.code}|${ctl.group}`)!,
        domain: ctl.group,
        title: ctl.title,
        description: ctl.description,
        tsc: ctl.tscCategory ?? groupTsc.get(ctl.group) ?? null,
        weight: ctl.weight ?? 50,
        sortOrder: order++,
        own: f.isPivot || !!ctl.ownControl,
      });
      controlIds.set(`${f.code}|${ctl.code}`, r);
      summary.controls++;
    }
  }

  for (const m of catalog.mappings) {
    const sourceFw = catalog.frameworks.find((f) => f.framework.code === m.source)!;
    const keep: string[] = [];
    for (const row of m.mappings) {
      const sourceId = controlIds.get(`${m.source}|${row.source}`)!;
      for (const [target, strength] of Object.entries(row.targets)) {
        const targetId = controlIds.get(`${m.target}|${target}`)!;
        await db.query(
          `INSERT INTO control_mappings (source_control_id, target_control_id, mapping_version, is_active, mapping_strength, rationale)
           VALUES ($1, $2, $3, true, $4, $5)
           ON CONFLICT (source_control_id, target_control_id, mapping_version)
           DO UPDATE SET is_active = true, mapping_strength = EXCLUDED.mapping_strength, rationale = EXCLUDED.rationale`,
          [sourceId, targetId, m.version, strength, row.rationale ?? null],
        );
        keep.push(`${sourceId}|${targetId}`);
        summary.mappings++;
      }
    }
    // Uma versão ativa por par de referenciais; linhas retiradas da versão corrente deixam de existir.
    const scope = `
      source_control_id IN (SELECT fc.id FROM framework_controls fc JOIN frameworks f ON f.id = fc.framework_id WHERE f.code = $1)
      AND target_control_id IN (SELECT fc.id FROM framework_controls fc JOIN frameworks f ON f.id = fc.framework_id WHERE f.code = $2)`;
    await db.query(`UPDATE control_mappings SET is_active = false WHERE ${scope} AND mapping_version <> $3`, [
      m.source,
      m.target,
      m.version,
    ]);
    await db.query(
      `DELETE FROM control_mappings WHERE ${scope} AND mapping_version = $3
         AND NOT ((source_control_id::text || '|' || target_control_id::text) = ANY($4::text[]))`,
      [m.source, m.target, m.version, keep],
    );

    // Requisitos sem mapeamento ativo para o pivô são controlos próprios do referencial.
    const mapped = new Set(m.mappings.filter((r) => Object.keys(r.targets).length).map((r) => r.source));
    const unmapped = sourceFw.controls
      .filter((ctl) => !mapped.has(ctl.code))
      .map((ctl) => controlIds.get(`${m.source}|${ctl.code}`)!);
    if (unmapped.length)
      await db.query(`UPDATE framework_controls SET own_control = true WHERE id = ANY($1::uuid[])`, [
        unmapped,
      ]);
  }

  for (const m of catalog.measures) {
    const keep: string[] = [];
    let sort = 0;
    for (const row of m.measures) {
      const controlId = controlIds.get(`${m.framework}|${row.control}`)!;
      await db.query(
        `INSERT INTO framework_control_measures (control_id, level, measure, verification, sort_order)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (control_id, level) DO UPDATE SET measure = EXCLUDED.measure, verification = EXCLUDED.verification,
           sort_order = EXCLUDED.sort_order`,
        [controlId, row.level, row.measure, row.verification, sort++],
      );
      keep.push(`${controlId}|${row.level}`);
      summary.measures++;
    }
    await db.query(
      `DELETE FROM framework_control_measures
       WHERE control_id IN (SELECT fc.id FROM framework_controls fc JOIN frameworks f ON f.id = fc.framework_id WHERE f.code = $1)
         AND NOT ((control_id::text || '|' || level) = ANY($2::text[]))`,
      [m.framework, keep],
    );
  }

  for (const m of catalog.publicMeasures) {
    const fwId = await db.query<{ id: string }>(`SELECT id FROM frameworks WHERE code = $1`, [m.framework]);
    const frameworkId = fwId.rows[0]!.id;
    const keep: string[] = [];
    let sort = 0;
    for (const row of m.measures) {
      await db.query(
        `INSERT INTO public_entity_measures (framework_id, grp, code, area, measure, verification, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (framework_id, grp, code) DO UPDATE SET area = EXCLUDED.area, measure = EXCLUDED.measure,
           verification = EXCLUDED.verification, sort_order = EXCLUDED.sort_order`,
        [frameworkId, row.group, row.code, row.area, row.measure, row.verification, sort++],
      );
      keep.push(`${row.group}|${row.code}`);
      summary.publicMeasures++;
    }
    await db.query(
      `DELETE FROM public_entity_measures WHERE framework_id = $1 AND NOT ((grp || '|' || code) = ANY($2::text[]))`,
      [frameworkId, keep],
    );
  }

  // Templates de políticas: só se inserem os que faltam (não se sobrescrevem edições do super-admin).
  for (const file of catalog.policyTemplates ?? []) {
    for (const t of file.templates) {
      const ins = await db.query<{ id: string }>(
        `INSERT INTO policy_templates (code, domain, domain_order, sort_order, name, scope_description, covered_controls,
                                       generation_prompt, review_cycle_months, suggested_scope)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (code) DO NOTHING RETURNING id`,
        [
          t.code,
          t.domain,
          t.domainOrder,
          t.sortOrder,
          t.name,
          t.scopeDescription,
          t.coveredControls,
          t.prompt,
          t.reviewCycleMonths,
          t.suggestedScope,
        ],
      );
      const id = ins.rows[0]?.id;
      if (!id) continue;
      summary.policyTemplates++;
      for (const [fwCode, list] of Object.entries(t.controls)) {
        const ids = list.map((ctl) => controlIds.get(`${fwCode}|${ctl}`)!);
        await db.query(
          `INSERT INTO policy_template_controls (template_id, control_id) SELECT $1, unnest($2::uuid[])
           ON CONFLICT DO NOTHING`,
          [id, ids],
        );
      }
    }
  }

  // Referenciais não-pivô sem ficheiro de mapeamento: todos os requisitos são próprios.
  const withMappings = new Set(catalog.mappings.map((m) => m.source));
  for (const file of catalog.frameworks) {
    if (file.framework.isPivot || withMappings.has(file.framework.code)) continue;
    const ids = file.controls.map((ctl) => controlIds.get(`${file.framework.code}|${ctl.code}`)!);
    await db.query(`UPDATE framework_controls SET own_control = true WHERE id = ANY($1::uuid[])`, [ids]);
  }
  return summary;
}

async function upsertControl(
  db: ClientBase,
  frameworkId: string,
  c: {
    code: string;
    parentId: string | null;
    domain: string;
    title: string;
    description: string;
    tsc: string | null;
    weight: number;
    sortOrder: number;
    own: boolean;
  },
): Promise<string> {
  const r = await db.query<{ id: string }>(
    `INSERT INTO framework_controls (framework_id, parent_control_id, control_code, domain, title, description, tsc_category,
                                     regulatory_weight, sort_order, own_control)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (framework_id, control_code) DO UPDATE SET parent_control_id = EXCLUDED.parent_control_id, domain = EXCLUDED.domain,
       title = EXCLUDED.title, description = EXCLUDED.description, tsc_category = EXCLUDED.tsc_category,
       regulatory_weight = EXCLUDED.regulatory_weight, sort_order = EXCLUDED.sort_order, own_control = EXCLUDED.own_control
     RETURNING id`,
    [frameworkId, c.parentId, c.code, c.domain, c.title, c.description, c.tsc, c.weight, c.sortOrder, c.own],
  );
  return r.rows[0]!.id;
}

/**
 * Garante os referenciais obrigatórios (ISO/IEC 27001) em todas as entidades que ainda não os tenham, com os
 * respetivos controlos (como o FrameworksService.activate). Idempotente. Devolve o número de entidades corrigidas.
 */
export async function ensureMandatoryFrameworks(
  db: ClientBase,
  codes = ['ISO27001_2022'],
  onlyOrgId: string | null = null,
): Promise<number> {
  let fixed = 0;
  for (const code of codes) {
    const added = await db.query(
      `INSERT INTO organization_frameworks (organization_id, framework_id, certification_status, target_score)
       SELECT o.id, f.id, 'READINESS', 85
         FROM organizations o CROSS JOIN frameworks f
        WHERE f.code = $1 AND ($2::uuid IS NULL OR o.id = $2)
          AND NOT EXISTS (SELECT 1 FROM organization_frameworks x WHERE x.organization_id = o.id AND x.framework_id = f.id)`,
      [code, onlyOrgId],
    );
    fixed += added.rowCount ?? 0;
    // Pivô: todos os requisitos folha são controlos da entidade.
    await db.query(
      `INSERT INTO organization_controls (organization_id, control_id)
       SELECT ofw.organization_id, fc.id
         FROM organization_frameworks ofw
         JOIN frameworks f ON f.id = ofw.framework_id
         JOIN framework_controls fc ON fc.framework_id = f.id
        WHERE f.code = $1 AND f.is_pivot AND fc.parent_control_id IS NOT NULL AND ($2::uuid IS NULL OR ofw.organization_id = $2)
       ON CONFLICT DO NOTHING`,
      [code, onlyOrgId],
    );
  }
  return fixed;
}
