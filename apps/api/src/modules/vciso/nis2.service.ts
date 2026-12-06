import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { nis2ScopingAssessments, organizations } from '../../db/generated/schema';
import { FrameworksService } from '../frameworks/frameworks.service';
import { classify, type Figures } from './nis2-scoping';
import type { AuthorityQualificationSchema, ScopingSchema } from './vciso.schemas';

interface GroupFigures {
  entities: number;
  entitiesWithData: number;
  employees: number;
  annualTurnoverEur: number;
  balanceSheetEur: number;
}

const num = (v: string | number | null | undefined) => (v === null || v === undefined ? null : Number(v));

/** Enquadramento NIS2 com versões imutáveis e efeito de grupo (secção 4.2). */
@Injectable()
export class Nis2Service {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    private readonly frameworks: FrameworksService,
  ) {}

  async overview(orgId: string) {
    const [org] = await this.ctx.db
      .select({
        nis2Classification: organizations.nis2Classification,
        sector: organizations.sector,
        employees: organizations.employees,
        annualTurnoverEur: organizations.annualTurnoverEur,
        balanceSheetEur: organizations.balanceSheetEur,
      })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    if (!org) throw new NotFoundException('Organização não encontrada');
    const history = await this.ctx.db
      .select()
      .from(nis2ScopingAssessments)
      .where(eq(nis2ScopingAssessments.organizationId, orgId))
      .orderBy(desc(nis2ScopingAssessments.createdAt));
    return {
      classification: org.nis2Classification,
      sector: org.sector,
      ownFigures: {
        employees: org.employees,
        annualTurnoverEur: num(org.annualTurnoverEur),
        balanceSheetEur: num(org.balanceSheetEur),
      },
      groupFigures: await this.groupFigures(orgId),
      history: history.map((h) => ({
        ...h,
        employees: h.employees,
        annualTurnoverEur: num(h.annualTurnoverEur),
        balanceSheetEur: num(h.balanceSheetEur),
      })),
    };
  }

  async run(orgId: string, input: z.infer<typeof ScopingSchema>) {
    // Atualiza os dados próprios da entidade (base do efeito de grupo nas restantes entidades da árvore).
    const ownPatch: Partial<typeof organizations.$inferInsert> = {};
    if (input.employees !== undefined) ownPatch.employees = input.employees;
    if (input.annualTurnoverEur !== undefined)
      ownPatch.annualTurnoverEur = input.annualTurnoverEur === null ? null : String(input.annualTurnoverEur);
    if (input.balanceSheetEur !== undefined)
      ownPatch.balanceSheetEur = input.balanceSheetEur === null ? null : String(input.balanceSheetEur);
    if (input.sector) ownPatch.sector = input.sector;
    if (Object.keys(ownPatch).length)
      await this.ctx.db.update(organizations).set(ownPatch).where(eq(organizations.id, orgId));

    const [org] = await this.ctx.db
      .select({
        employees: organizations.employees,
        turnover: organizations.annualTurnoverEur,
        balance: organizations.balanceSheetEur,
      })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    const own: Figures = {
      employees: org?.employees ?? null,
      annualTurnoverEur: num(org?.turnover),
      balanceSheetEur: num(org?.balance),
    };
    const group = await this.groupFigures(orgId);
    const used: Figures = input.groupEffect
      ? {
          employees: group.employees,
          annualTurnoverEur: group.annualTurnoverEur,
          balanceSheetEur: group.balanceSheetEur,
        }
      : own;

    const outcome = classify({
      annex: input.annex,
      sizeIndependentBasis: input.sizeIndependentBasis ?? null,
      figures: used,
    });
    const rationale = [...outcome.rationale];
    if (input.groupEffect) {
      rationale.unshift(
        `Efeito de grupo (Rec. 2003/361/CE): dados consolidados de ${group.entities} entidades da árvore` +
          (group.entitiesWithData < group.entities
            ? ` (${group.entities - group.entitiesWithData} sem dados de efetivos).`
            : '.'),
      );
    } else {
      rationale.unshift(
        `Sem efeito de grupo (grau de independência, considerando 16 da NIS2): ${input.independenceJustification}`,
      );
    }

    const [row] = await this.ctx.db
      .insert(nis2ScopingAssessments)
      .values({
        organizationId: orgId,
        annex: input.annex,
        sector: input.sector ?? null,
        subsector: input.subsector ?? null,
        entityType: input.entityType ?? null,
        employees: used.employees,
        annualTurnoverEur: used.annualTurnoverEur === null ? null : String(used.annualTurnoverEur),
        balanceSheetEur: used.balanceSheetEur === null ? null : String(used.balanceSheetEur),
        sizeIndependentBasis: input.sizeIndependentBasis ?? null,
        sizeCategory: outcome.sizeCategory,
        groupEffect: input.groupEffect,
        independenceJustification: input.groupEffect ? null : (input.independenceJustification ?? null),
        inputs: { own, group, used },
        result: outcome.result,
        rationale: rationale.join('\n'),
        decidedBy: this.ctx.user.id,
      })
      .returning();
    await this.applyClassification(orgId, outcome.result);
    await this.audit.record({
      action: 'NIS2_SCOPING_RUN',
      entityType: 'nis2_scoping_assessment',
      entityId: row!.id,
      after: row,
    });
    return row;
  }

  /** Regista (uma vez) a qualificação notificada pela autoridade competente; prevalece sobre o resultado calculado. */
  async registerAuthority(orgId: string, id: string, input: z.infer<typeof AuthorityQualificationSchema>) {
    const [row] = await this.ctx.db
      .select()
      .from(nis2ScopingAssessments)
      .where(and(eq(nis2ScopingAssessments.id, id), eq(nis2ScopingAssessments.organizationId, orgId)));
    if (!row) throw new NotFoundException('Versão de enquadramento não encontrada');
    if (row.authorityQualification)
      throw new ConflictException('A qualificação da autoridade já foi registada nesta versão');
    const [after] = await this.ctx.db
      .update(nis2ScopingAssessments)
      .set({ authorityQualification: input.qualification, authorityDecisionAt: input.decidedAt })
      .where(eq(nis2ScopingAssessments.id, id))
      .returning();
    const [latest] = await this.ctx.db
      .select({ id: nis2ScopingAssessments.id })
      .from(nis2ScopingAssessments)
      .where(eq(nis2ScopingAssessments.organizationId, orgId))
      .orderBy(desc(nis2ScopingAssessments.createdAt))
      .limit(1);
    if (latest?.id === id) await this.applyClassification(orgId, input.qualification);
    await this.audit.record({
      action: 'NIS2_AUTHORITY_QUALIFICATION',
      entityType: 'nis2_scoping_assessment',
      entityId: id,
      before: row,
      after,
    });
    return after;
  }

  private async applyClassification(orgId: string, classification: string) {
    await this.ctx.db
      .update(organizations)
      .set({ nis2Classification: classification, updatedAt: sql`now()` as unknown as string })
      .where(eq(organizations.id, orgId));
    await this.frameworks.ensureDefaults(orgId, classification);
  }

  private async groupFigures(orgId: string): Promise<GroupFigures> {
    const res = await this.ctx.db.execute<{
      entities: number;
      entities_with_data: number;
      employees: string;
      annual_turnover_eur: string;
      balance_sheet_eur: string;
    }>(sql`select * from nis2_group_figures(${orgId}::uuid)`);
    const r = res.rows[0]!;
    return {
      entities: Number(r.entities),
      entitiesWithData: Number(r.entities_with_data),
      employees: Number(r.employees),
      annualTurnoverEur: Number(r.annual_turnover_eur),
      balanceSheetEur: Number(r.balance_sheet_eur),
    };
  }
}
