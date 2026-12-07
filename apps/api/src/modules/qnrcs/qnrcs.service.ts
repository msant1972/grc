import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import {
  organizationMeasureChecks,
  organizationPublicMeasureChecks,
  organizations,
} from '../../db/generated/schema';
import { CatalogService, LEVEL_ORDER, type Level } from '../frameworks/catalog.service';
import { FrameworksService } from '../frameworks/frameworks.service';
import { can } from '../rbac/permissions';
import type { MeasureCheckSchema } from './qnrcs.schemas';

export const OBJECTIVES = [
  { code: 'GR', name: 'Gerir' },
  { code: 'ID', name: 'Identificar' },
  { code: 'PR', name: 'Proteger' },
  { code: 'DE', name: 'Detetar' },
  { code: 'RS', name: 'Responder' },
  { code: 'RC', name: 'Recuperar' },
] as const;

type CheckStatus = 'NOT_ASSESSED' | 'MET' | 'PARTIAL' | 'NOT_MET';
const CHECK_SCORE: Record<CheckStatus, number> = { MET: 1, PARTIAL: 0.5, NOT_MET: 0, NOT_ASSESSED: 0 };

const round = (n: number) => Math.round(n * 100) / 100;
const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? round(v.reduce((a, b) => a + b, 0) / v.length) : null;
};

/**
 * QNRCS aplicado (Reg. 756/2026): nível de conformidade comunicado pelo CNCS, medidas mínimas cumulativas do
 * Anexo III com critérios de verificação e leitura por objetivo. O nível não é calculado pela plataforma
 * (as matrizes setoriais do Anexo II são publicadas à parte): regista-se o que o CNCS notificou (art. 9.º, n.º 5).
 */
