import { randomInt } from 'node:crypto';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { CatalogService } from '../frameworks/catalog.service';
import { complianceFor, ratingFor, susceptibilityFor } from '../reporting/engine';
import { can, canManage } from '../rbac/permissions';
import { downtimeFromBia, simulate, type QuantAssumptions } from './quant';
import type { QuantSchema, UpdateQuantSchema } from './quant.schemas';

type I<T extends z.ZodType> = z.infer<T>;
type Input = I<typeof QuantSchema>;

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * Quantificação financeira do risco (secção 4.3). A simulação Monte Carlo (10 000 iterações, PERT) corre no pedido:
 * demora poucos milissegundos e a semente gravada torna o resultado reprodutível.
 */
@Injectable()
export class QuantService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    private readonly catalog: CatalogService,
  ) {}

  private get roles() {
    return this.ctx.tenant.roles;
  }
  private async q<T>(query: SQL): Promise<T[]> {
    return (await this.ctx.db.execute(query)).rows as T[];
  }
  private assertRead() {
    if (!can(this.roles, 'riskquant.manage', 'read'))
      throw new ForbiddenException('Sem acesso à quantificação do risco');
  }
  private assertManage() {
    if (!canManage(this.roles, 'riskquant.manage'))
      throw new ForbiddenException('Sem permissão para gerir a quantificação do risco');
  }

  private async tolerance(orgId: string): Promise<number | null> {
    // A tolerância é definida pela Holding: vale a da própria entidade ou a do ascendente mais próximo.
    const [r] = await this.q<{ v: string | null }>(
      sql`select (select a.loss_tolerance_eur from organizations a
                   where a.path @> o.path and a.loss_tolerance_eur is not null and a.id = any(${`{${[...this.ctx.tenant.orgIds, ...this.ctx.tenant.ancestorOrgIds].join(',')}}`}::uuid[])
                   order by nlevel(a.path) desc limit 1) as v
            from organizations o where o.id = ${orgId}`,
    );
    return num(r?.v);
  }

  private dto(r: Record<string, unknown>, tolerance: number | null) {
    const likely = num(r.loss_likely_eur);
    return {
      id: r.id,
      title: r.title,
      scenario: r.scenario,
      riskId: r.risk_id,
      riskTitle: r.risk_title ?? null,
      businessProcessId: r.business_process_id,
      businessProcessName: r.process_name ?? null,
      assumptions: r.assumptions,
      lossMinEur: num(r.loss_min_eur),
      lossLikelyEur: likely,
      lossMaxEur: num(r.loss_max_eur),
      p10: num(r.loss_p10_eur),
      p50: num(r.loss_p50_eur),
      p90: num(r.loss_p90_eur),
      dailyRevenueLossEur: num(r.daily_revenue_loss_eur),
      reputationalLossEur: num(r.reputational_loss_eur),
      regulatoryFineCapEur: num(r.regulatory_fine_cap_eur),
      ransomwareSusceptibility: num(r.ransomware_susceptibility),
      simulation: r.simulation,
      calculatedAt: r.calculated_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      createdBy: r.created_by_name ?? null,
      toleranceEur: tolerance,
      aboveTolerance: tolerance !== null && likely !== null && likely > tolerance,
    };
  }

  private select(where: SQL) {
    return this.q<Record<string, unknown>>(
      sql`select q.*, r.title as risk_title, bp.name as process_name, u.full_name as created_by_name
            from risk_quantifications q
            left join risks r on r.id = q.risk_id
            left join business_processes bp on bp.id = q.business_process_id
            left join users u on u.id = q.created_by
           where ${where}
           order by q.created_at desc`,
    );
  }

  async list(orgId: string) {
    this.assertRead();
    const tol = await this.tolerance(orgId);
    return (await this.select(sql`q.organization_id = ${orgId}`)).map((r) => this.dto(r, tol));
  }

  async get(orgId: string, id: string) {
    this.assertRead();
    const [r] = await this.select(sql`q.organization_id = ${orgId} and q.id = ${id}`);
    if (!r) throw new NotFoundException('Quantificação não encontrada');
    return this.dto(r, await this.tolerance(orgId));
  }

  /** Pressupostos completos: volume de negócios da organização, dias de indisponibilidade da BIA, classificação NIS2. */
  private async resolveAssumptions(orgId: string, input: Input) {
    const [org] = await this.q<{ annual_turnover_eur: string | null; nis2_classification: string | null }>(
      sql`select annual_turnover_eur, nis2_classification from organizations where id = ${orgId}`,
    );
    if (input.riskId) {
      const [r] = await this.q<{ id: string }>(
        sql`select id from risks where id = ${input.riskId} and organization_id = ${orgId}`,
      );
      if (!r) throw new BadRequestException('Risco não encontrado nesta organização');
    }
    let bia: { rto_hours: number | null; mtpd_hours: number | null; name: string } | undefined;
    if (input.businessProcessId) {
      [bia] = await this.q<{ rto_hours: number | null; mtpd_hours: number | null; name: string }>(
        sql`select rto_hours, mtpd_hours, name from business_processes where id = ${input.businessProcessId} and organization_id = ${orgId}`,
      );
      if (!bia) throw new BadRequestException('Processo de negócio não encontrado nesta organização');
    }
    const a = input.assumptions;
    const downtime = a.downtimeDays ?? (bia ? downtimeFromBia(bia.rto_hours, bia.mtpd_hours) : null);
    if (!downtime)
      throw new BadRequestException(
        'Indique os dias de indisponibilidade ou um processo de negócio com BIA (MTPD)',
      );
    const turnover = a.annualTurnoverEur ?? num(org?.annual_turnover_eur);
    if (turnover === null)
      throw new BadRequestException('Indique o volume de negócios (não está registado na organização)');
    const full: QuantAssumptions = {
      annualTurnoverEur: turnover,
      revenueDependencyPct: a.revenueDependencyPct,
      downtimeDays: downtime,
      responseCostEur: a.responseCostEur,
      reputationalLossEur: a.reputationalLossEur,
      nis2Classification: org?.nis2_classification ?? null,
      personalData: a.personalData || input.scenario === 'DATA_BREACH',
    };
    return {
      full,
      stored: {
        ...a,
        resolved: {
          annualTurnoverEur: turnover,
          turnoverSource: a.annualTurnoverEur === null ? 'ORGANIZATION' : 'INPUT',
          downtimeDays: downtime,
          downtimeSource: a.downtimeDays ? 'INPUT' : 'BIA',
          bia: bia ? { process: bia.name, rtoHours: bia.rto_hours, mtpdHours: bia.mtpd_hours } : null,
          nis2Classification: full.nis2Classification,
          personalData: full.personalData,
        },
      },
    };
  }

  private async susceptibility(orgId: string) {
    const comp = (await complianceFor(this.ctx.db, this.catalog, [orgId])).get(orgId)!;
    const rating = (await ratingFor(this.ctx.db, [orgId])).get(orgId)!;
    return susceptibilityFor(this.ctx.db, this.catalog, orgId, comp.state, rating);
  }

  private async compute(orgId: string, input: Input) {
    const { full, stored } = await this.resolveAssumptions(orgId, input);
    const seed = randomInt(1, 2 ** 31 - 1);
    const res = simulate(full, seed);
    const susc = input.scenario === 'RANSOMWARE' ? (await this.susceptibility(orgId)).index : null;
    return { res, stored, susc };
  }

  async create(orgId: string, b: Input) {
    this.assertManage();
    const { res, stored, susc } = await this.compute(orgId, b);
    const [row] = await this.q<{ id: string }>(
      sql`insert into risk_quantifications (organization_id, risk_id, scenario, business_process_id, title, assumptions,
            loss_min_eur, loss_likely_eur, loss_max_eur, loss_p10_eur, loss_p50_eur, loss_p90_eur, daily_revenue_loss_eur,
            reputational_loss_eur, regulatory_fine_cap_eur, ransomware_susceptibility, simulation, calculated_at, created_by)
          values (${orgId}, ${b.riskId}, ${b.scenario}, ${b.businessProcessId}, ${b.title}, ${JSON.stringify(stored)}::jsonb,
            ${res.lossMin}, ${res.lossLikely}, ${res.lossMax}, ${res.p10}, ${res.p50}, ${res.p90}, ${res.dailyRevenueLoss},
            ${b.assumptions.reputationalLossEur.likely}, ${res.fineCap}, ${susc},
            ${JSON.stringify({ iterations: res.iterations, seed: res.seed, mean: res.mean, histogram: res.histogram, interruption: res.interruption, fineCaps: res.fineCaps })}::jsonb,
            now(), ${this.ctx.user.id})
          returning id`,
    );
    await this.audit.record({
      action: 'RISK_QUANT_CREATE',
      entityType: 'risk_quantifications',
      entityId: row!.id,
      after: { ...b, result: { p50: res.p50, p90: res.p90 } },
    });
    return this.get(orgId, row!.id);
  }

  async update(orgId: string, id: string, b: I<typeof UpdateQuantSchema>) {
    this.assertManage();
    const cur = await this.get(orgId, id);
    const stored = cur.assumptions as Input['assumptions'] & { resolved?: unknown };
    const { resolved: _r, ...prevAssumptions } = stored;
    const merged: Input = {
      title: b.title ?? (cur.title as string),
      scenario: b.scenario ?? (cur.scenario as Input['scenario']),
      riskId: b.riskId !== undefined ? b.riskId : (cur.riskId as string | null),
      businessProcessId:
        b.businessProcessId !== undefined ? b.businessProcessId : (cur.businessProcessId as string | null),
      assumptions: b.assumptions ?? (prevAssumptions as Input['assumptions']),
    };
    const { res, stored: st, susc } = await this.compute(orgId, merged);
    await this.q(
      sql`update risk_quantifications set
            risk_id = ${merged.riskId}, scenario = ${merged.scenario}, business_process_id = ${merged.businessProcessId},
            title = ${merged.title}, assumptions = ${JSON.stringify(st)}::jsonb,
            loss_min_eur = ${res.lossMin}, loss_likely_eur = ${res.lossLikely}, loss_max_eur = ${res.lossMax},
            loss_p10_eur = ${res.p10}, loss_p50_eur = ${res.p50}, loss_p90_eur = ${res.p90},
            daily_revenue_loss_eur = ${res.dailyRevenueLoss}, reputational_loss_eur = ${merged.assumptions.reputationalLossEur.likely},
            regulatory_fine_cap_eur = ${res.fineCap}, ransomware_susceptibility = ${susc},
            simulation = ${JSON.stringify({ iterations: res.iterations, seed: res.seed, mean: res.mean, histogram: res.histogram, interruption: res.interruption, fineCaps: res.fineCaps })}::jsonb,
            calculated_at = now(), updated_at = now()
          where id = ${id}`,
    );
    await this.audit.record({
      action: 'RISK_QUANT_UPDATE',
      entityType: 'risk_quantifications',
      entityId: id,
      before: cur,
      after: b,
    });
    return this.get(orgId, id);
  }

  /** Repete a simulação com uma semente nova e os dados atuais (volume de negócios, BIA, controlos). */
  async simulate(orgId: string, id: string) {
    return this.update(orgId, id, {});
  }

  async remove(orgId: string, id: string) {
    this.assertManage();
    const cur = await this.get(orgId, id);
    await this.q(sql`delete from risk_quantifications where id = ${id}`);
    await this.audit.record({
      action: 'RISK_QUANT_DELETE',
      entityType: 'risk_quantifications',
      entityId: id,
      before: cur,
    });
  }

  /** Índice de suscetibilidade a ransomware com comparação com o setor (C9) e impacto financeiro mais recente (C8). */
  async ransomware(orgId: string) {
    this.assertRead();
    const s = await this.susceptibility(orgId);
    const [org] = await this.q<{ sector: string | null }>(
      sql`select sector from organizations where id = ${orgId}`,
    );
    const [bench] = org?.sector
      ? await this.q<{ value: string; source_name: string; source_year: number }>(
          sql`select value, source_name, source_year from industry_benchmarks
               where sector = ${org.sector} and metric = 'RANSOMWARE_SUSCEPTIBILITY' order by source_year desc limit 1`,
        )
      : [];
    const [latest] = await this.select(sql`q.organization_id = ${orgId} and q.scenario = 'RANSOMWARE'`);
    const benchmark = bench
      ? { value: Number(bench.value), source: bench.source_name, year: bench.source_year }
      : null;
    return {
      index: s.index,
      externalComponent: s.externalComponent,
      contributors: s.contributors,
      sector: org?.sector ?? null,
      benchmark,
      relativePct:
        benchmark && benchmark.value > 0
          ? Math.round(((s.index - benchmark.value) / benchmark.value) * 1000) / 10
          : null,
      impact: latest ? this.dto(latest, await this.tolerance(orgId)) : null,
    };
  }
}
