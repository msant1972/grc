import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { evidences, organizations, resilienceTests } from '../../db/generated/schema';
import { can, canManage } from '../rbac/permissions';
import type { ResilienceTestSchema, UpdateResilienceTestSchema } from './resilience.schemas';

type Test = typeof resilienceTests.$inferSelect;
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Testes de resiliência operacional digital (DORA, arts. 24.º a 27.º): programa anual e TLPT de três em três anos. */
@Injectable()
export class ResilienceService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
  ) {}

  private assertRead() {
    if (!can(this.ctx.tenant.roles, 'risks.edit', 'read'))
      throw new ForbiddenException('Sem permissão para esta ação');
  }
  private assertWrite() {
    if (!canManage(this.ctx.tenant.roles, 'risks.edit'))
      throw new ForbiddenException('Sem permissão para gerir testes de resiliência');
  }

  private async assertFinancial(orgId: string) {
    const [o] = await this.ctx.db
      .select({ t: organizations.doraEntityType })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    if (o?.t !== 'FINANCIAL_ENTITY')
      throw new BadRequestException(
        'O programa de testes DORA só existe para entidades declaradas como entidade financeira',
      );
  }

  async list(orgId: string) {
    this.assertRead();
    await this.assertFinancial(orgId);
    const rows = await this.ctx.db
      .select()
      .from(resilienceTests)
      .where(eq(resilienceTests.organizationId, orgId))
      .orderBy(desc(resilienceTests.scheduledDate), asc(resilienceTests.title));
    return { tests: rows, programme: this.programme(rows, new Date()) };
  }

  /** Cobertura do ano corrente, TLPT (art. 26.º: pelo menos de três em três anos) e testes em atraso. */
  programme(rows: Test[], now: Date) {
    const year = now.getUTCFullYear();
    const today = day(now);
    const done = rows.filter((r) => r.status === 'COMPLETED' && r.executedDate);
    const thisYear = done.filter((r) => r.executedDate!.startsWith(String(year)));
    const lastTlpt = done
      .filter((r) => r.testType === 'TLPT')
      .map((r) => r.executedDate!)
      .sort()
      .at(-1);
    const nextTlpt = lastTlpt ? `${Number(lastTlpt.slice(0, 4)) + 3}${lastTlpt.slice(4)}` : null;
    const sixMonths = day(new Date(now.getTime() + 183 * 86_400_000));
    const open = rows.filter((r) => r.status === 'PLANNED' || r.status === 'IN_PROGRESS');
    const byType: Record<string, number> = {};
    for (const r of thisYear) byType[r.testType] = (byType[r.testType] ?? 0) + 1;
    return {
      year,
      completedThisYear: thisYear.length,
      criticalFunctionTestsThisYear: thisYear.filter((r) => r.coversCriticalFunction).length,
      byTypeThisYear: byType,
      // Art. 24.º, n.º 6: pelo menos uma vez por ano para os sistemas que apoiam funções críticas ou importantes.
      annualCriticalCoverageMet: thisYear.some((r) => r.coversCriticalFunction),
      lastTlptDate: lastTlpt ?? null,
      nextTlptDue: nextTlpt,
      tlptAttention: !lastTlpt || (nextTlpt !== null && nextTlpt <= sixMonths),
      overdue: open.filter((r) => r.scheduledDate < today).length,
      openFindings: rows.filter((r) => r.status === 'COMPLETED').reduce((a, r) => a + r.findingsOpen, 0),
      nonIndependent: thisYear.filter((r) => !r.independent).length,
    };
  }

  async create(orgId: string, input: z.infer<typeof ResilienceTestSchema>) {
    this.assertWrite();
    await this.assertFinancial(orgId);
    this.validate(input);
    await this.assertEvidence(orgId, input.evidenceId);
    const [row] = await this.ctx.db
      .insert(resilienceTests)
      .values({ ...input, organizationId: orgId, createdBy: this.ctx.user.id })
      .returning();
    await this.audit.record({
      action: 'RESILIENCE_TEST_CREATE',
      entityType: 'resilience_test',
      entityId: row!.id,
      after: row,
    });
    return row;
  }

  async update(orgId: string, id: string, input: z.infer<typeof UpdateResilienceTestSchema>) {
    this.assertWrite();
    const before = await this.load(orgId, id);
    if (before.status === 'COMPLETED' && input.status && input.status !== 'COMPLETED')
      throw new ConflictException('Um teste concluído não pode ser reaberto');
    const merged = { ...before, ...input } as z.infer<typeof ResilienceTestSchema>;
    this.validate(merged);
    await this.assertEvidence(orgId, input.evidenceId);
    const [after] = await this.ctx.db
      .update(resilienceTests)
      .set({ ...input, updatedAt: new Date().toISOString() })
      .where(and(eq(resilienceTests.id, id), eq(resilienceTests.organizationId, orgId)))
      .returning();
    await this.audit.record({
      action: 'RESILIENCE_TEST_UPDATE',
      entityType: 'resilience_test',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  async remove(orgId: string, id: string) {
    this.assertWrite();
    const before = await this.load(orgId, id);
    if (before.status === 'COMPLETED')
      throw new ConflictException('Um teste concluído faz parte do histórico e não pode ser removido');
    await this.ctx.db.delete(resilienceTests).where(eq(resilienceTests.id, id));
    await this.audit.record({
      action: 'RESILIENCE_TEST_DELETE',
      entityType: 'resilience_test',
      entityId: id,
      before,
    });
  }

  private validate(
    t: Pick<
      z.infer<typeof ResilienceTestSchema>,
      'status' | 'executedDate' | 'findingsOpen' | 'findingsTotal' | 'testType' | 'testerKind' | 'independent'
    >,
  ) {
    if (t.status === 'COMPLETED' && !t.executedDate)
      throw new BadRequestException('Indique a data de execução de um teste concluído');
    if (t.executedDate && t.executedDate > day(new Date()))
      throw new BadRequestException('A data de execução não pode ser futura');
    if (t.findingsOpen > t.findingsTotal)
      throw new BadRequestException('As constatações em aberto excedem o total');
    // Art. 24.º, n.º 4: testes por partes independentes (internas ou externas); testes internos exigem independência.
    if (t.testType === 'TLPT' && t.testerKind === 'INTERNAL' && t.independent === false)
      throw new BadRequestException('Um TLPT interno exige testadores independentes (art. 26.º e 27.º)');
  }

  private async assertEvidence(orgId: string, evidenceId: string | null | undefined) {
    if (!evidenceId) return;
    const [e] = await this.ctx.db
      .select({ id: evidences.id })
      .from(evidences)
      .where(and(eq(evidences.id, evidenceId), eq(evidences.organizationId, orgId)));
    if (!e) throw new BadRequestException('Evidência inexistente nesta entidade');
  }

  private async load(orgId: string, id: string): Promise<Test> {
    const [t] = await this.ctx.db
      .select()
      .from(resilienceTests)
      .where(and(eq(resilienceTests.id, id), eq(resilienceTests.organizationId, orgId)));
    if (!t) throw new NotFoundException('Teste não encontrado');
    return t;
  }
}
