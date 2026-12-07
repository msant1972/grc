import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { ROOT_DB } from '../../db/db.module';
import {
  controlMappings,
  frameworkControlMeasures,
  publicEntityMeasures,
  frameworkControls,
  frameworks,
} from '../../db/generated/schema';
import type { Db } from '../../db/types';
import type { CatalogControl, CatalogFramework, MappingStrength } from './scoring';

const TTL_MS = 5 * 60_000;

export type Level = 'BASICO' | 'SUBSTANCIAL' | 'ELEVADO';
export const LEVEL_ORDER: readonly Level[] = ['BASICO', 'SUBSTANCIAL', 'ELEVADO'];
export interface ControlMeasure {
  id: string;
  level: Level;
  measure: string;
  verification: string;
}

export interface PublicMeasure {
  id: string;
  group: 'A' | 'B';
  code: string;
  area: string;
  measure: string;
  verification: string;
}

/**
 * Leitura do catálogo normativo (global, sem RLS, só leitura para vciso_app), em cache de processo.
 * Após `pnpm db:catalog` a cache renova-se no máximo em 5 minutos (ou com o reinício da API).
 */
@Injectable()
export class CatalogService {
  private cache: {
    at: number;
    byCode: Map<string, CatalogFramework>;
    byId: Map<string, CatalogControl & { frameworkCode: string }>;
    measures: Map<string, ControlMeasure[]>;
    publicMeasures: PublicMeasure[];
  } | null = null;
  private loading: Promise<NonNullable<CatalogService['cache']>> | null = null;

  constructor(@Inject(ROOT_DB) private readonly db: Db) {}

  async frameworks(): Promise<CatalogFramework[]> {
    return [...(await this.load()).byCode.values()];
  }

  async framework(code: string): Promise<CatalogFramework> {
    const fw = (await this.load()).byCode.get(code);
    if (!fw) throw new NotFoundException(`Referencial desconhecido: ${code}`);
    return fw;
  }

  async pivot(): Promise<CatalogFramework> {
    const fw = (await this.frameworks()).find((f) => f.isPivot);
    if (!fw) throw new NotFoundException('Catálogo sem referencial pivô (corra pnpm db:catalog)');
    return fw;
  }

  async control(id: string) {
    return (await this.load()).byId.get(id);
  }

  /** Medidas mínimas por nível (Anexo III do QNRCS) de um requisito, por ordem de nível. */
  async measures(controlId: string): Promise<ControlMeasure[]> {
    return (await this.load()).measures.get(controlId) ?? [];
  }

  async allMeasures(): Promise<Map<string, ControlMeasure[]>> {
    return (await this.load()).measures;
  }

  /** Medidas do Anexo IV (entidades públicas relevantes), por ordem do anexo. */
  async publicMeasures(): Promise<PublicMeasure[]> {
    return (await this.load()).publicMeasures;
  }

  invalidate() {
    this.cache = null;
  }

  private async load() {
    if (this.cache && Date.now() - this.cache.at < TTL_MS) return this.cache;
    this.loading ??= this.fetch().finally(() => (this.loading = null));
    this.cache = await this.loading;
    return this.cache;
  }

  private async fetch() {
    const fws = await this.db
      .select()
      .from(frameworks)
      .orderBy(asc(frameworks.isPivot), asc(frameworks.code));
    const controls = await this.db.select().from(frameworkControls).orderBy(asc(frameworkControls.sortOrder));
    const mappings = await this.db
      .select({
        source: controlMappings.sourceControlId,
        target: controlMappings.targetControlId,
        strength: controlMappings.mappingStrength,
        version: controlMappings.mappingVersion,
      })
      .from(controlMappings)
      .where(eq(controlMappings.isActive, true));

    const byId = new Map<string, CatalogControl & { frameworkCode: string }>();
    const byCode = new Map<string, CatalogFramework>();
    // Pivô primeiro na ordem de apresentação.
    for (const f of [...fws].sort((a, b) => Number(b.isPivot) - Number(a.isPivot))) {
      byCode.set(f.code, {
        id: f.id,
        code: f.code,
        name: f.name,
        shortName: f.shortName ?? f.code,
        version: f.version,
        type: f.frameworkType,
        isPivot: f.isPivot,
        description: f.description,
        groups: [],
        requirements: [],
        mappings: new Map(),
        mappingVersion: null,
      });
    }
    const fwById = new Map([...byCode.values()].map((f) => [f.id, f]));
    for (const c of controls) {
      const fw = fwById.get(c.frameworkId);
      if (!fw) continue;
      const ctl: CatalogControl = {
        id: c.id,
        code: c.controlCode,
        title: c.title,
        description: c.description,
        domain: c.domain,
        parentId: c.parentControlId,
        tscCategory: c.tscCategory,
        weight: c.regulatoryWeight,
        sortOrder: c.sortOrder,
        own: c.ownControl,
      };
      byId.set(c.id, { ...ctl, frameworkCode: fw.code });
      (c.parentControlId ? fw.requirements : fw.groups).push(ctl);
    }
    for (const m of mappings) {
      const src = byId.get(m.source);
      const fw = src && byCode.get(src.frameworkCode);
      if (!fw) continue;
      fw.mappings.set(m.source, [
        ...(fw.mappings.get(m.source) ?? []),
        { targetId: m.target, strength: m.strength as MappingStrength },
      ]);
      fw.mappingVersion = m.version;
    }
    const measures = new Map<string, ControlMeasure[]>();
    const rows = await this.db
      .select()
      .from(frameworkControlMeasures)
      .orderBy(asc(frameworkControlMeasures.sortOrder));
    for (const m of rows) {
      const list = measures.get(m.controlId) ?? [];
      list.push({ id: m.id, level: m.level as Level, measure: m.measure, verification: m.verification });
      measures.set(m.controlId, list);
    }
    for (const list of measures.values())
      list.sort((a, b) => LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level));
    const pub = await this.db
      .select()
      .from(publicEntityMeasures)
      .orderBy(asc(publicEntityMeasures.sortOrder));
    const publicMeasures: PublicMeasure[] = pub.map((m) => ({
      id: m.id,
      group: m.grp as 'A' | 'B',
      code: m.code,
      area: m.area,
      measure: m.measure,
      verification: m.verification,
    }));
    return { at: Date.now(), byCode, byId, measures, publicMeasures };
  }
}