@Injectable()
export class QnrcsService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    private readonly catalog: CatalogService,
    private readonly frameworks: FrameworksService,
  ) {}

  async overview(orgId: string) {
    const [org] = await this.ctx.db
      .select({
        level: organizations.qnrcsLevel,
        notifiedAt: organizations.qnrcsLevelNotifiedAt,
        reference: organizations.qnrcsLevelReference,
        riskScore: organizations.qnrcsRiskScore,
        publicGroup: organizations.qnrcsPublicGroup,
      })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    if (!org) throw new NotFoundException('Entidade não encontrada');
    const level = (org.level as Level | null) ?? null;
    const notice = {
      level,
      notifiedAt: org.notifiedAt,
      reference: org.reference,
      riskScore: org.riskScore,
      publicGroup: (org.publicGroup as 'A' | 'B' | null) ?? null,
    };

    const scope = await this.frameworks.scopeRow(orgId, 'QNRCS');
    if (!scope)
      return {
        active: false,
        notice,
        objectives: [],
        controls: [],
        summary: null,
        levels: [],
        publicEntity: null,
      };

    const comp = await this.frameworks.compliance(orgId, 'QNRCS');
    const measures = await this.catalog.allMeasures();
    const checkRows = await this.ctx.db
      .select()
      .from(organizationMeasureChecks)
      .where(eq(organizationMeasureChecks.organizationId, orgId));
    const checks = new Map(checkRows.map((c) => [c.measureId, c]));

    const included = level ? LEVEL_ORDER.slice(0, LEVEL_ORDER.indexOf(level) + 1) : [];
    // Pré-visualização: medidas cumulativas por nível (quando o nível ainda não foi comunicado).
    const levels = LEVEL_ORDER.map((lv, i) => {
      const upTo = new Set(LEVEL_ORDER.slice(0, i + 1));
      let n = 0;
      let controls = 0;
      for (const list of measures.values()) {
        const k = list.filter((m) => upTo.has(m.level)).length;
        n += k;
        if (k) controls++;
      }
      return { level: lv, measures: n, controls };
    });

    const controls: {
      code: string;
      title: string;
      objective: string;
      category: string;
      score: number | null;
      orgControlId: string | null;
      hasValidEvidence: boolean;
      measures: unknown[];
    }[] = [];
    const counts: Record<CheckStatus, number> = { MET: 0, PARTIAL: 0, NOT_MET: 0, NOT_ASSESSED: 0 };
    const objectives = OBJECTIVES.map((o) => {
      const cats = comp.domains.filter((d) => d.code.startsWith(o.code + '.'));
      const categories = cats.map((d) => {
        let required = 0;
        let met = 0;
        for (const r of d.requirements) {
          const list = (measures.get(r.id) ?? []).filter((m) => included.includes(m.level));
          if (!list.length) continue;
          required++;
          const own = r.controls.find((c) => c.own) ?? null;
          const items = list.map((m) => {
            const c = checks.get(m.id);
            const status = (c?.status as CheckStatus | undefined) ?? 'NOT_ASSESSED';
            counts[status]++;
            return {
              id: m.id,
              level: m.level,
              measure: m.measure,
              verification: m.verification,
              status,
              notes: c?.notes ?? null,
              assessedAt: c?.assessedAt ?? null,
            };
          });
          if (items.every((i) => i.status === 'MET')) met++;
          controls.push({
            code: r.code,
            title: r.title,
            objective: o.code,
            category: d.code,
            score: r.score,
            orgControlId: own?.orgControlId ?? null,
            hasValidEvidence: own?.hasValidEvidence ?? false,
            measures: items,
          });
        }
        return {
          code: d.code,
          title: d.title,
          score: d.score,
          requiredControls: required,
          controlsFullyMet: met,
          requirements: d.requirements.length,
        };
      });
      return { code: o.code, name: o.name, score: avg(categories.map((c) => c.score)), categories };
    });

    const publicEntity = await this.publicEntity(orgId, notice.publicGroup);

    const total = counts.MET + counts.PARTIAL + counts.NOT_MET + counts.NOT_ASSESSED;
    const verified = counts.MET * CHECK_SCORE.MET + counts.PARTIAL * CHECK_SCORE.PARTIAL;
    return {
      active: true,
      notice,
      score: comp.score,
      objectives,
      controls,
      levels,
      publicEntity,
      summary: level
        ? {
            level,
            measures: total,
            ...counts,
            verifiedPct: total ? round((verified / total) * 100) : null,
            requiredControls: controls.length,
          }
        : null,
    };
  }

  /** Anexo IV: o Grupo A aplica também as medidas do Grupo B (art. 30.º, n.º 3). */
  private async publicEntity(orgId: string, group: 'A' | 'B' | null) {
    const all = await this.catalog.publicMeasures();
    const preview = (['B', 'A'] as const).map((g) => ({
      group: g,
      measures: all.filter((m) => g === 'A' || m.group === 'B').length,
    }));
    if (!group) return { group: null, preview, measures: [], summary: null };
    const rows = await this.ctx.db
      .select()
      .from(organizationPublicMeasureChecks)
      .where(eq(organizationPublicMeasureChecks.organizationId, orgId));
    const checks = new Map(rows.map((c) => [c.measureId, c]));
    const counts: Record<CheckStatus, number> = { MET: 0, PARTIAL: 0, NOT_MET: 0, NOT_ASSESSED: 0 };
    const measures = all
      .filter((m) => group === 'A' || m.group === 'B')
      .map((m) => {
        const c = checks.get(m.id);
        const status = (c?.status as CheckStatus | undefined) ?? 'NOT_ASSESSED';
        counts[status]++;
        return { ...m, status, notes: c?.notes ?? null, assessedAt: c?.assessedAt ?? null };
      });
    const total = measures.length;
    const verified = counts.MET * CHECK_SCORE.MET + counts.PARTIAL * CHECK_SCORE.PARTIAL;
    return {
      group,
      preview,
      measures,
      summary: {
        group,
        measures: total,
        ...counts,
        verifiedPct: total ? round((verified / total) * 100) : null,
      },
    };
  }

  async setPublicCheck(orgId: string, measureId: string, input: z.infer<typeof MeasureCheckSchema>) {
    if (!can(this.ctx.tenant.roles, 'risks.edit', 'write'))
      throw new ForbiddenException('Sem permissão para esta ação');
    const [org] = await this.ctx.db
      .select({ group: organizations.qnrcsPublicGroup })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    if (!org?.group)
      throw new NotFoundException('A entidade não está qualificada como entidade pública relevante');
    const measure = (await this.catalog.publicMeasures()).find((m) => m.id === measureId);
    // O Grupo B só avalia as medidas do Grupo B.
    if (!measure || (org.group === 'B' && measure.group === 'A'))
      throw new NotFoundException('Medida desconhecida');
    const [before] = await this.ctx.db
      .select()
      .from(organizationPublicMeasureChecks)
      .where(
        sql`${organizationPublicMeasureChecks.organizationId} = ${orgId} and ${organizationPublicMeasureChecks.measureId} = ${measureId}`,
      );
    const set = {
      status: input.status,
      notes: input.notes ?? null,
      assessedBy: this.ctx.user.id,
      assessedAt: sql`now()` as unknown as string,
    };
    await this.ctx.db
      .insert(organizationPublicMeasureChecks)
      .values({ organizationId: orgId, measureId, ...set })
      .onConflictDoUpdate({
        target: [organizationPublicMeasureChecks.organizationId, organizationPublicMeasureChecks.measureId],
        set,
      });
    await this.audit.record({
      action: 'QNRCS_PUBLIC_MEASURE_CHECKED',
      entityType: 'organization_public_measure_checks',
      entityId: measureId,
      before: before ? { status: before.status, notes: before.notes } : undefined,
      after: { status: input.status, notes: input.notes ?? null },
    });
    return { measureId, status: input.status, notes: input.notes ?? null };
  }

  async setCheck(orgId: string, measureId: string, input: z.infer<typeof MeasureCheckSchema>) {
    if (!can(this.ctx.tenant.roles, 'risks.edit', 'write'))
      throw new ForbiddenException('Sem permissão para esta ação');
    if (!(await this.frameworks.scopeRow(orgId, 'QNRCS')))
      throw new NotFoundException('O QNRCS não está no âmbito desta entidade');
    const known = [...(await this.catalog.allMeasures()).values()].flat().some((m) => m.id === measureId);
    if (!known) throw new NotFoundException('Medida desconhecida');
    const [before] = await this.ctx.db
      .select()
      .from(organizationMeasureChecks)
      .where(
        sql`${organizationMeasureChecks.organizationId} = ${orgId} and ${organizationMeasureChecks.measureId} = ${measureId}`,
      );
    const values = {
      organizationId: orgId,
      measureId,
      status: input.status,
      notes: input.notes ?? null,
      assessedBy: this.ctx.user.id,
      assessedAt: sql`now()` as unknown as string,
    };
    await this.ctx.db
      .insert(organizationMeasureChecks)
      .values(values)
      .onConflictDoUpdate({
        target: [organizationMeasureChecks.organizationId, organizationMeasureChecks.measureId],
        set: {
          status: values.status,
          notes: values.notes,
          assessedBy: values.assessedBy,
          assessedAt: values.assessedAt,
        },
      });
    await this.audit.record({
      action: 'QNRCS_MEASURE_CHECKED',
      entityType: 'organization_measure_checks',
      entityId: measureId,
      before: before ? { status: before.status, notes: before.notes } : undefined,
      after: { status: input.status, notes: input.notes ?? null },
    });
    return { measureId, status: input.status, notes: input.notes ?? null };
  }
}
